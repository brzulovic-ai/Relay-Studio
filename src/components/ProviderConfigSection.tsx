import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import {
  DEFAULT_PROVIDER_CONFIG,
  PROVIDER_CATALOG,
  type ProviderModelOption,
} from "../data/presets";
import type {
  LLMProvider,
  ProviderConfig,
  ProviderParams,
  ThinkingLevel,
} from "../types/workflow";
import { apiUrl } from "../utils/api";

export interface ProviderHealth {
  gemini: boolean;
  groq: boolean;
  litellm: boolean;
  jev?: boolean;
  laya?: boolean;
  litellmDefaultUrl?: string;
  jevDefaultUrl?: string;
  layaDefaultUrl?: string;
  apiProxyAvailable?: boolean;
}

export interface ProviderTokens {
  groq: string;
  litellm: string;
}

export interface DecisionTokens {
  jev: string;
  laya: string;
}

interface ProviderConfigSectionProps {
  value: ProviderConfig;
  providerHealth?: ProviderHealth;
  providerTokens?: ProviderTokens;
  dynamicModels?: Partial<Record<"groq" | "litellm", ProviderModelOption[]>>;
  onTokenChange?: (provider: "groq" | "litellm", token: string) => void;
  onModelsRefreshed?: (
    provider: "groq" | "litellm",
    models: ProviderModelOption[]
  ) => void;
  onChange: (next: ProviderConfig) => void;
  idPrefix?: string;
}

const PROVIDERS: LLMProvider[] = ["gemini", "groq", "litellm"];

