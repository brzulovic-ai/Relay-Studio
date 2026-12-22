import React, { useState } from "react";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import type {
  NodeData,
  WebhookHeader,
  WebhookMethod,
} from "../types/workflow";

interface WebhookConfigSectionProps {
  nodeId: string;
  data: NodeData;
  availableVariables: string[];
  bearerToken: string;
  onBearerTokenChange: (token: string) => void;
  onUpdate: (patch: Partial<NodeData>) => void;
}

const HTTP_METHODS: WebhookMethod[] = ["POST", "GET", "PUT", "PATCH", "DELETE"];

export const WebhookConfigSection: React.FC<WebhookConfigSectionProps> = ({
  nodeId,
  data,
  availableVariables,
  bearerToken,
  onBearerTokenChange,
  onUpdate,
}) => {
  const [showToken, setShowToken] = useState(false);

  const method: WebhookMethod = data.webhookMethod ?? "POST";
  const headers: WebhookHeader[] = data.webhookHeaders ?? [];
  const timeoutMs = data.webhookTimeoutMs ?? 15000;
  const hasBody = method !== "GET" && method !== "DELETE";

  const addHeader = () => {
    onUpdate({
      webhookHeaders: [...headers, { key: "", value: "" }],
    });
  };

  const updateHeader = (idx: number, patch: Partial<WebhookHeader>) => {
    onUpdate({
      webhookHeaders: headers.map((h, i) => (i === idx ? { ...h, ...patch } : h)),
    });
  };

  const removeHeader = (idx: number) => {
    onUpdate({
      webhookHeaders: headers.filter((_, i) => i !== idx),
    });
  };

  const insertToken = (field: "webhookBodyTemplate" | "webhookUrl", token: string) => {
    const current = data[field] ?? "";
    onUpdate({ [field]: current ? `${current}${token}` : token });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            HTTP Request
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            HTTPS / HTTP
          </span>
        </div>

        <div className="flex gap-2">
          <select
            aria-label="HTTP method"
            value={method}
            onChange={(e) =>
              onUpdate({ webhookMethod: e.target.value as WebhookMethod })
            }
            className="w-24 shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {HTTP_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <input
            id={`webhook-url-${nodeId}`}
            type="url"
            value={data.webhookUrl ?? ""}
            onChange={(e) => onUpdate({ webhookUrl: e.target.value })}
            placeholder="https://hooks.example.com/webhook"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          Supports <code className="font-mono">{"{{variable}}"}</code> tokens in URL, headers, and body. Private/local network hosts are blocked on the server.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
          <div>
            <label
              htmlFor={`webhook-timeout-${nodeId}`}
              className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Timeout
            </label>
            <select
              id={`webhook-timeout-${nodeId}`}
              value={timeoutMs}
              onChange={(e) =>
                onUpdate({ webhookTimeoutMs: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value={5000}>5 seconds</option>
              <option value={10000}>10 seconds</option>
              <option value={15000}>15 seconds</option>
              <option value={30000}>30 seconds</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={`webhook-outvar-${nodeId}`}
              className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Export Variable
            </label>
            <input
              id={`webhook-outvar-${nodeId}`}
              type="text"
              value={data.outputVariableName ?? ""}
              onChange={(e) =>
                onUpdate({
                  outputVariableName: e.target.value.replace(/[^A-Za-z0-9_]/g, "_"),
                })
              }
              placeholder="webhook_res"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Optional Bearer Token held in session memory only */}
        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <label
            htmlFor={`webhook-token-${nodeId}`}
            className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Bearer Token (optional, session memory only)
          </label>
          <div className="relative">
            <input
              id={`webhook-token-${nodeId}`}
              type={showToken ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              value={bearerToken}
              onChange={(e) => onBearerTokenChange(e.target.value)}
              placeholder="Never saved to browser storage"
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              aria-label={showToken ? "Hide bearer token" : "Show bearer token"}
              className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {showToken ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Request Headers */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Headers · {headers.length}
          </span>
          <button
            type="button"
            onClick={addHeader}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Plus className="h-3 w-3" />
            Add Header
          </button>
        </div>

        {headers.length > 0 && (
          <div className="space-y-2">
            {headers.map((h, idx) => (
              <div key={`${nodeId}-h-${idx}`} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={h.key}
                  onChange={(e) => updateHeader(idx, { key: e.target.value })}
                  placeholder="Header-Name"
                  className="w-28 shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={h.value}
                  onChange={(e) => updateHeader(idx, { value: e.target.value })}
                  placeholder="Value"
                  className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => removeHeader(idx)}
                  aria-label={`Remove header ${h.key || idx + 1}`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Request Body */}
      {hasBody && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor={`webhook-body-${nodeId}`}
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Body Template (JSON or Text)
            </label>
            <button
              type="button"
              onClick={() => insertToken("webhookBodyTemplate", "{{upstream}}")}
              className="font-mono text-[11px] text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              + {"{{upstream}}"}
            </button>
          </div>
          <textarea
            id={`webhook-body-${nodeId}`}
            rows={5}
            spellCheck={false}
            value={data.webhookBodyTemplate ?? ""}
            onChange={(e) => onUpdate({ webhookBodyTemplate: e.target.value })}
            placeholder={'{\n  "event": "workflow.completed",\n  "payload": "{{upstream}}"\n}'}
            className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {availableVariables.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Insert:
              </span>
              {availableVariables.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertToken("webhookBodyTemplate", `{{${v}}}`)}
                  className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
