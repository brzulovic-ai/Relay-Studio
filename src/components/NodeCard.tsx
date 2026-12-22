import React, { useEffect, useRef } from "react";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ClipboardList,
  Code2,
  FileOutput,
  GitBranch,
  GitMerge,
  Loader2,
  PlaySquare,
  RotateCcw,
  Scale,
  Trash2,
  Webhook,
} from "lucide-react";
import type { NodeRunState, NodeType, WorkflowNode } from "../types/workflow";

interface NodeCardProps {
  node: WorkflowNode;
  selected: boolean;
  runState?: NodeRunState;
  resolvedModelLabel?: string;
  isConnectingTarget: boolean;
  onSelect: (nodeId: string) => void;
  onDoubleClick?: (nodeId: string) => void;
  onStartDrag: (e: React.PointerEvent, nodeId: string) => void;
  onStartConnect: (e: React.PointerEvent, nodeId: string) => void;
  onCompleteConnect: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  onRetry?: (nodeId: string) => void;
  isRunning?: boolean;
  onSizeChange: (nodeId: string, size: { width: number; height: number }) => void;
}

const NODE_TYPE_META: Record<
  NodeType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    iconColor: string;
  }
> = {
  input: {
    label: "Input",
    icon: PlaySquare,
    iconBg: "bg-slate-100 dark:bg-slate-800",
    iconColor: "text-slate-700 dark:text-slate-200",
  },
  agent: {
    label: "Agent",
    icon: Bot,
    iconBg: "bg-blue-50 dark:bg-blue-950/60",
    iconColor: "text-blue-600 dark:text-blue-400",
  },
  task: {
    label: "Task",
    icon: ClipboardList,
    iconBg: "bg-indigo-50 dark:bg-indigo-950/60",
    iconColor: "text-indigo-600 dark:text-indigo-400",
  },
  gate: {
    label: "Gate",
    icon: GitBranch,
    iconBg: "bg-amber-50 dark:bg-amber-950/60",
    iconColor: "text-amber-600 dark:text-amber-400",
  },
  decision: {
    label: "Decision",
    icon: Scale,
    iconBg: "bg-violet-50 dark:bg-violet-950/60",
    iconColor: "text-violet-600 dark:text-violet-400",
  },
  subworkflow: {
    label: "Sub-Workflow",
    icon: GitMerge,
    iconBg: "bg-teal-50 dark:bg-teal-950/60",
    iconColor: "text-teal-600 dark:text-teal-400",
  },
  webhook: {
    label: "Webhook",
    icon: Webhook,
    iconBg: "bg-sky-50 dark:bg-sky-950/60",
    iconColor: "text-sky-600 dark:text-sky-400",
  },
  code: {
    label: "Code",
    icon: Code2,
    iconBg: "bg-fuchsia-50 dark:bg-fuchsia-950/60",
    iconColor: "text-fuchsia-600 dark:text-fuchsia-400",
  },
  output: {
    label: "Output",
    icon: FileOutput,
    iconBg: "bg-emerald-50 dark:bg-emerald-950/60",
    iconColor: "text-emerald-600 dark:text-emerald-400",
  },
};

export const NODE_WIDTH = 268;

