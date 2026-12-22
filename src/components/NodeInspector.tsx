import React, { useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  PanelRightClose,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_PROVIDER_CONFIG,
  TOOL_OPTIONS,
  type ProviderModelOption,
} from "../data/presets";
import type {
  AgentTool,
  CrewProcess,
  ExecutionMode,
  NodeData,
  NodeRunState,
  ProviderConfig,
  Workflow,
  WorkflowNode,
} from "../types/workflow";
import { apiUrl } from "../utils/api";
import { getWorkflowSlug, sanitizeCrewSlugInput } from "../utils/slug";
import { resolveNodeProviderConfig } from "../utils/workflowEngine";
import {
  DecisionConfigSection,
  DecisionResultsView,
} from "./DecisionConfigSection";
import {
  ProviderConfigSection,
  type DecisionTokens,
  type ProviderHealth,
  type ProviderTokens,
} from "./ProviderConfigSection";
import { CodeConfigSection } from "./CodeConfigSection";
import { SubWorkflowConfigSection } from "./SubWorkflowConfigSection";
import { WebhookConfigSection } from "./WebhookConfigSection";

interface NodeInspectorProps {
  workflow: Workflow;
  availableWorkflows?: Workflow[];
  selectedNode: WorkflowNode | null;
  runState?: NodeRunState;
  hasAnyRunResults: boolean;
  providerHealth?: ProviderHealth;
  providerTokens?: ProviderTokens;
  decisionTokens?: DecisionTokens;
  webhookTokens?: Record<string, string>;
  dynamicModels?: Partial<Record<"groq" | "litellm", ProviderModelOption[]>>;
  onTokenChange?: (provider: "groq" | "litellm", token: string) => void;
  onDecisionTokenChange?: (engine: "jev" | "laya", token: string) => void;
  onWebhookTokenChange?: (nodeId: string, token: string) => void;
  onModelsRefreshed?: (
    provider: "groq" | "litellm",
    models: ProviderModelOption[]
  ) => void;
  onUpdateNode: (nodeId: string, patch: Partial<NodeData>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeselect: () => void;
  onHidePanel?: () => void;
  onUpdateWorkflow: (patch: Partial<Workflow>) => void;
  onSyncA2A?: (
    workflow: Workflow,
    previousSlug?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearRunResults: () => void;
  onRetryNode?: (nodeId: string) => void;
  isRunning?: boolean;
  activeTab?: "config" | "output";
  onTabChange?: (tab: "config" | "output") => void;
  outputNav?: {
    current: number;
    total: number;
    onPrev: () => void;
    onNext: () => void;
  };
}

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  workflow,
  availableWorkflows = [],
  selectedNode,
  runState,
  hasAnyRunResults,
  providerHealth,
  providerTokens,
  decisionTokens,
  webhookTokens,
  dynamicModels,
  onTokenChange,
  onDecisionTokenChange,
  onWebhookTokenChange,
  onModelsRefreshed,
  onUpdateNode,
  onDeleteNode,
  onDeselect,
  onHidePanel,
  onUpdateWorkflow,
  onSyncA2A,
  onClearRunResults,
  onRetryNode,
  isRunning = false,
  activeTab,
  onTabChange,
  outputNav,
}) => {
  const [internalTab, setInternalTab] = useState<"config" | "output">("config");
  const tab = activeTab ?? internalTab;
  const setTab = (next: "config" | "output") => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [copied, setCopied] = useState(false);
  const [a2aCopiedKey, setA2aCopiedKey] = useState<string | null>(null);
  const [a2aSyncState, setA2aSyncState] = useState<{
    status: "idle" | "saving" | "saved" | "error";
    message?: string;
  }>({ status: "idle" });

  const crewProviderConfig: ProviderConfig =
    workflow.defaultProviderConfig ?? DEFAULT_PROVIDER_CONFIG;

  const handleCopyOutput = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  if (!selectedNode) {
    const agentCount = workflow.nodes.filter((n) => n.type === "agent").length;
    const taskCount = workflow.nodes.filter((n) => n.type === "task").length;

    return (
      <aside className="flex h-full w-[340px] max-w-[90vw] shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 xl:w-[356px]">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Crew Configuration
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Default provider, model parameters, and workflow settings
            </p>
          </div>
          {onHidePanel && (
            <button
              type="button"
              onClick={onHidePanel}
              aria-label="Hide Crew Configuration"
              title="Hide Crew Configuration"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Provider & Model Config / Params Section */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <h3 className="mb-3 font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
              Provider &amp; Model Config
            </h3>
            <ProviderConfigSection
              idPrefix="crew"
              value={crewProviderConfig}
              providerHealth={providerHealth}
              providerTokens={providerTokens}
              dynamicModels={dynamicModels}
              onTokenChange={onTokenChange}
              onModelsRefreshed={onModelsRefreshed}
              onChange={(next) =>
                onUpdateWorkflow({ defaultProviderConfig: next })
              }
            />
          </div>

          <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div>
              <label
                htmlFor="crew-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Crew Name
              </label>
              <input
                id="crew-name"
                type="text"
                value={workflow.name}
                onChange={(e) => onUpdateWorkflow({ name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="crew-desc"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Description
              </label>
              <textarea
                id="crew-desc"
                rows={2}
                value={workflow.description}
                onChange={(e) =>
                  onUpdateWorkflow({ description: e.target.value })
                }
                className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Orchestration Process
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(["sequential", "hierarchical"] as CrewProcess[]).map(
                  (proc) => (
                    <button
                      key={proc}
                      type="button"
                      onClick={() => onUpdateWorkflow({ process: proc })}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                        workflow.process === proc
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      {proc}
                    </button>
                  )
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {workflow.process === "sequential"
                  ? "Nodes execute deterministically along your directed graph edges."
                  : "Agents align around the shared Crew Objective with delegation enabled."}
              </p>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Branch Execution
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(["sequential", "parallel"] as ExecutionMode[]).map((mode) => {
                  const activeMode = workflow.executionMode ?? "sequential";
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateWorkflow({ executionMode: mode })}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                        activeMode === mode
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {(workflow.executionMode ?? "sequential") === "parallel"
                  ? "Independent fan-out branches in the same wave run concurrently."
                  : "Nodes run strictly one at a time in topological order."}
              </p>
            </div>

            {(() => {
              const effectiveSlug = getWorkflowSlug(workflow);
              const origin =
                typeof window !== "undefined" ? window.location.origin : "";
              const cardPath = apiUrl(`/api/a2a/${effectiveSlug}/.well-known/agent.json`);
              const rpcPath = apiUrl(`/api/a2a/${effectiveSlug}`);
              const cardUrl = `${origin}${cardPath}`;
              const rpcUrl = `${origin}${rpcPath}`;

              const copyEndpoint = async (key: string, val: string) => {
                try {
                  await navigator.clipboard.writeText(val);
                  setA2aCopiedKey(key);
                  setTimeout(() => setA2aCopiedKey(null), 1500);
                } catch {
                  // Ignore clipboard errors
                }
              };

              const handleSync = async () => {
                if (!onSyncA2A) return;
                setA2aSyncState({ status: "saving" });
                const res = await onSyncA2A({ ...workflow, slug: effectiveSlug });
                if (res.ok) {
                  setA2aSyncState({
                    status: "saved",
                    message: `Live at /api/a2a/${effectiveSlug}`,
                  });
                } else {
                  setA2aSyncState({
                    status: "error",
                    message: res.error || "Failed to sync Crew.",
                  });
                }
              };

              return (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      A2A API Endpoint
                    </span>
                    <button
                      type="button"
                      disabled={!onSyncA2A || a2aSyncState.status === "saving"}
                      onClick={handleSync}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {a2aSyncState.status === "saving"
                        ? "Syncing..."
                        : "Sync Route"}
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="crew-a2a-slug"
                      className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Slug Name
                    </label>
                    <input
                      id="crew-a2a-slug"
                      type="text"
                      value={workflow.slug ?? effectiveSlug}
                      onChange={(e) => {
                        const sanitized = sanitizeCrewSlugInput(e.target.value);
                        onUpdateWorkflow({ slug: sanitized });
                        setA2aSyncState({ status: "idle" });
                      }}
                      placeholder="my-crew-slug"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="min-w-0">
                        <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Agent Card (GET)
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-800 dark:text-slate-200">
                          {cardPath}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyEndpoint("card", cardUrl)}
                        aria-label="Copy Agent Card URL"
                        className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {a2aCopiedKey === "card" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="min-w-0">
                        <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          JSON-RPC 2.0 (POST)
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-800 dark:text-slate-200">
                          {rpcPath}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyEndpoint("rpc", rpcUrl)}
                        aria-label="Copy A2A RPC URL"
                        className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {a2aCopiedKey === "rpc" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {a2aSyncState.status === "saved" && (
                    <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      {a2aSyncState.message}
                    </p>
                  )}
                  {a2aSyncState.status === "error" && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">
                      {a2aSyncState.message}
                    </p>
                  )}
                </div>
              );
            })()}

            <div>
              <label
                htmlFor="crew-goal"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Shared Crew Objective
              </label>
              <textarea
                id="crew-goal"
                rows={3}
                value={workflow.crewGoal}
                onChange={(e) => onUpdateWorkflow({ crewGoal: e.target.value })}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="mb-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Workflow Summary
            </h3>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-slate-500 dark:text-slate-400">Total Nodes</dt>
              <dd className="text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {workflow.nodes.length}
              </dd>
              <dt className="text-slate-500 dark:text-slate-400">Connections</dt>
              <dd className="text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {workflow.edges.length}
              </dd>
              <dt className="text-slate-500 dark:text-slate-400">Agents</dt>
              <dd className="text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {agentCount}
              </dd>
              <dt className="text-slate-500 dark:text-slate-400">Task Steps</dt>
              <dd className="text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {taskCount}
              </dd>
            </dl>
          </div>

          {hasAnyRunResults && (
            <button
              type="button"
              onClick={onClearRunResults}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Clear Last Execution State
            </button>
          )}
        </div>
      </aside>
    );
  }

  const incomingCount = workflow.edges.filter(
    (e) => e.target === selectedNode.id
  ).length;
  const outgoingCount = workflow.edges.filter(
    (e) => e.source === selectedNode.id
  ).length;

  const activeTools = selectedNode.data.tools ?? [];
  const inheritsCrewDefault = selectedNode.data.useCrewDefault !== false;
  const resolvedConfig = resolveNodeProviderConfig(selectedNode, workflow);

  const toggleTool = (toolId: AgentTool) => {
    const next = activeTools.includes(toolId)
      ? activeTools.filter((t) => t !== toolId)
      : [...activeTools, toolId];
    onUpdateNode(selectedNode.id, { tools: next });
  };

  return (
    <aside className="flex h-full w-[340px] max-w-[90vw] shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 xl:w-[356px]">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {selectedNode.data.title}
          </h2>
          <p className="mt-0.5 text-xs capitalize text-slate-500 dark:text-slate-400">
            {selectedNode.type} · {incomingCount} in · {outgoingCount} out
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onDeselect}
            aria-label="Back to Crew Configuration"
            title="Back to Crew Configuration"
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
          {onHidePanel && (
            <button
              type="button"
              onClick={onHidePanel}
              aria-label="Hide panel"
              title="Hide panel"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab("config")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "config"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            }`}
          >
            Configure
          </button>
          <button
            type="button"
            onClick={() => setTab("output")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "output"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            }`}
          >
            Node Output
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5">
        {tab === "output" ? (
          <div className="space-y-3">
            {/* Prev / Next Output Navigation (k / j) + Retry */}
            {(outputNav || onRetryNode) && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/60">
                {outputNav && outputNav.total > 0 ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={outputNav.onPrev}
                      disabled={outputNav.total <= 1}
                      title="Previous node output (k)"
                      aria-label="Previous node output"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[3.25rem] text-center font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {outputNav.current > 0 ? outputNav.current : "–"} / {outputNav.total}
                    </span>
                    <button
                      type="button"
                      onClick={outputNav.onNext}
                      disabled={outputNav.total <= 1}
                      title="Next node output (j)"
                      aria-label="Next node output"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <span className="ml-1 hidden font-mono text-[10px] text-slate-400 sm:inline">
                      k / j
                    </span>
                  </div>
                ) : (
                  <div />
                )}

                {onRetryNode && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => onRetryNode(selectedNode.id)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {runState?.status === "running" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3 w-3" />
                    )}
                    {runState?.status === "idle" || !runState ? "Run Node" : "Retry"}
                  </button>
                )}
              </div>
            )}

            {!runState || runState.status === "idle" ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                No execution output yet. Click Run Crew in the top bar or Run Node above to execute this step.
              </div>
            ) : runState.status === "error" ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Execution Error
                </div>
                <p className="mt-1.5 leading-relaxed">{runState.error}</p>
                {onRetryNode && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => onRetryNode(selectedNode.id)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Node
                  </button>
                )}
              </div>
            ) : (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono tabular-nums">
                    {runState.provider ? `${runState.provider} / ` : ""}
                    {runState.model || "input"}
                    {typeof runState.durationMs === "number"
                      ? ` · ${(runState.durationMs / 1000).toFixed(2)}s`
                      : ""}
                  </span>
                  {runState.output && (
                    <button
                      type="button"
                      onClick={() => handleCopyOutput(runState.output!)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>
                {runState.decisionResults && runState.decisionResults.length > 0 && (
                  <div className="mb-3">
                    <DecisionResultsView
                      results={runState.decisionResults}
                      threshold={runState.decisionThreshold}
                      mode={runState.decisionExecutionMode}
                      skippedKeys={runState.decisionSkippedKeys}
                    />
                  </div>
                )}
                {runState.subWorkflowSteps &&
                  runState.subWorkflowSteps.length > 0 && (
                    <div className="mb-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                      <div className="mb-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Sub-Workflow Trace · {runState.subWorkflowSteps.length} steps
                      </div>
                      <ul className="space-y-1.5 text-[11px]">
                        {runState.subWorkflowSteps.map((step, i) => (
                          <li
                            key={i}
                            className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300"
                          >
                            <span className="truncate">
                              <span className="font-mono text-slate-400">
                                {i + 1}.
                              </span>{" "}
                              {step.nodeTitle}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums text-slate-500">
                              {step.status}
                              {typeof step.durationMs === "number"
                                ? ` · ${(step.durationMs / 1000).toFixed(1)}s`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                <div className="max-h-[460px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3.5 font-sans text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {runState.output || "Running..."}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="node-title"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Node Name
              </label>
              <input
                id="node-title"
                type="text"
                value={selectedNode.data.title}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, { title: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {selectedNode.type === "input" && (
              <>
                <div>
                  <label
                    htmlFor="var-name"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Variable Key
                  </label>
                  <input
                    id="var-name"
                    type="text"
                    value={selectedNode.data.variableName ?? "topic"}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        variableName: e.target.value.replace(/\s+/g, "_"),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="input-value"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Initial Brief / Payload
                  </label>
                  <textarea
                    id="input-value"
                    rows={5}
                    value={selectedNode.data.inputValue ?? ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        inputValue: e.target.value,
                      })
                    }
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Downstream Execution
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
                    {(["sequential", "parallel"] as ExecutionMode[]).map(
                      (mode) => {
                        const activeMode =
                          selectedNode.data.inputExecutionMode ??
                          workflow.executionMode ??
                          "sequential";
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              onUpdateNode(selectedNode.id, {
                                inputExecutionMode: mode,
                              });
                              onUpdateWorkflow({ executionMode: mode });
                            }}
                            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                              activeMode === mode
                                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      }
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {(selectedNode.data.inputExecutionMode ??
                      workflow.executionMode ??
                      "sequential") === "parallel"
                      ? "Fan-out branches downstream of this input execute concurrently in parallel waves."
                      : "Downstream nodes execute strictly one step at a time."}
                  </p>
                </div>
              </>
            )}

            {selectedNode.type === "agent" && (
              <>
                <div>
                  <label
                    htmlFor="agent-role"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Agent Role
                  </label>
                  <input
                    id="agent-role"
                    type="text"
                    value={selectedNode.data.role ?? ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, { role: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="agent-goal"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Goal
                  </label>
                  <textarea
                    id="agent-goal"
                    rows={2}
                    value={selectedNode.data.goal ?? ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, { goal: e.target.value })
                    }
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="agent-backstory"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Backstory
                  </label>
                  <textarea
                    id="agent-backstory"
                    rows={2}
                    value={selectedNode.data.backstory ?? ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        backstory: e.target.value,
                      })
                    }
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            {selectedNode.type === "task" && (
              <div>
                <label
                  htmlFor="task-role"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Assigned Persona
                </label>
                <input
                  id="task-role"
                  type="text"
                  value={selectedNode.data.role ?? ""}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, { role: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            )}

            {selectedNode.type === "decision" && (
              <DecisionConfigSection
                nodeId={selectedNode.id}
                data={selectedNode.data}
                providerHealth={providerHealth}
                decisionTokens={decisionTokens}
                onDecisionTokenChange={onDecisionTokenChange}
                onUpdate={(patch) => onUpdateNode(selectedNode.id, patch)}
              />
            )}

            {selectedNode.type === "subworkflow" && (
              <SubWorkflowConfigSection
                nodeId={selectedNode.id}
                currentWorkflowId={workflow.id}
                data={selectedNode.data}
                availableWorkflows={availableWorkflows}
                availableVariables={Array.from(
                  new Set([
                    ...workflow.nodes
                      .filter((n) => n.type === "input" && n.data.variableName)
                      .map((n) => n.data.variableName!),
                    ...workflow.nodes
                      .filter(
                        (n) =>
                          n.type === "subworkflow" &&
                          n.id !== selectedNode.id &&
                          n.data.outputVariableName
                      )
                      .map((n) => n.data.outputVariableName!),
                  ])
                )}
                onUpdate={(patch) => onUpdateNode(selectedNode.id, patch)}
              />
            )}

            {selectedNode.type === "webhook" && (
              <WebhookConfigSection
                nodeId={selectedNode.id}
                data={selectedNode.data}
                availableVariables={Array.from(
                  new Set([
                    ...workflow.nodes
                      .filter((n) => n.type === "input" && n.data.variableName)
                      .map((n) => n.data.variableName!),
                    ...workflow.nodes
                      .filter(
                        (n) =>
                          (n.type === "subworkflow" ||
                            n.type === "webhook" ||
                            n.type === "code") &&
                          n.id !== selectedNode.id &&
                          n.data.outputVariableName
                      )
                      .map((n) => n.data.outputVariableName!),
                  ])
                )}
                bearerToken={webhookTokens?.[selectedNode.id] ?? ""}
                onBearerTokenChange={(token) =>
                  onWebhookTokenChange?.(selectedNode.id, token)
                }
                onUpdate={(patch) => onUpdateNode(selectedNode.id, patch)}
              />
            )}

            {selectedNode.type === "code" && (
              <CodeConfigSection
                nodeId={selectedNode.id}
                data={selectedNode.data}
                availableVariables={Array.from(
                  new Set([
                    ...workflow.nodes
                      .filter((n) => n.type === "input" && n.data.variableName)
                      .map((n) => n.data.variableName!),
                    ...workflow.nodes
                      .filter(
                        (n) =>
                          (n.type === "subworkflow" ||
                            n.type === "webhook" ||
                            n.type === "code") &&
                          n.id !== selectedNode.id &&
                          n.data.outputVariableName
                      )
                      .map((n) => n.data.outputVariableName!),
                  ])
                )}
                onUpdate={(patch) => onUpdateNode(selectedNode.id, patch)}
              />
            )}

            {selectedNode.type !== "input" &&
              selectedNode.type !== "decision" &&
              selectedNode.type !== "subworkflow" &&
              selectedNode.type !== "webhook" &&
              selectedNode.type !== "code" && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Provider &amp; Params
                  </span>
                  <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNode(selectedNode.id, { useCrewDefault: true })
                      }
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        inheritsCrewDefault
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      Crew Default
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNode(selectedNode.id, {
                          useCrewDefault: false,
                          provider: resolvedConfig.provider,
                          model: resolvedConfig.model,
                          params: { ...resolvedConfig.params },
                        })
                      }
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        !inheritsCrewDefault
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      Override
                    </button>
                  </div>
                </div>

                {inheritsCrewDefault ? (
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Inheriting {crewProviderConfig.provider} ·{" "}
                    {crewProviderConfig.model}
                  </p>
                ) : (
                  <ProviderConfigSection
                    idPrefix={`node-${selectedNode.id}`}
                    value={resolvedConfig}
                    providerHealth={providerHealth}
                    providerTokens={providerTokens}
                    dynamicModels={dynamicModels}
                    onTokenChange={onTokenChange}
                    onModelsRefreshed={onModelsRefreshed}
                    onChange={(next) =>
                      onUpdateNode(selectedNode.id, {
                        useCrewDefault: false,
                        provider: next.provider,
                        model: next.model,
                        params: next.params,
                      })
                    }
                  />
                )}
              </div>
            )}

            {selectedNode.type === "gate" && (
              <div>
                <label
                  htmlFor="gate-criteria"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Review Criteria
                </label>
                <textarea
                  id="gate-criteria"
                  rows={4}
                  value={selectedNode.data.branchCriteria ?? ""}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      branchCriteria: e.target.value,
                    })
                  }
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            )}

            {(selectedNode.type === "agent" ||
              selectedNode.type === "task" ||
              selectedNode.type === "output") && (
              <>
                <div>
                  <label
                    htmlFor="task-prompt"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {selectedNode.type === "output"
                      ? "Synthesis Instructions"
                      : "Task Instructions"}
                  </label>
                  <textarea
                    id="task-prompt"
                    rows={4}
                    value={selectedNode.data.taskPrompt ?? ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        taskPrompt: e.target.value,
                      })
                    }
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="expected-output"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Expected Output Format
                  </label>
                  <textarea
                    id="expected-output"
                    rows={2}
                    value={selectedNode.data.expectedOutput ?? ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        expectedOutput: e.target.value,
                      })
                    }
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            {(selectedNode.type === "agent" || selectedNode.type === "task") && (
              <div>
                <span className="mb-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Capabilities &amp; Tools
                </span>
                <div className="space-y-1.5">
                  {TOOL_OPTIONS.map((tool) => {
                    const checked = activeTools.includes(tool.id);
                    return (
                      <label
                        key={tool.id}
                        className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTool(tool.id)}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {tool.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {tool.description}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedNode.type === "agent" && (
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-800">
                <div>
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Allow Delegation
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Enable agent handoffs in CrewAI export
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(selectedNode.data.allowDelegation)}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      allowDelegation: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
              </label>
            )}

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onDeleteNode(selectedNode.id)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove Node from Canvas
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
