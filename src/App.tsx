import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Play, RotateCcw, Square, X } from "lucide-react";
import { CodeExportView } from "./components/CodeExportView";
import { ExecutionPanel } from "./components/ExecutionPanel";
import { NodeInspector } from "./components/NodeInspector";
import { NodePalette } from "./components/NodePalette";
import { TemplatesView } from "./components/TemplatesView";
import { WorkflowCanvas } from "./components/WorkflowCanvas";
import { STARTER_WORKFLOWS, type ProviderModelOption } from "./data/presets";
import type {
  DecisionAnswerResult,
  DecisionEngine,
  ExecutionLogEntry,
  ExecutionMode,
  NodeData,
  NodeRunState,
  PaletteTemplate,
  Workflow,
  WorkflowNode,
} from "./types/workflow";
import {
  autoLayoutNodes,
  getTopologicalLevels,
  getTopologicalOrder,
  resolveNodeProviderConfig,
  wouldCreateCycle,
} from "./utils/workflowEngine";
import { apiUrl } from "./utils/api";
import { getWorkflowSlug } from "./utils/slug";
import {
  executeDecisionDirect,
  executeOpenAICompatibleDirect,
} from "./utils/directExecution";
import type {
  DecisionTokens,
  ProviderHealth,
  ProviderTokens,
} from "./components/ProviderConfigSection";

type WorkspaceView = "canvas" | "workflows" | "execution" | "export";

const STORAGE_KEY_WORKFLOWS = "relay_studio_workflows_v1";
const STORAGE_KEY_ACTIVE_ID = "relay_studio_active_id_v1";
const STORAGE_KEY_THEME = "relay_studio_theme_v1";
const STORAGE_KEY_FONT_SIZE = "relay_studio_font_size_v1";
const STORAGE_KEY_GITHUB_URL = "relay_studio_github_url_v1";

function loadInitialWorkflows(): Workflow[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_WORKFLOWS);
    if (raw) {
      const parsed = JSON.parse(raw) as Workflow[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to starter blueprints
  }
  return STARTER_WORKFLOWS;
}

