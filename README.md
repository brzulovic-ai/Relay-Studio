# Relay Studio

Relay Studio is a visual multi-agent workflow builder and CrewAI alternative. Design directed acyclic agent pipelines with drag-and-drop nodes, switch inference providers (**Gemini**, **Groq**, or **LiteLLM**) at the crew or node level, execute workflows live, and export ready-to-run CrewAI `crew.py`, `agents.yaml`, and `tasks.yaml` scaffolding.

## Features

- **Drag-and-Drop Visual Canvas**: Pan, zoom, grid snap, auto-layout, and connect `Input`, `Agent`, `Task`, `Quality Gate`, and `Output` nodes with SVG Bezier wires and cycle protection.
- **Multi-Provider & Parameter Config**: Switch between **Gemini**, **Groq**, and **LiteLLM** globally in Crew Configuration or override per node. Tune provider-specific parameters (`thinking_level` for Gemini; `temperature`, `top_p`, `max_tokens`, and custom model IDs / proxy URL for Groq and LiteLLM).
- **Live Topological Execution**: Run workflows in topological order with upstream context passing, real-time step status updates, timing metrics, and a dedicated Execution Trace viewer.
- **Workflow Management & Export**: Save multiple workflows locally, start from curated blueprints, import/export workflow JSON, and download generated `crew.py`, `agents.yaml`, and `tasks.yaml` files.

## Quick Start (Local)

1. Install dependencies (Node.js 22+ recommended):

   ```bash
   npm install
   ```

2. Configure environment variables in `.env` (see `.env.example`):

   ```env
   GEMINI_API_KEY="your-gemini-key"
   GROQ_API_KEY="your-groq-key"         # Optional, required when running Groq nodes
   LITELLM_BASE_URL="http://localhost:4000"
   LITELLM_API_KEY=""                   # Optional, if your LiteLLM proxy requires auth
   ```

3. Start the development server on `http://localhost:3000`:

   ```bash
   npm run dev
   ```

## Docker & Compose

Run Relay Studio in a multi-stage Node 22 container:

```bash
# Build and start Relay Studio on http://localhost:3000
make docker-up

# Or start Relay Studio alongside a local LiteLLM proxy on :4000
make compose-litellm

# Deploy under a subpath (e.g. /relay-studio)
BASE_PATH=/relay-studio make docker-up
```

Stop containers anytime with:

```bash
make docker-down
```

## Makefile Targets

| Target | Description |
| --- | --- |
| `make dev` | Start Express + Vite dev server on port `3000` |
| `make build` | Build production frontend bundle into `dist/` |
| `make start` | Run production server (`NODE_ENV=production node server.ts`) |
| `make lint` | Run TypeScript typechecking (`tsc --noEmit`) |
| `make docker-build` | Build the production Docker image |
| `make docker-up` | Build and start services via `compose.yml` |
| `make compose-litellm` | Start Relay Studio with the optional `litellm` proxy service |
| `make docker-down` | Stop Docker Compose services |
