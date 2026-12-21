import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_GEMINI_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
]);

const ALLOWED_THINKING_LEVELS = new Set(["low", "medium", "high"]);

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
      },
      envKeys: {
        GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
        API_KEY: Boolean(process.env.API_KEY),
        GROQ_API_KEY: Boolean(process.env.GROQ_API_KEY),
        LITELLM_API_KEY: Boolean(process.env.LITELLM_API_KEY),
        LITELLM_BASE_URL: Boolean(process.env.LITELLM_BASE_URL),
      },
      litellmDefaultUrl: process.env.LITELLM_BASE_URL || "http://localhost:4000",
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
      const provider =
        body.provider === "groq" || body.provider === "litellm"
          ? body.provider
          : "gemini";
      const bearerToken =
        typeof body.bearerToken === "string"
          ? body.bearerToken.trim().replace(/^Bearer\s+/i, "").trim()
          : "";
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
