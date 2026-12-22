import React from "react";
import type { NodeData } from "../types/workflow";

interface CodeConfigSectionProps {
  nodeId: string;
  data: NodeData;
  availableVariables: string[];
  onUpdate: (patch: Partial<NodeData>) => void;
}

const SNIPPETS: Array<{ label: string; code: string }> = [
  {
    label: "Pass-through",
    code: `// Available: input (upstream text), vars (workflow variables)\nreturn input;`,
  },
  {
    label: "Parse JSON",
    code: `// Safely parse upstream JSON and return a formatted summary\nconst data = JSON.parse(input);\nreturn {\n  keys: Object.keys(data),\n  preview: data,\n};`,
  },
  {
    label: "Extract Lines",
    code: `// Filter non-empty bullet lines from upstream output\nconst lines = input\n  .split("\\n")\n  .map((l) => l.trim())\n  .filter((l) => l.startsWith("-") || l.startsWith("*"));\nreturn lines.join("\\n");`,
  },
  {
    label: "Merge Vars",
    code: `// Combine workflow variables with upstream output\nreturn {\n  variables: Object.keys(vars),\n  wordCount: input.trim().split(/\\s+/).filter(Boolean).length,\n  content: input,\n};`,
  },
];

export const CodeConfigSection: React.FC<CodeConfigSectionProps> = ({
  nodeId,
  data,
  availableVariables,
  onUpdate,
}) => {
  const code = data.codeSource ?? SNIPPETS[0].code;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            JavaScript Transform
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Sandboxed · 2s limit
          </span>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Runs in an isolated server sandbox with no filesystem or network access. Read{" "}
          <code className="font-mono">input</code> (upstream text) and{" "}
          <code className="font-mono">vars</code> (variables), then{" "}
          <code className="font-mono">return</code> a string, number, array, or object.
        </p>

        {availableVariables.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">Vars:</span>
            {availableVariables.map((v) => (
              <span
                key={v}
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                vars.{v}
              </span>
            ))}
          </div>
        )}

        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <label
            htmlFor={`code-outvar-${nodeId}`}
            className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Export Output Variable (optional)
          </label>
          <input
            id={`code-outvar-${nodeId}`}
            type="text"
            value={data.outputVariableName ?? ""}
            onChange={(e) =>
              onUpdate({
                outputVariableName: e.target.value.replace(/[^A-Za-z0-9_]/g, "_"),
              })
            }
            placeholder="code_result"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label
            htmlFor={`code-editor-${nodeId}`}
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Code
          </label>
          <div className="flex flex-wrap gap-1">
            {SNIPPETS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => onUpdate({ codeSource: s.code })}
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <textarea
          id={`code-editor-${nodeId}`}
          rows={12}
          spellCheck={false}
          value={code}
          onChange={(e) => onUpdate({ codeSource: e.target.value })}
          className="w-full resize-y rounded-lg border border-slate-200 bg-slate-950 px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-100 focus:border-blue-500 focus:outline-none"
        />
      </div>
    </div>
  );
};
