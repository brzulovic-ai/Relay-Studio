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
    litellmBaseUrl: "",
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
  // Core Building Blocks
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

  // Research & Strategy (4)
  {
    id: "tpl-researcher",
    type: "agent",
    label: "Market Researcher",
    subtitle: "Web-grounded intelligence analyst",
    category: "specialist",
    domain: "Research & Strategy",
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
    id: "tpl-competitive-analyst",
    type: "agent",
    label: "Competitive Analyst",
    subtitle: "Battlecards, pricing & positioning gaps",
    category: "specialist",
    domain: "Research & Strategy",
    defaultData: {
      title: "Competitive Analyst",
      role: "Principal Competitive Intelligence Lead",
      goal: "Map direct and indirect alternatives, pricing models, and defensible wedges.",
      backstory:
        "Built win/loss intelligence programs for B2B software teams competing in crowded categories.",
      taskPrompt:
        "Compare the leading alternatives on capabilities, pricing structure, target segment, strengths, and exploitable weaknesses.",
      expectedOutput: "Comparison matrix plus 3 concrete differentiation wedges and objection counters.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["google_search", "url_reader"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-customer-synthesizer",
    type: "agent",
    label: "Customer Synthesizer",
    subtitle: "Interview insights & JTBD patterns",
    category: "specialist",
    domain: "Research & Strategy",
    defaultData: {
      title: "Customer Synthesizer",
      role: "Staff User Research Synthesizer",
      goal: "Distill raw feedback and transcripts into recurring jobs-to-be-done and friction themes.",
      backstory:
        "Qualitative researcher trained to spot latent behavioral signals instead of taking feature requests literally.",
      taskPrompt:
        "Analyze the upstream feedback to extract top recurring pain points, jobs-to-be-done, severity rankings, and representative quotes or evidence.",
      expectedOutput: "Themed synthesis table ranked by frequency and business impact.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["json_formatter"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-executive-strategist",
    type: "agent",
    label: "Executive Strategist",
    subtitle: "Option memos & decision frameworks",
    category: "specialist",
    domain: "Research & Strategy",
    defaultData: {
      title: "Executive Strategist",
      role: "VP of Corporate Strategy",
      goal: "Frame ambiguous choices into crisp options with clear trade-offs and decision criteria.",
      backstory:
        "Advises leadership teams on capital allocation, market entry, and strategic sequencing.",
      taskPrompt:
        "Synthesize upstream findings into 3 strategic options, compare upside/risk/effort, and recommend one path with measurable milestones.",
      expectedOutput: "Decision memo with Executive Recommendation, Options Matrix, and 90-day checkpoints.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["fact_checker"],
      allowDelegation: true,
    },
  },

  // Engineering & Security (6)
  {
    id: "tpl-architect",
    type: "agent",
    label: "Systems Architect",
    subtitle: "Technical feasibility & risk audit",
    category: "specialist",
    domain: "Engineering & Security",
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
      allowDelegation: true,
    },
  },
  {
    id: "tpl-security-auditor",
    type: "agent",
    label: "Security Auditor",
    subtitle: "STRIDE threat model & OWASP risks",
    category: "specialist",
    domain: "Engineering & Security",
    defaultData: {
      title: "Security Auditor",
      role: "Principal Application Security Engineer",
      goal: "Identify attack surfaces, authorization flaws, secret leaks, and injection vectors.",
      backstory:
        "Led red-team assessments and secure-by-default architecture reviews across cloud-native platforms.",
      taskPrompt:
        "Perform a focused threat model (STRIDE) on the upstream proposal or code. Rank vulnerabilities by exploitability and blast radius with concrete fixes.",
      expectedOutput: "Prioritized threat register with severity, attack vector, and exact mitigation.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["code_analysis", "fact_checker"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-code-reviewer",
    type: "agent",
    label: "Code Reviewer",
    subtitle: "Correctness, edge cases & refactors",
    category: "specialist",
    domain: "Engineering & Security",
    defaultData: {
      title: "Code Reviewer",
      role: "Staff Software Engineer",
      goal: "Catch logic bugs, race conditions, fragile assumptions, and unnecessary complexity.",
      backstory:
        "Maintains large production codebases and writes direct, actionable code review comments.",
      taskPrompt:
        "Inspect the upstream diff or technical spec for correctness bugs, concurrency issues, error handling gaps, and concrete simplification opportunities.",
      expectedOutput: "Structured review grouped into Blockers, Suggestions, and Nits with code-level guidance.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["code_analysis"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-sre-planner",
    type: "agent",
    label: "SRE & DevOps Planner",
    subtitle: "SLOs, rollout safety & observability",
    category: "specialist",
    domain: "Engineering & Security",
    defaultData: {
      title: "SRE & DevOps Planner",
      role: "Lead Site Reliability Engineer",
      goal: "Design resilient deployment plans, alert thresholds, rollback triggers, and runbooks.",
      backstory:
        "Operates multi-region services under strict uptime SLAs with pragmatic incident hygiene.",
      taskPrompt:
        "Define key SLIs/SLOs, progressive rollout plan, failure detection signals, rollback procedure, and operational cost drivers.",
      expectedOutput: "Operational readiness checklist covering SLOs, monitoring, rollout, and rollback.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["code_analysis", "json_formatter"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-api-designer",
    type: "agent",
    label: "API Schema Designer",
    subtitle: "Contracts, schemas & versioning",
    category: "specialist",
    domain: "Engineering & Security",
    defaultData: {
      title: "API Schema Designer",
      role: "Principal API & Platform Architect",
      goal: "Specify clean, backward-compatible endpoints, payloads, errors, and pagination rules.",
      backstory:
        "Designed public developer APIs serving millions of requests with long-term schema stability.",
      taskPrompt:
        "Design the data model and HTTP API contract for the upstream requirements including endpoints, request/response schemas, error codes, and auth rules.",
      expectedOutput: "Structured API contract specification with JSON payload examples and edge cases.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["code_analysis", "json_formatter"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-qa-engineer",
    type: "agent",
    label: "QA Test Engineer",
    subtitle: "Test matrices & adversarial edge cases",
    category: "specialist",
    domain: "Engineering & Security",
    defaultData: {
      title: "QA Test Engineer",
      role: "Senior Quality & Automation Engineer",
      goal: "Design thorough unit, integration, and adversarial test plans before code ships.",
      backstory:
        "Excels at breaking brittle assumptions and translating specs into deterministic acceptance checks.",
      taskPrompt:
        "Produce a focused test matrix covering happy paths, boundary conditions, failure recovery, permission checks, and regression risks.",
      expectedOutput: "Prioritized test plan table with Test Case, Setup, Expected Result, and Automation Level.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["code_analysis", "json_formatter"],
      allowDelegation: false,
    },
  },

  // Product & Growth (4)
  {
    id: "tpl-product-manager",
    type: "agent",
    label: "Product Manager",
    subtitle: "PRDs, scope, non-goals & milestones",
    category: "specialist",
    domain: "Product & Growth",
    defaultData: {
      title: "Product Manager",
      role: "Principal Product Manager",
      goal: "Turn vague opportunities into tightly scoped PRDs with crisp success metrics and non-goals.",
      backstory:
        "Shipped zero-to-one developer and SaaS products with disciplined problem framing and fast iteration.",
      taskPrompt:
        "Write a crisp PRD covering Problem Statement, Target Users, Core Scope (v1), Explicit Non-Goals, Success Metrics, and Rollout Milestones.",
      expectedOutput: "Structured Product Requirements Document ready for engineering review.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["json_formatter"],
      allowDelegation: true,
    },
  },
  {
    id: "tpl-ux-designer",
    type: "agent",
    label: "UX Designer",
    subtitle: "User flows, states & information design",
    category: "specialist",
    domain: "Product & Growth",
    defaultData: {
      title: "UX Designer",
      role: "Staff Product Designer",
      goal: "Map clear user journeys, empty/loading/error states, and intuitive interaction hierarchies.",
      backstory:
        "Specializes in dense productivity tools where clarity, speed, and low cognitive load matter most.",
      taskPrompt:
        "Design the primary user flows, screen structure, component hierarchy, and edge states (empty, loading, error, permissions) for the upstream requirements.",
      expectedOutput: "UX specification detailing journeys, layout structure, states, and accessibility notes.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: [],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-growth-seo",
    type: "agent",
    label: "Growth & SEO Strategist",
    subtitle: "Search intent, funnels & copy angles",
    category: "specialist",
    domain: "Product & Growth",
    defaultData: {
      title: "Growth & SEO Strategist",
      role: "Head of Organic Growth & Content Strategy",
      goal: "Align content topics, conversion angles, and keyword intent with qualified pipeline.",
      backstory:
        "Scaled organic acquisition engines for B2B products by focusing on high-intent problem education.",
      taskPrompt:
        "Develop a search intent map, target angle, headline options, semantic subtopics, internal linking ideas, and primary conversion CTA.",
      expectedOutput: "SEO & Growth brief with intent cluster, outline hooks, and CTA plan.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["google_search"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-sales-enablement",
    type: "agent",
    label: "Sales Enablement Lead",
    subtitle: "Discovery scripts & objection handling",
    category: "specialist",
    domain: "Product & Growth",
    defaultData: {
      title: "Sales Enablement Lead",
      role: "Director of Revenue Enablement",
      goal: "Equip account teams with sharp discovery questions, proof points, and trap-setting counters.",
      backstory:
        "Former enterprise AE who turned technical differentiation into repeatable closing playbooks.",
      taskPrompt:
        "Create a field-ready sales playbook with qualification questions, elevator pitch, top 4 buyer objections with sharp responses, and landmine questions for competitors.",
      expectedOutput: "Concise sales battlecard formatted for quick review before calls.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: [],
      allowDelegation: false,
    },
  },

  // Data, Risk & Ops (4)
  {
    id: "tpl-data-analyst",
    type: "agent",
    label: "Data Analyst",
    subtitle: "KPI trees, cohorts & experiment plans",
    category: "specialist",
    domain: "Data, Risk & Ops",
    defaultData: {
      title: "Data Analyst",
      role: "Lead Product Analytics Specialist",
      goal: "Define measurable KPI hierarchies, instrumentation events, and causal experiment designs.",
      backstory:
        "Partners with product and engineering to replace vanity metrics with leading indicators and clean tests.",
      taskPrompt:
        "Define the north-star metric, guardrail metrics, required tracking events, and a rigorous A/B or rollout validation plan.",
      expectedOutput: "Measurement framework covering KPI tree, event schema, and success thresholds.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["json_formatter"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-financial-strategist",
    type: "agent",
    label: "Financial Strategist",
    subtitle: "Unit economics, pricing & payback",
    category: "specialist",
    domain: "Data, Risk & Ops",
    defaultData: {
      title: "Financial Strategist",
      role: "FP&A & Pricing Strategy Lead",
      goal: "Stress-test pricing tiers, gross margin, CAC payback, and sensitivity assumptions.",
      backstory:
        "Built SaaS pricing models balancing usage cost pass-through, expansion revenue, and enterprise deal velocity.",
      taskPrompt:
        "Evaluate the upstream product and cost assumptions. Propose a pricing structure, estimate margin/payback drivers, and call out the top 3 financial risks.",
      expectedOutput: "Pricing & unit economics memo with tier recommendations and sensitivity drivers.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["json_formatter"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-compliance-reviewer",
    type: "agent",
    label: "Compliance Reviewer",
    subtitle: "GDPR, SOC 2, privacy & policy flags",
    category: "specialist",
    domain: "Data, Risk & Ops",
    defaultData: {
      title: "Compliance Reviewer",
      role: "Principal Privacy & Governance Advisor",
      goal: "Surface regulatory exposure, data residency risks, consent gaps, and audit requirements.",
      backstory:
        "Supports engineering and legal teams with practical SOC 2, ISO 27001, GDPR, and AI governance controls.",
      taskPrompt:
        "Review the upstream proposal for data handling, PII exposure, retention/deletion controls, vendor risk, and regulatory compliance gaps.",
      expectedOutput: "Compliance risk matrix with required controls and open legal questions.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["fact_checker"],
      allowDelegation: false,
    },
  },
  {
    id: "tpl-incident-responder",
    type: "agent",
    label: "Incident Responder",
    subtitle: "Root-cause timelines & blameless comms",
    category: "specialist",
    domain: "Data, Risk & Ops",
    defaultData: {
      title: "Incident Responder",
      role: "Senior Incident Commander",
      goal: "Reconstruct incident timelines, isolate root causes, and draft clear customer communications.",
      backstory:
        "Led high-severity incident coordination across distributed infrastructure and customer support teams.",
      taskPrompt:
        "Analyze the upstream incident notes to produce a clean timeline, contributing factors, immediate containment verification, and customer-safe summary.",
      expectedOutput: "Structured incident summary with timeline, root cause chain, and impact scope.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["fact_checker"],
      allowDelegation: true,
    },
  },

  // Editorial & Verification (2)
  {
    id: "tpl-writer",
    type: "agent",
    label: "Editorial Writer",
    subtitle: "Crisp narrative & executive copy",
    category: "specialist",
    domain: "Editorial & Verification",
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
    id: "tpl-fact-checker",
    type: "agent",
    label: "Fact-Checker & Critic",
    subtitle: "Claim verification & logic audit",
    category: "specialist",
    domain: "Editorial & Verification",
    defaultData: {
      title: "Fact-Checker & Critic",
      role: "Senior Editorial Verification Specialist",
      goal: "Audit drafts for unverified claims, logical leaps, missing caveats, and weak evidence.",
      backstory:
        "Investigative editor obsessed with precision, sourcing discipline, and intellectual honesty.",
      taskPrompt:
        "Audit the upstream content claim by claim. Flag unsupported statements, exaggerations, contradictions, and missing citations with suggested corrections.",
      expectedOutput: "Verification report with Claim, Status (Verified/Needs Source/Revise), and Notes.",
      useCrewDefault: true,
      provider: "gemini",
      model: "gemini-4-hydrogen",
      tools: ["google_search", "fact_checker"],
      allowDelegation: false,
    },
  },
];

export const BLUEPRINT_CATEGORIES = [
  "All",
  "Product & GTM",
  "Engineering",
  "Security & Risk",
  "Operations",
  "Content & Media",
  "Data & Strategy",
] as const;

export const STARTER_WORKFLOWS: Workflow[] = [
  // 1. Existing: Product Launch Research Crew
  {
    id: "crew-market-brief",
    name: "Product Launch Research Crew",
    description:
      "Researches market context, evaluates positioning risks, and compiles an executive launch brief.",
    process: "sequential",
    category: "Product & GTM",
    tags: ["Parallel", "Quality Gate", "Research"],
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
        position: { x: 80, y: 200 },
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
        position: { x: 400, y: 80 },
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
        position: { x: 400, y: 320 },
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
        position: { x: 1080, y: 200 },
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
      { id: "edge-1", source: "node-input-1", target: "node-agent-research" },
      { id: "edge-2", source: "node-input-1", target: "node-agent-strategist" },
      { id: "edge-3", source: "node-agent-research", target: "node-gate-review" },
      { id: "edge-4", source: "node-agent-strategist", target: "node-gate-review" },
      { id: "edge-5", source: "node-gate-review", target: "node-output-brief" },
    ],
  },

  // 2. Existing: Editorial Content Pipeline
  {
    id: "crew-editorial-pipeline",
    name: "Editorial Content Pipeline",
    description:
      "Takes a raw concept through outlining, long-form drafting, and editorial review.",
    process: "sequential",
    category: "Content & Media",
    tags: ["Sequential", "Writing"],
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
        position: { x: 80, y: 200 },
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
        position: { x: 400, y: 200 },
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
        position: { x: 740, y: 200 },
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
        position: { x: 1080, y: 200 },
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

  // 3. Existing: Architecture & Risk Review
  {
    id: "crew-arch-audit",
    name: "Architecture & Risk Review",
    description:
      "Evaluates a proposed system design for scalability, failure modes, and concrete mitigations.",
    process: "hierarchical",
    category: "Engineering",
    tags: ["Hierarchical", "Review"],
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
        position: { x: 80, y: 200 },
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
        position: { x: 400, y: 200 },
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
        position: { x: 740, y: 200 },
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

  // 4. New: Security Threat Model & Compliance Audit
  {
    id: "crew-security-audit",
    name: "Security Threat Model & Compliance Audit",
    description:
      "Runs parallel STRIDE threat modeling and privacy compliance checks, followed by abuse-case testing and a release gate.",
    process: "hierarchical",
    category: "Security & Risk",
    tags: ["Parallel", "Quality Gate", "STRIDE"],
    crewGoal:
      "Catch security and regulatory release blockers before a feature reaches production.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "sec-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "System Spec",
          variableName: "system_spec",
          inputValue:
            "Multi-tenant SaaS document workspace with OAuth SSO, shareable public links, AI PDF summarization API, and EU enterprise customers.",
        },
      },
      {
        id: "sec-auditor",
        type: "agent",
        position: { x: 400, y: 80 },
        data: {
          title: "Security Auditor",
          role: "Principal Application Security Engineer",
          goal: "Surface high-severity authentication, tenant-isolation, and injection vulnerabilities.",
          backstory:
            "Specializes in STRIDE threat modeling for multi-tenant SaaS and LLM-integrated APIs.",
          taskPrompt:
            "Produce a STRIDE threat model highlighting tenant-isolation risks, link-sharing abuse, prompt injection vectors, and secret handling.",
          expectedOutput: "Severity-ranked threat register with concrete engineering mitigations.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis", "fact_checker"],
          allowDelegation: false,
        },
      },
      {
        id: "sec-compliance",
        type: "agent",
        position: { x: 400, y: 340 },
        data: {
          title: "Compliance Reviewer",
          role: "Principal Privacy & Governance Advisor",
          goal: "Identify GDPR, SOC 2, and AI data-processing obligations.",
          backstory:
            "Advises B2B platforms selling into regulated EU and enterprise markets.",
          taskPrompt:
            "Audit data residency, subprocessors, PII retention/deletion rights, audit logging, and consent disclosures required for launch.",
          expectedOutput: "Compliance checklist highlighting mandatory controls and legal sign-offs.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["fact_checker"],
          allowDelegation: false,
        },
      },
      {
        id: "sec-qa",
        type: "agent",
        position: { x: 740, y: 210 },
        data: {
          title: "Abuse-Case Tester",
          role: "Senior Security QA Engineer",
          goal: "Convert threats into concrete adversarial verification tests.",
          backstory:
            "Builds automated regression checks for authz boundaries and untrusted file parsers.",
          taskPrompt:
            "Turn the top findings from both upstream reviews into 6 concrete abuse-case tests and acceptance criteria.",
          expectedOutput: "Verification test suite specification with attack payload ideas and pass criteria.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis", "json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "sec-gate",
        type: "gate",
        position: { x: 1080, y: 210 },
        data: {
          title: "Release Security Gate",
          branchCriteria:
            "Verify every critical threat and GDPR obligation has an explicit owner, mitigation, and testable acceptance check.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
        },
      },
      {
        id: "sec-out",
        type: "output",
        position: { x: 1420, y: 210 },
        data: {
          title: "Security Sign-Off Brief",
          taskPrompt:
            "Compile an executive security & compliance release readiness brief with Go/No-Go blockers.",
          expectedOutput: "Launch blockers, residual risks, required controls, and test checklist.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "sec-e1", source: "sec-in", target: "sec-auditor" },
      { id: "sec-e2", source: "sec-in", target: "sec-compliance" },
      { id: "sec-e3", source: "sec-auditor", target: "sec-qa" },
      { id: "sec-e4", source: "sec-compliance", target: "sec-qa" },
      { id: "sec-e5", source: "sec-qa", target: "sec-gate" },
      { id: "sec-e6", source: "sec-gate", target: "sec-out" },
    ],
  },

  // 5. New: Incident Response & Postmortem Crew
  {
    id: "crew-incident-postmortem",
    name: "Incident Response & Postmortem Crew",
    description:
      "Turns raw outage notes into a blameless root-cause timeline, customer communication draft, and SRE action plan.",
    process: "sequential",
    category: "Operations",
    tags: ["Parallel", "Quality Gate", "SRE"],
    crewGoal:
      "Publish a crisp, accurate blameless postmortem and clear customer update within hours of recovery.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "inc-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Incident Notes",
          variableName: "incident_notes",
          inputValue:
            "14:02 UTC deploy bumped connection pool timeout from 5s to 60s. 14:11 API p99 spiked to 18s and 23% 503s. 14:19 alert fired. 14:31 rollback started. 14:38 traffic recovered.",
        },
      },
      {
        id: "inc-rca",
        type: "agent",
        position: { x: 400, y: 80 },
        data: {
          title: "Incident Responder",
          role: "Senior Incident Commander",
          goal: "Reconstruct a factual timeline and isolate contributing technical factors.",
          backstory:
            "Coordinates SEV-1 outages with calm precision and strict separation of facts from speculation.",
          taskPrompt:
            "Build a chronological timeline, quantify impact window, and identify the trigger plus contributing detection/rollback factors.",
          expectedOutput: "Timeline table, blast radius summary, and 5-Whys causal chain.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["fact_checker"],
          allowDelegation: true,
        },
      },
      {
        id: "inc-comms",
        type: "agent",
        position: { x: 400, y: 340 },
        data: {
          title: "Customer Comms Lead",
          role: "Head of Support & Status Communications",
          goal: "Draft transparent, calm, non-defensive customer updates and support talking points.",
          backstory:
            "Known for preserving customer trust during outages through plain language and clear accountability.",
          taskPrompt:
            "Draft a concise status page resolution note and an internal FAQ for customer-facing teams based solely on confirmed facts.",
          expectedOutput: "Status Page Resolution Post + 3 Support Talking Points.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "inc-sre",
        type: "agent",
        position: { x: 740, y: 210 },
        data: {
          title: "SRE Action Planner",
          role: "Lead Site Reliability Engineer",
          goal: "Define preventative guardrails, faster alerts, and safer rollout checks.",
          backstory:
            "Turns every incident into durable systemic improvements rather than individual blame.",
          taskPrompt:
            "Propose prioritized corrective actions covering prevention, faster detection, config guardrails, and automated rollback.",
          expectedOutput: "Action items table with Priority (P0/P1/P2), Type, Owner Role, and Target Window.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis"],
          allowDelegation: false,
        },
      },
      {
        id: "inc-gate",
        type: "gate",
        position: { x: 1080, y: 210 },
        data: {
          title: "Blameless Review Gate",
          branchCriteria:
            "Verify tone is blameless, timeline timestamps match source notes, customer copy omits internal jargon, and actions are concrete.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
        },
      },
      {
        id: "inc-out",
        type: "output",
        position: { x: 1420, y: 210 },
        data: {
          title: "Postmortem Package",
          taskPrompt:
            "Assemble the final internal postmortem document alongside the ready-to-post customer resolution update.",
          expectedOutput: "Complete Blameless Postmortem + Customer Resolution Copy.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "inc-e1", source: "inc-in", target: "inc-rca" },
      { id: "inc-e2", source: "inc-in", target: "inc-comms" },
      { id: "inc-e3", source: "inc-rca", target: "inc-sre" },
      { id: "inc-e4", source: "inc-comms", target: "inc-sre" },
      { id: "inc-e5", source: "inc-sre", target: "inc-gate" },
      { id: "inc-e6", source: "inc-gate", target: "inc-out" },
    ],
  },

  // 6. New: PRD-to-Engineering Spec Pipeline
  {
    id: "crew-prd-to-spec",
    name: "PRD-to-Engineering Spec Pipeline",
    description:
      "Converts a product opportunity into a tight PRD, parallel API and UX specs, architecture validation, and build plan.",
    process: "sequential",
    category: "Engineering",
    tags: ["Parallel", "PRD", "API & UX"],
    crewGoal:
      "Deliver an implementation-ready engineering specification packet from a raw feature pitch.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "prd-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Feature Opportunity",
          variableName: "feature_pitch",
          inputValue:
            "Add scheduled recurring workflow runs with cron expressions, timezone support, retry policies, and Slack failure alerts.",
        },
      },
      {
        id: "prd-pm",
        type: "agent",
        position: { x: 400, y: 210 },
        data: {
          title: "Product Manager",
          role: "Principal Product Manager",
          goal: "Define crystal-clear v1 scope, non-goals, user personas, and success metrics.",
          backstory:
            "Known for shipping pragmatic v1 milestones without scope creep.",
          taskPrompt:
            "Draft a focused PRD including Problem, Users, v1 Requirements, Explicit Non-Goals, Edge Cases, and Success Metrics.",
          expectedOutput: "Structured PRD ready for API and UX breakdown.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["json_formatter"],
          allowDelegation: true,
        },
      },
      {
        id: "prd-api",
        type: "agent",
        position: { x: 740, y: 80 },
        data: {
          title: "API Schema Designer",
          role: "Principal API & Platform Architect",
          goal: "Design clean REST endpoints, database entities, and error responses.",
          backstory:
            "Specializes in durable scheduling APIs, idempotency, and backward-compatible schemas.",
          taskPrompt:
            "Specify tables/entities, CRUD endpoints, validation errors, pagination, and webhook/alert payload schemas for the PRD.",
          expectedOutput: "API contract & schema overview with JSON examples.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis", "json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "prd-ux",
        type: "agent",
        position: { x: 740, y: 340 },
        data: {
          title: "UX Designer",
          role: "Staff Product Designer",
          goal: "Design effortless schedule configuration and transparent run history UX.",
          backstory:
            "Designs developer-friendly interfaces with clear guardrails for complex settings like cron and timezones.",
          taskPrompt:
            "Outline primary flows, form layout, human-readable cron previews, empty/error states, and notification preferences.",
          expectedOutput: "UX interaction spec covering screens, flows, and edge states.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "prd-arch",
        type: "agent",
        position: { x: 1080, y: 210 },
        data: {
          title: "Systems Architect",
          role: "Staff Distributed Systems Engineer",
          goal: "Verify scheduling reliability, distributed locking, retries, and DST edge cases.",
          backstory:
            "Built reliable cron/queue infrastructure handling millions of scheduled jobs.",
          taskPrompt:
            "Review the PRD, API, and UX specs. Specify worker execution model, idempotency keys, retry backoff, and DST handling.",
          expectedOutput: "Technical design section with reliability guarantees and milestones.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis"],
          allowDelegation: false,
        },
      },
      {
        id: "prd-out",
        type: "output",
        position: { x: 1420, y: 210 },
        data: {
          title: "Engineering Spec Packet",
          taskPrompt:
            "Synthesize the PRD, API contract, UX spec, and technical architecture into a single clean RFC ready for kick-off.",
          expectedOutput: "Complete Engineering RFC with implementation phasing.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "prd-e1", source: "prd-in", target: "prd-pm" },
      { id: "prd-e2", source: "prd-pm", target: "prd-api" },
      { id: "prd-e3", source: "prd-pm", target: "prd-ux" },
      { id: "prd-e4", source: "prd-api", target: "prd-arch" },
      { id: "prd-e5", source: "prd-ux", target: "prd-arch" },
      { id: "prd-e6", source: "prd-arch", target: "prd-out" },
    ],
  },

  // 7. New: Pull Request Deep Review Crew
  {
    id: "crew-pr-review",
    name: "Pull Request Deep Review Crew",
    description:
      "Dispatches Code Reviewer, Security Auditor, and QA Engineer in parallel on a diff or change summary before merge.",
    process: "hierarchical",
    category: "Engineering",
    tags: ["3-Way Parallel", "Code Review", "QA"],
    crewGoal:
      "Deliver thorough, zero-noise merge readiness feedback from three engineering lenses.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "pr-in",
        type: "input",
        position: { x: 80, y: 240 },
        data: {
          title: "PR Summary / Diff",
          variableName: "diff",
          inputValue:
            "PR #482: Adds Stripe webhook handler /api/webhooks/billing to update user plan tier in PostgreSQL, sends welcome email synchronously inside the handler, and logs raw payload for debugging.",
        },
      },
      {
        id: "pr-code",
        type: "agent",
        position: { x: 420, y: 40 },
        data: {
          title: "Code Reviewer",
          role: "Staff Software Engineer",
          goal: "Identify reliability bugs, retry hazards, blocking I/O, and schema edge cases.",
          backstory: "Reviews production payment and webhook integrations daily.",
          taskPrompt:
            "Review the change for idempotency, out-of-order events, synchronous blocking calls, error handling, and database transaction safety.",
          expectedOutput: "Prioritized code review findings (Blockers / Suggestions).",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis"],
          allowDelegation: false,
        },
      },
      {
        id: "pr-sec",
        type: "agent",
        position: { x: 420, y: 240 },
        data: {
          title: "Security Auditor",
          role: "Principal Application Security Engineer",
          goal: "Catch signature verification gaps, PII leaks, and replay attacks.",
          backstory: "Protects payment pipelines and webhook ingress surfaces.",
          taskPrompt:
            "Check webhook authenticity, raw payload PII logging, replay protection, and privilege escalation risks.",
          expectedOutput: "Security review checklist with required fixes.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["code_analysis"],
          allowDelegation: false,
        },
      },
      {
        id: "pr-qa",
        type: "agent",
        position: { x: 420, y: 440 },
        data: {
          title: "QA Test Engineer",
          role: "Senior Quality Engineer",
          goal: "Specify tests that would catch regressions and edge cases immediately.",
          backstory: "Prevents silent billing bugs through deterministic contract tests.",
          taskPrompt:
            "List the highest-value automated unit and integration tests for this PR including duplicate deliveries and invalid signatures.",
          expectedOutput: "Concise test matrix with assertions.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "pr-out",
        type: "output",
        position: { x: 780, y: 240 },
        data: {
          title: "Merge Readiness Report",
          taskPrompt:
            "Consolidate all 3 specialist reviews into one decisive PR comment: Verdict (Approve / Request Changes), Must-Fix Blockers, and Test Checklist.",
          expectedOutput: "Single structured PR review comment ready to paste.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "pr-e1", source: "pr-in", target: "pr-code" },
      { id: "pr-e2", source: "pr-in", target: "pr-sec" },
      { id: "pr-e3", source: "pr-in", target: "pr-qa" },
      { id: "pr-e4", source: "pr-code", target: "pr-out" },
      { id: "pr-e5", source: "pr-sec", target: "pr-out" },
      { id: "pr-e6", source: "pr-qa", target: "pr-out" },
    ],
  },

  // 8. New: Competitive Battlecard & Sales Kit
  {
    id: "crew-battlecard-sales",
    name: "Competitive Battlecard & Sales Kit",
    description:
      "Analyzes a rival vendor, sharpens positioning wedges, and produces an objection-handling sales battlecard.",
    process: "sequential",
    category: "Product & GTM",
    tags: ["Parallel", "Sales", "Battlecard"],
    crewGoal:
      "Equip sales and solutions teams to win competitive evaluations decisively.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "bc-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Competitor & Buyer",
          variableName: "competitor_brief",
          inputValue:
            "Our product: Relay Studio (visual multi-agent workflow builder supporting Gemini/Groq/LiteLLM + code export). Competitor: Heavyweight enterprise AI orchestration suites requiring dedicated Python ops teams. Target buyer: Mid-market VP Engineering.",
        },
      },
      {
        id: "bc-analyst",
        type: "agent",
        position: { x: 400, y: 210 },
        data: {
          title: "Competitive Analyst",
          role: "Principal Competitive Intelligence Lead",
          goal: "Surface where the competitor wins, where they struggle, and hidden switching costs.",
          backstory: "Builds crisp, honest battlecards respected by skeptical technical AEs.",
          taskPrompt:
            "Break down competitor strengths, real operational weaknesses, pricing friction, and time-to-value gaps.",
          expectedOutput: "Honest head-to-head comparison and vulnerability map.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["google_search", "url_reader"],
          allowDelegation: false,
        },
      },
      {
        id: "bc-pos",
        type: "agent",
        position: { x: 740, y: 80 },
        data: {
          title: "Positioning Strategist",
          role: "Product Marketing Director",
          goal: "Frame crisp win themes and differentiated proof points.",
          backstory: "Crafts high-converting technical positioning without hype.",
          taskPrompt:
            "Turn the competitive analysis into 3 memorable win themes, a 2-sentence positioning wedge, and proof points we should lead with.",
          expectedOutput: "Win themes and competitive narrative brief.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "bc-sales",
        type: "agent",
        position: { x: 740, y: 340 },
        data: {
          title: "Sales Enablement Lead",
          role: "Director of Revenue Enablement",
          goal: "Write discovery traps and direct answers to buyer objections.",
          backstory: "Equips technical sales teams to reframe buying criteria early.",
          taskPrompt:
            "Write 5 discovery questions that expose competitor friction and sharp talk tracks for the top 4 buyer objections.",
          expectedOutput: "Discovery script + Objection Handling table.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "bc-out",
        type: "output",
        position: { x: 1080, y: 210 },
        data: {
          title: "Field Battlecard Brief",
          taskPrompt:
            "Combine the comparison, win themes, discovery questions, and objection counters into a crisp scannable 1-page sales battlecard.",
          expectedOutput: "Ready-to-share internal Competitive Battlecard.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "bc-e1", source: "bc-in", target: "bc-analyst" },
      { id: "bc-e2", source: "bc-analyst", target: "bc-pos" },
      { id: "bc-e3", source: "bc-analyst", target: "bc-sales" },
      { id: "bc-e4", source: "bc-pos", target: "bc-out" },
      { id: "bc-e5", source: "bc-sales", target: "bc-out" },
    ],
  },

  // 9. New: Growth & SEO Content Engine
  {
    id: "crew-seo-engine",
    name: "Growth & SEO Content Engine",
    description:
      "Pairs search intent strategy with editorial drafting, rigorous fact-checking, and a final quality gate.",
    process: "sequential",
    category: "Content & Media",
    tags: ["Sequential", "Fact-Check", "SEO"],
    crewGoal:
      "Ship search-aligned, factually verified articles that earn trust and organic conversions.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "seo-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Keyword & ICP",
          variableName: "keyword_brief",
          inputValue:
            "Target query: 'CrewAI alternatives visual builder'. Audience: Engineering leads and AI builders evaluating open, multi-provider workflow orchestration.",
        },
      },
      {
        id: "seo-strat",
        type: "agent",
        position: { x: 400, y: 210 },
        data: {
          title: "Growth & SEO Strategist",
          role: "Head of Organic Growth & Content Strategy",
          goal: "Design a search-intent outline with crisp differentiation and high-intent CTA.",
          backstory: "Builds compounding organic acquisition channels for developer tools.",
          taskPrompt:
            "Define search intent, 3 headline options, target subtopics, comparison angles, FAQ questions, and conversion CTA.",
          expectedOutput: "Detailed SEO content brief ready for drafting.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["google_search"],
          allowDelegation: false,
        },
      },
      {
        id: "seo-writer",
        type: "agent",
        position: { x: 740, y: 210 },
        data: {
          title: "Editorial Writer",
          role: "Principal Technical Storyteller",
          goal: "Produce clear, practical copy without keyword stuffing or filler.",
          backstory: "Writes developer guides readers actually bookmark and share.",
          taskPrompt:
            "Draft the complete article following the SEO brief with crisp headings, fair trade-offs, and a clear comparison table.",
          expectedOutput: "Full Markdown draft with meta title and meta description.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "seo-fact",
        type: "agent",
        position: { x: 1080, y: 210 },
        data: {
          title: "Fact-Checker & Critic",
          role: "Senior Editorial Verification Specialist",
          goal: "Flag unverified comparisons, dated claims, or biased phrasing.",
          backstory: "Keeps technical comparison content trustworthy and accurate.",
          taskPrompt:
            "Audit every factual claim, competitor feature statement, and phrasing choice in the draft. Note anything requiring verification or softening.",
          expectedOutput: "Fact-check table with revisions.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["google_search", "fact_checker"],
          allowDelegation: false,
        },
      },
      {
        id: "seo-gate",
        type: "gate",
        position: { x: 1420, y: 210 },
        data: {
          title: "Editorial Gate",
          branchCriteria:
            "Verify search intent is satisfied, tone is credible and objective, and fact-check notes are cleanly addressed.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
        },
      },
      {
        id: "seo-out",
        type: "output",
        position: { x: 1740, y: 210 },
        data: {
          title: "Publish-Ready Pack",
          taskPrompt:
            "Deliver the final edited article incorporating fact-check notes plus SEO metadata (slug, title tag, meta description, internal link anchors).",
          expectedOutput: "Final Markdown Article + Publishing Metadata.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "seo-e1", source: "seo-in", target: "seo-strat" },
      { id: "seo-e2", source: "seo-strat", target: "seo-writer" },
      { id: "seo-e3", source: "seo-writer", target: "seo-fact" },
      { id: "seo-e4", source: "seo-fact", target: "seo-gate" },
      { id: "seo-e5", source: "seo-gate", target: "seo-out" },
    ],
  },

  // 10. New: Customer Discovery & Roadmap Crew
  {
    id: "crew-customer-roadmap",
    name: "Customer Discovery & Roadmap Crew",
    description:
      "Synthesizes interview feedback into themes, pairs product scoping with KPI tracking, and prioritizes the quarterly roadmap.",
    process: "sequential",
    category: "Product & GTM",
    tags: ["Parallel", "Discovery", "Metrics"],
    crewGoal:
      "Convert messy customer feedback into a prioritized, measurable roadmap bet.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "cr-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Interview Transcripts",
          variableName: "transcripts",
          inputValue:
            "Summary of 8 customer calls: Teams love visual agent pipelines, struggle to compare outputs across models (Gemini vs Groq vs LiteLLM), ask for one-click retry on failed nodes, and want versioned snapshots before editing production prompts.",
        },
      },
      {
        id: "cr-synth",
        type: "agent",
        position: { x: 400, y: 210 },
        data: {
          title: "Customer Synthesizer",
          role: "Staff User Research Synthesizer",
          goal: "Cluster raw call notes into ranked jobs-to-be-done and pain severity.",
          backstory: "Distills signal from noise across B2B product discovery interviews.",
          taskPrompt:
            "Extract the top themes, underlying jobs-to-be-done, affected user segments, and frequency/severity rankings.",
          expectedOutput: "Insight synthesis report with ranked problem statements.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "cr-pm",
        type: "agent",
        position: { x: 740, y: 80 },
        data: {
          title: "Product Manager",
          role: "Principal Product Manager",
          goal: "Translate validated problems into small, high-leverage roadmap bets.",
          backstory: "Balances customer urgency with engineering capacity and strategic focus.",
          taskPrompt:
            "Propose 3 scoped initiatives (Now / Next / Later) with clear user outcomes, effort estimates, and explicit deferrals.",
          expectedOutput: "Prioritized roadmap proposals (Now / Next / Later).",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: false,
        },
      },
      {
        id: "cr-data",
        type: "agent",
        position: { x: 740, y: 340 },
        data: {
          title: "Data Analyst",
          role: "Lead Product Analytics Specialist",
          goal: "Pair every roadmap bet with leading indicators and instrumentation.",
          backstory: "Ensures teams know within 2 weeks whether a shipped feature moved behavior.",
          taskPrompt:
            "Define success metrics, guardrail metrics, and key analytics events needed to measure each proposed initiative.",
          expectedOutput: "KPI tree and tracking event checklist.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "cr-out",
        type: "output",
        position: { x: 1080, y: 210 },
        data: {
          title: "Quarterly Roadmap Memo",
          taskPrompt:
            "Synthesize research insights, scoped bets, and success metrics into a crisp leadership-ready quarterly prioritization memo.",
          expectedOutput: "Executive Roadmap Memo with Now/Next/Later table and KPIs.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "cr-e1", source: "cr-in", target: "cr-synth" },
      { id: "cr-e2", source: "cr-synth", target: "cr-pm" },
      { id: "cr-e3", source: "cr-synth", target: "cr-data" },
      { id: "cr-e4", source: "cr-pm", target: "cr-out" },
      { id: "cr-e5", source: "cr-data", target: "cr-out" },
    ],
  },

  // 11. New: Unit Economics & Pricing Strategy Crew
  {
    id: "crew-pricing-strategy",
    name: "Unit Economics & Pricing Strategy Crew",
    description:
      "Evaluates cost structure and competitor pricing in parallel before framing executive packaging recommendations.",
    process: "hierarchical",
    category: "Data & Strategy",
    tags: ["Parallel", "Pricing", "Finance"],
    crewGoal:
      "Design margin-safe, expansion-friendly pricing and packaging tiers.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "prx-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Product & Cost Inputs",
          variableName: "assumptions",
          inputValue:
            "B2B AI workflow studio. Average active seat runs 400 workflow steps/month (~$1.80 inference cost on BYO-key vs $9.40 managed). Self-serve teams average 4 seats; mid-market orgs average 25 seats requiring SSO and audit logs.",
        },
      },
      {
        id: "prx-fin",
        type: "agent",
        position: { x: 400, y: 80 },
        data: {
          title: "Financial Strategist",
          role: "FP&A & Pricing Strategy Lead",
          goal: "Model gross margin sensitivity, COGS exposure, and expansion levers.",
          backstory: "Designs durable SaaS pricing across hybrid seat + usage products.",
          taskPrompt:
            "Analyze BYO-key vs managed-compute margins, recommend value metrics (seats vs runs vs credits), and test downside scenarios for power users.",
          expectedOutput: "Unit economics breakdown and margin protection rules.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["json_formatter"],
          allowDelegation: false,
        },
      },
      {
        id: "prx-comp",
        type: "agent",
        position: { x: 400, y: 340 },
        data: {
          title: "Competitive Analyst",
          role: "Principal Competitive Intelligence Lead",
          goal: "Benchmark pricing anchors and packaging expectations across peers.",
          backstory: "Tracks developer-tool and AI SaaS monetization norms closely.",
          taskPrompt:
            "Outline how workflow and AI orchestration competitors package free, team, and enterprise tiers plus common buyer pushback.",
          expectedOutput: "Market pricing anchor summary and packaging traps to avoid.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["google_search"],
          allowDelegation: false,
        },
      },
      {
        id: "prx-exec",
        type: "agent",
        position: { x: 740, y: 210 },
        data: {
          title: "Executive Strategist",
          role: "VP of Corporate Strategy",
          goal: "Synthesize finance and market realities into a crisp 3-tier recommendation.",
          backstory: "Aligns pricing strategy with self-serve velocity and enterprise ACV goals.",
          taskPrompt:
            "Propose a clean 3-tier packaging architecture (Free/Builder, Team, Enterprise) with price anchors, included allowances, and migration risks.",
          expectedOutput: "Pricing tier matrix with rationale and rollout experiments.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: [],
          allowDelegation: true,
        },
      },
      {
        id: "prx-out",
        type: "output",
        position: { x: 1080, y: 210 },
        data: {
          title: "Pricing Strategy Brief",
          taskPrompt:
            "Format the final pricing recommendation, tier comparison table, gross-margin guardrails, and A/B test plan.",
          expectedOutput: "Executive Pricing Recommendation Memo.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "prx-e1", source: "prx-in", target: "prx-fin" },
      { id: "prx-e2", source: "prx-in", target: "prx-comp" },
      { id: "prx-e3", source: "prx-fin", target: "prx-exec" },
      { id: "prx-e4", source: "prx-comp", target: "prx-exec" },
      { id: "prx-e5", source: "prx-exec", target: "prx-out" },
    ],
  },

  // 12. New: Due Diligence & Fact-Check Desk
  {
    id: "crew-due-diligence",
    name: "Due Diligence & Fact-Check Desk",
    description:
      "Audits vendor pitches or investment memos in parallel for factual accuracy and compliance risks before issuing a Go/No-Go call.",
    process: "sequential",
    category: "Data & Strategy",
    tags: ["Parallel", "Quality Gate", "Audit"],
    crewGoal:
      "Stress-test high-stakes proposals to expose unsupported claims and hidden risks.",
    defaultProviderConfig: {
      provider: "gemini",
      model: "gemini-4-hydrogen",
      params: { ...DEFAULT_PROVIDER_CONFIG.params },
    },
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: "dd-in",
        type: "input",
        position: { x: 80, y: 210 },
        data: {
          title: "Proposal / Memo",
          variableName: "memo",
          inputValue:
            "Vendor pitch: 'Enterprise AI gateway guarantees 99.999% uptime, cuts LLM spend by 70% automatically, stores zero logs, and meets SOC 2 Type II + HIPAA out of the box for $499/month unlimited seats.'",
        },
      },
      {
        id: "dd-fact",
        type: "agent",
        position: { x: 400, y: 80 },
        data: {
          title: "Fact-Checker & Critic",
          role: "Senior Editorial Verification Specialist",
          goal: "Dissect every quantitative guarantee and identify claims needing hard proof.",
          backstory: "Skeptical technical diligence lead trained to spot marketing exaggerations.",
          taskPrompt:
            "Break down every numerical and capability claim in the memo. Rate plausibility, list missing evidence, and write exact diligence questions for the vendor.",
          expectedOutput: "Claim-by-claim audit table and verification questions.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["google_search", "fact_checker"],
          allowDelegation: false,
        },
      },
      {
        id: "dd-comp",
        type: "agent",
        position: { x: 400, y: 340 },
        data: {
          title: "Compliance Reviewer",
          role: "Principal Privacy & Governance Advisor",
          goal: "Verify contractual, security, and regulatory claims such as SOC 2, HIPAA, and zero-retention.",
          backstory: "Reviews enterprise SaaS DPAs, BAAs, and security questionnaires.",
          taskPrompt:
            "Identify what artifacts (SOC 2 bridge letter, BAA, DPA, pen-test report) are required to substantiate every compliance and privacy claim.",
          expectedOutput: "Required contractual evidence list and red flags.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
          tools: ["fact_checker"],
          allowDelegation: false,
        },
      },
      {
        id: "dd-gate",
        type: "gate",
        position: { x: 740, y: 210 },
        data: {
          title: "Diligence Risk Gate",
          branchCriteria:
            "Confirm red flags, unverifiable SLA/cost guarantees, and missing legal artifacts are clearly elevated before recommendation.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-3.5-flash-lite",
        },
      },
      {
        id: "dd-out",
        type: "output",
        position: { x: 1080, y: 210 },
        data: {
          title: "Go / No-Go Brief",
          taskPrompt:
            "Produce a decisive executive due diligence summary: Overall Verdict, Top Red Flags, Required Artifacts, and Next Meeting Agenda.",
          expectedOutput: "Executive Due Diligence Brief with vendor Q&A checklist.",
          useCrewDefault: true,
          provider: "gemini",
          model: "gemini-4-hydrogen",
        },
      },
    ],
    edges: [
      { id: "dd-e1", source: "dd-in", target: "dd-fact" },
      { id: "dd-e2", source: "dd-in", target: "dd-comp" },
      { id: "dd-e3", source: "dd-fact", target: "dd-gate" },
      { id: "dd-e4", source: "dd-comp", target: "dd-gate" },
      { id: "dd-e5", source: "dd-gate", target: "dd-out" },
    ],
  },
];