export const ProviderConfigSection: React.FC<ProviderConfigSectionProps> = ({
  value,
  providerHealth,
  providerTokens,
  dynamicModels,
  onTokenChange,
  onModelsRefreshed,
  onChange,
  idPrefix = "cfg",
}) => {
  const [showToken, setShowToken] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const catalog = PROVIDER_CATALOG[value.provider];
  const params: ProviderParams = {
    ...DEFAULT_PROVIDER_CONFIG.params,
    ...value.params,
  };

  const activeModels: ProviderModelOption[] =
    value.provider === "groq" && dynamicModels?.groq?.length
      ? dynamicModels.groq
      : value.provider === "litellm" && dynamicModels?.litellm?.length
        ? dynamicModels.litellm
        : catalog.models;

  const isPresetModel = activeModels.some((m) => m.id === value.model);

  const currentBearerToken =
    value.provider === "groq"
      ? providerTokens?.groq ?? ""
      : value.provider === "litellm"
        ? providerTokens?.litellm ?? ""
        : "";

  const handleProviderSwitch = (nextProvider: LLMProvider) => {
    setRefreshMessage(null);
    const nextCatalog = PROVIDER_CATALOG[nextProvider];
    const nextList =
      nextProvider === "groq" && dynamicModels?.groq?.length
        ? dynamicModels.groq
        : nextProvider === "litellm" && dynamicModels?.litellm?.length
          ? dynamicModels.litellm
          : nextCatalog.models;
    onChange({
      provider: nextProvider,
      model: nextList[0]?.id || nextCatalog.defaultModel,
      params: { ...params },
    });
  };

  const updateParams = (patch: Partial<ProviderParams>) => {
    onChange({
      ...value,
      params: {
        ...params,
        ...patch,
      },
    });
  };

  const handleRefreshModels = async () => {
    if (value.provider !== "groq" && value.provider !== "litellm") return;
    setIsRefreshing(true);
    setRefreshMessage(null);

    const applyLoadedModels = (loaded: ProviderModelOption[]) => {
      if (loaded.length === 0) {
        setRefreshMessage({
          type: "error",
          text: "No models returned by endpoint.",
        });
        return;
      }
      onModelsRefreshed?.(value.provider as "groq" | "litellm", loaded);
      if (!loaded.some((m) => m.id === value.model)) {
        onChange({ ...value, model: loaded[0].id });
      }
      setRefreshMessage({
        type: "success",
        text: `Loaded ${loaded.length} ${loaded.length === 1 ? "model" : "models"}`,
      });
    };

    const cleanToken = currentBearerToken
      .trim()
      .replace(/^Bearer\s+/i, "")
      .trim();

    try {
      const fetchDirectModels = async (fallbackStatus?: number) => {
        if (value.provider === "groq" && cleanToken) {
          const directResp = await fetch(
            "https://api.groq.com/openai/v1/models",
            {
              headers: {
                Authorization: `Bearer ${cleanToken}`,
              },
            }
          );
          const directData = (await directResp.json().catch(() => ({}))) as {
            data?: Array<{ id?: string; owned_by?: string }>;
            error?: { message?: string };
          };
          if (!directResp.ok) {
            throw new Error(
              directResp.status === 401
                ? "Groq rejected the Bearer API key (HTTP 401). Verify the key above."
                : directData?.error?.message ||
                    `Groq direct request failed with HTTP ${directResp.status}`
            );
          }
          const models = (directData.data ?? [])
            .filter((m) => typeof m.id === "string" && m.id.trim().length > 0)
            .map((m) => ({
              id: m.id as string,
              label: m.id as string,
              summary: m.owned_by ? `Owned by ${m.owned_by}` : "Groq model",
            }))
            .sort((a, b) => a.id.localeCompare(b.id));
          applyLoadedModels(models);
          return;
        }

        const directLiteUrl =
          params.litellmBaseUrl?.trim() ||
          providerHealth?.litellmDefaultUrl ||
          "";
        if (value.provider === "litellm" && directLiteUrl) {
          const base = directLiteUrl.replace(/\/+$/, "");
          const endpoint = base.endsWith("/v1")
            ? `${base}/models`
            : `${base}/v1/models`;
          const headers: Record<string, string> = {};
          if (cleanToken) {
            headers.Authorization = `Bearer ${cleanToken}`;
          }
          const directResp = await fetch(endpoint, { headers });
          const directData = (await directResp.json().catch(() => ({}))) as {
            data?: Array<{ id?: string; owned_by?: string }>;
            error?: { message?: string };
          };
          if (!directResp.ok) {
            throw new Error(
              directResp.status === 401
                ? cleanToken
                  ? "LiteLLM rejected the Bearer API key (HTTP 401). Verify the key above."
                  : "LiteLLM requires authentication (HTTP 401). Enter your LiteLLM Bearer API key above."
                : directData?.error?.message ||
                    `LiteLLM direct request failed with HTTP ${directResp.status}`
            );
          }
          const models = (directData.data ?? [])
            .filter((m) => typeof m.id === "string" && m.id.trim().length > 0)
            .map((m) => ({
              id: m.id as string,
              label: m.id as string,
              summary: m.owned_by
                ? `Routed via ${m.owned_by}`
                : "LiteLLM gateway model",
            }))
            .sort((a, b) => a.id.localeCompare(b.id));
          applyLoadedModels(models);
          return;
        }

        setRefreshMessage({
          type: "error",
          text:
            fallbackStatus !== undefined
              ? `Model proxy returned HTTP ${fallbackStatus}. Enter a Bearer key${value.provider === "litellm" ? " and LiteLLM Base URL" : ""} or ensure server.ts is proxied.`
              : `Enter a Bearer key${value.provider === "litellm" ? " and LiteLLM Base URL" : ""} to refresh models directly.`,
        });
      };

      // Skip proxy call entirely if static hosting was already detected
      if (providerHealth?.apiProxyAvailable === false) {
        await fetchDirectModels();
        return;
      }

      let resp = await fetch(apiUrl("/api/v1/models"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: value.provider,
          bearerToken: cleanToken,
          litellmBaseUrl: params.litellmBaseUrl,
        }),
      });

      // Fallback to GET /api/v1/models if an intermediary proxy blocks POST
      if (resp.status === 405) {
        const qs = new URLSearchParams({ provider: value.provider });
        if (params.litellmBaseUrl?.trim()) {
          qs.set("litellmBaseUrl", params.litellmBaseUrl.trim());
        }
        const headers: Record<string, string> = {};
        if (cleanToken) {
          headers.Authorization = `Bearer ${cleanToken}`;
        }
        resp = await fetch(`${apiUrl("/api/v1/models")}?${qs.toString()}`, {
          method: "GET",
          headers,
        });
      }

      const contentType = resp.headers.get("content-type") || "";
      const isJson = contentType.includes("application/json");

      // If static hosting intercepted /api/v1/models (405 or HTML fallback), try direct endpoint if credentials exist
      if (resp.status === 405 || !isJson) {
        await fetchDirectModels(resp.status);
        return;
      }

      const data = (await resp.json()) as {
        models?: ProviderModelOption[];
        error?: string;
      };

      if (!resp.ok || data.error) {
        setRefreshMessage({
          type: "error",
          text: data.error || `Failed to refresh models (HTTP ${resp.status})`,
        });
        return;
      }

      applyLoadedModels(data.models ?? []);
    } catch (err: unknown) {
      setRefreshMessage({
        type: "error",
        text:
          err instanceof Error ? err.message : "Could not reach model endpoint.",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const isConfigured =
    value.provider === "gemini"
      ? providerHealth?.gemini ?? true
      : value.provider === "groq"
        ? Boolean(currentBearerToken.trim()) || (providerHealth?.groq ?? false)
        : Boolean(currentBearerToken.trim()) ||
          (providerHealth?.litellm ?? false);

  return (
    <div className="space-y-3.5">
      {/* Provider Switcher */}
      <div>
        <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
          Inference Provider
        </span>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {PROVIDERS.map((p) => {
            const active = value.provider === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => handleProviderSwitch(p)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {PROVIDER_CATALOG[p].label}
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
          {isConfigured ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="text-slate-500 dark:text-slate-400">
                {catalog.description}
              </span>
            </>
          ) : (
            <>
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="text-amber-700 dark:text-amber-400">
                {providerHealth?.apiProxyAvailable === false
                  ? value.provider === "gemini"
                    ? "Static hosting detected: Gemini requires server.ts proxied at /api/*."
                    : value.provider === "groq"
                      ? "Static mode: enter a Groq Bearer API key below to run directly."
                      : "Static mode: enter your LiteLLM Bearer API key below if proxy requires auth."
                  : value.provider === "groq"
                    ? "GROQ_API_KEY not set on server; enter a Bearer key below."
                    : value.provider === "litellm"
                      ? "LITELLM_API_KEY not set on server; enter a Bearer key if proxy requires auth."
                      : "GEMINI_API_KEY not set in server environment."}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Bearer API-Key Input (Groq & LiteLLM only) */}
      {(value.provider === "groq" || value.provider === "litellm") && (
        <div>
          <label
            htmlFor={`${idPrefix}-bearer-key`}
            className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            {value.provider === "groq"
              ? "Groq Bearer API Key"
              : "LiteLLM Bearer API Key"}
          </label>
          <div className="relative">
            <input
              id={`${idPrefix}-bearer-key`}
              type={showToken ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              value={currentBearerToken}
              onChange={(e) =>
                onTokenChange?.(
                  value.provider as "groq" | "litellm",
                  e.target.value
                )
              }
              placeholder={
                value.provider === "groq"
                  ? "gsk_... (optional if GROQ_API_KEY is set)"
                  : "sk-... (optional if proxy has no auth)"
              }
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => setShowToken((s) => !s)}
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
      )}

      {/* Model Selector + Refresh Models */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-model-select`}
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Model
          </label>
          {(value.provider === "groq" || value.provider === "litellm") && (
            <button
              type="button"
              onClick={handleRefreshModels}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-blue-600 transition-colors hover:bg-blue-50 disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
            >
              <RefreshCw
                className={`h-3 w-3 ${isRefreshing ? "animate-spin" : ""}`}
              />
              {isRefreshing ? "Refreshing" : "Refresh Models"}
            </button>
          )}
        </div>
        <select
          id={`${idPrefix}-model-select`}
          value={isPresetModel ? value.model : "__custom__"}
          onChange={(e) => {
            const val = e.target.value;
            if (val === "__custom__") {
              onChange({
                ...value,
                model: isPresetModel ? "" : value.model,
              });
            } else {
              onChange({ ...value, model: val });
            }
          }}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          {activeModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} — {m.summary}
            </option>
          ))}
          {catalog.supportsCustomModel && (
            <option value="__custom__">Custom model identifier...</option>
          )}
        </select>

        {refreshMessage && (
          <p
            className={`mt-1.5 text-[11px] ${
              refreshMessage.type === "error"
                ? "text-red-600 dark:text-red-400"
                : "text-emerald-700 dark:text-emerald-400"
            }`}
          >
            {refreshMessage.text}
          </p>
        )}

        {catalog.supportsCustomModel && (
          <div className="mt-2">
            <label
              htmlFor={`${idPrefix}-custom-model`}
              className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400"
            >
              Active Model ID
            </label>
            <input
              id={`${idPrefix}-custom-model`}
              type="text"
              value={value.model}
              placeholder={catalog.defaultModel}
              onChange={(e) => onChange({ ...value, model: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        )}
      </div>

      {/* Model Parameters */}
      <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          Model Parameters
        </h4>

        {value.provider === "gemini" ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Thinking Level
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {value.model === "gemini-4-hydrogen"
                  ? params.thinkingLevel ?? "medium"
                  : "default"}
              </span>
            </div>
            {value.model === "gemini-4-hydrogen" ? (
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(["low", "medium", "high"] as ThinkingLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => updateParams({ thinkingLevel: lvl })}
                    className={`rounded-md px-2 py-1 text-xs font-medium capitalize transition-colors ${
                      (params.thinkingLevel ?? "medium") === lvl
                        ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Flash Lite runs with minimal latency thinking by default.
              </p>
            )}
          </div>
        ) : (
          <>
            {value.provider === "litellm" && (
              <div>
                <label
                  htmlFor={`${idPrefix}-litellm-url`}
                  className="mb-1 block text-xs text-slate-600 dark:text-slate-400"
                >
                  LiteLLM Proxy Base URL
                </label>
                <input
                  id={`${idPrefix}-litellm-url`}
                  type="url"
                  value={params.litellmBaseUrl ?? ""}
                  onChange={(e) =>
                    updateParams({ litellmBaseUrl: e.target.value })
                  }
                  placeholder={
                    providerHealth?.litellmDefaultUrl || "http://localhost:4000"
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            )}

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label
                  htmlFor={`${idPrefix}-temp`}
                  className="text-slate-600 dark:text-slate-400"
                >
                  Temperature
                </label>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {(params.temperature ?? 0.4).toFixed(2)}
                </span>
              </div>
              <input
                id={`${idPrefix}-temp`}
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={params.temperature ?? 0.4}
                onChange={(e) =>
                  updateParams({ temperature: Number(e.target.value) })
                }
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label
                  htmlFor={`${idPrefix}-top-p`}
                  className="text-slate-600 dark:text-slate-400"
                >
                  Top P
                </label>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {(params.topP ?? 0.95).toFixed(2)}
                </span>
              </div>
              <input
                id={`${idPrefix}-top-p`}
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={params.topP ?? 0.95}
                onChange={(e) => updateParams({ topP: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label
                  htmlFor={`${idPrefix}-max-tokens`}
                  className="text-slate-600 dark:text-slate-400"
                >
                  Max Tokens
                </label>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {params.maxTokens ?? 2048}
                </span>
              </div>
              <input
                id={`${idPrefix}-max-tokens`}
                type="number"
                min={128}
                max={16384}
                step={128}
                value={params.maxTokens ?? 2048}
                onChange={(e) =>
                  updateParams({
                    maxTokens: Math.max(128, Number(e.target.value) || 2048),
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};