export const NodeCard: React.FC<NodeCardProps> = ({
  node,
  selected,
  runState,
  resolvedModelLabel,
  isConnectingTarget,
  onSelect,
  onDoubleClick,
  onStartDrag,
  onStartConnect,
  onCompleteConnect,
  onDelete,
  onRetry,
  isRunning = false,
  onSizeChange,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const meta = NODE_TYPE_META[node.type];
  const Icon = meta.icon;

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;

    const measure = () => {
      onSizeChange(node.id, {
        width: el.offsetWidth || NODE_WIDTH,
        height: el.offsetHeight || 136,
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [node.id, node.data, resolvedModelLabel, runState?.status, onSizeChange]);

  const hasInputPort = node.type !== "input";
  const hasOutputPort = node.type !== "output";

  const toolCount = node.data.tools?.length ?? 0;

  const metadataParts = [meta.label];
  if (node.type === "input") {
    if (node.data.variableName) {
      metadataParts.push(`{{${node.data.variableName}}}`);
    }
    if (resolvedModelLabel) {
      metadataParts.push(resolvedModelLabel);
    }
  } else if (resolvedModelLabel) {
    metadataParts.push(resolvedModelLabel);
  }
  if (toolCount > 0) {
    metadataParts.push(`${toolCount} ${toolCount === 1 ? "tool" : "tools"}`);
  }

  const previewText =
    node.type === "input"
      ? node.data.inputValue || "Configure workflow starting input"
      : node.type === "gate"
        ? node.data.branchCriteria || "Review upstream output criteria"
        : node.type === "decision"
          ? (() => {
              const qs = node.data.decisionQuestions ?? [];
              if (qs.length === 0) return "Add noul, choice, or score questions";
              const thresholdPct = Math.round((node.data.decisionThreshold ?? 0.7) * 100);
              const mode = node.data.decisionExecutionMode ?? "parallel";
              const keys = qs.map((q) => q.key).slice(0, 3).join(", ");
              return `${qs.length} ${qs.length === 1 ? "question" : "questions"} (${keys}${qs.length > 3 ? ", …" : ""}) · ${mode} · min ${thresholdPct}%`;
            })()
          : node.type === "subworkflow"
            ? (() => {
                const target = node.data.subWorkflowName || "Select target workflow";
                const bindings = node.data.variableBindings ?? [];
                const bindLabel =
                  bindings.length > 0
                    ? ` · ${bindings.map((b) => `{{${b.targetVar}}}`).slice(0, 2).join(", ")}${bindings.length > 2 ? ", …" : ""}`
                    : "";
                const outLabel = node.data.outputVariableName
                  ? ` -> {{${node.data.outputVariableName}}}`
                  : "";
                return `${target}${bindLabel}${outLabel}`;
              })()
            : node.type === "webhook"
              ? (() => {
                  const method = node.data.webhookMethod ?? "POST";
                  const url = node.data.webhookUrl?.trim();
                  const outLabel = node.data.outputVariableName
                    ? ` -> {{${node.data.outputVariableName}}}`
                    : "";
                  return url ? `${method} ${url}${outLabel}` : `${method} · Set webhook URL`;
                })()
              : node.type === "code"
                ? (() => {
                    const src = (node.data.codeSource ?? "")
                      .split("\n")
                      .map((l) => l.trim())
                      .find((l) => l && !l.startsWith("//"));
                    const outLabel = node.data.outputVariableName
                      ? ` -> {{${node.data.outputVariableName}}}`
                      : "";
                    return src ? `${src}${outLabel}` : "JavaScript transform over input & vars";
                  })()
                : node.data.role || node.data.taskPrompt || node.data.goal || "Configure node prompt";

  const status = runState?.status ?? "idle";

  return (
    <div
      ref={cardRef}
      style={{
        width: NODE_WIDTH,
        transform: `translate3d(${node.position.x}px, ${node.position.y}px, 0)`,
      }}
      className={`group absolute top-0 left-0 select-none rounded-xl border bg-white transition-shadow duration-150 dark:bg-slate-900 ${
        selected
          ? "z-20 border-blue-600 shadow-md ring-2 ring-blue-600/15 dark:border-blue-500 dark:ring-blue-500/20"
          : status === "running"
            ? "z-10 border-amber-500 shadow-sm dark:border-amber-500"
            : status === "error"
              ? "z-10 border-red-500 shadow-sm dark:border-red-500"
              : "z-10 border-slate-200 shadow-xs hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700"
      }`}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect(node.id);
        onStartDrag(e, node.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onSelect(node.id);
        onDoubleClick?.(node.id);
      }}
    >
      {/* Input Port (Left) */}
      {hasInputPort && (
        <button
          type="button"
          aria-label={`Connect into ${node.data.title}`}
          data-port="input"
          data-node-id={node.id}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => {
            e.stopPropagation();
            onCompleteConnect(node.id);
          }}
          className={`absolute top-1/2 -left-2.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full border transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            isConnectingTarget
              ? "scale-125 border-blue-600 bg-blue-600 text-white shadow-sm"
              : "border-slate-300 bg-white hover:scale-110 hover:border-blue-600 dark:border-slate-600 dark:bg-slate-900 dark:hover:border-blue-400"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isConnectingTarget
                ? "bg-white"
                : "bg-slate-400 dark:bg-slate-500"
            }`}
          />
        </button>
      )}

      {/* Output Port (Right) */}
      {hasOutputPort && (
        <button
          type="button"
          aria-label={`Drag connection from ${node.data.title}`}
          data-port="output"
          data-node-id={node.id}
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartConnect(e, node.id);
          }}
          className="absolute top-1/2 -right-2.5 flex h-5 w-5 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full border border-slate-300 bg-white transition-transform duration-150 hover:scale-115 hover:border-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-600 dark:bg-slate-900 dark:hover:border-blue-400"
          title="Drag to another node's input port"
        >
          <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" />
        </button>
      )}

      {/* Card Inner Layout */}
      <div className="cursor-grab p-4 active:cursor-grabbing">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconBg} ${meta.iconColor}`}
            >
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {node.data.title}
              </h3>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {metadataParts.join(" · ")}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label={`Delete ${node.data.title}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(node.id);
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-0 transition-opacity hover:bg-slate-100 hover:text-red-600 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 group-hover:opacity-100 dark:hover:bg-slate-800 dark:hover:text-red-400"
            title="Remove node"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {previewText}
        </p>

        {/* Live Execution Footer (only when running, completed, or error) */}
        {status !== "idle" && (
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
            {status === "queued" && (
              <span className="text-slate-500 dark:text-slate-400">
                Queued for execution
              </span>
            )}
            {status === "running" && (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running step
              </span>
            )}
            {status === "completed" && (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Completed
              </span>
            )}
            {status === "error" && (
              <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400">
                <AlertCircle className="h-3.5 w-3.5" />
                Failed
              </span>
            )}

            <div className="flex items-center gap-2">
              {typeof runState?.durationMs === "number" && (
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {(runState.durationMs / 1000).toFixed(1)}s
                </span>
              )}
              {onRetry && (status === "error" || status === "completed") && (
                <button
                  type="button"
                  disabled={isRunning}
                  aria-label={`Retry ${node.data.title}`}
                  title="Retry node"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRetry(node.id);
                  }}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                    status === "error"
                      ? "bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-900/50"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  }`}
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
