import React, { useMemo, useRef, useState } from "react";
import { Copy, Plus, Search, Trash2, Upload } from "lucide-react";
import { BLUEPRINT_CATEGORIES, STARTER_WORKFLOWS } from "../data/presets";
import type { Workflow } from "../types/workflow";
import { FontSizeControl } from "./FontSizeControl";

interface TemplatesViewProps {
  workflows: Workflow[];
  activeWorkflowId: string;
  fontSize: number;
  onFontSizeChange: (nextSize: number) => void;
  onSelectWorkflow: (workflowId: string) => void;
  onCreateBlank: () => void;
  onDuplicateWorkflow: (workflow: Workflow) => void;
  onDeleteWorkflow: (workflowId: string) => void;
  onImportWorkflow: (workflow: Workflow) => void;
  onLoadStarter: (starter: Workflow) => void;
}

function matchesWorkflow(wf: Workflow, q: string): boolean {
  if (!q) return true;
  if (wf.name.toLowerCase().includes(q)) return true;
  if (wf.description.toLowerCase().includes(q)) return true;
  if ((wf.category ?? "").toLowerCase().includes(q)) return true;
  if ((wf.tags ?? []).some((t) => t.toLowerCase().includes(q))) return true;
  return wf.nodes.some(
    (n) =>
      n.data.title.toLowerCase().includes(q) ||
      (n.data.role ?? "").toLowerCase().includes(q)
  );
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  workflows,
  activeWorkflowId,
  fontSize,
  onFontSizeChange,
  onSelectWorkflow,
  onCreateBlank,
  onDuplicateWorkflow,
  onDeleteWorkflow,
  onImportWorkflow,
  onLoadStarter,
}) => {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredSaved = useMemo(
    () => workflows.filter((w) => matchesWorkflow(w, normalizedQuery)),
    [workflows, normalizedQuery]
  );

  const filteredBlueprints = useMemo(
    () =>
      STARTER_WORKFLOWS.filter((tpl) => {
        const matchesCat =
          selectedCategory === "All" || tpl.category === selectedCategory;
        return matchesCat && matchesWorkflow(tpl, normalizedQuery);
      }),
    [selectedCategory, normalizedQuery]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Workflow;
      if (!parsed.name || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        throw new Error("Invalid workflow JSON structure.");
      }
      onImportWorkflow({
        ...parsed,
        id: `crew-${Date.now()}`,
        updatedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      setImportError(
        err instanceof Error ? err.message : "Could not parse workflow JSON."
      );
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6 sm:p-8 dark:bg-slate-950">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Top Action Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6 dark:border-slate-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Workflows &amp; Starter Crews
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Manage saved multi-agent pipelines or launch one of {STARTER_WORKFLOWS.length} pre-wired Crew blueprints.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-900">
              <FontSizeControl
                fontSize={fontSize}
                onChange={onFontSizeChange}
              />
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-4 w-4" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={onCreateBlank}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              New Blank Crew
            </button>
          </div>
        </div>

        {importError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            {importError}
          </div>
        )}

        {/* Saved Crews Section */}
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Your Saved Crews{" "}
              <span className="font-mono text-xs font-normal tabular-nums text-slate-400">
                · {filteredSaved.length}
              </span>
            </h2>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search crews, agents, or blueprints..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {filteredSaved.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No saved crews match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredSaved.map((wf) => {
                const isActive = wf.id === activeWorkflowId;
                return (
                  <div
                    key={wf.id}
                    className={`flex flex-col justify-between rounded-xl border bg-white p-5 transition-colors dark:bg-slate-900 ${
                      isActive
                        ? "border-blue-600 ring-1 ring-blue-600/20 dark:border-blue-500"
                        : "border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {wf.name}
                        </h3>
                        {isActive && (
                          <span className="shrink-0 text-xs font-medium text-blue-600 dark:text-blue-400">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {wf.nodes.length} nodes · {wf.edges.length} edges ·{" "}
                        <span className="capitalize">{wf.process}</span>
                        {wf.category ? ` · ${wf.category}` : ""}
                      </p>
                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {wf.description}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => onSelectWorkflow(wf.id)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
                      >
                        {isActive ? "Open Canvas" : "Load Crew"}
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onDuplicateWorkflow(wf)}
                          aria-label={`Duplicate ${wf.name}`}
                          title="Duplicate"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {workflows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteWorkflow(wf.id)}
                            aria-label={`Delete ${wf.name}`}
                            title="Delete"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Starter Blueprints */}
        <section>
          <div className="mb-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Starter Blueprints{" "}
                <span className="font-mono text-xs font-normal tabular-nums text-slate-400">
                  · {filteredBlueprints.length}
                </span>
              </h2>
            </div>
            <div className="flex items-center gap-5 overflow-x-auto border-b border-slate-200 text-xs font-medium dark:border-slate-800">
              {BLUEPRINT_CATEGORIES.map((category) => {
                const active = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    className={`relative pb-2.5 whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? "text-slate-900 dark:text-slate-100"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    {category}
                    {active && (
                      <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-500" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredBlueprints.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No blueprints match the selected filter.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredBlueprints.map((tpl) => {
                const agentTitles = tpl.nodes
                  .filter((n) => n.type === "agent" || n.type === "task")
                  .map((n) => n.data.title);
                const metaParts = [
                  `${tpl.nodes.length} nodes`,
                  `${agentTitles.length} ${agentTitles.length === 1 ? "agent" : "agents"}`,
                  tpl.process.charAt(0).toUpperCase() + tpl.process.slice(1),
                ];
                if (tpl.category) metaParts.push(tpl.category);

                return (
                  <div
                    key={tpl.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {tpl.name}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {metaParts.join(" · ")}
                      </p>
                      <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {tpl.description}
                      </p>
                      {agentTitles.length > 0 && (
                        <p className="mt-3 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {agentTitles.join(" · ")}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onLoadStarter(tpl)}
                      className="mt-5 w-full rounded-lg border border-slate-200 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-blue-500 hover:bg-blue-50/40 hover:text-blue-700 dark:border-slate-700 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:bg-blue-950/30 dark:hover:text-blue-300"
                    >
                      Use Blueprint
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
