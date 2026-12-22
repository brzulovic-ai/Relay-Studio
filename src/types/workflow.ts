export type NodeType =
  | "input"
  | "agent"
  | "task"
  | "gate"
  | "decision"
  | "subworkflow"
  | "webhook"
  | "code"
  | "output";

export type NodeStatus = "idle" | "queued" | "running" | "completed" | "error";

export type DecisionQuestionType = "noul" | "choice" | "score";

export type DecisionEngine = "gemini-decision-2" | "gemini-decision-1" | "jev" | "laya";

export type ExecutionMode = "parallel" | "sequential";

export interface DecisionQuestion {
  key: string;
  type: DecisionQuestionType;
  instructions: string;
  trueDescription?: string;
  falseDescription?: string;
  options?: Record<string, string>;
  levels?: string[];
}

export interface DecisionAnswerResult {
  key: string;
  type: DecisionQuestionType;
  instructions: string;
  confidence?: number;
  noul?: number;
  choice?: string;
  score?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
  passesThreshold?: boolean;
}

export interface SubWorkflowBinding {
  targetVar: string;
  valueTemplate: string;
}

export type WebhookMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface WebhookHeader {
  key: string;
  value: string;
}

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
  inputExecutionMode?: ExecutionMode;
  branchCriteria?: string;
  decisionEngine?: DecisionEngine;
  decisionEndpoint?: string;
  decisionThreshold?: number;
  decisionExecutionMode?: ExecutionMode;
  decisionStopOnFail?: boolean;
  decisionQuestions?: DecisionQuestion[];
  subWorkflowId?: string;
  subWorkflowName?: string;
  variableBindings?: SubWorkflowBinding[];
  outputVariableName?: string;
  webhookUrl?: string;
  webhookMethod?: WebhookMethod;
  webhookHeaders?: WebhookHeader[];
  webhookBodyTemplate?: string;
  webhookTimeoutMs?: number;
  codeLanguage?: "javascript";
  codeSource?: string;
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
  slug?: string;
  name: string;
  description: string;
  process: CrewProcess;
  executionMode?: ExecutionMode;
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
  decisionEngine?: DecisionEngine;
  decisionThreshold?: number;
  decisionExecutionMode?: ExecutionMode;
  decisionShortCircuited?: boolean;
  decisionSkippedKeys?: string[];
  decisionResults?: DecisionAnswerResult[];
  webhookStatus?: number;
  webhookUrl?: string;
  subWorkflowSteps?: Array<{
    nodeTitle: string;
    nodeType: NodeType;
    status: NodeStatus;
    durationMs?: number;
  }>;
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
