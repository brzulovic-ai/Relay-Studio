import type {
  AgentTool,
  LLMProvider,
  PaletteTemplate,
  ProviderConfig,
  Workflow,
} from "../types/workflow";

export interface ProviderModelOption {
  id: string;
  label: string;
  summary: string;
}

export interface ProviderDefinition {
  id: LLMProvider;
  label: string;
  description: string;
  defaultModel: string;
  models: ProviderModelOption[];
  supportsCustomModel: boolean;
}

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  provider: "gemini",
  model: "gemini-4-hydrogen",
  params: {
    thinkingLevel: "medium",
    temperature: 0.4,
    maxTokens: 2048,
    topP: 0.95,
    litellmBaseUrl: "http://localhost:4000",
  },
};

export const PROVIDER_CATALOG: Record<LLMProvider, ProviderDefinition> = {
  gemini: {
    id: "gemini",
    label: "Gemini",
    description: "Google Gemini Interactions API via server environment",
    defaultModel: "gemini-4-hydrogen",
    supportsCustomModel: false,
    models: [
      {
        id: "gemini-4-hydrogen",
        label: "Gemini 4 Hydrogen",
        summary: "Balanced reasoning, tools, and speed",
      },
      {
        id: "gemini-3.5-flash-lite",
        label: "Gemini 3.5 Flash Lite",
        summary: "Ultra-fast low-latency execution",
      },
    ],
  },
  groq: {
    id: "groq",
    label: "Groq",
    description: "High-speed LPU inference via OpenAI-compatible API",
    defaultModel: "llama-3.3-70b-versatile",
    supportsCustomModel: true,
    models: [
      {
        id: "llama-3.3-70b-versatile",
        label: "Llama 3.3 70B Versatile",
        summary: "Strong general reasoning and structured output",
      },
      {
        id: "llama-3.1-8b-instant",
        label: "Llama 3.1 8B Instant",
        summary: "Sub-second lightweight task processing",
      },
      {
        id: "deepseek-r1-distill-llama-70b",
        label: "DeepSeek R1 Distill 70B",
        summary: "Step-by-step analytical reasoning",
      },
      {
        id: "mixtral-8x7b-32768",
        label: "Mixtral 8x7B 32K",
        summary: "MoE synthesis with 32K context window",
      },
      {
        id: "gemma2-9b-it",
        label: "Gemma 2 9B IT",
        summary: "Compact instruction-tuned model",
      },
    ],
  },
  litellm: {
    id: "litellm",
    label: "LiteLLM",
    description: "Unified proxy routing to OpenAI, Anthropic, Ollama, and more",
    defaultModel: "openai/gpt-4o",
    supportsCustomModel: true,
    models: [
      {
        id: "openai/gpt-4o",
        label: "openai/gpt-4o",
        summary: "OpenAI flagship via LiteLLM proxy",
      },
      {
        id: "anthropic/claude-3-5-sonnet-20241022",
        label: "anthropic/claude-3-5-sonnet",
        summary: "Anthropic Claude 3.5 Sonnet via LiteLLM",
      },
      {
        id: "groq/llama-3.3-70b-versatile",
        label: "groq/llama-3.3-70b-versatile",
        summary: "Groq routed through LiteLLM gateway",
      },
      {
        id: "gemini/gemini-4-hydrogen",
        label: "gemini/gemini-4-hydrogen",
        summary: "Gemini routed through LiteLLM gateway",
      },
      {
        id: "ollama/llama3.2",
        label: "ollama/llama3.2",
        summary: "Local Ollama inference via LiteLLM",
      },
    ],
  },
};

export const MODEL_OPTIONS = PROVIDER_CATALOG.gemini.models;

export const TOOL_OPTIONS: Array<{
  id: AgentTool;
  label: string;
  description: string;
}> = [
  {
    id: "google_search",
    label: "Web Search",
    description: "Ground responses with live web search (Gemini)",
  },
  {
    id: "url_reader",
    label: "URL Reader",
    description: "Extract structured context from referenced links",
  },
  {
    id: "code_analysis",
    label: "Code Analyzer",
    description: "Inspect architecture, syntax, and edge cases",
  },
  {
    id: "json_formatter",
    label: "Structured JSON",
    description: "Enforce clean structured schemas in output",
  },
  {
    id: "fact_checker",
    label: "Claim Verifier",
    description: "Cross-check claims and flag unsupported assumptions",
  },
];

