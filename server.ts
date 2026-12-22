import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import dns from "node:dns/promises";
import net from "node:net";
import vm from "node:vm";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_GEMINI_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
]);

const ALLOWED_DECISION_MODELS = new Set([
  "gemini-decision-2",
  "gemini-decision-1",
]);

const ALLOWED_THINKING_LEVELS = new Set(["low", "medium", "high"]);

const DECISION_KEY_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

const ALLOWED_WEBHOOK_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

const BLOCKED_WEBHOOK_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "cookie",
  "proxy-authorization",
  "proxy-authenticate",
  "transfer-encoding",
  "upgrade",
  "keep-alive",
  "te",
  "trailer",
]);

const MAX_NODE_OUTPUT_CHARS = 256 * 1024;

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  const ver = net.isIP(ip);
  if (ver === 4) return isBlockedIpv4(ip);
  if (ver === 6) {
    if (ip === "::" || ip === "::1") return true;
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isBlockedIpv4(mapped[1]);
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // ULA fc00::/7
    if (
      ip.startsWith("fe8") ||
      ip.startsWith("fe9") ||
      ip.startsWith("fea") ||
      ip.startsWith("feb")
    ) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith("ff")) return true; // Multicast
    return false;
  }
  return true;
}

async function validatePublicWebhookUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid webhook URL. Provide a valid https:// or http:// URL.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Webhook URL must use http:// or https://.");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Webhook requests to local or internal hostnames are not allowed.");
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Webhook requests to private, loopback, or link-local IP addresses are not allowed.");
    }
    return parsed;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve webhook host "${host}".`);
  }

  if (addresses.length === 0) {
    throw new Error(`Webhook host "${host}" did not resolve to any address.`);
  }

  for (const rec of addresses) {
    if (isBlockedIp(rec.address)) {
      throw new Error("Webhook host resolves to a private, loopback, or link-local IP address and was blocked.");
    }
  }

  return parsed;
}

function runSandboxedJavaScript(
  codeSource: string,
  inputText: string,
  variables: Record<string, string>
): string {
  if (codeSource.length > 32000) {
    throw new Error("Code block exceeds maximum allowed length (32,000 characters).");
  }

  const context = vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
  });

  // Evaluate literals inside the VM realm so no host-realm prototypes cross the boundary.
  const inputLiteral = JSON.stringify(inputText);
  const varsLiteral = JSON.stringify(variables);

  const wrappedScript = new vm.Script(
    `(() => {
      "use strict";
      const input = ${inputLiteral};
      const vars = ${varsLiteral};
      const __result = (() => {
        ${codeSource}
      })();
      if (__result === undefined || __result === null) return "";
      if (typeof __result === "string") return __result;
      try {
        return JSON.stringify(__result, null, 2);
      } catch {
        return String(__result);
      }
    })()`,
    { filename: "relay-code-node.js" }
  );

  const out = wrappedScript.runInContext(context, { timeout: 2000 });
  const text = typeof out === "string" ? out : String(out ?? "");
  return text.length > MAX_NODE_OUTPUT_CHARS
    ? `${text.slice(0, MAX_NODE_OUTPUT_CHARS)}\n\n[Output truncated at 256 KB]`
    : text;
}

interface RawDecisionQuestion {
  key?: unknown;
  type?: unknown;
  instructions?: unknown;
  trueDescription?: unknown;
  falseDescription?: unknown;
  options?: unknown;
  levels?: unknown;
}

interface NormalizedDecisionAnswer {
  key: string;
  type: "noul" | "choice" | "score";
  instructions: string;
  confidence?: number;
  noul?: number;
  choice?: string;
  score?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
  passesThreshold?: boolean;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it in Settings > Secrets to execute Gemini nodes."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function getDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add it in Settings > Secrets to execute Gemini Decision nodes."
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function buildDecisionPayloadQuestions(rawQuestions: unknown): {
  apiQuestions: Record<string, Record<string, unknown>>;
  meta: Map<string, { type: "noul" | "choice" | "score"; instructions: string }>;
} {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    const err = new Error(
      "Decision node requires at least one question."
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  if (rawQuestions.length > 1000) {
    const err = new Error(
      "Decision node supports at most 1,000 questions per request."
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const apiQuestions: Record<string, Record<string, unknown>> = {};
  const meta = new Map<
    string,
    { type: "noul" | "choice" | "score"; instructions: string }
  >();

  for (const item of rawQuestions as RawDecisionQuestion[]) {
    const key = typeof item?.key === "string" ? item.key.trim() : "";
    if (!DECISION_KEY_REGEX.test(key)) {
      const err = new Error(
        `Invalid decision question key "${key}". Use 1-64 characters matching [A-Za-z0-9_-].`
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    if (apiQuestions[key]) {
      const err = new Error(
        `Duplicate decision question key "${key}". Each key must be unique.`
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    const instructions =
      typeof item?.instructions === "string" ? item.instructions.trim() : "";
    if (!instructions) {
      const err = new Error(
        `Decision question "${key}" is missing instructions.`
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const qType = item?.type;
    if (qType === "noul") {
      const trueDesc =
        typeof item.trueDescription === "string"
          ? item.trueDescription.trim()
          : "";
      const falseDesc =
        typeof item.falseDescription === "string"
          ? item.falseDescription.trim()
          : "";
      apiQuestions[key] = {
        type: "noul",
        instructions,
        ...(trueDesc || falseDesc
          ? {
              criteria: {
                true_description: trueDesc,
                false_description: falseDesc,
              },
            }
          : {}),
      };
      meta.set(key, { type: "noul", instructions });
    } else if (qType === "choice") {
      const rawOptions =
        item.options && typeof item.options === "object" && !Array.isArray(item.options)
          ? (item.options as Record<string, unknown>)
          : {};
      const criteria: Record<string, string> = {};
      for (const [optKey, optDesc] of Object.entries(rawOptions)) {
        const cleanOptKey = optKey.trim();
        if (!cleanOptKey) continue;
        criteria[cleanOptKey] = typeof optDesc === "string" ? optDesc.trim() : "";
      }
      const optCount = Object.keys(criteria).length;
      if (optCount < 2 || optCount > 255) {
        const err = new Error(
          `Choice question "${key}" requires between 2 and 255 options.`
        ) as Error & { status?: number };
        err.status = 400;
        throw err;
      }
      apiQuestions[key] = {
        type: "choice",
        instructions,
        criteria,
      };
      meta.set(key, { type: "choice", instructions });
    } else if (qType === "score") {
      const levels = Array.isArray(item.levels)
        ? item.levels
            .map((l) => (typeof l === "string" ? l.trim() : ""))
            .filter(Boolean)
        : [];
      if (levels.length < 2 || levels.length > 255) {
        const err = new Error(
          `Score question "${key}" requires between 2 and 255 non-empty rubric levels.`
        ) as Error & { status?: number };
        err.status = 400;
        throw err;
      }
      apiQuestions[key] = {
        type: "score",
        instructions,
        criteria: levels,
      };
      meta.set(key, { type: "score", instructions });
    } else {
      const err = new Error(
        `Unsupported decision question type "${String(qType)}" for "${key}". Use noul, choice, or score.`
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }
  }

  return { apiQuestions, meta };
}

function normalizeDecisionAnswers(
  rawAnswers: Record<string, Record<string, unknown>>,
  meta: Map<string, { type: "noul" | "choice" | "score"; instructions: string }>,
  threshold: number
): NormalizedDecisionAnswer[] {
  const results: NormalizedDecisionAnswer[] = [];
  for (const [key, qMeta] of meta.entries()) {
    const ans = rawAnswers[key];
    if (!ans || typeof ans !== "object") continue;
    const confidence =
      typeof ans.confidence === "number" && Number.isFinite(ans.confidence)
        ? ans.confidence
        : undefined;
    const probs =
      ans.probabilities &&
      typeof ans.probabilities === "object" &&
      !Array.isArray(ans.probabilities)
        ? (ans.probabilities as Record<string, number>)
        : undefined;
    const legend =
      ans.legend && typeof ans.legend === "object" && !Array.isArray(ans.legend)
        ? (ans.legend as Record<string, string>)
        : undefined;

    const entry: NormalizedDecisionAnswer = {
      key,
      type: qMeta.type,
      instructions: qMeta.instructions,
      confidence,
      probabilities: probs,
      legend,
    };

    if (qMeta.type === "noul" && typeof ans.noul === "number") {
      entry.noul = ans.noul;
      entry.passesThreshold = (confidence ?? Math.max(ans.noul, 1 - ans.noul)) >= threshold;
    } else if (qMeta.type === "choice" && typeof ans.choice === "string") {
      entry.choice = ans.choice;
      entry.passesThreshold = (confidence ?? 0) >= threshold;
    } else if (qMeta.type === "score" && typeof ans.score === "number") {
      entry.score = ans.score;
      const topProb = probs
        ? Math.max(...Object.values(probs).filter((v) => typeof v === "number"))
        : confidence ?? 0;
      entry.passesThreshold = topProb >= threshold || (confidence ?? 0) >= threshold;
    }

    results.push(entry);
  }
  return results;
}

function formatDecisionSummary(
  engine: string,
  threshold: number,
  results: NormalizedDecisionAnswer[],
  mode: "parallel" | "sequential" = "parallel",
  skippedKeys: string[] = []
): string {
  const lines = [
    `DECISION SUMMARY (${engine} · ${mode} · threshold ${Math.round(threshold * 100)}%)`,
    "",
  ];
  for (const r of results) {
    const status = r.passesThreshold ? "PASS" : "REVIEW";
    const confStr =
      typeof r.confidence === "number"
        ? `confidence=${(r.confidence * 100).toFixed(1)}%`
        : "confidence=n/a";
    if (r.type === "noul") {
      const pYes =
        typeof r.noul === "number" ? `${(r.noul * 100).toFixed(1)}%` : "n/a";
      lines.push(`- ${r.key} [noul] -> P(yes)=${pYes} (${confStr}) [${status}]`);
    } else if (r.type === "choice") {
      lines.push(
        `- ${r.key} [choice] -> ${r.choice ?? "none"} (${confStr}) [${status}]`
      );
    } else if (r.type === "score") {
      const scoreVal = typeof r.score === "number" ? r.score.toFixed(2) : "n/a";
      lines.push(
        `- ${r.key} [score] -> ${scoreVal} (${confStr}) [${status}]`
      );
    }
  }
  if (skippedKeys.length > 0) {
    lines.push(
      "",
      `Short-circuited after REVIEW threshold miss. Skipped: ${skippedKeys.join(", ")}.`
    );
  }
  return lines.join("\n");
}

function buildPrompts(body: Record<string, unknown>): {
  systemInstruction: string;
  userPrompt: string;
} {
  const {
    nodeType,
    title,
    role,
    goal,
    backstory,
    taskPrompt,
    expectedOutput,
    tools,
    upstreamContext,
    crewGoal,
    branchCriteria,
  } = body;

  const toolList =
    Array.isArray(tools) && tools.length > 0
      ? `Assigned capabilities/tools: ${tools.join(", ")}.`
      : "";

  if (nodeType === "agent") {
    return {
      systemInstruction: [
        `You are an autonomous AI agent named "${String(title || "Agent")}".`,
        role ? `Role: ${String(role)}` : "",
        goal ? `Primary Goal: ${String(goal)}` : "",
        backstory ? `Backstory & Expertise: ${String(backstory)}` : "",
        toolList,
        crewGoal ? `Overall Crew Objective: ${String(crewGoal)}` : "",
        "Produce clear, structured, actionable output tailored directly to your role. Do not include meta-commentary about being an AI.",
      ]
        .filter(Boolean)
        .join("\n"),
      userPrompt: [
        taskPrompt
          ? `Task Instructions:\n${String(taskPrompt)}`
          : "Analyze the upstream input and fulfill your role's goal.",
        expectedOutput
          ? `Expected Output Format:\n${String(expectedOutput)}`
          : "",
        upstreamContext
          ? `Upstream Context & Inputs:\n${String(upstreamContext)}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (nodeType === "task") {
    return {
      systemInstruction: [
        `You are executing a Crew task step titled "${String(title || "Task")}".`,
        role ? `Acting Persona: ${String(role)}` : "",
        toolList,
        "Follow the task description precisely and format the response as requested.",
      ]
        .filter(Boolean)
        .join("\n"),
      userPrompt: [
        `Task Description:\n${String(taskPrompt || "Process the provided input.")}`,
        expectedOutput ? `Expected Output:\n${String(expectedOutput)}` : "",
        upstreamContext ? `Input Data:\n${String(upstreamContext)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (nodeType === "gate") {
    return {
      systemInstruction: [
        "You are a workflow quality gate evaluator.",
        "Evaluate the upstream output against the criteria.",
        "Start your response with either `DECISION: PASS` or `DECISION: REVISE`, followed by a concise 2-3 sentence rationale and specific improvements if needed.",
      ].join("\n"),
      userPrompt: [
        `Evaluation Criteria:\n${String(branchCriteria || taskPrompt || "Verify completeness, accuracy, and clarity.")}`,
        upstreamContext ? `Content to Evaluate:\n${String(upstreamContext)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (nodeType === "output") {
    return {
      systemInstruction: [
        `You are synthesizing the final Crew deliverable: "${String(title || "Final Deliverable")}".`,
        expectedOutput
          ? `Target Deliverable Format: ${String(expectedOutput)}`
          : "Format as a clean, publication-ready Markdown brief.",
        "Combine and polish the upstream agent outputs into a cohesive final artifact without redundant preamble.",
      ].join("\n"),
      userPrompt: [
        taskPrompt ? `Synthesis Instructions:\n${String(taskPrompt)}` : "",
        upstreamContext
          ? `Collected Agent Outputs:\n${String(upstreamContext)}`
          : "No upstream inputs provided.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  throw new Error(`Unsupported executable nodeType: ${String(nodeType)}`);
}

async function executeOpenAICompatible({
  endpoint,
  apiKey,
  model,
  systemInstruction,
  userPrompt,
  temperature,
  maxTokens,
  topP,
  providerLabel,
}: {
  endpoint: string;
  apiKey?: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  providerLabel: string;
}): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const cleanKey = (apiKey ?? "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (cleanKey) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }

  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: systemInstruction },
      { role: "user", content: userPrompt },
    ],
  };

  if (typeof temperature === "number" && Number.isFinite(temperature)) {
    payload.temperature = Math.min(2, Math.max(0, temperature));
  }
  if (typeof maxTokens === "number" && Number.isFinite(maxTokens)) {
    payload.max_tokens = Math.min(16384, Math.max(64, Math.round(maxTokens)));
  }
  if (typeof topP === "number" && Number.isFinite(topP)) {
    payload.top_p = Math.min(1, Math.max(0.05, topP));
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (!response.ok) {
    const errMsg =
      data?.error?.message ||
      `${providerLabel} request failed with HTTP ${response.status}`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return (
    data?.choices?.[0]?.message?.content?.trim() ||
    `${providerLabel} completed execution without text output.`
  );
}

// --- A2A (Agent-to-Agent) Registry & Execution Helpers ---

interface A2ACrewNode {
  id: string;
  type: string;
  position?: { x: number; y: number };
  data: Record<string, unknown>;
}

interface A2ACrewEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

interface A2ACrewWorkflow {
  id: string;
  slug: string;
  name: string;
  description: string;
  process?: "sequential" | "hierarchical";
  executionMode?: "parallel" | "sequential";
  crewGoal?: string;
  category?: string;
  tags?: string[];
  defaultProviderConfig?: {
    provider: "gemini" | "groq" | "litellm";
    model: string;
    params?: Record<string, unknown>;
  };
  updatedAt: string;
  nodes: A2ACrewNode[];
  edges: A2ACrewEdge[];
}

interface A2ATaskRecord {
  id: string;
  contextId: string;
  slug: string;
  status: {
    state: "completed" | "failed" | "canceled";
    timestamp: string;
    message?: {
      role: "agent";
      parts: Array<{ kind: "text"; text: string }>;
    };
  };
  artifacts: Array<{
    artifactId: string;
    name: string;
    parts: Array<{ kind: "text"; text: string }>;
  }>;
  metadata: Record<string, unknown>;
}

const CREW_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_A2A_INPUT_CHARS = 100 * 1024;
const MAX_A2A_TASKS = 100;

function slugifyCrewNameServer(name: string): string {
  const s = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return s || "crew";
}

function isValidCrewSlugServer(slug: string): boolean {
  return CREW_SLUG_REGEX.test(slug);
}

function resolveCrewSlug(raw: { id: string; name: string; slug?: unknown }): string {
  if (typeof raw.slug === "string") {
    const cleaned = raw.slug.trim().toLowerCase().replace(/-+$/g, "");
    if (isValidCrewSlugServer(cleaned)) return cleaned;
  }
  const fromName = slugifyCrewNameServer(raw.name);
  if (isValidCrewSlugServer(fromName)) return fromName;
  return slugifyCrewNameServer(raw.id);
}

function verifyA2AAuth(req: Request, res: Response): boolean {
  const configuredKey = process.env.A2A_API_KEY?.trim();
  if (!configuredKey) return true;
  const authHeader = req.headers.authorization ?? "";
  const presented = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!presented) {
    res.status(401).json({
      error: "Unauthorized. Provide Authorization: Bearer <A2A_API_KEY>.",
    });
    return false;
  }
  const a = crypto.createHash("sha256").update(configuredKey).digest();
  const b = crypto.createHash("sha256").update(presented).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Invalid A2A Bearer key." });
    return false;
  }
  return true;
}

function sanitizeCrewPayload(
  raw: unknown,
  forcedSlug: string
): A2ACrewWorkflow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
  const name =
    typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "";
  if (!id || !name || !Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) {
    return null;
  }

  const secretKeyNames = new Set([
    "bearertoken",
    "apikey",
    "token",
    "secret",
    "password",
    "authorization",
  ]);
  const stripSecrets = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map(stripSecrets);
    if (val && typeof val === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (secretKeyNames.has(k.toLowerCase())) continue;
        out[k] = stripSecrets(v);
      }
      return out;
    }
    return val;
  };

  const nodes = obj.nodes
    .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object"))
    .slice(0, 200)
    .map((n) => ({
      id: String(n.id ?? ""),
      type: String(n.type ?? "task"),
      position:
        n.position && typeof n.position === "object"
          ? {
              x: Number((n.position as { x?: unknown }).x) || 0,
              y: Number((n.position as { y?: unknown }).y) || 0,
            }
          : { x: 0, y: 0 },
      data: (stripSecrets(n.data ?? {}) as Record<string, unknown>) || {},
    }))
    .filter((n) => n.id.length > 0);

  const edges = obj.edges
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
    .slice(0, 500)
    .map((e) => ({
      id: String(e.id ?? `${String(e.source)}-${String(e.target)}`),
      source: String(e.source ?? ""),
      target: String(e.target ?? ""),
      ...(typeof e.label === "string" ? { label: e.label } : {}),
    }))
    .filter((e) => e.source.length > 0 && e.target.length > 0);

  const defaultProviderConfig =
    obj.defaultProviderConfig && typeof obj.defaultProviderConfig === "object"
      ? (stripSecrets(obj.defaultProviderConfig) as A2ACrewWorkflow["defaultProviderConfig"])
      : undefined;

  return {
    id,
    slug: forcedSlug,
    name,
    description: typeof obj.description === "string" ? obj.description : "",
    process: obj.process === "hierarchical" ? "hierarchical" : "sequential",
    executionMode: obj.executionMode === "parallel" ? "parallel" : "sequential",
    crewGoal: typeof obj.crewGoal === "string" ? obj.crewGoal : "",
    category: typeof obj.category === "string" ? obj.category : undefined,
    tags: Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === "string").slice(0, 20)
      : undefined,
    defaultProviderConfig,
    updatedAt:
      typeof obj.updatedAt === "string"
        ? obj.updatedAt
        : new Date().toISOString(),
    nodes,
    edges,
  };
}

