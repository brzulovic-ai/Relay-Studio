import { DEFAULT_PROVIDER_CONFIG } from "../data/presets";
import type {
  ProviderConfig,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
} from "../types/workflow";

export interface TopologicalResult {
  order: WorkflowNode[];
  hasCycle: boolean;
}

/**
 * Resolves the effective provider, model, and parameters for a node,
 * falling back to the crew's defaultProviderConfig when inheriting.
 */
export function resolveNodeProviderConfig(
  node: WorkflowNode,
  workflow: Workflow
): ProviderConfig {
  const crewCfg = workflow.defaultProviderConfig ?? DEFAULT_PROVIDER_CONFIG;
  const inherit = node.data.useCrewDefault !== false;

  if (inherit) {
    return {
      provider: crewCfg.provider,
      model: crewCfg.model,
      params: { ...crewCfg.params },
    };
  }

  return {
    provider: node.data.provider ?? crewCfg.provider,
    model: node.data.model ?? crewCfg.model,
    params: {
      ...crewCfg.params,
      ...(node.data.params ?? {}),
    },
  };
}

/**
 * Computes topological execution order (Kahn's algorithm),
 * breaking ties left-to-right by canvas X coordinate.
 */
export function getTopologicalOrder(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): TopologicalResult {
  const nodeMap = new Map<string, WorkflowNode>();
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    adj.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const queue: WorkflowNode[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      queue.push(n);
    }
  }

  queue.sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);

  const order: WorkflowNode[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);

    for (const nextId of adj.get(current.id) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 0) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) {
        const nextNode = nodeMap.get(nextId);
        if (nextNode) {
          queue.push(nextNode);
          queue.sort(
            (a, b) => a.position.x - b.position.x || a.position.y - b.position.y
          );
        }
      }
    }
  }

  return {
    order,
    hasCycle: order.length !== nodes.length,
  };
}

export interface TopologicalLevelsResult {
  levels: WorkflowNode[][];
  hasCycle: boolean;
}

/**
 * Groups DAG nodes into topological waves so independent branches
 * in the same wave can execute concurrently when executionMode is "parallel".
 */
export function getTopologicalLevels(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): TopologicalLevelsResult {
  const nodeMap = new Map<string, WorkflowNode>();
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    adj.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const sortByCanvas = (a: WorkflowNode, b: WorkflowNode) =>
    a.position.x - b.position.x || a.position.y - b.position.y;

  let currentWave: WorkflowNode[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      currentWave.push(n);
    }
  }
  currentWave.sort(sortByCanvas);

  const levels: WorkflowNode[][] = [];
  let visitedCount = 0;

  while (currentWave.length > 0) {
    levels.push(currentWave);
    visitedCount += currentWave.length;

    const nextWave: WorkflowNode[] = [];
    for (const current of currentWave) {
      for (const nextId of adj.get(current.id) ?? []) {
        const nextDeg = (inDegree.get(nextId) ?? 0) - 1;
        inDegree.set(nextId, nextDeg);
        if (nextDeg === 0) {
          const nextNode = nodeMap.get(nextId);
          if (nextNode) nextWave.push(nextNode);
        }
      }
    }
    nextWave.sort(sortByCanvas);
    currentWave = nextWave;
  }

  return {
    levels,
    hasCycle: visitedCount !== nodes.length,
  };
}

/**
 * Checks whether adding source -> target would create a cycle in the DAG.
 */
export function wouldCreateCycle(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  sourceId: string,
  targetId: string
): boolean {
  if (sourceId === targetId) return true;
  const testEdges: WorkflowEdge[] = [
    ...edges,
    { id: "__test__", source: sourceId, target: targetId },
  ];
  return getTopologicalOrder(nodes, testEdges).hasCycle;
}

/**
 * Cleanly lays out workflow nodes into topological columns.
 */
