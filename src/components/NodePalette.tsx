import React, { useMemo, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Code2,
  FileOutput,
  GitBranch,
  GitMerge,
  GripVertical,
  PanelLeftClose,
  PlaySquare,
  Plus,
  Scale,
  Search,
  Webhook,
  X,
} from "lucide-react";
import { PALETTE_TEMPLATES } from "../data/presets";
import type { NodeType, PaletteTemplate } from "../types/workflow";

interface NodePaletteProps {
  onQuickAdd: (template: PaletteTemplate) => void;
  onClose?: () => void;
}

const ICONS: Record<NodeType, React.ComponentType<{ className?: string }>> = {
  input: PlaySquare,
  agent: Bot,
  task: ClipboardList,
  gate: GitBranch,
  decision: Scale,
  subworkflow: GitMerge,
  webhook: Webhook,
  code: Code2,
  output: FileOutput,
};

const DOMAIN_ORDER = [
  "Decision Models (System 1)",
  "Research & Strategy",
  "Engineering & Security",
  "Product & Growth",
  "Data, Risk & Ops",
  "Editorial & Verification",
];

export const NodePalette: React.FC<NodePaletteProps> = ({
  onQuickAdd,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [collapsedDomains, setCollapsedDomains] = useState<Record<string, boolean>>({});

  const normalizedQuery = query.trim().toLowerCase();

  const matchesQuery = (tpl: PaletteTemplate) => {
    if (!normalizedQuery) return true;
    return (
      tpl.label.toLowerCase().includes(normalizedQuery) ||
      tpl.subtitle.toLowerCase().includes(normalizedQuery) ||
      (tpl.domain ?? "").toLowerCase().includes(normalizedQuery) ||
      (tpl.defaultData.role ?? "").toLowerCase().includes(normalizedQuery)
    );
  };

  const coreNodes = useMemo(
    () => PALETTE_TEMPLATES.filter((t) => t.category === "core" && matchesQuery(t)),
    [normalizedQuery]
  );

  const specialistGroups = useMemo(() => {
    const specialists = PALETTE_TEMPLATES.filter(
      (t) => t.category === "specialist" && matchesQuery(t)
    );
    const map = new Map<string, PaletteTemplate[]>();
    for (const tpl of specialists) {
      const domain = tpl.domain || "Specialists";
      const list = map.get(domain) ?? [];
      list.push(tpl);
      map.set(domain, list);
    }
    const keys = Array.from(map.keys()).sort((a, b) => {
      const ai = DOMAIN_ORDER.indexOf(a);
      const bi = DOMAIN_ORDER.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    return keys.map((domain) => ({ domain, items: map.get(domain)! }));
  }, [normalizedQuery]);

  const toggleDomain = (domain: string) => {
    setCollapsedDomains((prev) => ({ ...prev, [domain]: !prev[domain] }));
  };

  const handleDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    template: PaletteTemplate
  ) => {
    e.dataTransfer.setData(
      "application/relay-node-template",
      JSON.stringify(template)
    );
    e.dataTransfer.effectAllowed = "copy";
  };

  const renderCard = (tpl: PaletteTemplate) => {
    const Icon = ICONS[tpl.type];
    return (
      <div
        key={tpl.id}
        draggable
        onDragStart={(e) => handleDragStart(e, tpl)}
        className="group flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 transition-colors hover:border-blue-400 hover:bg-blue-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600 dark:hover:bg-blue-950/20"
      >
        <div className="flex min-w-0 cursor-grab items-center gap-2 active:cursor-grabbing">
          <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-400 dark:text-slate-700 dark:group-hover:text-slate-500" />
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Icon className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {tpl.label}
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {tpl.subtitle}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onQuickAdd(tpl)}
          aria-label={`Add ${tpl.label} to canvas`}
          title={`Add ${tpl.label}`}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const totalMatches =
    coreNodes.length +
    specialistGroups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <aside className="flex h-full w-[268px] max-w-[85vw] shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 lg:bg-slate-50/70 lg:dark:bg-slate-950/80">
      <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        <div className="min-w-0">
          <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Node Library
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Drag onto canvas or click + to insert
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide Node Library"
            title="Hide Node Library"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter agents & blocks..."
            aria-label="Filter agents and blocks"
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-3.5">
        {totalMatches === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            No agents or blocks match &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <>
            {coreNodes.length > 0 && (
              <div>
                <h2 className="mb-2 px-1 font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Core Blocks · {coreNodes.length}
                </h2>
                <div className="space-y-1.5">{coreNodes.map(renderCard)}</div>
              </div>
            )}

            {specialistGroups.map(({ domain, items }) => {
              const isCollapsed =
                !normalizedQuery && Boolean(collapsedDomains[domain]);
              return (
                <div key={domain}>
                  <button
                    type="button"
                    onClick={() => toggleDomain(domain)}
                    className="mb-2 flex w-full items-center justify-between rounded px-1 py-0.5 text-left font-display text-xs font-semibold text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    <span>
                      {domain} · {items.length}
                    </span>
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </button>
                  {!isCollapsed && (
                    <div className="space-y-1.5">{items.map(renderCard)}</div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="border-t border-slate-200 px-4 py-3 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Drag from a node&apos;s right port to another node&apos;s left port to wire data flow.
      </div>
    </aside>
  );
};