export const PALETTE_TEMPLATES: PaletteTemplate[] = [
  {
    id: "tpl-input",
    type: "input",
    label: "Crew Input",
    subtitle: "Starting brief or topic variable",
    category: "core",
    defaultData: {
      title: "Crew Input",
      variableName: "topic",
      inputValue: "Enter your workflow topic or source brief here.",
    },
  },
  {
    id: "tpl-agent",
    type: "agent",
    label: "Custom Agent",
    subtitle: "Autonomous role, goal, and tools",
    category: "core",
    defaultData: {
      title: "Specialist Agent",
      role: "Domain Specialist",
      goal: "Analyze the provided context and generate high-signal insights.",
      backstory:
        "Experienced practitioner focused on clarity, evidence, and structured synthesis.",
      taskPrompt: "Review the upstream input and produce your domain analysis.",
      expectedOutput: "Concise structured findings with bulleted takeaways.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: [],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-task",
    type: "task",
    label: "Task Step",
    subtitle: "Focused transformation or prompt step",
    category: "core",
    defaultData: {
      title: "Transform Task",
      role: "Workflow Processor",
      taskPrompt:
        "Transform the upstream context into a structured outline with key action items.",
      expectedOutput: "Clean Markdown list with clear headings.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      tools: [],
    },
  },
  {
    id: "tpl-gate",
    type: "gate",
    label: "Quality Gate",
    subtitle: "Pass or revise checkpoint",
    category: "core",
    defaultData: {
      title: "Quality Review Gate",
      branchCriteria:
        "Verify that all claims are specific, coherent, and free of filler language.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    },
  },
  {
    id: "tpl-output",
    type: "output",
    label: "Crew Output",
    subtitle: "Final synthesized deliverable",
    category: "core",
    defaultData: {
      title: "Final Deliverable",
      taskPrompt:
        "Synthesize all upstream work into a cohesive, executive-ready Markdown report.",
      expectedOutput: "Polished Markdown brief with summary and next steps.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
    },
  },
  {
    id: "tpl-researcher",
    type: "agent",
    label: "Market Researcher",
    subtitle: "Web-grounded intelligence analyst",
    category: "specialist",
    defaultData: {
      title: "Market Researcher",
      role: "Senior Market Intelligence Analyst",
      goal: "Uncover market landscape, key players, and emerging customer signals.",
      backstory:
        "Former product strategy researcher known for separating durable trends from hype.",
      taskPrompt:
        "Research the topic from the upstream input. Identify 3 core market dynamics, key competitors, and buyer pain points.",
      expectedOutput: "Structured research memo with cited market observations.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["google_search", "fact_checker"],
      allowDelegation: true,
    },
  },
  {
    id: "tpl-writer",
    type: "agent",
    label: "Editorial Writer",
    subtitle: "Crisp narrative & executive copy",
    category: "specialist",
    defaultData: {
      title: "Editorial Writer",
      role: "Principal Technical Storyteller",
      goal: "Turn raw research into compelling, readable prose.",
      backstory:
        "Seasoned editor who eliminates jargon and sharpens every paragraph for executive readers.",
      taskPrompt:
        "Draft a clear, engaging narrative based on the upstream findings. Lead with the strongest insight.",
      expectedOutput: "Publication-ready draft in clean Markdown.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: [],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-architect",
    type: "agent",
    label: "Systems Architect",
    subtitle: "Technical feasibility & risk audit",
    category: "specialist",
    defaultData: {
      title: "Systems Architect",
      role: "Staff Distributed Systems Engineer",
      goal: "Evaluate technical architecture, bottlenecks, and implementation trade-offs.",
      backstory:
        "Built high-throughput developer platforms and prioritizes pragmatic, maintainable designs.",
      taskPrompt:
        "Assess technical requirements and surface concrete risks, integration boundaries, and recommended architecture.",
      expectedOutput: "Architecture review with trade-off matrix and recommendations.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["code_analysis"],
      allowDelegation: false,
    },
  },
];

export const STARTER_WORKFLOWS: Workflow[] = [
  {
    id: "crew-market-brief",
    name: "Product Launch Research Crew",
    description:
      "Researches market context, evaluates positioning risks, and compiles an executive launch brief.",
    process: "sequential",
    crewGoal:
      "Produce an evidence-backed product launch brief ready for leadership review.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "node-input-1",
        type: "input",
        position: { x: 80, y: 180 },
        data: {
          title: "Launch Topic",
          variableName: "topic",
          inputValue:
            "Autonomous code review agents for mid-market engineering teams (50-250 developers)",
        },
      },
      {
        id: "node-agent-research",
        type: "agent",
        position: { x: 400, y: 90 },
        data: {
          title: "Market Researcher",
          role: "Senior Market Intelligence Analyst",
          goal: "Map competitor positioning, buyer objections, and adoption drivers.",
          backstory:
            "10+ years analyzing developer tools and B2B SaaS go-to-market motions.",
          taskPrompt:
            "Investigate current demand, top alternatives, and primary engineering buyer pain points for the launch topic.",
          expectedOutput:
            "Bullet-pointed research brief covering market gap, 3 key competitors, and buyer triggers.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["google_search", "fact_checker"],
          allowDelegation: true,
        },
      },
      {
        id: "node-agent-strategist",
        type: "agent",
        position: { x: 400, y: 310 },
        data: {
          title: "Positioning Strategist",
          role: "Product Marketing Director",
          goal: "Craft sharp differentiation and concrete value propositions.",
          backstory:
            "Specializes in turning technical capabilities into clear ROI narratives for VP Engineering buyers.",
          taskPrompt:
            "Define the ideal customer profile, sharpest positioning wedge, and 3 messaging pillars based on the topic.",
          expectedOutput: "Positioning framework with messaging pillars and proof points.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "node-gate-review",
        type: "gate",
        position: { x: 740, y: 200 },
        data: {
          title: "Messaging Gate",
          branchCriteria:
            "Ensure research findings and positioning pillars align without generic buzzwords and include concrete buyer value.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
        },
      },
      {
        id: "node-output-brief",
        type: "output",
        position: { x: 1060, y: 200 },
        data: {
          title: "Executive Launch Brief",
          taskPrompt:
            "Combine the market research, positioning framework, and gate feedback into a crisp 1-page launch brief.",
          expectedOutput:
            "Executive Summary, Market Landscape, Positioning Strategy, and Recommended Next Steps.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      {
        id: "edge-1",
        source: "node-input-1",
        target: "node-agent-research",
      },
      {
        id: "edge-2",
        source: "node-input-1",
        target: "node-agent-strategist",
      },
      {
        id: "edge-3",
        source: "node-agent-research",
        target: "node-gate-review",
      },
      {
        id: "edge-4",
        source: "node-agent-strategist",
        target: "node-gate-review",
      },
      {
        id: "edge-5",
        source: "node-gate-review",
        target: "node-output-brief",
      },
    ],
  },
  {
    id: "crew-editorial-pipeline",
    name: "Editorial Content Pipeline",
    description:
      "Takes a raw concept through outlining, long-form drafting, and editorial review.",
    process: "sequential",
    crewGoal:
      "Deliver an authoritative, deeply structured technical article ready to publish.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "ed-input",
        type: "input",
        position: { x: 80, y: 180 },
        data: {
          title: "Article Premise",
          variableName: "premise",
          inputValue:
            "Why deterministic state machines still matter when building reliable multi-agent workflows.",
        },
      },
      {
        id: "ed-task-outline",
        type: "task",
        position: { x: 390, y: 180 },
        data: {
          title: "Outline Architect",
          role: "Content Strategist",
          taskPrompt:
            "Create a 4-section article outline with a sharp thesis, concrete examples, and clear takeaways.",
          expectedOutput: "Numbered section outline with key points per section.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
          tools: [],
        },
      },
      {
        id: "ed-agent-writer",
        type: "agent",
        position: { x: 700, y: 180 },
        data: {
          title: "Technical Writer",
          role: "Staff Engineering Author",
          goal: "Write crisp, authoritative prose grounded in real engineering trade-offs.",
          backstory:
            "Writes widely read engineering essays with zero fluff and vivid mental models.",
          taskPrompt:
            "Expand the outline into a tight, readable 500-word article using concrete examples.",
          expectedOutput: "Markdown essay with H2 headings and concise paragraphs.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "ed-output",
        type: "output",
        position: { x: 1010, y: 180 },
        data: {
          title: "Final Article",
          taskPrompt:
            "Polish headline, tighten transitions, and output the publication-ready Markdown article.",
          expectedOutput: "Final Markdown article with title and subtitle.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "ed-e1", source: "ed-input", target: "ed-task-outline" },
      { id: "ed-e2", source: "ed-task-outline", target: "ed-agent-writer" },
      { id: "ed-e3", source: "ed-agent-writer", target: "ed-output" },
    ],
  },
  {
    id: "crew-arch-audit",
    name: "Architecture & Risk Review",
    description:
      "Evaluates a proposed system design for scalability, failure modes, and concrete mitigations.",
    process: "hierarchical",
    crewGoal:
      "Identify architectural blind spots before implementation begins.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "arch-in",
        type: "input",
        position: { x: 80, y: 180 },
        data: {
          title: "System Proposal",
          variableName: "spec",
          inputValue:
            "Real-time webhook ingestion pipeline handling 15,000 events/sec with PostgreSQL storage and downstream customer notifications.",
        },
      },
      {
        id: "arch-sys",
        type: "agent",
        position: { x: 400, y: 180 },
        data: {
          title: "Systems Architect",
          role: "Principal Distributed Systems Engineer",
          goal: "Spot throughput bottlenecks, queue backpressure issues, and database contention.",
          backstory:
            "Designed high-volume ingestion pipelines across multi-region cloud environments.",
          taskPrompt:
            "Review the proposal and identify the top 3 scaling risks and exact architectural changes needed.",
          expectedOutput: "Technical bottleneck analysis and revised component flow.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis"],
          allowDelegation: true,
        },
      },
      {
        id: "arch-out",
        type: "output",
        position: { x: 740, y: 180 },
        data: {
          title: "Audit Sign-Off Report",
          taskPrompt:
            "Format the architecture findings into a clear checklist of P0/P1 mitigations.",
          expectedOutput: "Prioritized engineering action plan.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "arch-e1", source: "arch-in", target: "arch-sys" },
      { id: "arch-e2", source: "arch-sys", target: "arch-out" },
    ],
  },
];