export function autoLayoutNodes(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): WorkflowNode[] {
  if (nodes.length === 0) return nodes;

  const { order } = getTopologicalOrder(nodes, edges);
  const remaining = nodes.filter((n) => !order.some((o) => o.id === n.id));
  const fullOrder = [...order, ...remaining];

  const depth = new Map<string, number>();
  for (const n of fullOrder) {
    depth.set(n.id, 0);
  }

  for (const n of fullOrder) {
    const d = depth.get(n.id) ?? 0;
    for (const e of edges) {
      if (e.source === n.id) {
        const prev = depth.get(e.target) ?? 0;
        if (d + 1 > prev) {
          depth.set(e.target, d + 1);
        }
      }
    }
  }

  const columns = new Map<number, WorkflowNode[]>();
  for (const n of fullOrder) {
    const col = depth.get(n.id) ?? 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col)!.push(n);
  }

  const colWidth = 330;
  const rowHeight = 205;
  const startX = 80;
  const startY = 100;

  const positioned = new Map<string, { x: number; y: number }>();
  for (const [colIdx, colNodes] of columns.entries()) {
    colNodes.sort((a, b) => a.position.y - b.position.y);
    const totalHeight = (colNodes.length - 1) * rowHeight;
    const offsetY = Math.max(0, (320 - totalHeight) / 2);

    colNodes.forEach((n, rowIdx) => {
      positioned.set(n.id, {
        x: startX + colIdx * colWidth,
        y: startY + offsetY + rowIdx * rowHeight,
      });
    });
  }

  return nodes.map((n) => ({
    ...n,
    position: positioned.get(n.id) ?? n.position,
  }));
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "item"
  );
}

function formatCrewAiLlmString(cfg: ProviderConfig): string {
  if (cfg.provider === "gemini") {
    return cfg.model.startsWith("gemini/") ? cfg.model : `gemini/${cfg.model}`;
  }
  if (cfg.provider === "groq") {
    return cfg.model.startsWith("groq/") ? cfg.model : `groq/${cfg.model}`;
  }
  return cfg.model;
}

/**
 * Generates CrewAI-compatible YAML + Python scaffolding from a visual workflow.
 */
