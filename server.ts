import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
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

async function createServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  const rawBase = process.env.BASE_PATH || process.env.VITE_BASE_PATH || "/";
  const basePath =
    rawBase === "/" ? "" : `/${rawBase.replace(/^\/+|\/+$/g, "")}`;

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

  apiRouter.post("/execute-node", async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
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
  });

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
