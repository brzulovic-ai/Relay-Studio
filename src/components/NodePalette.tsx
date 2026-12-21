import React from "react";
import {
  Bot,
  ClipboardList,
  FileOutput,
  GitBranch,
  GripVertical,
  PanelLeftClose,
  PlaySquare,
  Plus,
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
  output: FileOutput,
};

export const NodePalette: React.FC<NodePaletteProps> = ({
  onQuickAdd,
  onClose,
}) => {
  const coreNodes = PALETTE_TEMPLATES.filter((t) => t.category === "core");
  const specialistNodes = PALETTE_TEMPLATES.filter(
    (t) => t.category === "specialist"
  );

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

  const renderGroup = (title: string, items: PaletteTemplate[]) => (
    <div>
      <h2 className="mb-2.5 px-1 font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
        {title}
      </h2>
      <div className="space-y-2">
        {items.map((tpl) => {
          const Icon = ICONS[tpl.type];
          return (
            <div
              key={tpl.id}
              draggable
              onDragStart={(e) => handleDragStart(e, tpl)}
              className="group flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 transition-colors hover:border-blue-400 hover:bg-blue-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600 dark:hover:bg-blue-950/20"
            >
              <div className="flex min-w-0 cursor-grab items-center gap-2.5 active:cursor-grabbing">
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
        })}
      </div>
    </div>
  );

  return (
    <aside className="flex h-full w-[264px] max-w-[85vw] shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 lg:bg-slate-50/70 lg:dark:bg-slate-950/80">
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

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {renderGroup("Core Building Blocks", coreNodes)}
        {renderGroup("Specialist Agents", specialistNodes)}
      </div>

      <div className="border-t border-slate-200 px-4 py-3 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Drag from a node&apos;s right port to another node&apos;s left port to wire data flow.
      </div>
    </aside>
  );
};