export function generateCrewCode(workflow: Workflow): {
  agentsYaml: string;
  tasksYaml: string;
  crewPy: string;
} {
  const agents = workflow.nodes.filter((n) => n.type === "agent");
  const tasks = workflow.nodes.filter(
    (n) =>
      n.type === "task" ||
      n.type === "agent" ||
      n.type === "gate" ||
      n.type === "decision" ||
      n.type === "subworkflow" ||
      n.type === "webhook" ||
      n.type === "code" ||
      n.type === "output"
  );
  const inputNode = workflow.nodes.find((n) => n.type === "input");
  const inputVar = inputNode?.data.variableName || "topic";

  const agentsYaml =
    agents.length === 0
      ? "# Add Agent nodes to generate agents.yaml\n"
      : agents
          .map((a) => {
            const key = slugify(a.data.title);
            const role = (a.data.role || a.data.title).replace(/"/g, '\\"');
            const goal = (a.data.goal || "Complete assigned task").replace(
              /"/g,
              '\\"'
            );
            const backstory = (
              a.data.backstory || "Expert collaborator on the crew."
            ).replace(/"/g, '\\"');
            const cfg = resolveNodeProviderConfig(a, workflow);
            const llmString = formatCrewAiLlmString(cfg);
            return `${key}:\n  role: "${role}"\n  goal: "${goal}"\n  backstory: "${backstory}"\n  allow_delegation: ${Boolean(a.data.allowDelegation)}\n  llm: "${llmString}"`;
          })
          .join("\n\n");

  const tasksYaml =
    tasks.length === 0
      ? "# Add Task or Agent nodes to generate tasks.yaml\n"
      : tasks
          .map((t, idx) => {
            const key = `${slugify(t.data.title)}_task_${idx + 1}`;
            const decisionDesc =
              t.type === "decision"
                ? `Run System 1 decision engine (${t.data.decisionEngine ?? "gemini-decision-2"}) over upstream output for questions: ${(t.data.decisionQuestions ?? []).map((q) => q.key).join(", ") || "none"}.`
                : "";
            const subwfDesc =
              t.type === "subworkflow"
                ? `Invoke sub-workflow "${t.data.subWorkflowName || t.data.subWorkflowId || "target"}" with bindings: ${(t.data.variableBindings ?? []).map((b) => `${b.targetVar}=${b.valueTemplate}`).join(", ") || "upstream"}.`
                : "";
            const webhookDesc =
              t.type === "webhook"
                ? `Call ${t.data.webhookMethod ?? "POST"} ${t.data.webhookUrl || "<url>"} with configured headers and body template.`
                : "";
            const codeDesc =
              t.type === "code"
                ? "Run sandboxed JavaScript transform over upstream input and workflow variables."
                : "";
            const desc = (
              decisionDesc ||
              subwfDesc ||
              webhookDesc ||
              codeDesc ||
              t.data.taskPrompt ||
              t.data.branchCriteria ||
              `Execute ${t.data.title} using {${inputVar}}`
            ).replace(/"/g, '\\"');
            const expected = (
              t.type === "decision"
                ? "Calibrated probabilities (noul/choice/score) with confidence thresholds."
                : t.type === "subworkflow"
                  ? `Sub-workflow deliverable exported as {{${t.data.outputVariableName || "sub_output"}}}.`
                  : t.type === "webhook"
                    ? `HTTP response body${t.data.outputVariableName ? ` exported as {{${t.data.outputVariableName}}}` : ""}.`
                    : t.type === "code"
                      ? `Transformed value${t.data.outputVariableName ? ` exported as {{${t.data.outputVariableName}}}` : ""}.`
                      : t.data.expectedOutput || "Structured markdown response."
            ).replace(/"/g, '\\"');
            const agentRef =
              t.type === "agent"
                ? slugify(t.data.title)
                : agents[0]
                  ? slugify(agents[0].data.title)
                  : "default_agent";
            return `${key}:\n  description: "${desc}"\n  expected_output: "${expected}"\n  agent: ${agentRef}`;
          })
          .join("\n\n");

  const agentDefs = agents
    .map((a) => {
      const key = slugify(a.data.title);
      const cfg = resolveNodeProviderConfig(a, workflow);
      const llmString = formatCrewAiLlmString(cfg);
      const temp = cfg.params.temperature ?? 0.4;
      const maxTokens = cfg.params.maxTokens ?? 2048;
      const baseUrlLine =
        cfg.provider === "litellm" && cfg.params.litellmBaseUrl
          ? `, base_url="${cfg.params.litellmBaseUrl}"`
          : "";

      return `    @agent\n    def ${key}(self) -> Agent:\n        return Agent(\n            config=self.agents_config["${key}"],\n            llm=LLM(model="${llmString}", temperature=${temp}, max_tokens=${maxTokens}${baseUrlLine}),\n            verbose=True,\n        )`;
    })
    .join("\n\n");

  const taskDefs = tasks
    .map((t, idx) => {
      const key = `${slugify(t.data.title)}_task_${idx + 1}`;
      return `    @task\n    def ${key}(self) -> Task:\n        return Task(config=self.tasks_config["${key}"])`;
    })
    .join("\n\n");

  const processEnum =
    workflow.process === "hierarchical"
      ? "Process.hierarchical"
      : "Process.sequential";

  const crewPy = `from crewai import Agent, Crew, LLM, Process, Task
from crewai.project import CrewBase, agent, crew, task

@CrewBase
class ${slugify(workflow.name)
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("")}Crew:
    """${workflow.description}"""

    agents_config = "config/agents.yaml"
    tasks_config = "config/tasks.yaml"

${agentDefs || "    # Define @agent methods here"}

${taskDefs || "    # Define @task methods here"}

    @crew
    def crew(self) -> Crew:
        return Crew(
            agents=self.agents,
            tasks=self.tasks,
            process=${processEnum},
            verbose=True,
        )
`;

  return { agentsYaml, tasksYaml, crewPy };
}
