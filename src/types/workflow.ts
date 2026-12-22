export type NodeType = "input" | "agent" | "task" | "gate" | "output";

export type NodeStatus = "idle" | "queued" | "running" | "completed" | "error";

export type AgentTool =
  | "google_search"
  | "url_reader"
  | "code_analysis"
  | "json_formatter"
  | "fact_checker";

export type LLMProvider = "gemini" | "groq" | "litellm";

export type ThinkingLevel = "low" | "medium" | "high";

export interface ProviderParams {
  thinkingLevel?: ThinkingLevel;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  litellmBaseUrl?: string;
}

export interface ProviderConfig {
  provider: LLMProvider;
  model: string;
  params: ProviderParams;
}

export interface NodeData {
  title: string;
  role?: string;
  goal?: string;
  backstory?: string;
  taskPrompt?: string;
  expectedOutput?: string;
  useCrewDefault?: boolean;
  provider?: LLMProvider;
  model?: string;
  params?: ProviderParams;
  tools?: AgentTool[];
  allowDelegation?: boolean;
  inputValue?: string;
  variableName?: string;
  branchCriteria?: string;
}

export interface WorkflowNode {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: NodeData;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export type CrewProcess = "sequential" | "hierarchical";

export interface Workflow {
  id: string;
  name: string;
  description: string;
  process: CrewProcess;
  crewGoal: string;
  category?: string;
  tags?: string[];
  defaultProviderConfig?: ProviderConfig;
  updatedAt: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface NodeRunState {
  status: NodeStatus;
  output?: string;
  error?: string;
  durationMs?: number;
  provider?: LLMProvider;
  model?: string;
}

export interface ExecutionLogEntry {
  id: string;
  nodeId: string;
  nodeTitle: string;
  nodeType: NodeType;
  status: NodeStatus;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  provider?: LLMProvider;
  model?: string;
  output?: string;
  error?: string;
}

export interface PaletteTemplate {
  id: string;
  type: NodeType;
  label: string;
  subtitle: string;
  category: "core" | "specialist";
  domain?: string;
  defaultData: NodeData;
}