function getTopologicalLevelsA2A(
  nodes: A2ACrewNode[],
  edges: A2ACrewEdge[]
): { levels: A2ACrewNode[][]; hasCycle: boolean } {
  const nodeMap = new Map<string, A2ACrewNode>();
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    adj.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const sortFn = (a: A2ACrewNode, b: A2ACrewNode) =>
    (a.position?.x ?? 0) - (b.position?.x ?? 0) ||
    (a.position?.y ?? 0) - (b.position?.y ?? 0);

  let wave = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).sort(sortFn);
  const levels: A2ACrewNode[][] = [];
  let visited = 0;

  while (wave.length > 0) {
    levels.push(wave);
    visited += wave.length;
    const nextWave: A2ACrewNode[] = [];
    for (const cur of wave) {
      for (const nextId of adj.get(cur.id) ?? []) {
        const d = (inDegree.get(nextId) ?? 0) - 1;
        inDegree.set(nextId, d);
        if (d === 0) {
          const nn = nodeMap.get(nextId);
          if (nn) nextWave.push(nn);
        }
      }
    }
    wave = nextWave.sort(sortFn);
  }

  return { levels, hasCycle: visited !== nodes.length };
}

function getRequestBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "http")
    .split(",")[0]
    .trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`)
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

function buildCrewAgentCard(
  crew: A2ACrewWorkflow,
  baseUrl: string,
  apiPrefix: string
) {
  const inputNodes = crew.nodes.filter((n) => n.type === "input");
  const inputVars = inputNodes
    .map((n) =>
      typeof n.data.variableName === "string" ? n.data.variableName : "topic"
    )
    .filter(Boolean);

  const skills = crew.nodes
    .filter((n) => n.type !== "input")
    .map((n) => ({
      id: slugifyCrewNameServer(String(n.data.title ?? n.id)),
      name: String(n.data.title ?? n.id),
      description: String(
        n.data.goal ||
          n.data.role ||
          n.data.branchCriteria ||
          n.data.taskPrompt ||
          `${n.type} step in ${crew.name}`
      ).slice(0, 240),
      tags: [n.type, ...(crew.category ? [slugifyCrewNameServer(crew.category)] : [])],
    }));

  return {
    name: crew.name,
    description: crew.description || `Relay Studio Crew (${crew.slug})`,
    url: `${baseUrl}${apiPrefix}/a2a/${crew.slug}`,
    version: "1.0.0",
    protocolVersion: "0.2.5",
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills:
      skills.length > 0
        ? skills
        : [
            {
              id: crew.slug,
              name: crew.name,
              description: crew.description || "Run saved Crew workflow.",
              tags: ["crew"],
            },
          ],
    metadata: {
      slug: crew.slug,
      crewId: crew.id,
      category: crew.category ?? null,
      executionMode: crew.executionMode ?? "sequential",
      inputVariables: inputVars,
    },
  };
}

function extractA2AInput(body: Record<string, unknown>): {
  text: string;
  variables: Record<string, string>;
} {
  const params =
    body.params && typeof body.params === "object" && !Array.isArray(body.params)
      ? (body.params as Record<string, unknown>)
      : body;

  const variables: Record<string, string> = {};
  const copyVars = (src: unknown) => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      if (typeof k === "string" && k.length <= 128) {
        variables[k] = typeof v === "string" ? v : JSON.stringify(v);
      }
    }
  };

  copyVars(params.variables);
  copyVars(body.variables);

  const textParts: string[] = [];
  if (typeof params.input === "string") textParts.push(params.input);
  if (typeof params.text === "string" && !params.input) textParts.push(params.text);

  const message =
    params.message && typeof params.message === "object"
      ? (params.message as Record<string, unknown>)
      : null;
  if (message && Array.isArray(message.parts)) {
    for (const part of message.parts) {
      if (!part || typeof part !== "object") continue;
      const p = part as Record<string, unknown>;
      if (typeof p.text === "string" && p.text.trim()) {
        textParts.push(p.text);
      } else if (p.data && typeof p.data === "object") {
        copyVars(p.data);
        if (typeof (p.data as { input?: unknown }).input === "string") {
          textParts.push(String((p.data as { input?: unknown }).input));
        }
      }
    }
  }

  return {
    text: textParts.join("\n\n").slice(0, MAX_A2A_INPUT_CHARS),
    variables,
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  const rawBase = process.env.BASE_PATH || process.env.VITE_BASE_PATH || "/";
  const basePath =
    rawBase === "/" ? "" : `/${rawBase.replace(/^\/+|\/+$/g, "")}`;

  // Persistent confined store for saved A2A Crews
  const a2aDataDir = path.resolve(__dirname, ".data");
  const a2aStoreFile = path.resolve(a2aDataDir, "a2a-crews.json");
  const savedCrewsBySlug = new Map<string, A2ACrewWorkflow>();
  const a2aTasks = new Map<string, A2ATaskRecord>();

  const persistCrews = async () => {
    if (!a2aStoreFile.startsWith(a2aDataDir + path.sep)) return;
    await fs.mkdir(a2aDataDir, { recursive: true });
    const tmpFile = path.resolve(a2aDataDir, `.a2a-crews-${Date.now()}.tmp`);
    if (!tmpFile.startsWith(a2aDataDir + path.sep)) return;
    const payload = JSON.stringify(
      Array.from(savedCrewsBySlug.values()),
      null,
      2
    );
    await fs.writeFile(tmpFile, payload, "utf8");
    await fs.rename(tmpFile, a2aStoreFile);
  };

  const recordA2ATask = (task: A2ATaskRecord) => {
    a2aTasks.set(task.id, task);
    if (a2aTasks.size > MAX_A2A_TASKS) {
      const oldestKey = a2aTasks.keys().next().value;
      if (oldestKey) a2aTasks.delete(oldestKey);
    }
  };

  // Seed starter blueprints first, then overlay any persisted user Crews
  try {
    const presets = await import("./src/data/presets.ts");
    const starters = Array.isArray(presets.STARTER_WORKFLOWS)
      ? (presets.STARTER_WORKFLOWS as unknown as Array<Record<string, unknown>>)
      : [];
    for (const rawWf of starters) {
      const slug = resolveCrewSlug({
        id: String(rawWf.id ?? ""),
        name: String(rawWf.name ?? ""),
        slug: rawWf.slug,
      });
      const clean = sanitizeCrewPayload(rawWf, slug);
      if (clean) savedCrewsBySlug.set(slug, clean);
    }
  } catch {
    // Starter seed optional if presets file is unavailable in standalone builds
  }

  try {
    if (a2aStoreFile.startsWith(a2aDataDir + path.sep)) {
      const raw = await fs.readFile(a2aStoreFile, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          const slug = resolveCrewSlug({
            id: String(rec.id ?? ""),
            name: String(rec.name ?? ""),
            slug: rec.slug,
          });
          const clean = sanitizeCrewPayload(rec, slug);
          if (clean) savedCrewsBySlug.set(slug, clean);
        }
      }
    }
  } catch {
    // No saved A2A crews file yet
  }

  const findCrewBySlugOrId = (slugOrId: string): A2ACrewWorkflow | undefined => {
    const direct = savedCrewsBySlug.get(slugOrId);
    if (direct) return direct;
    for (const wf of savedCrewsBySlug.values()) {
      if (wf.id === slugOrId) return wf;
    }
    return undefined;
  };

  const apiRouter = express.Router();

  apiRouter.get("/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      providers: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        groq: Boolean(process.env.GROQ_API_KEY),
        litellm: Boolean(process.env.LITELLM_API_KEY),
        jev: Boolean(process.env.JEV_API_URL),
        laya: Boolean(process.env.LAYA_BASE_URL),
      },
      a2a: {
        enabled: true,
        authRequired: Boolean(process.env.A2A_API_KEY?.trim()),
        crewCount: savedCrewsBySlug.size,
      },
      envKeys: {
        GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
        API_KEY: Boolean(process.env.API_KEY),
        GROQ_API_KEY: Boolean(process.env.GROQ_API_KEY),
        LITELLM_API_KEY: Boolean(process.env.LITELLM_API_KEY),
        LITELLM_BASE_URL: Boolean(process.env.LITELLM_BASE_URL),
        JEV_API_URL: Boolean(process.env.JEV_API_URL),
        JEV_API_KEY: Boolean(process.env.JEV_API_KEY),
        LAYA_BASE_URL: Boolean(process.env.LAYA_BASE_URL),
        LAYA_API_KEY: Boolean(process.env.LAYA_API_KEY),
      },
      litellmDefaultUrl: process.env.LITELLM_BASE_URL || "http://localhost:4000",
      jevDefaultUrl: process.env.JEV_API_URL || "",
      layaDefaultUrl: process.env.LAYA_BASE_URL || "http://localhost:8000",
      githubUrl: process.env.GITHUB_URL || process.env.VITE_GITHUB_URL || "",
    });
  });

  const handleModelsRequest = async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        provider?: string;
        bearerToken?: string;
        litellmBaseUrl?: string;
      };

      const provider =
        body.provider ||
        (typeof req.query.provider === "string" ? req.query.provider : undefined);

      const authHeader = req.headers.authorization;
      const headerToken =
        typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader)
          ? authHeader.replace(/^Bearer\s+/i, "").trim()
          : "";

      const clientToken = (
        (typeof body.bearerToken === "string" ? body.bearerToken : "") ||
        headerToken
      )
        .trim()
        .replace(/^Bearer\s+/i, "")
        .trim();

      const rawLitellmUrlParam =
        (typeof body.litellmBaseUrl === "string" &&
          body.litellmBaseUrl.trim()) ||
        (typeof req.query.litellmBaseUrl === "string" &&
          req.query.litellmBaseUrl.trim()) ||
        "";

      if (provider === "groq") {
        const apiKey = clientToken || process.env.GROQ_API_KEY;
        if (!apiKey) {
          return res.status(400).json({
            error:
              "Provide a Groq Bearer API key or set GROQ_API_KEY on the server to refresh models.",
          });
        }

        const response = await fetch("https://api.groq.com/openai/v1/models", {
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
        });

        const data = (await response.json().catch(() => ({}))) as {
          data?: Array<{ id?: string; owned_by?: string }>;
          error?: { message?: string };
        };

        if (!response.ok) {
          return res.status(response.status).json({
            error:
              data?.error?.message ||
              `Groq models request failed with HTTP ${response.status}`,
          });
        }

        const models = (data.data ?? [])
          .filter((m) => typeof m.id === "string" && m.id.trim().length > 0)
          .map((m) => ({
            id: m.id as string,
            label: m.id as string,
            summary: m.owned_by ? `Owned by ${m.owned_by}` : "Groq model",
          }))
          .sort((a, b) => a.id.localeCompare(b.id));

        return res.json({ models });
      }

      if (provider === "litellm") {
        const rawBaseUrl =
          rawLitellmUrlParam ||
          process.env.LITELLM_BASE_URL ||
          "http://localhost:4000";

        let parsedUrl: URL;
        try {
          parsedUrl = new URL(rawBaseUrl);
          if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
            throw new Error("Invalid protocol");
          }
        } catch {
          return res.status(400).json({
            error:
              "Invalid LiteLLM Base URL. Provide a valid http:// or https:// gateway URL.",
          });
        }

        const normalizedBase = parsedUrl.toString().replace(/\/+$/, "");
        const endpoint = normalizedBase.endsWith("/v1")
          ? `${normalizedBase}/models`
          : `${normalizedBase}/v1/models`;

        const apiKey = clientToken || process.env.LITELLM_API_KEY || "";
        const headers: Record<string, string> = {};
        if (apiKey) {
          headers.Authorization = `Bearer ${apiKey}`;
        }

        const response = await fetch(endpoint, { headers });
        const data = (await response.json().catch(() => ({}))) as {
          data?: Array<{ id?: string; owned_by?: string }>;
          error?: { message?: string };
        };

        if (!response.ok) {
          return res.status(response.status).json({
            error:
              data?.error?.message ||
              `LiteLLM models request failed with HTTP ${response.status}`,
          });
        }

        const models = (data.data ?? [])
          .filter((m) => typeof m.id === "string" && m.id.trim().length > 0)
          .map((m) => ({
            id: m.id as string,
            label: m.id as string,
            summary: m.owned_by
              ? `Routed via ${m.owned_by}`
              : "LiteLLM gateway model",
          }))
          .sort((a, b) => a.id.localeCompare(b.id));

        return res.json({ models });
      }

      return res.status(400).json({
        error: "Model refresh is supported for Groq and LiteLLM providers.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to refresh models.";
      res.status(502).json({ error: message });
    }
  };

  apiRouter.post("/v1/models", handleModelsRequest);
  apiRouter.get("/v1/models", handleModelsRequest);

  type NodeResponseSink = {
    status: (code: number) => { json: (data: unknown) => unknown };
    json: (data: unknown) => unknown;
  };

  const executeNodeCore = async (
    body: Record<string, unknown>,
    res: NodeResponseSink
  ) => {
    try {
      const bearerToken =
        typeof body.bearerToken === "string"
          ? body.bearerToken.trim().replace(/^Bearer\s+/i, "").trim()
          : "";

      // Sandboxed JavaScript Code Transform node
      if (body.nodeType === "code") {
        const codeSource =
          typeof body.codeSource === "string" ? body.codeSource : "";
        if (!codeSource.trim()) {
          return res.status(400).json({
            error: "Code node is empty. Add JavaScript returning a transformed value.",
          });
        }

        const inputText =
          typeof body.upstreamContext === "string" ? body.upstreamContext : "";
        const rawVars =
          body.variables &&
          typeof body.variables === "object" &&
          !Array.isArray(body.variables)
            ? (body.variables as Record<string, unknown>)
            : {};
        const safeVars: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawVars)) {
          if (typeof k === "string" && k.length <= 128) {
            safeVars[k] = typeof v === "string" ? v : String(v ?? "");
          }
        }

        try {
          const output = runSandboxedJavaScript(codeSource, inputText, safeVars);
          return res.json({
            output,
            model: "javascript",
          });
        } catch (err: unknown) {
          const message =
            err instanceof Error ? err.message : "Code execution failed.";
          return res.status(400).json({ error: `Code error: ${message}` });
        }
      }

      // Outbound HTTP Webhook node (with host/IP validation and manual redirects)
      if (body.nodeType === "webhook") {
        const rawUrl =
          typeof body.webhookUrl === "string" ? body.webhookUrl.trim() : "";
        if (!rawUrl) {
          return res.status(400).json({
            error: "Webhook URL is required. Enter an https:// or http:// endpoint in the Inspector.",
          });
        }

        const rawMethod =
          typeof body.webhookMethod === "string"
            ? body.webhookMethod.trim().toUpperCase()
            : "POST";
        const method = ALLOWED_WEBHOOK_METHODS.has(rawMethod)
          ? rawMethod
          : "POST";

        const rawTimeout = Number(body.webhookTimeoutMs);
        const timeoutMs = Number.isFinite(rawTimeout)
          ? Math.min(30000, Math.max(1000, Math.round(rawTimeout)))
          : 15000;

        let targetUrl: URL;
        try {
          targetUrl = await validatePublicWebhookUrl(rawUrl);
        } catch (err: unknown) {
          return res.status(400).json({
            error: err instanceof Error ? err.message : "Invalid webhook URL.",
          });
        }

        const headers: Record<string, string> = {};
        const rawHeaders = Array.isArray(body.webhookHeaders)
          ? body.webhookHeaders
          : [];
        for (const h of rawHeaders) {
          if (!h || typeof h !== "object") continue;
          const hk =
            typeof (h as { key?: unknown }).key === "string"
              ? (h as { key: string }).key.trim()
              : "";
          const hv =
            typeof (h as { value?: unknown }).value === "string"
              ? (h as { value: string }).value
              : "";
          if (!hk || BLOCKED_WEBHOOK_HEADERS.has(hk.toLowerCase())) continue;
          headers[hk] = hv;
        }
        if (bearerToken) {
          headers.Authorization = `Bearer ${bearerToken}`;
        }

        const hasBody = method !== "GET" && method !== "DELETE";
        const bodyText =
          hasBody && typeof body.webhookBodyTemplate === "string"
            ? body.webhookBodyTemplate
            : undefined;
        if (
          hasBody &&
          bodyText !== undefined &&
          bodyText.trim().length > 0 &&
          !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")
        ) {
          headers["Content-Type"] = "application/json";
        }

        try {
          const resp = await fetch(targetUrl.toString(), {
            method,
            headers,
            body: hasBody && bodyText && bodyText.length > 0 ? bodyText : undefined,
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          });

          if (resp.status >= 300 && resp.status < 400) {
            return res.status(400).json({
              error: `Webhook returned redirect HTTP ${resp.status}. Redirects are blocked for safety; use the final destination URL directly.`,
            });
          }

          const rawText = await resp.text();
          const clippedText =
            rawText.length > MAX_NODE_OUTPUT_CHARS
              ? `${rawText.slice(0, MAX_NODE_OUTPUT_CHARS)}\n\n[Response truncated at 256 KB]`
              : rawText;

          let formattedBody = clippedText;
          try {
            if (clippedText.trim().startsWith("{") || clippedText.trim().startsWith("[")) {
              formattedBody = JSON.stringify(JSON.parse(clippedText), null, 2);
            }
          } catch {
            formattedBody = clippedText;
          }

          if (!resp.ok) {
            return res.status(resp.status).json({
              error:
                formattedBody.slice(0, 400) ||
                `Webhook returned HTTP ${resp.status} ${resp.statusText}.`,
              webhookStatus: resp.status,
              webhookUrl: targetUrl.toString(),
            });
          }

          const output = [
            `HTTP ${resp.status} ${resp.statusText} · ${method} ${targetUrl.hostname}${targetUrl.pathname}`,
            "",
            formattedBody || "(empty response body)",
          ].join("\n");

          return res.json({
            output,
            model: `${method} ${resp.status}`,
            webhookStatus: resp.status,
            webhookUrl: targetUrl.toString(),
          });
        } catch (err: unknown) {
          const message =
            err instanceof Error ? err.message : "Webhook request failed.";
          return res.status(502).json({ error: message });
        }
      }

      // Dedicated System 1 Decision Model path (Gemini Decision 2/1, Jev, Laya)
      if (body.nodeType === "decision") {
        const rawEngine =
          typeof body.decisionEngine === "string"
            ? body.decisionEngine.trim()
            : "gemini-decision-2";
        const engine =
          rawEngine === "gemini-decision-1" ||
          rawEngine === "jev" ||
          rawEngine === "laya"
            ? rawEngine
            : "gemini-decision-2";

        const rawThreshold = Number(body.decisionThreshold);
        const threshold = Number.isFinite(rawThreshold)
          ? Math.min(0.99, Math.max(0.5, rawThreshold))
          : 0.7;

        const inputText = [
          typeof body.upstreamContext === "string"
            ? body.upstreamContext.trim()
            : "",
          typeof body.taskPrompt === "string" ? body.taskPrompt.trim() : "",
        ]
          .filter(Boolean)
          .join("\n\n");

        if (!inputText) {
          return res.status(400).json({
            error:
              "Decision node input is empty. Connect an upstream node or add context instructions.",
          });
        }

        const decisionExecutionMode: "parallel" | "sequential" =
          body.decisionExecutionMode === "sequential" ? "sequential" : "parallel";
        const decisionStopOnFail = Boolean(body.decisionStopOnFail);

        const formatPriorLine = (r: NormalizedDecisionAnswer) => {
          const st = r.passesThreshold ? "PASS" : "REVIEW";
          if (r.type === "noul") {
            return `- ${r.key}: P(yes)=${typeof r.noul === "number" ? `${(r.noul * 100).toFixed(1)}%` : "n/a"} [${st}]`;
          }
          if (r.type === "choice") {
            return `- ${r.key}: ${r.choice ?? "none"} [${st}]`;
          }
          return `- ${r.key}: ${typeof r.score === "number" ? r.score.toFixed(2) : "n/a"} [${st}]`;
        };

        const { apiQuestions, meta } = buildDecisionPayloadQuestions(
          body.decisionQuestions
        );

        if (ALLOWED_DECISION_MODELS.has(engine)) {
          const decisionsAi = getDecisionsClient();

          if (decisionExecutionMode === "sequential") {
            const sequentialResults: NormalizedDecisionAnswer[] = [];
            const skippedKeys: string[] = [];
            const metaEntries = Array.from(meta.entries());

            for (let i = 0; i < metaEntries.length; i++) {
              const [qKey, qMeta] = metaEntries[i];
              const singleQuestion = { [qKey]: apiQuestions[qKey] };
              const stepInput =
                sequentialResults.length > 0
                  ? `${inputText}\n\nPrior decisions:\n${sequentialResults.map(formatPriorLine).join("\n")}`
                  : inputText;

              const result = await decisionsAi.decisions.create({
                model: engine,
                input: stepInput,
                questions: singleQuestion as never,
              });

              const rawAnswers = result.answers as
                | Record<string, Record<string, unknown>>
                | undefined;
              if (!rawAnswers || Object.keys(rawAnswers).length === 0) {
                const feedback = (result as { prompt_feedback?: unknown })
                  .prompt_feedback;
                return res.status(400).json({
                  error: feedback
                    ? `Gemini Decisions API returned no answer for "${qKey}": ${JSON.stringify(feedback)}`
                    : `Gemini Decisions API returned no answer for "${qKey}".`,
                });
              }

              const normalized = normalizeDecisionAnswers(
                rawAnswers,
                new Map([[qKey, qMeta]]),
                threshold
              );
              sequentialResults.push(...normalized);

              if (
                decisionStopOnFail &&
                normalized[0] &&
                !normalized[0].passesThreshold
              ) {
                for (let j = i + 1; j < metaEntries.length; j++) {
                  skippedKeys.push(metaEntries[j][0]);
                }
                break;
              }
            }

            const outputText = formatDecisionSummary(
              engine,
              threshold,
              sequentialResults,
              "sequential",
              skippedKeys
            );

            return res.json({
              output: outputText,
              provider: "gemini",
              model: engine,
              decisionEngine: engine,
              decisionThreshold: threshold,
              decisionExecutionMode: "sequential",
              decisionShortCircuited: skippedKeys.length > 0,
              decisionSkippedKeys: skippedKeys,
              decisionResults: sequentialResults,
            });
          }

          const result = await decisionsAi.decisions.create({
            model: engine,
            input: inputText,
            questions: apiQuestions as never,
          });

          const rawAnswers = result.answers as
            | Record<string, Record<string, unknown>>
            | undefined;
          if (!rawAnswers || Object.keys(rawAnswers).length === 0) {
            const feedback = (result as { prompt_feedback?: unknown })
              .prompt_feedback;
            return res.status(400).json({
              error: feedback
                ? `Gemini Decisions API returned no answers: ${JSON.stringify(feedback)}`
                : "Gemini Decisions API returned no answers for this input.",
            });
          }

          const decisionResults = normalizeDecisionAnswers(
            rawAnswers,
            meta,
            threshold
          );
          const outputText = formatDecisionSummary(
            engine,
            threshold,
            decisionResults,
            "parallel"
          );

          return res.json({
            output: outputText,
            provider: "gemini",
            model: engine,
            decisionEngine: engine,
            decisionThreshold: threshold,
            decisionExecutionMode: "parallel",
            decisionShortCircuited: false,
            decisionSkippedKeys: [],
            decisionResults,
          });
        }

        // External System 1 engines: Jev (TypeSafe AI) or Laya (self-hosted open-weight)
        const isJev = engine === "jev";
        const engineLabel = isJev ? "Jev (TypeSafe AI)" : "Laya";
        const rawEndpoint =
          (typeof body.decisionEndpoint === "string" &&
            body.decisionEndpoint.trim()) ||
          (isJev ? process.env.JEV_API_URL : process.env.LAYA_BASE_URL) ||
          "";

        if (!rawEndpoint) {
          return res.status(400).json({
            error: `${engineLabel} endpoint URL is not configured. Enter it in the node Inspector or set ${isJev ? "JEV_API_URL" : "LAYA_BASE_URL"} on the server.`,
          });
        }

        let parsedEndpoint: URL;
        try {
          parsedEndpoint = new URL(rawEndpoint);
          if (
            parsedEndpoint.protocol !== "http:" &&
            parsedEndpoint.protocol !== "https:"
          ) {
            throw new Error("Invalid protocol");
          }
        } catch {
          return res.status(400).json({
            error: `Invalid ${engineLabel} endpoint URL. Provide a valid http:// or https:// URL.`,
          });
        }

        const apiKey =
          bearerToken ||
          (isJev ? process.env.JEV_API_KEY : process.env.LAYA_API_KEY) ||
          "";

        if (isJev && !apiKey) {
          return res.status(400).json({
            error:
              "Jev requires a Bearer API key. Enter it in the node Inspector or set JEV_API_KEY on the server.",
          });
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (apiKey) {
          headers.Authorization = `Bearer ${apiKey}`;
        }

        const targetUrl = parsedEndpoint.toString();

        if (decisionExecutionMode === "sequential") {
          const sequentialResults: NormalizedDecisionAnswer[] = [];
          const skippedKeys: string[] = [];
          const metaEntries = Array.from(meta.entries());

          for (let i = 0; i < metaEntries.length; i++) {
            const [qKey, qMeta] = metaEntries[i];
            const stepInput =
              sequentialResults.length > 0
                ? `${inputText}\n\nPrior decisions:\n${sequentialResults.map(formatPriorLine).join("\n")}`
                : inputText;

            const extResp = await fetch(targetUrl, {
              method: "POST",
              headers,
              body: JSON.stringify({
                model: engine,
                input: stepInput,
                questions: { [qKey]: apiQuestions[qKey] },
                threshold,
              }),
            });

            const extText = await extResp.text();
            let extData: Record<string, unknown> = {};
            try {
              extData = extText
                ? (JSON.parse(extText) as Record<string, unknown>)
                : {};
            } catch {
              extData = {};
            }

            if (!extResp.ok) {
              const errDetail =
                (typeof extData.error === "string" && extData.error) ||
                (typeof (extData.error as { message?: unknown })?.message ===
                "string"
                  ? (extData.error as { message: string }).message
                  : "") ||
                (typeof extData.message === "string" && extData.message) ||
                extText.slice(0, 240) ||
                `${engineLabel} request failed with HTTP ${extResp.status}`;
              return res.status(extResp.status).json({ error: errDetail });
            }

            const rawExtAnswers =
              extData.answers &&
              typeof extData.answers === "object" &&
              !Array.isArray(extData.answers)
                ? (extData.answers as Record<string, Record<string, unknown>>)
                : undefined;

            const normalized = rawExtAnswers
              ? normalizeDecisionAnswers(
                  rawExtAnswers,
                  new Map([[qKey, qMeta]]),
                  threshold
                )
              : [];
            sequentialResults.push(...normalized);

            if (
              decisionStopOnFail &&
              normalized[0] &&
              !normalized[0].passesThreshold
            ) {
              for (let j = i + 1; j < metaEntries.length; j++) {
                skippedKeys.push(metaEntries[j][0]);
              }
              break;
            }
          }

          const outputText =
            sequentialResults.length > 0
              ? formatDecisionSummary(
                  engine,
                  threshold,
                  sequentialResults,
                  "sequential",
                  skippedKeys
                )
              : `${engineLabel} returned no decision answers.`;

          return res.json({
            output: outputText,
            model: engine,
            decisionEngine: engine,
            decisionThreshold: threshold,
            decisionExecutionMode: "sequential",
            decisionShortCircuited: skippedKeys.length > 0,
            decisionSkippedKeys: skippedKeys,
            decisionResults: sequentialResults,
          });
        }

        const extResp = await fetch(targetUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: engine,
            input: inputText,
            questions: apiQuestions,
            threshold,
          }),
        });

        const extText = await extResp.text();
        let extData: Record<string, unknown> = {};
        try {
          extData = extText ? (JSON.parse(extText) as Record<string, unknown>) : {};
        } catch {
          extData = {};
        }

        if (!extResp.ok) {
          const errDetail =
            (typeof extData.error === "string" && extData.error) ||
            (typeof (extData.error as { message?: unknown })?.message === "string"
              ? (extData.error as { message: string }).message
              : "") ||
            (typeof extData.message === "string" && extData.message) ||
            extText.slice(0, 240) ||
            `${engineLabel} request failed with HTTP ${extResp.status}`;
          return res.status(extResp.status).json({ error: errDetail });
        }

        const rawExtAnswers =
          extData.answers &&
          typeof extData.answers === "object" &&
          !Array.isArray(extData.answers)
            ? (extData.answers as Record<string, Record<string, unknown>>)
            : undefined;

        const decisionResults = rawExtAnswers
          ? normalizeDecisionAnswers(rawExtAnswers, meta, threshold)
          : [];

        const outputText =
          decisionResults.length > 0
            ? formatDecisionSummary(engine, threshold, decisionResults, "parallel")
            : extText || `${engineLabel} returned HTTP ${extResp.status} with an empty response.`;

        return res.json({
          output: outputText,
          model: engine,
          decisionEngine: engine,
          decisionThreshold: threshold,
          decisionExecutionMode: "parallel",
          decisionShortCircuited: false,
          decisionSkippedKeys: [],
          decisionResults,
        });
      }

      const provider =
        body.provider === "groq" || body.provider === "litellm"
          ? body.provider
          : "gemini";
      const params = (body.params ?? {}) as {
        thinkingLevel?: string;
        temperature?: number;
        maxTokens?: number;
        topP?: number;
        litellmBaseUrl?: string;
      };
      const tools = Array.isArray(body.tools) ? body.tools : [];

      const { systemInstruction, userPrompt } = buildPrompts(body);

      if (provider === "gemini") {
        const selectedModel =
          typeof body.model === "string" && ALLOWED_GEMINI_MODELS.has(body.model)
            ? body.model
            : "gemini-4-hydrogen";

        const ai = getGeminiClient();
        const useSearchTool = tools.includes("google_search");

        const thinkingLevel =
          selectedModel === "gemini-4-hydrogen" &&
          typeof params.thinkingLevel === "string" &&
          ALLOWED_THINKING_LEVELS.has(params.thinkingLevel)
            ? (params.thinkingLevel as "low" | "medium" | "high")
            : undefined;

        const interaction = await ai.interactions.create({
          model: selectedModel,
          input: userPrompt,
          system_instruction: systemInstruction,
          ...(thinkingLevel
            ? { generation_config: { thinking_level: thinkingLevel } }
            : {}),
          ...(useSearchTool ? { tools: [{ type: "google_search" }] } : {}),
          store: false,
        });

        const outputText =
          interaction.output_text?.trim() ||
          "Agent completed execution without text output.";

        return res.json({
          output: outputText,
          provider: "gemini",
          model: selectedModel,
          interactionId: interaction.id,
        });
      }

      if (provider === "groq") {
        const groqKey = bearerToken || process.env.GROQ_API_KEY;
        if (!groqKey) {
          return res.status(400).json({
            error:
              "Provide a Groq Bearer API key in Provider Config or set GROQ_API_KEY on the server.",
          });
        }

        const selectedModel =
          typeof body.model === "string" && body.model.trim()
            ? body.model.trim()
            : "llama-3.3-70b-versatile";

        const outputText = await executeOpenAICompatible({
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: groqKey,
          model: selectedModel,
          systemInstruction,
          userPrompt,
          temperature: params.temperature,
          maxTokens: params.maxTokens,
          topP: params.topP,
          providerLabel: "Groq",
        });

        return res.json({
          output: outputText,
          provider: "groq",
          model: selectedModel,
        });
      }

      // provider === "litellm"
      const rawBaseUrl =
        (typeof params.litellmBaseUrl === "string" &&
          params.litellmBaseUrl.trim()) ||
        process.env.LITELLM_BASE_URL ||
        "http://localhost:4000";

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawBaseUrl);
        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
          throw new Error("Invalid protocol");
        }
      } catch {
        return res.status(400).json({
          error:
            "Invalid LiteLLM Base URL. Provide a valid http:// or https:// gateway URL.",
        });
      }

      const normalizedBase = parsedUrl.toString().replace(/\/+$/, "");
      const endpoint = normalizedBase.endsWith("/v1")
        ? `${normalizedBase}/chat/completions`
        : `${normalizedBase}/v1/chat/completions`;

      const selectedModel =
        typeof body.model === "string" && body.model.trim()
          ? body.model.trim()
          : "openai/gpt-4o";

      const outputText = await executeOpenAICompatible({
        endpoint,
        apiKey: bearerToken || process.env.LITELLM_API_KEY || undefined,
        model: selectedModel,
        systemInstruction,
        userPrompt,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        topP: params.topP,
        providerLabel: "LiteLLM",
      });

      return res.json({
        output: outputText,
        provider: "litellm",
        model: selectedModel,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to execute agent node.";
      const status =
        typeof (err as { status?: number })?.status === "number"
          ? (err as { status: number }).status
          : 500;

      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: message,
      });
    }
  };

  apiRouter.post("/execute-node", async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    await executeNodeCore(body, res);
  });

  const invokeExecuteNodeInMemory = async (
    body: Record<string, unknown>
  ): Promise<{ status: number; data: Record<string, unknown> }> => {
    let statusCode = 200;
    let captured: Record<string, unknown> = {};
    const sink: NodeResponseSink = {
      status(code: number) {
        statusCode = code;
        return {
          json(data: unknown) {
            captured =
              data && typeof data === "object"
                ? (data as Record<string, unknown>)
                : { value: data };
            return data;
          },
        };
      },
      json(data: unknown) {
        captured =
          data && typeof data === "object"
            ? (data as Record<string, unknown>)
            : { value: data };
        return data;
      },
    };
    await executeNodeCore(body, sink);
    return { status: statusCode, data: captured };
  };

  const executeCrewForA2A = async (
    crew: A2ACrewWorkflow,
    inputText: string,
    overrideVars: Record<string, string>,
    callStack: Set<string>
  ): Promise<{
    ok: boolean;
    output: string;
    error?: string;
    steps: Array<{
      nodeId: string;
      title: string;
      type: string;
      status: "completed" | "error";
      durationMs: number;
      model?: string;
    }>;
    variables: Record<string, string>;
  }> => {
    const { levels, hasCycle } = getTopologicalLevelsA2A(crew.nodes, crew.edges);
    if (hasCycle) {
      return {
        ok: false,
        output: "",
        error: `Crew "${crew.name}" contains a cycle and cannot run.`,
        steps: [],
        variables: {},
      };
    }

    const order = levels.flat();
    const outputsByNode = new Map<string, string>();
    const vars: Record<string, string> = {};

    const inputNodes = order.filter((n) => n.type === "input");
    inputNodes.forEach((n, idx) => {
      const key =
        typeof n.data.variableName === "string" && n.data.variableName.trim()
          ? n.data.variableName.trim()
          : "topic";
      const override =
        overrideVars[key] ?? (idx === 0 && inputText ? inputText : undefined);
      vars[key] =
        override !== undefined
          ? override
          : typeof n.data.inputValue === "string"
            ? n.data.inputValue
            : "";
    });
    for (const [k, v] of Object.entries(overrideVars)) {
      vars[k] = v;
    }

    const interpolate = (tpl: unknown) => {
      let out = typeof tpl === "string" ? tpl : "";
      for (const [k, v] of Object.entries(vars)) {
        out = out.replaceAll(`{{${k}}}`, v);
      }
      return out;
    };

    const steps: Array<{
      nodeId: string;
      title: string;
      type: string;
      status: "completed" | "error";
      durationMs: number;
      model?: string;
    }> = [];

    const runStep = async (
      node: A2ACrewNode
    ): Promise<{ ok: boolean; error?: string }> => {
      const t0 = Date.now();
      const title = String(node.data.title ?? node.id);

      if (node.type === "input") {
        const key =
          typeof node.data.variableName === "string" && node.data.variableName.trim()
            ? node.data.variableName.trim()
            : "topic";
        const val = vars[key] ?? String(node.data.inputValue ?? "");
        outputsByNode.set(node.id, val);
        steps.push({
          nodeId: node.id,
          title,
          type: node.type,
          status: "completed",
          durationMs: Date.now() - t0,
        });
        return { ok: true };
      }

      const incoming = crew.edges.filter((e) => e.target === node.id);
      const upstreamParts: string[] = [];
      for (const edge of incoming) {
        const srcOut = outputsByNode.get(edge.source);
        if (srcOut) {
          const srcNode = crew.nodes.find((n) => n.id === edge.source);
          const label = srcNode ? String(srcNode.data.title ?? srcNode.id) : "Upstream";
          upstreamParts.push(`### Output from ${label}:\n${srcOut}`);
        }
      }
      if (upstreamParts.length === 0) {
        for (const [k, v] of Object.entries(vars)) {
          if (v) upstreamParts.push(`### Input (${k}):\n${v}`);
        }
      }
      const upstreamJoined = upstreamParts.join("\n\n");
      const interp = (tpl: unknown) =>
        interpolate(tpl).replaceAll("{{upstream}}", upstreamJoined);

      if (node.type === "subworkflow") {
        const targetId = String(node.data.subWorkflowId ?? "");
        const targetCrew = findCrewBySlugOrId(targetId);
        if (!targetCrew) {
          const err = `Sub-workflow "${targetId}" not found in A2A registry.`;
          steps.push({
            nodeId: node.id,
            title,
            type: node.type,
            status: "error",
            durationMs: Date.now() - t0,
          });
          return { ok: false, error: err };
        }
        if (callStack.has(targetCrew.id) || callStack.size >= 4) {
          const err = `Sub-workflow recursion guard triggered for "${targetCrew.name}".`;
          steps.push({
            nodeId: node.id,
            title,
            type: node.type,
            status: "error",
            durationMs: Date.now() - t0,
          });
          return { ok: false, error: err };
        }
        const subVars: Record<string, string> = {};
        const bindings = Array.isArray(node.data.variableBindings)
          ? (node.data.variableBindings as Array<{ targetVar?: string; valueTemplate?: string }>)
          : [];
        if (bindings.length > 0) {
          for (const b of bindings) {
            if (b.targetVar?.trim()) {
              subVars[b.targetVar.trim()] = interp(b.valueTemplate);
            }
          }
        }
        const nextStack = new Set(callStack);
        nextStack.add(targetCrew.id);
        const subRes = await executeCrewForA2A(
          targetCrew,
          upstreamJoined,
          subVars,
          nextStack
        );
        if (!subRes.ok) {
          steps.push({
            nodeId: node.id,
            title,
            type: node.type,
            status: "error",
            durationMs: Date.now() - t0,
            model: targetCrew.slug,
          });
          return { ok: false, error: `${targetCrew.name}: ${subRes.error}` };
        }
        outputsByNode.set(node.id, subRes.output);
        if (
          typeof node.data.outputVariableName === "string" &&
          node.data.outputVariableName.trim()
        ) {
          vars[node.data.outputVariableName.trim()] = subRes.output;
        }
        steps.push({
          nodeId: node.id,
          title,
          type: node.type,
          status: "completed",
          durationMs: Date.now() - t0,
          model: targetCrew.slug,
        });
        return { ok: true };
      }

      if (node.type === "webhook") {
        const res = await invokeExecuteNodeInMemory({
          nodeType: "webhook",
          webhookUrl: interp(node.data.webhookUrl).trim(),
          webhookMethod: node.data.webhookMethod ?? "POST",
          webhookHeaders: Array.isArray(node.data.webhookHeaders)
            ? (node.data.webhookHeaders as Array<{ key?: string; value?: string }>).map(
                (h) => ({ key: String(h.key ?? ""), value: interp(h.value) })
              )
            : [],
          webhookBodyTemplate: interp(node.data.webhookBodyTemplate),
          webhookTimeoutMs: node.data.webhookTimeoutMs ?? 15000,
        });
        if (res.status >= 400 || res.data.error) {
          steps.push({
            nodeId: node.id,
            title,
            type: node.type,
            status: "error",
            durationMs: Date.now() - t0,
          });
          return {
            ok: false,
            error: String(res.data.error ?? `Webhook HTTP ${res.status}`),
          };
        }
        const out = String(res.data.output ?? "");
        outputsByNode.set(node.id, out);
        if (
          typeof node.data.outputVariableName === "string" &&
          node.data.outputVariableName.trim()
        ) {
          vars[node.data.outputVariableName.trim()] = out;
        }
        steps.push({
          nodeId: node.id,
          title,
          type: node.type,
          status: "completed",
          durationMs: Date.now() - t0,
          model: typeof res.data.model === "string" ? res.data.model : undefined,
        });
        return { ok: true };
      }

      if (node.type === "code") {
        const res = await invokeExecuteNodeInMemory({
          nodeType: "code",
          codeSource: String(node.data.codeSource ?? ""),
          upstreamContext: upstreamJoined,
          variables: vars,
        });
        if (res.status >= 400 || res.data.error) {
          steps.push({
            nodeId: node.id,
            title,
            type: node.type,
            status: "error",
            durationMs: Date.now() - t0,
          });
          return { ok: false, error: String(res.data.error ?? "Code failed") };
        }
        const out = String(res.data.output ?? "");
        outputsByNode.set(node.id, out);
        if (
          typeof node.data.outputVariableName === "string" &&
          node.data.outputVariableName.trim()
        ) {
          vars[node.data.outputVariableName.trim()] = out;
        }
        steps.push({
          nodeId: node.id,
          title,
          type: node.type,
          status: "completed",
          durationMs: Date.now() - t0,
          model: "javascript",
        });
        return { ok: true };
      }

      const crewCfg = crew.defaultProviderConfig ?? {
        provider: "gemini",
        model: "gemini-4-hydrogen",
        params: {},
      };
      const inherit = node.data.useCrewDefault !== false;
      const provider = inherit
        ? crewCfg.provider
        : ((node.data.provider as string) || crewCfg.provider);
      const model = inherit
        ? crewCfg.model
        : ((node.data.model as string) || crewCfg.model);
      const params = inherit
        ? crewCfg.params ?? {}
        : {
            ...(crewCfg.params ?? {}),
            ...((node.data.params as Record<string, unknown>) ?? {}),
          };

      const isDecision = node.type === "decision";
      const res = await invokeExecuteNodeInMemory({
        nodeType: node.type,
        title,
        role: node.data.role,
        goal: node.data.goal,
        backstory: node.data.backstory,
        taskPrompt: interp(node.data.taskPrompt),
        expectedOutput: interp(node.data.expectedOutput),
        branchCriteria: interp(node.data.branchCriteria),
        tools: Array.isArray(node.data.tools) ? node.data.tools : [],
        crewGoal: crew.crewGoal ?? "",
        upstreamContext: upstreamJoined,
        provider: isDecision ? undefined : provider,
        model: isDecision
          ? String(node.data.decisionEngine ?? "gemini-decision-2")
          : model,
        params,
        ...(isDecision
          ? {
              decisionEngine: node.data.decisionEngine ?? "gemini-decision-2",
              decisionEndpoint: node.data.decisionEndpoint,
              decisionThreshold: node.data.decisionThreshold ?? 0.7,
              decisionExecutionMode:
                node.data.decisionExecutionMode === "sequential"
                  ? "sequential"
                  : "parallel",
              decisionStopOnFail: Boolean(node.data.decisionStopOnFail),
              decisionQuestions: node.data.decisionQuestions ?? [],
            }
          : {}),
      });

      if (res.status >= 400 || res.data.error) {
        steps.push({
          nodeId: node.id,
          title,
          type: node.type,
          status: "error",
          durationMs: Date.now() - t0,
        });
        return {
          ok: false,
          error: String(res.data.error ?? `Node failed with HTTP ${res.status}`),
        };
      }

      outputsByNode.set(node.id, String(res.data.output ?? ""));
      steps.push({
        nodeId: node.id,
        title,
        type: node.type,
        status: "completed",
        durationMs: Date.now() - t0,
        model: typeof res.data.model === "string" ? res.data.model : undefined,
      });
      return { ok: true };
    };

    const inputMode = inputNodes[0]?.data.inputExecutionMode;
    const isParallel =
      (crew.executionMode ?? inputMode ?? "sequential") === "parallel";

    if (isParallel) {
      for (const wave of levels) {
        const results = await Promise.all(wave.map(runStep));
        const failed = results.find((r) => !r.ok);
        if (failed) {
          return {
            ok: false,
            output: "",
            error: failed.error,
            steps,
            variables: vars,
          };
        }
      }
    } else {
      for (const node of order) {
        const res = await runStep(node);
        if (!res.ok) {
          return {
            ok: false,
            output: "",
            error: res.error,
            steps,
            variables: vars,
          };
        }
      }
    }

    const lastOut =
      [...order]
        .reverse()
        .find((n) => n.type === "output" && outputsByNode.get(n.id)) ??
      [...order].reverse().find((n) => outputsByNode.get(n.id));
    const finalOutput = lastOut ? outputsByNode.get(lastOut.id) ?? "" : "";

    return { ok: true, output: finalOutput, steps, variables: vars };
  };

  // --- A2A Discovery & Saved Crew Registry Routes ---

  apiRouter.get("/a2a/agents", (req: Request, res: Response) => {
    const baseUrl = getRequestBaseUrl(req);
    const apiPrefix = req.baseUrl || "/api";
    const agents = Array.from(savedCrewsBySlug.values())
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map((crew) => ({
        slug: crew.slug,
        id: crew.id,
        name: crew.name,
        description: crew.description,
        category: crew.category ?? null,
        executionMode: crew.executionMode ?? "sequential",
        cardUrl: `${baseUrl}${apiPrefix}/a2a/${crew.slug}/.well-known/agent.json`,
        rpcUrl: `${baseUrl}${apiPrefix}/a2a/${crew.slug}`,
        inputVariables: crew.nodes
          .filter((n) => n.type === "input")
          .map((n) =>
            typeof n.data.variableName === "string"
              ? n.data.variableName
              : "topic"
          ),
        nodeCount: crew.nodes.length,
        updatedAt: crew.updatedAt,
      }));
    res.json({ agents, count: agents.length });
  });

  apiRouter.get("/a2a/.well-known/agent.json", (req: Request, res: Response) => {
    const baseUrl = getRequestBaseUrl(req);
    const apiPrefix = req.baseUrl || "/api";
    const skills = Array.from(savedCrewsBySlug.values()).map((crew) => ({
      id: crew.slug,
      name: crew.name,
      description: crew.description || `Call Crew at ${apiPrefix}/a2a/${crew.slug}`,
      tags: crew.category ? [slugifyCrewNameServer(crew.category)] : ["crew"],
    }));
    res.json({
      name: "Relay Studio A2A Hub",
      description:
        "Directory Agent Card exposing all saved Relay Studio Crews as slug-addressed A2A endpoints.",
      url: `${baseUrl}${apiPrefix}/a2a/agents`,
      version: "1.0.0",
      protocolVersion: "0.2.5",
      capabilities: {
        streaming: false,
        pushNotifications: false,
        stateTransitionHistory: true,
      },
      defaultInputModes: ["text/plain", "application/json"],
      defaultOutputModes: ["text/plain", "application/json"],
      skills,
    });
  });

  apiRouter.get("/a2a/crews/:slug", (req: Request, res: Response) => {
    const slug = req.params.slug.toLowerCase();
    if (!isValidCrewSlugServer(slug)) {
      return res.status(400).json({ error: "Invalid crew slug format." });
    }
    const crew = savedCrewsBySlug.get(slug);
    if (!crew) {
      return res.status(404).json({ error: `Crew "${slug}" not found.` });
    }
    res.json({ crew });
  });

  apiRouter.put("/a2a/crews/:slug", async (req: Request, res: Response) => {
    if (!verifyA2AAuth(req, res)) return;
    const slug = req.params.slug.toLowerCase();
    if (!isValidCrewSlugServer(slug)) {
      return res.status(400).json({
        error:
          "Invalid slug. Use lowercase letters, numbers, and hyphens (max 64 chars).",
      });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawCrew =
      body.crew && typeof body.crew === "object" ? body.crew : body;
    const clean = sanitizeCrewPayload(rawCrew, slug);
    if (!clean) {
      return res.status(400).json({
        error: "Invalid Crew payload. Requires id, name, nodes[], and edges[].",
      });
    }

    const previousSlug =
      typeof body.previousSlug === "string"
        ? body.previousSlug.toLowerCase().trim()
        : "";
    if (
      previousSlug &&
      previousSlug !== slug &&
      isValidCrewSlugServer(previousSlug) &&
      savedCrewsBySlug.get(previousSlug)?.id === clean.id
    ) {
      savedCrewsBySlug.delete(previousSlug);
    }

    savedCrewsBySlug.set(slug, clean);
    try {
      await persistCrews();
    } catch (err) {
      console.error("Failed to persist A2A crews:", err);
    }

    const baseUrl = getRequestBaseUrl(req);
    const apiPrefix = req.baseUrl || "/api";
    res.json({
      ok: true,
      slug,
      cardUrl: `${baseUrl}${apiPrefix}/a2a/${slug}/.well-known/agent.json`,
      rpcUrl: `${baseUrl}${apiPrefix}/a2a/${slug}`,
      crew: clean,
    });
  });

  apiRouter.delete("/a2a/crews/:slug", async (req: Request, res: Response) => {
    if (!verifyA2AAuth(req, res)) return;
    const slug = req.params.slug.toLowerCase();
    if (!isValidCrewSlugServer(slug)) {
      return res.status(400).json({ error: "Invalid crew slug format." });
    }
    const deleted = savedCrewsBySlug.delete(slug);
    if (!deleted) {
      return res.status(404).json({ error: `Crew "${slug}" not found.` });
    }
    try {
      await persistCrews();
    } catch (err) {
      console.error("Failed to persist A2A crews:", err);
    }
    res.json({ ok: true, slug });
  });

  // Per-Crew Agent Card
  const handleAgentCard = (req: Request, res: Response) => {
    const slug = req.params.slug.toLowerCase();
    if (!isValidCrewSlugServer(slug)) {
      return res.status(400).json({ error: "Invalid crew slug format." });
    }
    const crew = savedCrewsBySlug.get(slug);
    if (!crew) {
      return res.status(404).json({ error: `Crew "${slug}" not found.` });
    }
    const baseUrl = getRequestBaseUrl(req);
    const apiPrefix = req.baseUrl || "/api";
    res.json(buildCrewAgentCard(crew, baseUrl, apiPrefix));
  };

  apiRouter.get("/a2a/:slug/.well-known/agent.json", handleAgentCard);
  apiRouter.get("/a2a/:slug/agent-card.json", handleAgentCard);

  // Per-Crew Task Lookup
  apiRouter.get("/a2a/:slug/tasks/:taskId", (req: Request, res: Response) => {
    const slug = req.params.slug.toLowerCase();
    if (!isValidCrewSlugServer(slug)) {
      return res.status(400).json({ error: "Invalid crew slug format." });
    }
    const task = a2aTasks.get(req.params.taskId);
    if (!task || task.slug !== slug) {
      return res.status(404).json({ error: "Task not found." });
    }
    res.json(task);
  });

  // Per-Crew A2A JSON-RPC 2.0 Handler (message/send, tasks/send, tasks/get, tasks/cancel)
  const handleA2ARpc = async (req: Request, res: Response) => {
    if (!verifyA2AAuth(req, res)) return;

    const slug = req.params.slug.toLowerCase();
    if (!isValidCrewSlugServer(slug)) {
      return res.status(400).json({ error: "Invalid crew slug format." });
    }
    const crew = savedCrewsBySlug.get(slug);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rpcId =
      body.id === null || typeof body.id === "string" || typeof body.id === "number"
        ? body.id
        : null;
    const isJsonRpc = body.jsonrpc === "2.0" || typeof body.method === "string";

    if (!crew) {
      if (isJsonRpc) {
        return res.status(404).json({
          jsonrpc: "2.0",
          id: rpcId,
          error: { code: -32004, message: `Crew "${slug}" not found.` },
        });
      }
      return res.status(404).json({ error: `Crew "${slug}" not found.` });
    }

    const method =
      typeof body.method === "string" ? body.method.trim() : "message/send";
    const params =
      body.params && typeof body.params === "object" && !Array.isArray(body.params)
        ? (body.params as Record<string, unknown>)
        : {};

    if (method === "tasks/get") {
      const taskId = typeof params.id === "string" ? params.id : "";
      const task = a2aTasks.get(taskId);
      if (!task || task.slug !== slug) {
        return res.status(404).json({
          jsonrpc: "2.0",
          id: rpcId,
          error: { code: -32001, message: "Task not found." },
        });
      }
      return res.json({ jsonrpc: "2.0", id: rpcId, result: task });
    }

    if (method === "tasks/cancel") {
      const taskId = typeof params.id === "string" ? params.id : "";
      const task = a2aTasks.get(taskId);
      if (!task || task.slug !== slug) {
        return res.status(404).json({
          jsonrpc: "2.0",
          id: rpcId,
          error: { code: -32001, message: "Task not found." },
        });
      }
      task.status = {
        state: "canceled",
        timestamp: new Date().toISOString(),
      };
      return res.json({ jsonrpc: "2.0", id: rpcId, result: task });
    }

    if (method !== "message/send" && method !== "tasks/send") {
      return res.status(400).json({
        jsonrpc: "2.0",
        id: rpcId,
        error: {
          code: -32601,
          message: `Unsupported A2A method "${method}". Supported: message/send, tasks/send, tasks/get, tasks/cancel.`,
        },
      });
    }

    const { text, variables } = extractA2AInput(body);
    const taskId =
      typeof params.id === "string" && params.id.trim()
        ? params.id.trim().slice(0, 128)
        : `task_${crypto.randomUUID()}`;
    const contextId =
      typeof params.contextId === "string" && params.contextId.trim()
        ? params.contextId.trim().slice(0, 128)
        : `ctx_${crypto.randomUUID()}`;

    const runResult = await executeCrewForA2A(
      crew,
      text,
      variables,
      new Set([crew.id])
    );
    const timestamp = new Date().toISOString();

    const task: A2ATaskRecord = {
      id: taskId,
      contextId,
      slug: crew.slug,
      status: {
        state: runResult.ok ? "completed" : "failed",
        timestamp,
        message: {
          role: "agent",
          parts: [
            {
              kind: "text",
              text: runResult.ok
                ? runResult.output
                : runResult.error || "Crew execution failed.",
            },
          ],
        },
      },
      artifacts: runResult.ok
        ? [
            {
              artifactId: `art_${crypto.randomUUID()}`,
              name: `${crew.name} Output`,
              parts: [{ kind: "text", text: runResult.output }],
            },
          ]
        : [],
      metadata: {
        slug: crew.slug,
        crewId: crew.id,
        crewName: crew.name,
        executionMode: crew.executionMode ?? "sequential",
        steps: runResult.steps,
      },
    };

    recordA2ATask(task);

    if (isJsonRpc) {
      return res.status(runResult.ok ? 200 : 500).json({
        jsonrpc: "2.0",
        id: rpcId,
        result: task,
      });
    }

    return res.status(runResult.ok ? 200 : 500).json(task);
  };

  apiRouter.post("/a2a/:slug", handleA2ARpc);
  apiRouter.post("/a2a/:slug/tasks/send", handleA2ARpc);

  apiRouter.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  const apiMountPaths = Array.from(
    new Set(["/api", "/relay-studio/api", ...(basePath ? [`${basePath}/api`] : [])])
  );
  for (const mountPath of apiMountPaths) {
    app.use(mountPath, apiRouter);
  }

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (basePath) {
      app.use(basePath, express.static(distPath));
    }
    app.use("/relay-studio", express.static(distPath));
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Relay Studio server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
