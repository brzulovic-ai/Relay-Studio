import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Plus,
  Trash2,
} from "lucide-react";
import {
  DECISION_ENGINE_CATALOG,
  DECISION_ENGINE_LIST,
} from "../data/presets";
import type {
  DecisionAnswerResult,
  DecisionEngine,
  DecisionQuestion,
  DecisionQuestionType,
  ExecutionMode,
  NodeData,
} from "../types/workflow";
import type { DecisionTokens, ProviderHealth } from "./ProviderConfigSection";

interface DecisionConfigSectionProps {
  nodeId: string;
  data: NodeData;
  providerHealth?: ProviderHealth;
  decisionTokens?: DecisionTokens;
  onDecisionTokenChange?: (engine: "jev" | "laya", token: string) => void;
  onUpdate: (patch: Partial<NodeData>) => void;
}

function sanitizeKey(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
}

function defaultQuestionForType(
  type: DecisionQuestionType,
  index: number
): DecisionQuestion {
  const key = `${type}_${index}`;
  if (type === "choice") {
    return {
      key,
      type: "choice",
      instructions: "Select the best category for this input.",
      options: {
        option_a: "First option description",
        option_b: "Second option description",
      },
    };
  }
  if (type === "score") {
    return {
      key,
      type: "score",
      instructions: "Rate this input on an ordered rubric (lowest first).",
      levels: ["Low", "Moderate", "High"],
    };
  }
  return {
    key,
    type: "noul",
    instructions: "Does the upstream input satisfy this condition?",
    trueDescription: "Yes, condition is clearly met.",
    falseDescription: "No, condition is not met.",
  };
}

