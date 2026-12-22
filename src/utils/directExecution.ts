import type { LLMProvider, ProviderParams } from "../types/workflow";

export interface NodePromptInput {
  nodeType: string;
  title?: string;
  role?: string;
  goal?: string;
  backstory?: string;
  taskPrompt?: string;
  expectedOutput?: string;
  tools?: string[];
  upstreamContext?: string;
  crewGoal?: string;
  branchCriteria?: string;
}

export function buildNodePrompts(body: NodePromptInput): {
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
        `You are an autonomous AI agent named "${title || "Agent"}".`,
        role ? `Role: ${role}` : "",
        goal ? `Primary Goal: ${goal}` : "",
        backstory ? `Backstory & Expertise: ${backstory}` : "",
        toolList,
        crewGoal ? `Overall Crew Objective: ${crewGoal}` : "",
        "Produce clear, structured, actionable output tailored directly to your role. Do not include meta-commentary about being an AI.",
      ]
        .filter(Boolean)
        .join("\n"),
      userPrompt: [
        taskPrompt
          ? `Task Instructions:\n${taskPrompt}`
          : "Analyze the upstream input and fulfill your role's goal.",
        expectedOutput ? `Expected Output Format:\n${expectedOutput}` : "",
        upstreamContext ? `Upstream Context & Inputs:\n${upstreamContext}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (nodeType === "task") {
    return {
      systemInstruction: [
        `You are executing a Crew task step titled "${title || "Task"}".`,
        role ? `Acting Persona: ${role}` : "",
        toolList,
        "Follow the task description precisely and format the response as requested.",
      ]
        .filter(Boolean)
        .join("\n"),
      userPrompt: [
        `Task Description:\n${taskPrompt || "Process the provided input."}`,
        expectedOutput ? `Expected Output:\n${expectedOutput}` : "",
        upstreamContext ? `Input Data:\n${upstreamContext}` : "",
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
        `Evaluation Criteria:\n${branchCriteria || taskPrompt || "Verify completeness, accuracy, and clarity."}`,
        upstreamContext ? `Content to Evaluate:\n${upstreamContext}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  if (nodeType === "output") {
    return {
      systemInstruction: [
        `You are synthesizing the final Crew deliverable: "${title || "Final Deliverable"}".`,
        expectedOutput
          ? `Target Deliverable Format: ${expectedOutput}`
          : "Format as a clean, publication-ready Markdown brief.",
        "Combine and polish the upstream agent outputs into a cohesive final artifact without redundant preamble.",
      ].join("\n"),
      userPrompt: [
        taskPrompt ? `Synthesis Instructions:\n${taskPrompt}` : "",
        upstreamContext
          ? `Collected Agent Outputs:\n${upstreamContext}`
          : "No upstream inputs provided.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }

  throw new Error(`Unsupported executable nodeType: ${nodeType}`);
}

export interface DirectExecutionResult {
  handled: boolean;
  ok: boolean;
  output?: string;
  provider?: LLMProvider;
  model?: string;
  error?: string;
}

/**
 * Fallback for static hosting where POST /api/execute-node returns 405 or HTML.
 * Only supports OpenAI-compatible browser calls for Groq and LiteLLM when the
 * user has provided credentials/URL in session config.
 */
export async function executeOpenAICompatibleDirect({
  provider,
  model,
  params,
  bearerToken,
  litellmDefaultUrl,
  promptInput,
  signal,
  proxyStatus,
}: {
  provider: LLMProvider;
  model: string;
  params: ProviderParams;
  bearerToken?: string;
  litellmDefaultUrl?: string;
  promptInput: NodePromptInput;
  signal: AbortSignal;
  proxyStatus: number;
}): Promise<DirectExecutionResult> {
  const token = (bearerToken ?? "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .trim();

  let endpoint = "";
  let providerLabel = "";
  let selectedModel = model.trim();

  if (provider === "groq") {
    if (!token) {
      return {
        handled: true,
        ok: false,
        error: `Execution proxy returned HTTP ${proxyStatus}. Enter a Groq Bearer API key in Provider Config to run directly, or proxy /api/* to server.ts.`,
      };
    }
    endpoint = "https://api.groq.com/openai/v1/chat/completions";
    providerLabel = "Groq";
    selectedModel = selectedModel || "llama-3.3-70b-versatile";
  } else if (provider === "litellm") {
    const rawBaseUrl =
      params.litellmBaseUrl?.trim() || litellmDefaultUrl?.trim() || "";
    if (!rawBaseUrl) {
      return {
        handled: true,
        ok: false,
        error: `Execution proxy returned HTTP ${proxyStatus}. Set a LiteLLM Base URL in Provider Config to run directly, or proxy /api/* to server.ts.`,
      };
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawBaseUrl);
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        throw new Error("Invalid protocol");
      }
    } catch {
      return {
        handled: true,
        ok: false,
        error:
          "Invalid LiteLLM Base URL. Provide a valid http:// or https:// gateway URL.",
      };
    }
    const normalizedBase = parsedUrl.toString().replace(/\/+$/, "");
    endpoint = normalizedBase.endsWith("/v1")
      ? `${normalizedBase}/chat/completions`
      : `${normalizedBase}/v1/chat/completions`;
    providerLabel = "LiteLLM";
    selectedModel = selectedModel || "openai/gpt-4o";
  } else {
    return {
      handled: true,
      ok: false,
      error: `Execution proxy returned HTTP ${proxyStatus}. Gemini nodes require the Node backend (server.ts) to handle /api/execute-node.`,
    };
  }

  const { systemInstruction, userPrompt } = buildNodePrompts(promptInput);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const payload: Record<string, unknown> = {
    model: selectedModel,
    messages: [
      { role: "system", content: systemInstruction },
      { role: "user", content: userPrompt },
    ],
  };

  if (typeof params.temperature === "number" && Number.isFinite(params.temperature)) {
    payload.temperature = Math.min(2, Math.max(0, params.temperature));
  }
  if (typeof params.maxTokens === "number" && Number.isFinite(params.maxTokens)) {
    payload.max_tokens = Math.min(16384, Math.max(64, Math.round(params.maxTokens)));
  }
  if (typeof params.topP === "number" && Number.isFinite(params.topP)) {
    payload.top_p = Math.min(1, Math.max(0.05, params.topP));
  }

  const directResp = await fetch(endpoint, {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify(payload),
  });

  const data = (await directResp.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (!directResp.ok) {
    if (directResp.status === 401) {
      return {
        handled: true,
        ok: false,
        error: token
          ? `${providerLabel} rejected the Bearer API key (HTTP 401). Verify the key in Provider Config.`
          : `${providerLabel} requires authentication (HTTP 401). Enter your ${providerLabel} Bearer API key in Provider Config (static hosting cannot read server env keys).`,
      };
    }
    return {
      handled: true,
      ok: false,
      error:
        data?.error?.message ||
        `${providerLabel} direct request failed with HTTP ${directResp.status}`,
    };
  }

  return {
    handled: true,
    ok: true,
    provider,
    model: selectedModel,
    output:
      data?.choices?.[0]?.message?.content?.trim() ||
      `${providerLabel} completed execution without text output.`,
  };
}

export async function executeDecisionDirect({
  engine,
  endpoint,
  threshold,
  questions,
  inputText,
  bearerToken,
  executionMode,
  stopOnFail,
  signal,
  proxyStatus,
}: {
  engine: "gemini-decision-2" | "gemini-decision-1" | "jev" | "laya";
  endpoint?: string;
  threshold: number;
  questions: Array<{
    key: string;
    type: "noul" | "choice" | "score";
    instructions: string;
    trueDescription?: string;
    falseDescription?: string;
    options?: Record<string, string>;
    levels?: string[];
  }>;
  inputText: string;
  bearerToken?: string;
  executionMode?: "parallel" | "sequential";
  stopOnFail?: boolean;
  signal: AbortSignal;
  proxyStatus: number;
}): Promise<{
  ok: boolean;
  output?: string;
  error?: string;
  decisionExecutionMode?: "parallel" | "sequential";
  decisionShortCircuited?: boolean;
  decisionSkippedKeys?: string[];
  decisionResults?: import("../types/workflow").DecisionAnswerResult[];
}> {
  if (engine === "gemini-decision-2" || engine === "gemini-decision-1") {
    return {
      ok: false,
      error: `Execution proxy returned HTTP ${proxyStatus}. ${engine} requires the server backend (server.ts) with GEMINI_API_KEY configured.`,
    };
  }

  const label = engine === "jev" ? "Jev (TypeSafe AI)" : "Laya";
  const rawUrl = endpoint?.trim() || "";
  if (!rawUrl) {
    return {
      ok: false,
      error: `Enter a ${label} endpoint URL in the node Inspector to run directly.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Invalid protocol");
    }
  } catch {
    return {
      ok: false,
      error: `Invalid ${label} endpoint URL. Provide a valid http:// or https:// URL.`,
    };
  }

  const cleanToken = (bearerToken ?? "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .trim();

  if (engine === "jev" && !cleanToken) {
    return {
      ok: false,
      error: "Jev requires a Bearer API key in the node Inspector to run directly.",
    };
  }

  const mode = executionMode === "sequential" ? "sequential" : "parallel";

  const apiQuestions: Record<string, Record<string, unknown>> = {};
  for (const q of questions) {
    if (q.type === "noul") {
      apiQuestions[q.key] = {
        type: "noul",
        instructions: q.instructions,
        ...(q.trueDescription || q.falseDescription
          ? {
              criteria: {
                true_description: q.trueDescription ?? "",
                false_description: q.falseDescription ?? "",
              },
            }
          : {}),
      };
    } else if (q.type === "choice") {
      apiQuestions[q.key] = {
        type: "choice",
        instructions: q.instructions,
        criteria: q.options ?? {},
      };
    } else {
      apiQuestions[q.key] = {
        type: "score",
        instructions: q.instructions,
        criteria: (q.levels ?? []).filter(Boolean),
      };
    }
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;

  const normalizeForQuestion = (
    q: (typeof questions)[number],
    ans: Record<string, unknown>
  ): import("../types/workflow").DecisionAnswerResult => {
    const confidence =
      typeof ans.confidence === "number" ? ans.confidence : undefined;
    const noul = typeof ans.noul === "number" ? ans.noul : undefined;
    const choice = typeof ans.choice === "string" ? ans.choice : undefined;
    const score = typeof ans.score === "number" ? ans.score : undefined;
    const probabilities =
      ans.probabilities && typeof ans.probabilities === "object"
        ? (ans.probabilities as Record<string, number>)
        : undefined;
    const legend =
      ans.legend && typeof ans.legend === "object"
        ? (ans.legend as Record<string, string>)
        : undefined;
    const passesThreshold =
      q.type === "noul" && noul !== undefined
        ? (confidence ?? Math.max(noul, 1 - noul)) >= threshold
        : (confidence ?? 0) >= threshold;
    return {
      key: q.key,
      type: q.type,
      instructions: q.instructions,
      confidence,
      noul,
      choice,
      score,
      probabilities,
      legend,
      passesThreshold,
    };
  };

  const formatLine = (r: import("../types/workflow").DecisionAnswerResult) => {
    const st = r.passesThreshold ? "PASS" : "REVIEW";
    if (r.type === "noul") {
      return `- ${r.key} [noul] -> P(yes)=${typeof r.noul === "number" ? `${(r.noul * 100).toFixed(1)}%` : "n/a"} [${st}]`;
    }
    if (r.type === "choice") {
      return `- ${r.key} [choice] -> ${r.choice ?? "none"} [${st}]`;
    }
    return `- ${r.key} [score] -> ${typeof r.score === "number" ? r.score.toFixed(2) : "n/a"} [${st}]`;
  };

  if (mode === "sequential") {
    const results: import("../types/workflow").DecisionAnswerResult[] = [];
    const skippedKeys: string[] = [];

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const stepInput =
        results.length > 0
          ? `${inputText}\n\nPrior decisions:\n${results.map(formatLine).join("\n")}`
          : inputText;

      const resp = await fetch(parsed.toString(), {
        method: "POST",
        headers,
        signal,
        body: JSON.stringify({
          model: engine,
          input: stepInput,
          questions: { [q.key]: apiQuestions[q.key] },
          threshold,
        }),
      });

      const text = await resp.text();
      let parsedBody: Record<string, unknown> = {};
      try {
        parsedBody = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsedBody = {};
      }

      if (!resp.ok) {
        return {
          ok: false,
          error:
            (typeof parsedBody.error === "string" && parsedBody.error) ||
            text.slice(0, 200) ||
            `${label} direct request failed with HTTP ${resp.status}`,
        };
      }

      const rawAnswers =
        parsedBody.answers &&
        typeof parsedBody.answers === "object" &&
        !Array.isArray(parsedBody.answers)
          ? (parsedBody.answers as Record<string, Record<string, unknown>>)
          : undefined;

      const ans = rawAnswers?.[q.key];
      if (ans && typeof ans === "object") {
        const entry = normalizeForQuestion(q, ans);
        results.push(entry);
        if (stopOnFail && !entry.passesThreshold) {
          for (let j = i + 1; j < questions.length; j++) {
            skippedKeys.push(questions[j].key);
          }
          break;
        }
      }
    }

    const summary =
      results.length > 0
        ? [
            `DECISION SUMMARY (${engine} · sequential · threshold ${Math.round(threshold * 100)}%)`,
            "",
            ...results.map(formatLine),
            ...(skippedKeys.length > 0
              ? ["", `Short-circuited after REVIEW threshold miss. Skipped: ${skippedKeys.join(", ")}.`]
              : []),
          ].join("\n")
        : `${label} completed with no answers.`;

    return {
      ok: true,
      output: summary,
      decisionExecutionMode: "sequential",
      decisionShortCircuited: skippedKeys.length > 0,
      decisionSkippedKeys: skippedKeys,
      decisionResults: results,
    };
  }

  const resp = await fetch(parsed.toString(), {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({
      model: engine,
      input: inputText,
      questions: apiQuestions,
      threshold,
    }),
  });

  const text = await resp.text();
  let parsedBody: Record<string, unknown> = {};
  try {
    parsedBody = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsedBody = {};
  }

  if (!resp.ok) {
    return {
      ok: false,
      error:
        (typeof parsedBody.error === "string" && parsedBody.error) ||
        text.slice(0, 200) ||
        `${label} direct request failed with HTTP ${resp.status}`,
    };
  }

  const rawAnswers =
    parsedBody.answers &&
    typeof parsedBody.answers === "object" &&
    !Array.isArray(parsedBody.answers)
      ? (parsedBody.answers as Record<string, Record<string, unknown>>)
      : undefined;

  const results: import("../types/workflow").DecisionAnswerResult[] = [];
  if (rawAnswers) {
    for (const q of questions) {
      const ans = rawAnswers[q.key];
      if (!ans || typeof ans !== "object") continue;
      results.push(normalizeForQuestion(q, ans));
    }
  }

  const summary =
    results.length > 0
      ? [
          `DECISION SUMMARY (${engine} · parallel · threshold ${Math.round(threshold * 100)}%)`,
          "",
          ...results.map(formatLine),
        ].join("\n")
      : text || `${label} completed.`;

  return {
    ok: true,
    output: summary,
    decisionExecutionMode: "parallel",
    decisionShortCircuited: false,
    decisionSkippedKeys: [],
    decisionResults: results,
  };
}

