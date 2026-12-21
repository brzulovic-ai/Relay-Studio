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