export default function App() {
  const [workflows, setWorkflows] = useState<Workflow[]>(loadInitialWorkflows);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_ACTIVE_ID);
    const list = loadInitialWorkflows();
    if (saved && list.some((w) => w.id === saved)) return saved;
    return list[0].id;
  });

  const [view, setView] = useState<WorkspaceView>("canvas");
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem(STORAGE_KEY_THEME) === "dark";
  });
  const [fontSize, setFontSize] = useState<number>(() => {
    const raw = Number(localStorage.getItem(STORAGE_KEY_FONT_SIZE));
    if (Number.isFinite(raw) && raw >= 13 && raw <= 19) return raw;
    return 16;
  });
  const [githubUrl, setGithubUrl] = useState<string>(() => {
    return (
      localStorage.getItem(STORAGE_KEY_GITHUB_URL) ??
      import.meta.env.VITE_GITHUB_URL ??
      ""
    );
  });

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [showPalette, setShowPalette] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  const [showInspector, setShowInspector] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1200 : true
  );
  const [inspectorTab, setInspectorTab] = useState<"config" | "output">("config");
  const [runStates, setRunStates] = useState<Record<string, NodeRunState>>({});
  const [executionLogs, setExecutionLogs] = useState<ExecutionLogEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [providerHealth, setProviderHealth] = useState<ProviderHealth>({
    gemini: false,
    groq: false,
    litellm: false,
  });
  const [providerTokens, setProviderTokens] = useState<ProviderTokens>({
    groq: "",
    litellm: "",
  });
  const [decisionTokens, setDecisionTokens] = useState<DecisionTokens>({
    jev: "",
    laya: "",
  });
  const [webhookTokens, setWebhookTokens] = useState<Record<string, string>>(
    {}
  );
  const [dynamicModels, setDynamicModels] = useState<
    Partial<Record<"groq" | "litellm", ProviderModelOption[]>>
  >({});
  const [notice, setNotice] = useState<{
    type: "info" | "error" | "success";
    text: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    document.documentElement.style.fontSize = `${fontSize}px`;
    localStorage.setItem(STORAGE_KEY_FONT_SIZE, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_GITHUB_URL, githubUrl);
  }, [githubUrl]);

  useEffect(() => {
    fetch(apiUrl("/api/health"))
      .then(async (r) => {
        const contentType = r.headers.get("content-type") || "";
        if (!r.ok || !contentType.includes("application/json")) {
          setProviderHealth({
            gemini: false,
            groq: false,
            litellm: false,
            apiProxyAvailable: false,
          });
          return;
        }
        const data = (await r.json()) as {
          ok?: boolean;
          providers?: ProviderHealth;
          litellmDefaultUrl?: string;
          jevDefaultUrl?: string;
          layaDefaultUrl?: string;
          githubUrl?: string;
        };
        if (data?.providers) {
          setProviderHealth({
            ...data.providers,
            litellmDefaultUrl: data.litellmDefaultUrl,
            jevDefaultUrl: data.jevDefaultUrl,
            layaDefaultUrl: data.layaDefaultUrl,
            apiProxyAvailable: Boolean(data.ok),
          });
        } else {
          setProviderHealth({
            gemini: false,
            groq: false,
            litellm: false,
            apiProxyAvailable: false,
          });
        }
        if (data?.githubUrl) {
          setGithubUrl((prev) => prev || data.githubUrl || "");
        }
      })
      .catch(() => {
        setProviderHealth({
          gemini: false,
          groq: false,
          litellm: false,
          apiProxyAvailable: false,
        });
      });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem(STORAGE_KEY_THEME, isDark ? "dark" : "light");
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_WORKFLOWS, JSON.stringify(workflows));
    } catch {
      // Ignore storage quota errors
    }
  }, [workflows]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_ACTIVE_ID, activeWorkflowId);
  }, [activeWorkflowId]);

  const activeWorkflow = useMemo(
    () =>
      workflows.find((w) => w.id === activeWorkflowId) ??
      workflows[0] ??
      STARTER_WORKFLOWS[0],
    [workflows, activeWorkflowId]
  );

  const lastSyncedSlugByIdRef = useRef<Map<string, string>>(new Map());

  const syncCrewToA2A = useCallback(
    async (
      wf: Workflow,
      explicitPrevSlug?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (providerHealth.apiProxyAvailable === false) {
        return { ok: false, error: "Server backend unavailable." };
      }
      const slug = getWorkflowSlug(wf);
      const previousSlug =
        explicitPrevSlug ?? lastSyncedSlugByIdRef.current.get(wf.id);
      try {
        const resp = await fetch(apiUrl(`/api/a2a/crews/${slug}`), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            crew: { ...wf, slug },
            previousSlug:
              previousSlug && previousSlug !== slug ? previousSlug : undefined,
          }),
        });
        if (!resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as { error?: string };
          return {
            ok: false,
            error: data.error || `HTTP ${resp.status}`,
          };
        }
        lastSyncedSlugByIdRef.current.set(wf.id, slug);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Network error.",
        };
      }
    },
    [providerHealth.apiProxyAvailable]
  );

  useEffect(() => {
    if (providerHealth.apiProxyAvailable === false) return;
    const timer = window.setTimeout(() => {
      void syncCrewToA2A(activeWorkflow);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [activeWorkflow, providerHealth.apiProxyAvailable, syncCrewToA2A]);

  const allAvailableWorkflows = useMemo(() => {
    const map = new Map<string, Workflow>();
    for (const wf of workflows) map.set(wf.id, wf);
    for (const wf of STARTER_WORKFLOWS) {
      if (!map.has(wf.id)) map.set(wf.id, wf);
    }
    return Array.from(map.values());
  }, [workflows]);

  const selectedNode = useMemo(
    () =>
      activeWorkflow.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeWorkflow.nodes, selectedNodeId]
  );

  const updateActiveWorkflow = useCallback(
    (updater: (wf: Workflow) => Workflow) => {
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === activeWorkflow.id
            ? { ...updater(w), updatedAt: new Date().toISOString() }
            : w
        )
      );
    },
    [activeWorkflow.id]
  );

  const handleMoveNode = useCallback(
    (nodeId: string, position: { x: number; y: number }) => {
      updateActiveWorkflow((wf) => ({
        ...wf,
        nodes: wf.nodes.map((n) =>
          n.id === nodeId ? { ...n, position } : n
        ),
      }));
    },
    [updateActiveWorkflow]
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<NodeData>) => {
      updateActiveWorkflow((wf) => ({
        ...wf,
        nodes: wf.nodes.map((n) =>
          n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
        ),
      }));
    },
    [updateActiveWorkflow]
  );

  const handleAddNodeAt = useCallback(
    (template: PaletteTemplate, position: { x: number; y: number }) => {
      const newNode: WorkflowNode = {
        id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: template.type,
        position,
        data: { ...template.defaultData },
      };
      updateActiveWorkflow((wf) => ({
        ...wf,
        nodes: [...wf.nodes, newNode],
      }));
      setSelectedNodeId(newNode.id);
      setSelectedEdgeId(null);
      setView("canvas");
    },
    [updateActiveWorkflow]
  );

  const handleQuickAdd = useCallback(
    (template: PaletteTemplate) => {
      const count = activeWorkflow.nodes.length;
      const col = count % 4;
      const row = Math.floor(count / 4);
      handleAddNodeAt(template, {
        x: 96 + col * 304,
        y: 96 + row * 192,
      });
    },
    [activeWorkflow.nodes.length, handleAddNodeAt]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      updateActiveWorkflow((wf) => ({
        ...wf,
        nodes: wf.nodes.filter((n) => n.id !== nodeId),
        edges: wf.edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId
        ),
      }));
      if (selectedNodeId === nodeId) {
        setSelectedNodeId(null);
      }
    },
    [updateActiveWorkflow, selectedNodeId]
  );

  const handleConnect = useCallback(
    (sourceId: string, targetId: string) => {
      const exists = activeWorkflow.edges.some(
        (e) => e.source === sourceId && e.target === targetId
      );
      if (exists) return;

      if (
        wouldCreateCycle(
          activeWorkflow.nodes,
          activeWorkflow.edges,
          sourceId,
          targetId
        )
      ) {
        setNotice({
          type: "error",
          text: "Cannot connect nodes in a cycle. Agent workflows require a directed acyclic graph.",
        });
        return;
      }

      const newEdge = {
        id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: sourceId,
        target: targetId,
      };

      updateActiveWorkflow((wf) => ({
        ...wf,
        edges: [...wf.edges, newEdge],
      }));
      setSelectedEdgeId(newEdge.id);
      setSelectedNodeId(null);
    },
    [activeWorkflow.edges, activeWorkflow.nodes, updateActiveWorkflow]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      updateActiveWorkflow((wf) => ({
        ...wf,
        edges: wf.edges.filter((e) => e.id !== edgeId),
      }));
      if (selectedEdgeId === edgeId) {
        setSelectedEdgeId(null);
      }
    },
    [updateActiveWorkflow, selectedEdgeId]
  );

  const handleAutoLayout = useCallback(() => {
    updateActiveWorkflow((wf) => ({
      ...wf,
      nodes: autoLayoutNodes(wf.nodes, wf.edges),
    }));
  }, [updateActiveWorkflow]);

  const handleStopRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
    setNotice({
      type: "info",
      text: "Crew execution stopped.",
    });
  }, []);

  const executeSingleNode = useCallback(
    async ({
      node,
      workflow,
      outputsByNode,
      inputVariables,
      controller,
      callStack = new Set([workflow.id]),
      suppressUi = false,
    }: {
      node: WorkflowNode;
      workflow: Workflow;
      outputsByNode: Map<string, string>;
      inputVariables: Record<string, string>;
      controller: AbortController;
      callStack?: Set<string>;
      suppressUi?: boolean;
    }): Promise<{ ok: boolean; output?: string; error?: string }> => {
      const startedAt = Date.now();
      const logId = `log-${node.id}-${startedAt}-${Math.random().toString(36).slice(2, 5)}`;
      const resolvedCfg = resolveNodeProviderConfig(node, workflow);

      if (!suppressUi) {
        setRunStates((prev) => ({
          ...prev,
          [node.id]: {
            status: "running",
            provider: resolvedCfg.provider,
            model: resolvedCfg.model,
          },
        }));

        const pendingLog: ExecutionLogEntry = {
          id: logId,
          nodeId: node.id,
          nodeTitle: node.data.title,
          nodeType: node.type,
          status: "running",
          startedAt,
          provider: resolvedCfg.provider,
          model: resolvedCfg.model,
        };
        setExecutionLogs((prev) => [...prev, pendingLog]);
      }

      if (node.type === "input") {
        const varKey = node.data.variableName || "topic";
        const boundVal = inputVariables[varKey];
        const val =
          (typeof boundVal === "string" && boundVal.length > 0
            ? boundVal
            : node.data.inputValue) || "(Empty input)";
        inputVariables[varKey] = val;
        outputsByNode.set(node.id, val);
        const finishedAt = Date.now();
        const durationMs = finishedAt - startedAt;

        if (!suppressUi) {
          setRunStates((prev) => ({
            ...prev,
            [node.id]: {
              status: "completed",
              output: val,
              durationMs,
            },
          }));
          setExecutionLogs((prev) =>
            prev.map((l) =>
              l.id === logId
                ? {
                    ...l,
                    status: "completed",
                    finishedAt,
                    durationMs,
                    output: val,
                  }
                : l
            )
          );
        }
        return { ok: true, output: val };
      }

      // Gather direct upstream outputs from incoming edges
      const incomingIds = workflow.edges
        .filter((e) => e.target === node.id)
        .map((e) => e.source);

      const upstreamParts: string[] = [];
      for (const srcId of incomingIds) {
        const srcNode = workflow.nodes.find((n) => n.id === srcId);
        const srcOut = outputsByNode.get(srcId);
        if (srcNode && srcOut) {
          upstreamParts.push(`### From ${srcNode.data.title}:\n${srcOut}`);
        }
      }

      // If no incoming edges, include workflow input variables
      if (upstreamParts.length === 0) {
        for (const [k, v] of Object.entries(inputVariables)) {
          if (v) upstreamParts.push(`### Input (${k}):\n${v}`);
        }
      }

      const upstreamJoined = upstreamParts.join("\n\n");
      const interpolate = (template?: string) => {
        let out = template ?? "";
        for (const [k, v] of Object.entries(inputVariables)) {
          out = out.replaceAll(`{{${k}}}`, v);
        }
        out = out.replaceAll("{{upstream}}", upstreamJoined);
        return out;
      };

      // Nested Sub-Workflow orchestration with variable passing
      if (node.type === "subworkflow") {
        const targetId = node.data.subWorkflowId;
        const targetWf = allAvailableWorkflows.find((w) => w.id === targetId);
        const failSub = (msg: string) => {
          const finishedAt = Date.now();
          const durationMs = finishedAt - startedAt;
          if (!suppressUi) {
            setRunStates((prev) => ({
              ...prev,
              [node.id]: {
                status: "error",
                error: msg,
                durationMs,
              },
            }));
            setExecutionLogs((prev) =>
              prev.map((l) =>
                l.id === logId
                  ? { ...l, status: "error", finishedAt, durationMs, error: msg }
                  : l
              )
            );
          }
          return { ok: false, error: msg };
        };

        if (!targetWf) {
          return failSub(
            `Sub-workflow "${node.data.subWorkflowName || targetId || "(unset)"}" was not found.`
          );
        }
        if (callStack.has(targetWf.id)) {
          return failSub(
            `Circular sub-workflow call detected referencing "${targetWf.name}".`
          );
        }
        if (callStack.size >= 4) {
          return failSub(
            `Sub-workflow nesting depth limit (4) exceeded at "${targetWf.name}".`
          );
        }

        const { levels: subLevels, hasCycle: subHasCycle } =
          getTopologicalLevels(targetWf.nodes, targetWf.edges);
        const subOrder = subLevels.flat();
        if (subHasCycle) {
          return failSub(
            `Target sub-workflow "${targetWf.name}" contains a cycle.`
          );
        }

        const subVars: Record<string, string> = {};
        const bindings = node.data.variableBindings ?? [];
        if (bindings.length > 0) {
          for (const b of bindings) {
            if (!b.targetVar.trim()) continue;
            subVars[b.targetVar.trim()] = interpolate(b.valueTemplate);
          }
        } else {
          const firstInput = subOrder.find((n) => n.type === "input");
          if (firstInput && upstreamJoined) {
            subVars[firstInput.data.variableName || "topic"] = upstreamJoined;
          }
        }

        const subOutputs = new Map<string, string>();
        const subSteps: NonNullable<NodeRunState["subWorkflowSteps"]> = [];
        const nextStack = new Set(callStack);
        nextStack.add(targetWf.id);

        const runSubNode = async (subNode: WorkflowNode) => {
          const stepStart = Date.now();
          const subRes = await executeSingleNode({
            node: subNode,
            workflow: targetWf,
            outputsByNode: subOutputs,
            inputVariables: subVars,
            controller,
            callStack: nextStack,
            suppressUi: true,
          });
          subSteps.push({
            nodeTitle: subNode.data.title,
            nodeType: subNode.type,
            status: subRes.ok ? "completed" : "error",
            durationMs: Date.now() - stepStart,
          });
          return { subNode, subRes };
        };

        const reportSubError = (subNode: WorkflowNode, err?: string) => {
          const finishedAt = Date.now();
          const durationMs = finishedAt - startedAt;
          const errMsg = `${targetWf.name} → ${subNode.data.title}: ${err || "Failed."}`;
          if (!suppressUi) {
            setRunStates((prev) => ({
              ...prev,
              [node.id]: {
                status: "error",
                error: errMsg,
                durationMs,
                subWorkflowSteps: subSteps,
              },
            }));
            setExecutionLogs((prev) =>
              prev.map((l) =>
                l.id === logId
                  ? { ...l, status: "error", finishedAt, durationMs, error: errMsg }
                  : l
              )
            );
          }
          return { ok: false, error: errMsg };
        };

        const targetInputMode = targetWf.nodes.find(
          (n) => n.type === "input"
        )?.data.inputExecutionMode;
        const targetIsParallel =
          (targetWf.executionMode ?? targetInputMode ?? "sequential") ===
          "parallel";

        if (targetIsParallel) {
          for (const wave of subLevels) {
            if (controller.signal.aborted) {
              return failSub("Sub-workflow aborted.");
            }
            const results = await Promise.all(wave.map(runSubNode));
            const failed = results.find((r) => !r.subRes.ok);
            if (failed) {
              return reportSubError(failed.subNode, failed.subRes.error);
            }
          }
        } else {
          for (const subNode of subOrder) {
            if (controller.signal.aborted) {
              return failSub("Sub-workflow aborted.");
            }
            const { subRes } = await runSubNode(subNode);
            if (!subRes.ok) {
              return reportSubError(subNode, subRes.error);
            }
          }
        }

        const lastOutputNode = [...subOrder]
          .reverse()
          .find((n) => n.type === "output" && subOutputs.get(n.id));
        const fallbackLast = [...subOrder]
          .reverse()
          .find((n) => subOutputs.get(n.id));
        const finalSubOut =
          (lastOutputNode && subOutputs.get(lastOutputNode.id)) ||
          (fallbackLast && subOutputs.get(fallbackLast.id)) ||
          "";

        outputsByNode.set(node.id, finalSubOut);
        if (node.data.outputVariableName?.trim()) {
          inputVariables[node.data.outputVariableName.trim()] = finalSubOut;
        }

        const finishedAt = Date.now();
        const durationMs = finishedAt - startedAt;
        if (!suppressUi) {
          setRunStates((prev) => ({
            ...prev,
            [node.id]: {
              status: "completed",
              output: finalSubOut,
              durationMs,
              model: targetWf.name,
              subWorkflowSteps: subSteps,
            },
          }));
          setExecutionLogs((prev) =>
            prev.map((l) =>
              l.id === logId
                ? {
                    ...l,
                    status: "completed",
                    finishedAt,
                    durationMs,
                    model: targetWf.name,
                    output: finalSubOut,
                  }
                : l
            )
          );
        }
        return { ok: true, output: finalSubOut };
      }

      // Outbound HTTP Webhook node
      if (node.type === "webhook") {
        const resolvedUrl = interpolate(node.data.webhookUrl).trim();
        const method = node.data.webhookMethod ?? "POST";
        const resolvedHeaders = (node.data.webhookHeaders ?? []).map((h) => ({
          key: h.key.trim(),
          value: interpolate(h.value),
        }));
        const resolvedBody = interpolate(node.data.webhookBodyTemplate);
        const webhookToken = webhookTokens[node.id] ?? "";

        const resp = await fetch(apiUrl("/api/execute-node"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            nodeType: "webhook",
            webhookUrl: resolvedUrl,
            webhookMethod: method,
            webhookHeaders: resolvedHeaders,
            webhookBodyTemplate: resolvedBody,
            webhookTimeoutMs: node.data.webhookTimeoutMs ?? 15000,
            bearerToken: webhookToken || undefined,
          }),
        });

        const payload = (await resp.json().catch(() => ({}))) as {
          output?: string;
          model?: string;
          webhookStatus?: number;
          webhookUrl?: string;
          error?: string;
        };

        const finishedAt = Date.now();
        const durationMs = finishedAt - startedAt;

        if (!resp.ok || payload.error) {
          const errorMessage =
            payload.error || `Webhook failed with HTTP ${resp.status}.`;
          if (!suppressUi) {
            setRunStates((prev) => ({
              ...prev,
              [node.id]: {
                status: "error",
                error: errorMessage,
                durationMs,
                model: method,
                webhookStatus: payload.webhookStatus,
                webhookUrl: payload.webhookUrl ?? resolvedUrl,
              },
            }));
            setExecutionLogs((prev) =>
              prev.map((l) =>
                l.id === logId
                  ? { ...l, status: "error", finishedAt, durationMs, error: errorMessage }
                  : l
              )
            );
          }
          return { ok: false, error: errorMessage };
        }

        const outputText = payload.output ?? "";
        outputsByNode.set(node.id, outputText);
        if (node.data.outputVariableName?.trim()) {
          inputVariables[node.data.outputVariableName.trim()] = outputText;
        }
        if (!suppressUi) {
          setRunStates((prev) => ({
            ...prev,
            [node.id]: {
              status: "completed",
              output: outputText,
              durationMs,
              model: payload.model ?? method,
              webhookStatus: payload.webhookStatus,
              webhookUrl: payload.webhookUrl ?? resolvedUrl,
            },
          }));
          setExecutionLogs((prev) =>
            prev.map((l) =>
              l.id === logId
                ? {
                    ...l,
                    status: "completed",
                    finishedAt,
                    durationMs,
                    model: payload.model ?? method,
                    output: outputText,
                  }
                : l
            )
          );
        }
        return { ok: true, output: outputText };
      }

      // Sandboxed JavaScript Code Transform node
      if (node.type === "code") {
        const resp = await fetch(apiUrl("/api/execute-node"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            nodeType: "code",
            codeSource: node.data.codeSource ?? "",
            upstreamContext: upstreamJoined,
            variables: inputVariables,
          }),
        });

        const payload = (await resp.json().catch(() => ({}))) as {
          output?: string;
          model?: string;
          error?: string;
        };

        const finishedAt = Date.now();
        const durationMs = finishedAt - startedAt;

        if (!resp.ok || payload.error) {
          const errorMessage =
            payload.error ||
            (resp.status === 405
              ? "Code nodes require the server backend (server.ts) to run safely."
              : `Code node failed with HTTP ${resp.status}.`);
          if (!suppressUi) {
            setRunStates((prev) => ({
              ...prev,
              [node.id]: {
                status: "error",
                error: errorMessage,
                durationMs,
                model: "javascript",
              },
            }));
            setExecutionLogs((prev) =>
              prev.map((l) =>
                l.id === logId
                  ? { ...l, status: "error", finishedAt, durationMs, error: errorMessage }
                  : l
              )
            );
          }
          return { ok: false, error: errorMessage };
        }

        const outputText = payload.output ?? "";
        outputsByNode.set(node.id, outputText);
        if (node.data.outputVariableName?.trim()) {
          inputVariables[node.data.outputVariableName.trim()] = outputText;
        }
        if (!suppressUi) {
          setRunStates((prev) => ({
            ...prev,
            [node.id]: {
              status: "completed",
              output: outputText,
              durationMs,
              model: payload.model ?? "javascript",
            },
          }));
          setExecutionLogs((prev) =>
            prev.map((l) =>
              l.id === logId
                ? {
                    ...l,
                    status: "completed",
                    finishedAt,
                    durationMs,
                    model: payload.model ?? "javascript",
                    output: outputText,
                  }
                : l
            )
          );
        }
        return { ok: true, output: outputText };
      }

      // Interpolate {{variable}} tokens in prompt fields
      const resolvedPrompt = interpolate(node.data.taskPrompt);
      const resolvedCriteria = interpolate(node.data.branchCriteria);
      const resolvedExpected = interpolate(node.data.expectedOutput);

      const isDecision = node.type === "decision";
      const decisionEngine: DecisionEngine =
        node.data.decisionEngine ?? "gemini-decision-2";
      const decisionThreshold = node.data.decisionThreshold ?? 0.7;
      const decisionExecutionMode: ExecutionMode =
        node.data.decisionExecutionMode === "sequential"
          ? "sequential"
          : "parallel";
      const decisionStopOnFail = Boolean(node.data.decisionStopOnFail);
      const decisionEndpoint =
        node.data.decisionEndpoint?.trim() ||
        (decisionEngine === "jev"
          ? providerHealth.jevDefaultUrl
          : decisionEngine === "laya"
            ? providerHealth.layaDefaultUrl
            : undefined);
      const isGeminiDecision =
        decisionEngine === "gemini-decision-2" ||
        decisionEngine === "gemini-decision-1";

      const bearerToken = isDecision
        ? decisionEngine === "jev"
          ? decisionTokens.jev
          : decisionEngine === "laya"
            ? decisionTokens.laya
            : undefined
        : resolvedCfg.provider === "groq"
          ? providerTokens.groq
          : resolvedCfg.provider === "litellm"
            ? providerTokens.litellm
            : undefined;

      const promptInput = {
        nodeType: node.type,
        title: node.data.title,
        role: node.data.role,
        goal: node.data.goal,
        backstory: node.data.backstory,
        taskPrompt: resolvedPrompt,
        expectedOutput: resolvedExpected,
        tools: node.data.tools ?? [],
        branchCriteria: resolvedCriteria,
        crewGoal: workflow.crewGoal,
        upstreamContext: upstreamJoined,
      };

      const decisionInputText = [
        promptInput.upstreamContext.trim(),
        promptInput.taskPrompt.trim(),
      ]
        .filter(Boolean)
        .join("\n\n");

      let ok = false;
      let httpStatus = 0;
      let payload: {
        output?: string;
        provider?: "gemini" | "groq" | "litellm";
        model?: string;
        decisionEngine?: DecisionEngine;
        decisionThreshold?: number;
        decisionExecutionMode?: ExecutionMode;
        decisionShortCircuited?: boolean;
        decisionSkippedKeys?: string[];
        decisionResults?: DecisionAnswerResult[];
        error?: string;
      } = {};

      const shouldTryDirectFirst =
        providerHealth.apiProxyAvailable === false &&
        (isDecision ||
          resolvedCfg.provider === "groq" ||
          resolvedCfg.provider === "litellm");

      if (shouldTryDirectFirst) {
        if (isDecision) {
          const directDec = await executeDecisionDirect({
            engine: decisionEngine,
            endpoint: decisionEndpoint,
            threshold: decisionThreshold,
            questions: node.data.decisionQuestions ?? [],
            inputText: decisionInputText,
            bearerToken,
            executionMode: decisionExecutionMode,
            stopOnFail: decisionStopOnFail,
            signal: controller.signal,
            proxyStatus: 405,
          });
          ok = directDec.ok;
          payload = {
            output: directDec.output,
            model: decisionEngine,
            decisionEngine,
            decisionThreshold,
            decisionExecutionMode:
              directDec.decisionExecutionMode ?? decisionExecutionMode,
            decisionShortCircuited: directDec.decisionShortCircuited,
            decisionSkippedKeys: directDec.decisionSkippedKeys,
            decisionResults: directDec.decisionResults,
            error: directDec.error,
          };
        } else {
          const directResult = await executeOpenAICompatibleDirect({
            provider: resolvedCfg.provider,
            model: resolvedCfg.model,
            params: resolvedCfg.params,
            bearerToken,
            litellmDefaultUrl: providerHealth.litellmDefaultUrl,
            promptInput,
            signal: controller.signal,
            proxyStatus: 405,
          });
          ok = directResult.ok;
          payload = {
            output: directResult.output,
            provider: directResult.provider,
            model: directResult.model,
            error: directResult.error,
          };
        }
      } else {
        const resp = await fetch(apiUrl("/api/execute-node"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            ...promptInput,
            provider: isDecision
              ? isGeminiDecision
                ? "gemini"
                : undefined
              : resolvedCfg.provider,
            model: isDecision ? decisionEngine : resolvedCfg.model,
            params: resolvedCfg.params,
            bearerToken,
            ...(isDecision
              ? {
                  decisionEngine,
                  decisionEndpoint,
                  decisionThreshold,
                  decisionExecutionMode,
                  decisionStopOnFail,
                  decisionQuestions: node.data.decisionQuestions ?? [],
                }
              : {}),
          }),
        });
        httpStatus = resp.status;
        ok = resp.ok;

        const contentType = resp.headers.get("content-type") || "";
        const isJson = contentType.includes("application/json");

        if (resp.status === 405 || !isJson) {
          setProviderHealth((prev) => ({
            ...prev,
            apiProxyAvailable: false,
          }));
          if (isDecision) {
            const directDec = await executeDecisionDirect({
              engine: decisionEngine,
              endpoint: decisionEndpoint,
              threshold: decisionThreshold,
              questions: node.data.decisionQuestions ?? [],
              inputText: decisionInputText,
              bearerToken,
              executionMode: decisionExecutionMode,
              stopOnFail: decisionStopOnFail,
              signal: controller.signal,
              proxyStatus: resp.status,
            });
            ok = directDec.ok;
            payload = {
              output: directDec.output,
              model: decisionEngine,
              decisionEngine,
              decisionThreshold,
              decisionExecutionMode:
                directDec.decisionExecutionMode ?? decisionExecutionMode,
              decisionShortCircuited: directDec.decisionShortCircuited,
              decisionSkippedKeys: directDec.decisionSkippedKeys,
              decisionResults: directDec.decisionResults,
              error: directDec.error,
            };
          } else {
            const directResult = await executeOpenAICompatibleDirect({
              provider: resolvedCfg.provider,
              model: resolvedCfg.model,
              params: resolvedCfg.params,
              bearerToken,
              litellmDefaultUrl: providerHealth.litellmDefaultUrl,
              promptInput,
              signal: controller.signal,
              proxyStatus: resp.status,
            });
            ok = directResult.ok;
            payload = {
              output: directResult.output,
              provider: directResult.provider,
              model: directResult.model,
              error: directResult.error,
            };
          }
        } else {
          payload = (await resp.json().catch(() => ({}))) as {
            output?: string;
            provider?: "gemini" | "groq" | "litellm";
            model?: string;
            decisionEngine?: DecisionEngine;
            decisionThreshold?: number;
            decisionExecutionMode?: ExecutionMode;
            decisionShortCircuited?: boolean;
            decisionSkippedKeys?: string[];
            decisionResults?: DecisionAnswerResult[];
            error?: string;
          };
        }
      }

      const finishedAt = Date.now();
      const durationMs = finishedAt - startedAt;

      if (!ok || payload.error) {
        const errorMessage =
          payload.error || `Node failed with HTTP ${httpStatus}`;
        if (!suppressUi) {
          setRunStates((prev) => ({
            ...prev,
            [node.id]: {
              status: "error",
              error: errorMessage,
              durationMs,
              provider: isDecision
                ? isGeminiDecision
                  ? "gemini"
                  : undefined
                : resolvedCfg.provider,
              model: isDecision ? decisionEngine : resolvedCfg.model,
              decisionEngine: isDecision ? decisionEngine : undefined,
            },
          }));
          setExecutionLogs((prev) =>
            prev.map((l) =>
              l.id === logId
                ? {
                    ...l,
                    status: "error",
                    finishedAt,
                    durationMs,
                    error: errorMessage,
                  }
                : l
            )
          );
        }
        return { ok: false, error: errorMessage };
      }

      const outputText = payload.output ?? "";
      outputsByNode.set(node.id, outputText);

      const finalProvider = isDecision
        ? payload.provider ?? (isGeminiDecision ? "gemini" : undefined)
        : payload.provider || resolvedCfg.provider;
      const finalModel = isDecision
        ? payload.model || decisionEngine
        : payload.model || resolvedCfg.model;

      if (!suppressUi) {
        setRunStates((prev) => ({
          ...prev,
          [node.id]: {
            status: "completed",
            output: outputText,
            durationMs,
            provider: finalProvider,
            model: finalModel,
            decisionEngine: payload.decisionEngine ?? (isDecision ? decisionEngine : undefined),
            decisionThreshold:
              payload.decisionThreshold ?? (isDecision ? decisionThreshold : undefined),
            decisionExecutionMode:
              payload.decisionExecutionMode ??
              (isDecision ? decisionExecutionMode : undefined),
            decisionShortCircuited: payload.decisionShortCircuited,
            decisionSkippedKeys: payload.decisionSkippedKeys,
            decisionResults: payload.decisionResults,
          },
        }));
        setExecutionLogs((prev) =>
          prev.map((l) =>
            l.id === logId
              ? {
                  ...l,
                  status: "completed",
                  finishedAt,
                  durationMs,
                  provider: finalProvider,
                  model: finalModel,
                  output: outputText,
                }
              : l
          )
        );
      }
      return { ok: true, output: outputText };
    },
    [
      allAvailableWorkflows,
      decisionTokens,
      providerHealth.apiProxyAvailable,
      providerHealth.jevDefaultUrl,
      providerHealth.layaDefaultUrl,
      providerHealth.litellmDefaultUrl,
      providerTokens,
      webhookTokens,
    ]
  );

  const handleRunCrew = useCallback(async () => {
    if (isRunning) {
      handleStopRun();
      return;
    }

    if (activeWorkflow.nodes.length === 0) {
      setNotice({
        type: "error",
        text: "Add at least one node to the canvas before running.",
      });
      return;
    }

    const { levels, hasCycle } = getTopologicalLevels(
      activeWorkflow.nodes,
      activeWorkflow.edges
    );
    const order = levels.flat();

    if (hasCycle) {
      setNotice({
        type: "error",
        text: "Workflow contains a cycle. Remove circular connections before running.",
      });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);
    setNotice(null);

    const initialStates: Record<string, NodeRunState> = {};
    for (const node of order) {
      initialStates[node.id] = { status: "queued" };
    }
    setRunStates(initialStates);
    setExecutionLogs([]);

    const outputsByNode = new Map<string, string>();
    const inputVariables: Record<string, string> = {};

    for (const node of order) {
      if (node.type === "input") {
        const key = node.data.variableName || "topic";
        inputVariables[key] = node.data.inputValue || "";
      }
    }

    const inputNodeMode = order.find((n) => n.type === "input")?.data
      .inputExecutionMode;
    const isParallel =
      (activeWorkflow.executionMode ?? inputNodeMode ?? "sequential") ===
      "parallel";

    try {
      if (isParallel) {
        for (const wave of levels) {
          if (controller.signal.aborted) break;
          const results = await Promise.all(
            wave.map(async (node) => ({
              node,
              result: await executeSingleNode({
                node,
                workflow: activeWorkflow,
                outputsByNode,
                inputVariables,
                controller,
              }),
            }))
          );
          const failed = results.find((r) => !r.result.ok);
          if (failed) {
            setNotice({
              type: "error",
              text: `${failed.node.data.title}: ${failed.result.error || "Execution failed."}`,
            });
            setIsRunning(false);
            return;
          }
        }
      } else {
        for (const node of order) {
          if (controller.signal.aborted) break;
          const result = await executeSingleNode({
            node,
            workflow: activeWorkflow,
            outputsByNode,
            inputVariables,
            controller,
          });
          if (!result.ok) {
            setNotice({
              type: "error",
              text: `${node.data.title}: ${result.error || "Execution failed."}`,
            });
            setIsRunning(false);
            return;
          }
        }
      }

      if (!controller.signal.aborted) {
        setNotice({
          type: "success",
          text: isParallel
            ? `Crew "${activeWorkflow.name}" completed ${order.length} steps across ${levels.length} parallel waves.`
            : `Crew "${activeWorkflow.name}" completed all ${order.length} steps.`,
        });
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setNotice({
          type: "error",
          text:
            err instanceof Error ? err.message : "Workflow execution failed.",
        });
      }
    } finally {
      abortRef.current = null;
      setIsRunning(false);
    }
  }, [activeWorkflow, executeSingleNode, handleStopRun, isRunning]);

  const handleRetryNode = useCallback(
    async (nodeId: string) => {
      if (isRunning) return;
      const node = activeWorkflow.nodes.find((n) => n.id === nodeId);
      if (!node) return;

      const controller = new AbortController();
      abortRef.current = controller;
      setIsRunning(true);
      setNotice(null);

      const outputsByNode = new Map<string, string>();
      for (const [id, st] of Object.entries(runStates)) {
        if (id !== nodeId && st.output) {
          outputsByNode.set(id, st.output);
        }
      }

      const inputVariables: Record<string, string> = {};
      for (const n of activeWorkflow.nodes) {
        if (n.type === "input") {
          const key = n.data.variableName || "topic";
          inputVariables[key] = n.data.inputValue || "";
          if (!outputsByNode.has(n.id) && n.data.inputValue) {
            outputsByNode.set(n.id, n.data.inputValue);
          }
        }
      }

      try {
        const result = await executeSingleNode({
          node,
          workflow: activeWorkflow,
          outputsByNode,
          inputVariables,
          controller,
        });
        if (!controller.signal.aborted) {
          setNotice(
            result.ok
              ? { type: "success", text: `Retried "${node.data.title}".` }
              : {
                  type: "error",
                  text: `${node.data.title}: ${result.error || "Retry failed."}`,
                }
          );
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setNotice({
            type: "error",
            text: err instanceof Error ? err.message : "Node retry failed.",
          });
        }
      } finally {
        abortRef.current = null;
        setIsRunning(false);
      }
    },
    [activeWorkflow, executeSingleNode, isRunning, runStates]
  );

  const failedNodeCount = useMemo(
    () =>
      activeWorkflow.nodes.filter((n) => runStates[n.id]?.status === "error")
        .length,
    [activeWorkflow.nodes, runStates]
  );

  const handleRetryFailed = useCallback(async () => {
    if (isRunning) return;
    const failedSet = new Set(
      activeWorkflow.nodes
        .filter((n) => runStates[n.id]?.status === "error")
        .map((n) => n.id)
    );
    if (failedSet.size === 0) return;

    const { levels, hasCycle } = getTopologicalLevels(
      activeWorkflow.nodes,
      activeWorkflow.edges
    );
    if (hasCycle) {
      setNotice({
        type: "error",
        text: "Workflow contains a cycle. Remove circular connections before retrying.",
      });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);
    setNotice(null);

    // Queue only failed nodes; preserve all completed outputs
    setRunStates((prev) => {
      const next = { ...prev };
      for (const id of failedSet) {
        next[id] = { status: "queued" };
      }
      return next;
    });

    const outputsByNode = new Map<string, string>();
    const inputVariables: Record<string, string> = {};

    for (const n of activeWorkflow.nodes) {
      const st = runStates[n.id];
      if (!failedSet.has(n.id) && st?.status === "completed" && st.output) {
        outputsByNode.set(n.id, st.output);
        if (
          (n.type === "subworkflow" ||
            n.type === "webhook" ||
            n.type === "code") &&
          n.data.outputVariableName?.trim()
        ) {
          inputVariables[n.data.outputVariableName.trim()] = st.output;
        }
      }
      if (n.type === "input") {
        const key = n.data.variableName || "topic";
        inputVariables[key] = n.data.inputValue || "";
        if (!outputsByNode.has(n.id) && n.data.inputValue) {
          outputsByNode.set(n.id, n.data.inputValue);
        }
      }
    }

    const failedLevels = levels
      .map((wave) => wave.filter((n) => failedSet.has(n.id)))
      .filter((wave) => wave.length > 0);
    const failedOrder = failedLevels.flat();

    const inputNodeMode = activeWorkflow.nodes.find((n) => n.type === "input")
      ?.data.inputExecutionMode;
    const isParallel =
      (activeWorkflow.executionMode ?? inputNodeMode ?? "sequential") ===
      "parallel";

    try {
      if (isParallel) {
        for (const wave of failedLevels) {
          if (controller.signal.aborted) break;
          const results = await Promise.all(
            wave.map(async (node) => ({
              node,
              result: await executeSingleNode({
                node,
                workflow: activeWorkflow,
                outputsByNode,
                inputVariables,
                controller,
              }),
            }))
          );
          const failed = results.find((r) => !r.result.ok);
          if (failed) {
            setNotice({
              type: "error",
              text: `${failed.node.data.title}: ${failed.result.error || "Retry failed."}`,
            });
            return;
          }
        }
      } else {
        for (const node of failedOrder) {
          if (controller.signal.aborted) break;
          const result = await executeSingleNode({
            node,
            workflow: activeWorkflow,
            outputsByNode,
            inputVariables,
            controller,
          });
          if (!result.ok) {
            setNotice({
              type: "error",
              text: `${node.data.title}: ${result.error || "Retry failed."}`,
            });
            return;
          }
        }
      }

      if (!controller.signal.aborted) {
        setNotice({
          type: "success",
          text: `Retried ${failedOrder.length} failed ${failedOrder.length === 1 ? "step" : "steps"}.`,
        });
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setNotice({
          type: "error",
          text:
            err instanceof Error ? err.message : "Failed step retry failed.",
        });
      }
    } finally {
      abortRef.current = null;
      setIsRunning(false);
    }
  }, [activeWorkflow, executeSingleNode, isRunning, runStates]);

  const orderedNodes = useMemo(() => {
    const { order, hasCycle } = getTopologicalOrder(
      activeWorkflow.nodes,
      activeWorkflow.edges
    );
    return hasCycle ? activeWorkflow.nodes : order;
  }, [activeWorkflow.edges, activeWorkflow.nodes]);

  const outputNavigableNodes = useMemo(() => {
    const withResults = orderedNodes.filter((n) => {
      const st = runStates[n.id]?.status;
      return st === "completed" || st === "error" || st === "running";
    });
    return withResults.length > 0 ? withResults : orderedNodes;
  }, [orderedNodes, runStates]);

  const currentOutputNavIndex = useMemo(() => {
    if (!selectedNodeId) return -1;
    return outputNavigableNodes.findIndex((n) => n.id === selectedNodeId);
  }, [outputNavigableNodes, selectedNodeId]);

  const handleNavigateNodeOutput = useCallback(
    (direction: "prev" | "next") => {
      const list = outputNavigableNodes;
      if (list.length === 0) return;
      const idx = list.findIndex((n) => n.id === selectedNodeId);
      const nextIdx =
        idx === -1
          ? direction === "next"
            ? 0
            : list.length - 1
          : direction === "next"
            ? (idx + 1) % list.length
            : (idx - 1 + list.length) % list.length;
      const target = list[nextIdx];
      setSelectedNodeId(target.id);
      setSelectedEdgeId(null);
      setShowInspector(true);
      setInspectorTab("output");
    },
    [outputNavigableNodes, selectedNodeId]
  );

  useEffect(() => {
    if (view !== "canvas") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        handleNavigateNodeOutput("next");
      } else if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        handleNavigateNodeOutput("prev");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNavigateNodeOutput, view]);

  const handleSelectWorkflow = (id: string) => {
    setActiveWorkflowId(id);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setRunStates({});
    setExecutionLogs([]);
    setView("canvas");
  };

  const handleCreateBlank = () => {
    const newWf: Workflow = {
      id: `crew-${Date.now()}`,
      name: "Untitled Agent Crew",
      description: "Custom multi-agent workflow.",
      process: "sequential",
      crewGoal: "Collaborate across specialized agents to deliver a clear result.",
      updatedAt: new Date().toISOString(),
      nodes: [
        {
          id: `node-in-${Date.now()}`,
          type: "input",
          position: { x: 96, y: 180 },
          data: {
            title: "Crew Input",
            variableName: "topic",
            inputValue: "Describe the objective or source brief here.",
          },
        },
      ],
      edges: [],
    };
    setWorkflows((prev) => [newWf, ...prev]);
    handleSelectWorkflow(newWf.id);
  };

  const handleDuplicateWorkflow = (wf: Workflow) => {
    const copy: Workflow = {
      ...wf,
      id: `crew-${Date.now()}`,
      name: `${wf.name} (Copy)`,
      updatedAt: new Date().toISOString(),
      nodes: wf.nodes.map((n) => ({ ...n, data: { ...n.data } })),
      edges: wf.edges.map((e) => ({ ...e })),
    };
    setWorkflows((prev) => [copy, ...prev]);
    handleSelectWorkflow(copy.id);
  };

  const handleDeleteWorkflow = (id: string) => {
    const doomed = workflows.find((w) => w.id === id);
    if (doomed) {
      const slug =
        lastSyncedSlugByIdRef.current.get(id) ?? getWorkflowSlug(doomed);
      lastSyncedSlugByIdRef.current.delete(id);
      if (providerHealth.apiProxyAvailable !== false) {
        void fetch(apiUrl(`/api/a2a/crews/${slug}`), { method: "DELETE" }).catch(
          () => {}
        );
      }
    }
    setWorkflows((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (id === activeWorkflowId && next.length > 0) {
        setActiveWorkflowId(next[0].id);
      }
      return next;
    });
  };

  const handleLoadStarter = (starter: Workflow) => {
    const clone: Workflow = {
      ...starter,
      id: `crew-${Date.now()}`,
      updatedAt: new Date().toISOString(),
      nodes: starter.nodes.map((n) => ({ ...n, data: { ...n.data } })),
      edges: starter.edges.map((e) => ({ ...e })),
    };
    setWorkflows((prev) => [clone, ...prev]);
    handleSelectWorkflow(clone.id);
  };

  const handleImportWorkflow = (imported: Workflow) => {
    setWorkflows((prev) => [imported, ...prev]);
    handleSelectWorkflow(imported.id);
  };

  const hasAnyRunResults = Object.keys(runStates).length > 0;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 sm:gap-8 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setView("canvas")}
          className="font-display text-sm font-bold tracking-tight whitespace-nowrap shrink-0 text-slate-900 focus-visible:outline-none sm:text-base dark:text-slate-100"
        >
          Relay Studio
        </button>

        {/* Zone 2: Concise Single-Line Navigation Links */}
        <nav className="flex min-w-0 items-center gap-4 overflow-x-auto text-xs font-medium sm:gap-7 sm:text-sm">
          {(
            [
              { id: "canvas", label: "Canvas" },
              { id: "workflows", label: "Workflows" },
              { id: "execution", label: "Execution" },
              { id: "export", label: "Export Code" },
            ] as const
          ).map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`relative py-4 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none ${
                  active
                    ? "text-slate-900 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Execution Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleRetryFailed}
            disabled={isRunning || failedNodeCount === 0}
            title={
              failedNodeCount > 0
                ? `Retry ${failedNodeCount} failed ${failedNodeCount === 1 ? "node" : "nodes"}`
                : "No failed nodes to retry"
            }
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-45 ${
              failedNodeCount > 0 && !isRunning
                ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
                : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {failedNodeCount > 0 ? `Retry (${failedNodeCount})` : "Retry"}
          </button>
          <button
            type="button"
            onClick={handleRunCrew}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              isRunning
                ? "bg-amber-600 text-white hover:bg-amber-700"
                : "bg-blue-600 text-white hover:bg-blue-700"
            }`}
          >
            {isRunning ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Run
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                Run Crew
              </>
            )}
          </button>
        </div>
      </header>

      {/* Non-blocking Feedback Toast */}
      {notice && (
        <div className="fixed right-6 bottom-5 z-50 flex max-w-md items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {notice.type === "error" && (
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          )}
          {notice.type === "success" && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <span className="flex-1 text-slate-700 dark:text-slate-200">
            {notice.text}
          </span>
          {notice.type === "success" && view !== "execution" && (
            <button
              type="button"
              onClick={() => {
                setView("execution");
                setNotice(null);
              }}
              className="shrink-0 font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              View Output
            </button>
          )}
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Viewport */}
      {view === "canvas" && (
        <div className="relative flex flex-1 overflow-hidden">
          {/* Mobile / Small-Viewport Drawer Backdrop */}
          {(showPalette || showInspector) && (
            <button
              type="button"
              aria-label="Close open side panel"
              onClick={() => {
                setShowPalette(false);
                setShowInspector(false);
              }}
              className="fixed inset-0 top-14 z-30 bg-slate-950/25 backdrop-blur-[1px] lg:hidden"
            />
          )}

          {showPalette && (
            <div className="absolute inset-y-0 left-0 z-40 h-full shadow-xl lg:static lg:z-auto lg:shadow-none">
              <NodePalette
                onQuickAdd={handleQuickAdd}
                onClose={() => setShowPalette(false)}
              />
            </div>
          )}

          <WorkflowCanvas
            workflow={activeWorkflow}
            nodes={activeWorkflow.nodes}
            edges={activeWorkflow.edges}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            runStates={runStates}
            isDark={isDark}
            fontSize={fontSize}
            githubUrl={githubUrl}
            showPalette={showPalette}
            showInspector={showInspector}
            onTogglePalette={() => setShowPalette((v) => !v)}
            onToggleInspector={() => setShowInspector((v) => !v)}
            onFontSizeChange={setFontSize}
            onToggleTheme={() => setIsDark((d) => !d)}
            onSelectNode={setSelectedNodeId}
            onOpenInspector={(nodeId) => {
              setSelectedEdgeId(null);
              setSelectedNodeId(nodeId);
              setShowInspector(true);
            }}
            onSelectEdge={setSelectedEdgeId}
            onMoveNode={handleMoveNode}
            onDropTemplate={handleAddNodeAt}
            onConnect={handleConnect}
            onDeleteNode={handleDeleteNode}
            onDeleteEdge={handleDeleteEdge}
            onRetryNode={handleRetryNode}
            isRunning={isRunning}
            onAutoLayout={handleAutoLayout}
          />

          {showInspector && (
            <div className="absolute inset-y-0 right-0 z-40 h-full shadow-xl lg:static lg:z-auto lg:shadow-none">
              <NodeInspector
                workflow={activeWorkflow}
                availableWorkflows={allAvailableWorkflows}
                selectedNode={selectedNode}
                runState={selectedNode ? runStates[selectedNode.id] : undefined}
                hasAnyRunResults={hasAnyRunResults}
                providerHealth={providerHealth}
                providerTokens={providerTokens}
                decisionTokens={decisionTokens}
                webhookTokens={webhookTokens}
                dynamicModels={dynamicModels}
                onTokenChange={(provider, token) =>
                  setProviderTokens((prev) => ({ ...prev, [provider]: token }))
                }
                onDecisionTokenChange={(engine, token) =>
                  setDecisionTokens((prev) => ({ ...prev, [engine]: token }))
                }
                onWebhookTokenChange={(nodeId, token) =>
                  setWebhookTokens((prev) => ({ ...prev, [nodeId]: token }))
                }
                onModelsRefreshed={(provider, models) =>
                  setDynamicModels((prev) => ({ ...prev, [provider]: models }))
                }
                onUpdateNode={handleUpdateNode}
                onDeleteNode={handleDeleteNode}
                onDeselect={() => setSelectedNodeId(null)}
                onHidePanel={() => setShowInspector(false)}
                onUpdateWorkflow={(patch) =>
                  updateActiveWorkflow((wf) => ({ ...wf, ...patch }))
                }
                onSyncA2A={syncCrewToA2A}
                onClearRunResults={() => {
                  setRunStates({});
                  setExecutionLogs([]);
                }}
                onRetryNode={handleRetryNode}
                isRunning={isRunning}
                activeTab={inspectorTab}
                onTabChange={setInspectorTab}
                outputNav={{
                  current: currentOutputNavIndex >= 0 ? currentOutputNavIndex + 1 : 0,
                  total: outputNavigableNodes.length,
                  onPrev: () => handleNavigateNodeOutput("prev"),
                  onNext: () => handleNavigateNodeOutput("next"),
                }}
              />
            </div>
          )}
        </div>
      )}

      {view === "workflows" && (
        <TemplatesView
          workflows={workflows}
          activeWorkflowId={activeWorkflow.id}
          fontSize={fontSize}
          onFontSizeChange={setFontSize}
          onSelectWorkflow={handleSelectWorkflow}
          onCreateBlank={handleCreateBlank}
          onDuplicateWorkflow={handleDuplicateWorkflow}
          onDeleteWorkflow={handleDeleteWorkflow}
          onImportWorkflow={handleImportWorkflow}
          onLoadStarter={handleLoadStarter}
        />
      )}

      {view === "execution" && (
        <ExecutionPanel
          logs={executionLogs}
          isRunning={isRunning}
          fontSize={fontSize}
          onFontSizeChange={setFontSize}
          onRunCrew={handleRunCrew}
          onRetryNode={handleRetryNode}
          onSelectNode={(nodeId) => {
            setSelectedNodeId(nodeId);
            setShowInspector(true);
            setInspectorTab("output");
            setView("canvas");
          }}
        />
      )}

      {view === "export" && (
        <CodeExportView
          workflow={activeWorkflow}
          fontSize={fontSize}
          githubUrl={githubUrl}
          onGithubUrlChange={setGithubUrl}
          onFontSizeChange={setFontSize}
        />
      )}
    </div>
  );
}
