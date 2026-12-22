import React from "react";
import { GitMerge, Plus, Trash2 } from "lucide-react";
import type {
  NodeData,
  SubWorkflowBinding,
  Workflow,
} from "../types/workflow";

interface SubWorkflowConfigSectionProps {
  nodeId: string;
  currentWorkflowId: string;
  data: NodeData;
  availableWorkflows: Workflow[];
  availableVariables: string[];
  onUpdate: (patch: Partial<NodeData>) => void;
}

function getWorkflowInputVariables(wf: Workflow): string[] {
  const vars = wf.nodes
    .filter((n) => n.type === "input")
    .map((n) => n.data.variableName || "topic");
  return Array.from(new Set(vars));
}

export const SubWorkflowConfigSection: React.FC<
  SubWorkflowConfigSectionProps
> = ({
  nodeId,
  currentWorkflowId,
  data,
  availableWorkflows,
  availableVariables,
  onUpdate,
}) => {
  const candidates = availableWorkflows.filter(
    (w) => w.id !== currentWorkflowId
  );
  const selectedTarget = candidates.find((w) => w.id === data.subWorkflowId);
  const bindings: SubWorkflowBinding[] = data.variableBindings ?? [];

  const handleSelectWorkflow = (nextId: string) => {
    const target = candidates.find((w) => w.id === nextId);
    if (!target) {
      onUpdate({ subWorkflowId: "", subWorkflowName: "" });
      return;
    }
    const targetInputs = getWorkflowInputVariables(target);
    const nextBindings: SubWorkflowBinding[] =
      targetInputs.length > 0
        ? targetInputs.map((v, idx) => ({
            targetVar: v,
            valueTemplate: availableVariables[idx]
              ? `{{${availableVariables[idx]}}}`
              : "{{upstream}}",
          }))
        : bindings;
    onUpdate({
      subWorkflowId: target.id,
      subWorkflowName: target.name,
      variableBindings: nextBindings,
    });
  };

  const updateBinding = (
    idx: number,
    patch: Partial<SubWorkflowBinding>
  ) => {
    const next = bindings.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    onUpdate({ variableBindings: next });
  };

  const addBinding = () => {
    onUpdate({
      variableBindings: [
        ...bindings,
        {
          targetVar: `var_${bindings.length + 1}`,
          valueTemplate: "{{upstream}}",
        },
      ],
    });
  };

  const removeBinding = (idx: number) => {
    onUpdate({
      variableBindings: bindings.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="mb-2 flex items-center gap-1.5">
          <GitMerge className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          <label
            htmlFor={`subwf-select-${nodeId}`}
            className="text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            Target Sub-Workflow
          </label>
        </div>

        <select
          id={`subwf-select-${nodeId}`}
          value={data.subWorkflowId ?? ""}
          onChange={(e) => handleSelectWorkflow(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="">Select a workflow to invoke...</option>
          {candidates.map((wf) => (
            <option key={wf.id} value={wf.id}>
              {wf.name} ({wf.nodes.length} nodes)
            </option>
          ))}
        </select>

        {selectedTarget && (
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {selectedTarget.description}
          </p>
        )}

        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <label
            htmlFor={`subwf-outvar-${nodeId}`}
            className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Export Output as Variable
          </label>
          <input
            id={`subwf-outvar-${nodeId}`}
            type="text"
            value={data.outputVariableName ?? ""}
            onChange={(e) =>
              onUpdate({
                outputVariableName: e.target.value.replace(/[^A-Za-z0-9_]/g, "_"),
              })
            }
            placeholder="e.g. research_brief"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Downstream nodes can reference this result via{" "}
            <span className="font-mono">
              {`{{${data.outputVariableName || "sub_output"}}}`}
            </span>
            .
          </p>
        </div>
      </div>

      {/* Variable Bindings */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Variable Bindings · {bindings.length}
          </span>
          <button
            type="button"
            onClick={addBinding}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Plus className="h-3 w-3" />
            Bind Variable
          </button>
        </div>

        {availableVariables.length > 0 && (
          <div className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
            Available:{" "}
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {availableVariables.map((v) => `{{${v}}}`).join(", ")}
            </span>
            {", "}
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {"{{upstream}}"}
            </span>
          </div>
        )}

        {bindings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            No bindings yet. Upstream output will be passed automatically.
          </div>
        ) : (
          <div className="space-y-2">
            {bindings.map((b, idx) => (
              <div
                key={`${nodeId}-bind-${idx}`}
                className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="Target variable key"
                    value={b.targetVar}
                    onChange={(e) =>
                      updateBinding(idx, {
                        targetVar: e.target.value.replace(/[^A-Za-z0-9_]/g, "_"),
                      })
                    }
                    placeholder="target_var"
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => removeBinding(idx)}
                    aria-label={`Remove binding ${b.targetVar}`}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <textarea
                  rows={2}
                  aria-label={`Value template for ${b.targetVar}`}
                  value={b.valueTemplate}
                  onChange={(e) =>
                    updateBinding(idx, { valueTemplate: e.target.value })
                  }
                  placeholder="{{topic}} or static text + {{upstream}}"
                  className="w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
