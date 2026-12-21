import React, { useMemo, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import type { Workflow } from "../types/workflow";
import {
  generateAutoGenCode,
  generateLangChainCode,
  generateLangFlowJson,
} from "../utils/codeExporters";
import { generateCrewCode } from "../utils/workflowEngine";
import { FontSizeControl } from "./FontSizeControl";
import { ForkMeGithub } from "./ForkMeGithub";

interface CodeExportViewProps {
  workflow: Workflow;
  fontSize: number;
  githubUrl?: string;
  onGithubUrlChange?: (url: string) => void;
  onFontSizeChange: (nextSize: number) => void;
}

type ExportFramework = "crewai" | "langchain" | "langflow" | "autogen" | "json";
type CrewAiFile = "crew.py" | "agents.yaml" | "tasks.yaml";

const FRAMEWORK_META: Record<
  ExportFramework,
  { label: string; description: string; defaultFile: string }
> = {
  crewai: {
    label: "CrewAI",
    description: "CrewBase Python class with agents.yaml and tasks.yaml configs",
    defaultFile: "crew.py",
  },
  langchain: {
    label: "LangChain",
    description: "Runnable LCEL Python pipeline with provider-aware LLM setup",
    defaultFile: "langchain_flow.py",
  },
  langflow: {
    label: "LangFlow",
    description: "Importable LangFlow JSON graph preserving node positions and edges",
    defaultFile: "langflow.json",
  },
  autogen: {
    label: "AutoGen",
    description: "Multi-agent AssistantAgent script with sequential or GroupChat flow",
    defaultFile: "autogen_crew.py",
  },
  json: {
    label: "Workflow JSON",
    description: "Portable Relay Studio workflow definition",
    defaultFile: "workflow.json",
  },
};

export const CodeExportView: React.FC<CodeExportViewProps> = ({
  workflow,
  fontSize,
  githubUrl = "",
  onGithubUrlChange,
  onFontSizeChange,
}) => {
  const [framework, setFramework] = useState<ExportFramework>("crewai");
  const [crewFile, setCrewFile] = useState<CrewAiFile>("crew.py");
  const [copied, setCopied] = useState(false);

  const generatedCrew = useMemo(() => generateCrewCode(workflow), [workflow]);
  const langChainCode = useMemo(
    () => generateLangChainCode(workflow),
    [workflow]
  );
  const langFlowJson = useMemo(
    () => generateLangFlowJson(workflow),
    [workflow]
  );
  const autoGenCode = useMemo(() => generateAutoGenCode(workflow), [workflow]);

  const activeFilename =
    framework === "crewai" ? crewFile : FRAMEWORK_META[framework].defaultFile;

  const codeContent = useMemo(() => {
    if (framework === "crewai") {
      switch (crewFile) {
        case "crew.py":
          return generatedCrew.crewPy;
        case "agents.yaml":
          return generatedCrew.agentsYaml;
        case "tasks.yaml":
          return generatedCrew.tasksYaml;
      }
    }
    if (framework === "langchain") return langChainCode;
    if (framework === "langflow") return langFlowJson;
    if (framework === "autogen") return autoGenCode;
    return JSON.stringify(workflow, null, 2);
  }, [
    framework,
    crewFile,
    generatedCrew,
    langChainCode,
    langFlowJson,
    autoGenCode,
    workflow,
  ]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = () => {
    const blob = new Blob([codeContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-8 dark:bg-slate-950">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Export Workflow Code
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              CrewAI, LangChain, LangFlow, AutoGen, and JSON generated live from &ldquo;{workflow.name}&rdquo;.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-900">
              <FontSizeControl
                fontSize={fontSize}
                onChange={onFontSizeChange}
              />
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy File
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <Download className="h-3.5 w-3.5" />
              Download {activeFilename}
            </button>
          </div>
        </div>

        {/* Framework Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            {(
              [
                "crewai",
                "langchain",
                "langflow",
                "autogen",
                "json",
              ] as ExportFramework[]
            ).map((fw) => (
              <button
                key={fw}
                type="button"
                onClick={() => setFramework(fw)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  framework === fw
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {FRAMEWORK_META[fw].label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {FRAMEWORK_META[framework].description}
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-950">
            {framework === "crewai" ? (
              <div className="flex items-center gap-1">
                {(["crew.py", "agents.yaml", "tasks.yaml"] as CrewAiFile[]).map(
                  (file) => (
                    <button
                      key={file}
                      type="button"
                      onClick={() => setCrewFile(file)}
                      className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap transition-colors ${
                        crewFile === file
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      {file}
                    </button>
                  )
                )}
              </div>
            ) : (
              <span className="px-2 py-1 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                {activeFilename}
              </span>
            )}
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {codeContent.split("\n").length} lines
            </span>
          </div>

          <pre className="max-h-[540px] overflow-auto p-6 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            <code>{codeContent}</code>
          </pre>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="github-repo-url"
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              GitHub Repository URL (used by Fork me on GitHub)
            </label>
            <input
              id="github-repo-url"
              type="url"
              value={githubUrl}
              onChange={(e) => onGithubUrlChange?.(e.target.value)}
              placeholder="https://github.com/your-org/relay-studio"
              className="w-full max-w-md rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <ForkMeGithub repoUrl={githubUrl} />
        </div>
      </div>
    </div>
  );
};