export const DecisionConfigSection: React.FC<DecisionConfigSectionProps> = ({
  nodeId,
  data,
  providerHealth,
  decisionTokens,
  onDecisionTokenChange,
  onUpdate,
}) => {
  const [showToken, setShowToken] = useState(false);

  const engine: DecisionEngine = data.decisionEngine ?? "gemini-decision-2";
  const engineMeta = DECISION_ENGINE_CATALOG[engine];
  const threshold = data.decisionThreshold ?? 0.7;
  const executionMode: ExecutionMode = data.decisionExecutionMode ?? "parallel";
  const stopOnFail = Boolean(data.decisionStopOnFail);
  const questions = data.decisionQuestions ?? [];

  const isGeminiDecision =
    engine === "gemini-decision-2" || engine === "gemini-decision-1";
  const extEngine = engine === "jev" || engine === "laya" ? engine : null;
  const tokenValue = extEngine ? decisionTokens?.[extEngine] ?? "" : "";
  const defaultServerUrl =
    engine === "jev"
      ? providerHealth?.jevDefaultUrl || ""
      : engine === "laya"
        ? providerHealth?.layaDefaultUrl || "http://localhost:8000/v1/decisions"
        : "";

  const isReady = isGeminiDecision
    ? providerHealth?.gemini ?? true
    : engine === "jev"
      ? Boolean(data.decisionEndpoint?.trim() || providerHealth?.jev) &&
        Boolean(tokenValue.trim())
      : Boolean(data.decisionEndpoint?.trim() || providerHealth?.laya);

  const updateQuestion = (idx: number, patch: Partial<DecisionQuestion>) => {
    const next = questions.map((q, i) => (i === idx ? { ...q, ...patch } : q));
    onUpdate({ decisionQuestions: next });
  };

  const changeQuestionType = (idx: number, nextType: DecisionQuestionType) => {
    const current = questions[idx];
    if (!current || current.type === nextType) return;
    const base = defaultQuestionForType(nextType, idx + 1);
    updateQuestion(idx, {
      ...base,
      key: current.key,
      instructions: current.instructions,
    });
  };

  const addQuestion = (type: DecisionQuestionType) => {
    const nextIdx = questions.length + 1;
    let candidate = `${type}_q${nextIdx}`;
    let counter = nextIdx;
    const used = new Set(questions.map((q) => q.key));
    while (used.has(candidate)) {
      counter += 1;
      candidate = `${type}_q${counter}`;
    }
    const created = defaultQuestionForType(type, counter);
    created.key = candidate;
    onUpdate({ decisionQuestions: [...questions, created] });
  };

  const removeQuestion = (idx: number) => {
    onUpdate({ decisionQuestions: questions.filter((_, i) => i !== idx) });
  };

  const updateChoiceOption = (
    qIdx: number,
    oldKey: string,
    newKey: string,
    newDesc: string
  ) => {
    const q = questions[qIdx];
    if (!q) return;
    const entries = Object.entries(q.options ?? {});
    const updated: Record<string, string> = {};
    for (const [k, v] of entries) {
      if (k === oldKey) {
        updated[newKey] = newDesc;
      } else {
        updated[k] = v;
      }
    }
    updateQuestion(qIdx, { options: updated });
  };

  const addChoiceOption = (qIdx: number) => {
    const q = questions[qIdx];
    if (!q) return;
    const opts = { ...(q.options ?? {}) };
    let n = Object.keys(opts).length + 1;
    while (opts[`option_${n}`] !== undefined) n += 1;
    opts[`option_${n}`] = "";
    updateQuestion(qIdx, { options: opts });
  };

  const removeChoiceOption = (qIdx: number, optKey: string) => {
    const q = questions[qIdx];
    if (!q) return;
    const opts = { ...(q.options ?? {}) };
    delete opts[optKey];
    updateQuestion(qIdx, { options: opts });
  };

  const updateLevel = (qIdx: number, lvlIdx: number, value: string) => {
    const q = questions[qIdx];
    if (!q) return;
    const levels = [...(q.levels ?? [])];
    levels[lvlIdx] = value;
    updateQuestion(qIdx, { levels });
  };

  const addLevel = (qIdx: number) => {
    const q = questions[qIdx];
    if (!q) return;
    const levels = [...(q.levels ?? []), "New rubric level"];
    updateQuestion(qIdx, { levels });
  };

  const removeLevel = (qIdx: number, lvlIdx: number) => {
    const q = questions[qIdx];
    if (!q) return;
    const levels = (q.levels ?? []).filter((_, i) => i !== lvlIdx);
    updateQuestion(qIdx, { levels });
  };

  return (
    <div className="space-y-4">
      {/* Engine Selector */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="mb-2 flex items-center justify-between gap-2">
          <label
            htmlFor={`dec-engine-${nodeId}`}
            className="text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            Decision Engine (System 1)
          </label>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            0 prose tokens
          </span>
        </div>

        <select
          id={`dec-engine-${nodeId}`}
          value={engine}
          onChange={(e) => {
            const nextEngine = e.target.value as DecisionEngine;
            const nextMeta = DECISION_ENGINE_CATALOG[nextEngine];
            const patch: Partial<NodeData> = { decisionEngine: nextEngine };
            if (nextMeta.requiresEndpoint && !data.decisionEndpoint && nextMeta.defaultEndpoint) {
              patch.decisionEndpoint = nextMeta.defaultEndpoint;
            }
            onUpdate(patch);
          }}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          {DECISION_ENGINE_LIST.map((def) => (
            <option key={def.id} value={def.id}>
              {def.label} — {def.vendor}
            </option>
          ))}
        </select>

        <div className="mt-2 flex items-start gap-1.5 text-[11px]">
          {isReady ? (
            <>
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="text-slate-500 dark:text-slate-400">
                {engineMeta.summary}
              </span>
            </>
          ) : (
            <>
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="text-amber-700 dark:text-amber-400">
                {isGeminiDecision
                  ? "GEMINI_API_KEY not set on server (required for v1beta Decisions API)."
                  : engine === "jev"
                    ? "Enter your Jev (TypeSafe AI) endpoint URL and Bearer key below."
                    : "Enter your self-hosted Laya decision endpoint URL below."}
              </span>
            </>
          )}
        </div>

        {/* Endpoint & Bearer Key ONLY for external engines (Jev / Laya) */}
        {extEngine && (
          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div>
              <label
                htmlFor={`dec-endpoint-${nodeId}`}
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {engine === "jev" ? "Jev API Endpoint URL" : "Laya Server Endpoint URL"}
              </label>
              <input
                id={`dec-endpoint-${nodeId}`}
                type="url"
                value={data.decisionEndpoint ?? ""}
                onChange={(e) => onUpdate({ decisionEndpoint: e.target.value })}
                placeholder={
                  defaultServerUrl ||
                  (engine === "jev"
                    ? "https://api.typesafe.ai/v1/decisions"
                    : "http://localhost:8000/v1/decisions")
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor={`dec-token-${nodeId}`}
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {engine === "jev" ? "Jev Bearer API Key" : "Laya Bearer Key (optional)"}
              </label>
              <div className="relative">
                <input
                  id={`dec-token-${nodeId}`}
                  type={showToken ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={tokenValue}
                  onChange={(e) => onDecisionTokenChange?.(extEngine, e.target.value)}
                  placeholder={
                    engine === "jev"
                      ? "ts_... (session memory only)"
                      : "Optional auth token"
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? "Hide bearer key" : "Show bearer key"}
                  className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showToken ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Held in session memory only and forwarded via Authorization: Bearer.
              </p>
            </div>
          </div>
        )}

        {/* Confidence Threshold */}
        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="mb-1 flex items-center justify-between text-xs">
            <label
              htmlFor={`dec-threshold-${nodeId}`}
              className="text-slate-700 dark:text-slate-300"
            >
              Confidence Threshold
            </label>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {Math.round(threshold * 100)}%
            </span>
          </div>
          <input
            id={`dec-threshold-${nodeId}`}
            type="range"
            min={0.5}
            max={0.95}
            step={0.05}
            value={threshold}
            onChange={(e) =>
              onUpdate({ decisionThreshold: Number(e.target.value) })
            }
            className="w-full accent-violet-600"
          />
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Answers below threshold are flagged REVIEW instead of PASS.
          </p>
        </div>

        {/* Parallel / Sequential Execution Mode */}
        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <span className="mb-1.5 block text-xs text-slate-700 dark:text-slate-300">
            Question Evaluation
          </span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            {(["parallel", "sequential"] as ExecutionMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdate({ decisionExecutionMode: mode })}
                className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium capitalize transition-colors ${
                  executionMode === mode
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {executionMode === "parallel"
              ? "All questions are scored together in one batched call (fastest, independent)."
              : "Questions run in order, passing each prior answer as context to the next."}
          </p>
          {executionMode === "sequential" && (
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={stopOnFail}
                onChange={(e) =>
                  onUpdate({ decisionStopOnFail: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 accent-violet-600 dark:border-slate-600"
              />
              Stop on first REVIEW (below threshold)
            </label>
          )}
        </div>
      </div>

      {/* Extra Context Instructions */}
      <div>
        <label
          htmlFor={`dec-context-${nodeId}`}
          className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
        >
          Additional Evaluation Context (optional)
        </label>
        <textarea
          id={`dec-context-${nodeId}`}
          rows={2}
          value={data.taskPrompt ?? ""}
          onChange={(e) => onUpdate({ taskPrompt: e.target.value })}
          placeholder="Optional policy notes or framing appended to upstream input..."
          className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
      </div>

      {/* Typed Questions Editor */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Questions · {questions.length}
          </span>
          <div className="flex items-center gap-1">
            {(["noul", "choice", "score"] as DecisionQuestionType[]).map((qt) => (
              <button
                key={qt}
                type="button"
                onClick={() => addQuestion(qt)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" />
                {qt}
              </button>
            ))}
          </div>
        </div>

        {questions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            Add a noul (yes/no), choice, or score question above.
          </div>
        ) : (
          <div className="space-y-3">
            {questions.map((q, idx) => (
              <div
                key={`${nodeId}-q-${idx}`}
                className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="Question key"
                    value={q.key}
                    onChange={(e) =>
                      updateQuestion(idx, { key: sanitizeKey(e.target.value) })
                    }
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <select
                    aria-label="Question type"
                    value={q.type}
                    onChange={(e) =>
                      changeQuestionType(idx, e.target.value as DecisionQuestionType)
                    }
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="noul">noul</option>
                    <option value="choice">choice</option>
                    <option value="score">score</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removeQuestion(idx)}
                    aria-label={`Remove ${q.key}`}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <textarea
                  rows={2}
                  aria-label={`Instructions for ${q.key}`}
                  value={q.instructions}
                  onChange={(e) =>
                    updateQuestion(idx, { instructions: e.target.value })
                  }
                  placeholder="Write the full question evaluated against upstream input..."
                  className="w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />

                {q.type === "noul" && (
                  <div className="grid grid-cols-1 gap-1.5">
                    <input
                      type="text"
                      value={q.trueDescription ?? ""}
                      onChange={(e) =>
                        updateQuestion(idx, { trueDescription: e.target.value })
                      }
                      placeholder="True criteria (optional)"
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                    <input
                      type="text"
                      value={q.falseDescription ?? ""}
                      onChange={(e) =>
                        updateQuestion(idx, { falseDescription: e.target.value })
                      }
                      placeholder="False criteria (optional)"
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                  </div>
                )}

                {q.type === "choice" && (
                  <div className="space-y-1.5">
                    {Object.entries(q.options ?? {}).map(([optKey, optDesc], oIdx) => (
                      <div key={oIdx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={optKey}
                          onChange={(e) =>
                            updateChoiceOption(
                              idx,
                              optKey,
                              sanitizeKey(e.target.value) || `opt_${oIdx + 1}`,
                              optDesc
                            )
                          }
                          placeholder="key"
                          className="w-24 shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={optDesc}
                          onChange={(e) =>
                            updateChoiceOption(idx, optKey, optKey, e.target.value)
                          }
                          placeholder="Option description"
                          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        />
                        {Object.keys(q.options ?? {}).length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeChoiceOption(idx, optKey)}
                            aria-label={`Remove option ${optKey}`}
                            className="text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addChoiceOption(idx)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-600 hover:text-violet-700 dark:text-violet-400"
                    >
                      <Plus className="h-3 w-3" />
                      Add option
                    </button>
                  </div>
                )}

                {q.type === "score" && (
                  <div className="space-y-1.5">
                    {(q.levels ?? []).map((lvl, lIdx) => (
                      <div key={lIdx} className="flex items-center gap-1.5">
                        <span className="w-5 shrink-0 text-center font-mono text-[11px] tabular-nums text-slate-400">
                          {lIdx}
                        </span>
                        <input
                          type="text"
                          value={lvl}
                          onChange={(e) => updateLevel(idx, lIdx, e.target.value)}
                          placeholder={`Level ${lIdx} description`}
                          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        />
                        {(q.levels ?? []).length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeLevel(idx, lIdx)}
                            aria-label={`Remove level ${lIdx}`}
                            className="text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addLevel(idx)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-600 hover:text-violet-700 dark:text-violet-400"
                    >
                      <Plus className="h-3 w-3" />
                      Add level (ordered lowest first)
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface DecisionResultsViewProps {
  results: DecisionAnswerResult[];
  threshold?: number;
  mode?: ExecutionMode;
  skippedKeys?: string[];
}

export const DecisionResultsView: React.FC<DecisionResultsViewProps> = ({
  results,
  threshold = 0.7,
  mode,
  skippedKeys = [],
}) => {
  return (
    <div className="space-y-2.5">
      {(mode || skippedKeys.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          {mode && (
            <span className="font-mono capitalize">Mode: {mode}</span>
          )}
          {skippedKeys.length > 0 && (
            <span className="font-medium text-amber-700 dark:text-amber-400">
              Short-circuited · skipped {skippedKeys.join(", ")}
            </span>
          )}
        </div>
      )}
      {results.map((r) => {
        const passed = Boolean(r.passesThreshold);
        const confPct =
          typeof r.confidence === "number"
            ? Math.round(r.confidence * 100)
            : null;
        return (
          <div
            key={r.key}
            className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 truncate">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {r.key}
                </span>
                <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {r.type}
                </span>
              </div>
              <span
                className={`shrink-0 font-mono text-[11px] font-semibold ${
                  passed
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-amber-700 dark:text-amber-400"
                }`}
              >
                {passed ? "PASS" : "REVIEW"}
                {confPct !== null ? ` · ${confPct}%` : ""}
              </span>
            </div>

            {r.type === "noul" && typeof r.noul === "number" && (
              <div className="mt-2 space-y-1">
                <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>P(yes)</span>
                  <span className="font-mono tabular-nums">
                    {(r.noul * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      passed ? "bg-violet-600" : "bg-amber-500"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, r.noul * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {r.type === "choice" && (
              <div className="mt-2 space-y-1.5">
                <div className="text-xs font-medium text-violet-700 dark:text-violet-300">
                  Selected: <span className="font-mono">{r.choice ?? "none"}</span>
                </div>
                {r.probabilities &&
                  Object.entries(r.probabilities)
                    .sort(([, a], [, b]) => b - a)
                    .map(([opt, prob]) => (
                      <div key={opt} className="space-y-0.5">
                        <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-mono">{opt}</span>
                          <span className="font-mono tabular-nums">
                            {(prob * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              opt === r.choice
                                ? "bg-violet-600"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                            style={{
                              width: `${Math.min(100, Math.max(0, prob * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
              </div>
            )}

            {r.type === "score" && typeof r.score === "number" && (
              <div className="mt-2 space-y-1.5">
                <div className="text-xs font-medium text-violet-700 dark:text-violet-300">
                  Expected score:{" "}
                  <span className="font-mono tabular-nums">
                    {r.score.toFixed(2)}
                  </span>
                </div>
                {r.probabilities &&
                  Object.entries(r.probabilities).map(([lvlIdx, prob]) => (
                    <div key={lvlIdx} className="space-y-0.5">
                      <div className="flex justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="truncate">
                          <span className="font-mono">{lvlIdx}</span>
                          {r.legend?.[lvlIdx] ? ` · ${r.legend[lvlIdx]}` : ""}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums">
                          {(prob * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-violet-600"
                          style={{
                            width: `${Math.min(100, Math.max(0, prob * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
              </div>
            )}

            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              Threshold {Math.round(threshold * 100)}% · {r.instructions}
            </p>
          </div>
        );
      })}
    </div>
  );
};
