# AGENTS.md

Guidance for coding agents working in the **Relay Studio** repository.

## Architecture Overview

Relay Studio is a full-stack TypeScript application combining a React + Vite visual DAG workflow studio with an Express server (`server.ts`) that executes multi-agent nodes across **Gemini**, **Groq**, and **LiteLLM** providers.

### Key Files

- `server.ts`: Express server running on port `3000`. Mounts Vite middlewares in development and serves `dist/` in production. Exposes `GET /api/health` and `POST /api/execute-node`.
- `src/App.tsx`: Top-level workspace shell, `localStorage` workflow persistence, topological DAG runner (`AbortController` cancellation), and view routing (`Canvas`, `Workflows`, `Execution`, `Export Code`).
- `src/types/workflow.ts`: Core types (`Workflow`, `WorkflowNode`, `WorkflowEdge`, `LLMProvider`, `ProviderConfig`, `ProviderParams`, `ExecutionLogEntry`).
- `src/data/presets.ts`: `PROVIDER_CATALOG` (Gemini, Groq, LiteLLM models & defaults), `PALETTE_TEMPLATES`, `TOOL_OPTIONS`, and `STARTER_WORKFLOWS`.
- `src/utils/workflowEngine.ts`: Topological sorting (Kahn's algorithm), cycle detection, column auto-layout, `resolveNodeProviderConfig`, and CrewAI `agents.yaml` / `tasks.yaml` / `crew.py` code generation.
- `src/components/`:
  - `WorkflowCanvas.tsx` & `NodeCard.tsx`: Pan/zoom canvas, HTML5 drag-and-drop from palette, pointer node dragging, and SVG cubic-bezier edge wiring.
  - `NodePalette.tsx`: Draggable building blocks and specialist agent templates.
  - `NodeInspector.tsx` & `ProviderConfigSection.tsx`: Crew-level and per-node provider/model/parameter configuration and output viewer.
  - `ExecutionPanel.tsx`, `TemplatesView.tsx`, `CodeExportView.tsx`: Trace table, workflow library/import, and CrewAI scaffolding export.

## Provider & Security Rules

1. **Server-Side Execution Only**: Never import `@google/genai` or pass `GEMINI_API_KEY`, `GROQ_API_KEY`, or `LITELLM_API_KEY` into client-side `src/` modules. All LLM requests go through `POST /api/execute-node`.
2. **No API Key UI**: Never add input fields or forms for API keys in the frontend. Credentials are supplied strictly via environment variables (`process.env`).
3. **Gemini SDK Pattern**: Keep Gemini calls on `ai.interactions.create({ model, input, system_instruction, store: false })` with `User-Agent: 'aistudio-build'` in `httpOptions`. Do not pass `temperature`/`top_p` to Gemini 4 models; use `generation_config.thinking_level` (`"low" | "medium" | "high"`) for `gemini-4-hydrogen`.
4. **Groq & LiteLLM**: Both use server-side OpenAI-compatible `/chat/completions` requests supporting `temperature`, `top_p`, and `max_tokens`. Always validate `litellmBaseUrl` as `http:` or `https:`.
5. **No Mock Fallbacks**: Surface upstream API errors and missing-key errors directly to the UI; never fabricate simulated agent outputs.

## Frontend Conventions

- **Tailwind CSS v4**: Configured in `src/index.css` with `@import "tailwindcss";` and `@custom-variant dark (&:where(.dark, .dark *));`.
- **Design System**: Keep the 3-zone top bar contract, single-line controls (`whitespace-nowrap shrink-0`), unboxed `·`-separated metadata, and `tabular-nums` for numeric readouts.

## Verification Commands

Always run typechecking and production build verification after edits:

```bash
npm run lint
npm run build
```
