import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Play,
  RotateCcw,
} from "lucide-react";
import type { ExecutionLogEntry } from "../types/workflow";
import { FontSizeControl } from "./FontSizeControl";

interface ExecutionPanelProps {
  logs: ExecutionLogEntry[];
  isRunning: boolean;
  fontSize: number;
  onFontSizeChange: (nextSize: number) => void;
  onRunCrew: () => void;
  onRetryNode?: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
}

export const ExecutionPanel: React.FC<ExecutionPanelProps> = ({
  logs,
  isRunning,
  fontSize,
  onFontSizeChange,
  onRunCrew,
  onRetryNode,
  onSelectNode,
}) => {
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeIndex = (() => {
    if (logs.length === 0) return -1;
    const found = logs.findIndex((l) => l.id === selectedLogId);
    return found >= 0 ? found : logs.length - 1;
  })();

  const activeLog = activeIndex >= 0 ? logs[activeIndex] : null;

  const stepLog = useCallback(
    (direction: "prev" | "next") => {
      if (logs.length === 0) return;
      const idx = logs.findIndex((l) => l.id === selectedLogId);
      const current = idx >= 0 ? idx : logs.length - 1;
      const nextIdx =
        direction === "next"
          ? (current + 1) % logs.length
          : (current - 1 + logs.length) % logs.length;
      setSelectedLogId(logs[nextIdx].id);
    },
    [logs, selectedLogId]
  );

  useEffect(() => {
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
        stepLog("next");
      } else if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        stepLog("prev");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepLog]);

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (logs.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-50 p-8 dark:bg-slate-950">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            No execution trace yet
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            Run your active workflow to watch each connected agent, task, and gate execute sequentially or in parallel waves and inspect every intermediate deliverable.
          </p>
          <button
            type="button"
            onClick={onRunCrew}
            disabled={isRunning}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            Run Crew Now
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Left Trace Table */}
      <div className="flex w-[440px] shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Execution Trace
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {logs.length} {logs.length === 1 ? "step" : "steps"} recorded
            </p>
          </div>
          {isRunning && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Running
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Step</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((entry, index) => {
                const isActive = activeLog?.id === entry.id;
                return (
                  <tr
                    key={entry.id}
                    onClick={() => setSelectedLogId(entry.id)}
                    className={`cursor-pointer transition-colors ${
                      isActive
                        ? "bg-blue-50/70 dark:bg-blue-950/30"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        <span className="mr-1.5 font-mono tabular-nums text-slate-400">
                          {String(index + 1).padStart(2, "0")}.
                        </span>
                        {entry.nodeTitle}
                      </div>
                      <div className="mt-0.5 capitalize text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.nodeType}
                        {entry.provider ? ` · ${entry.provider}` : ""}
                        {entry.model ? ` · ${entry.model}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {entry.status === "running" && (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Running
                        </span>
                      )}
                      {entry.status === "completed" && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Done
                        </span>
                      )}
                      {entry.status === "error" && (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Error
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {typeof entry.durationMs === "number"
                        ? `${(entry.durationMs / 1000).toFixed(2)}s`
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right Output Viewer */}
      <div className="flex flex-1 flex-col overflow-hidden p-6">
        {activeLog && (
          <div className="flex h-full flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {activeLog.nodeTitle}
                </h3>
                <p className="mt-0.5 text-xs capitalize text-slate-500 dark:text-slate-400">
                  {activeLog.nodeType}
                  {activeLog.provider ? ` · ${activeLog.provider}` : ""}
                  {activeLog.model ? ` · ${activeLog.model}` : ""}
                  {typeof activeLog.durationMs === "number"
                    ? ` · ${(activeLog.durationMs / 1000).toFixed(2)}s`
                    : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {logs.length > 1 && (
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-800/60">
                    <button
                      type="button"
                      onClick={() => stepLog("prev")}
                      title="Previous output (k)"
                      aria-label="Previous output"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[2.75rem] text-center font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {activeIndex + 1} / {logs.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepLog("next")}
                      title="Next output (j)"
                      aria-label="Next output"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <FontSizeControl
                  fontSize={fontSize}
                  onChange={onFontSizeChange}
                />
                <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-800" />
                {onRetryNode && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => onRetryNode(activeLog.nodeId)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectNode(activeLog.nodeId)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Inspect on Canvas
                </button>
                {activeLog.output && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(activeLog.id, activeLog.output || "")
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {copiedId === activeLog.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Output
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {activeLog.error ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                  {activeLog.error}
                </div>
              ) : (
                <div className="max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  {activeLog.output || "Executing agent step..."}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
