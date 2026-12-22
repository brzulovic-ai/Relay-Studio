import type { ProviderConfig, Workflow, WorkflowNode } from "../types/workflow";
import { getTopologicalOrder, resolveNodeProviderConfig } from "./workflowEngine";

function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!base) return "step";
  return /^\d/.test(base) ? `n_${base}` : base;
}

function pyStr(value: string | undefined): string {
  return JSON.stringify(value ?? "");
}

function buildUniqueSlugs(nodes: WorkflowNode[]): Map<string, string> {
  const used = new Map<string, number>();
  const map = new Map<string, string>();
  for (const n of nodes) {
    const base = slugify(n.data.title);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    map.set(n.id, count === 1 ? base : `${base}_${count}`);
  }
  return map;
}

function toClassName(name: string): string {
  return (
    slugify(name)
      .split("_")
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join("") || "Relay"
  );
}

function buildSystemPrompt(node: WorkflowNode, crewGoal: string): string {
  if (node.type === "agent") {
    return [
      `You are "${node.data.title}".`,
      node.data.role ? `Role: ${node.data.role}` : "",
      node.data.goal ? `Goal: ${node.data.goal}` : "",
      node.data.backstory ? `Backstory: ${node.data.backstory}` : "",
      node.data.tools?.length ? `Tools: ${node.data.tools.join(", ")}` : "",
      crewGoal ? `Overall Crew Objective: ${crewGoal}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (node.type === "task") {
    return [
      `Execute task "${node.data.title}".`,
      node.data.role ? `Persona: ${node.data.role}` : "",
      node.data.tools?.length ? `Tools: ${node.data.tools.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (node.type === "gate") {
    return [
      "You are a workflow quality gate evaluator.",
      "Start with DECISION: PASS or DECISION: REVISE followed by a concise rationale.",
    ].join("\n");
  }
  if (node.type === "decision") {
    const engine = node.data.decisionEngine ?? "gemini-decision-2";
    const threshold = Math.round((node.data.decisionThreshold ?? 0.7) * 100);
    return [
      `System 1 Decision Model (${engine}, confidence threshold ${threshold}%).`,
      "Return calibrated probabilities (noul / choice / score) without free-form prose.",
    ].join("\n");
  }
  if (node.type === "subworkflow") {
    return [
      `Sub-Workflow Call: "${node.data.subWorkflowName || node.data.subWorkflowId || "target"}"`,
      `Exports output variable: {{${node.data.outputVariableName || "sub_output"}}}`,
    ].join("\n");
  }
  if (node.type === "webhook") {
    return [
      `Webhook Call: ${node.data.webhookMethod ?? "POST"} ${node.data.webhookUrl || "<url>"}`,
      node.data.outputVariableName
        ? `Exports output variable: {{${node.data.outputVariableName}}}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (node.type === "code") {
    return [
      "Sandboxed JavaScript Transform over `input` and `vars`.",
      node.data.outputVariableName
        ? `Exports output variable: {{${node.data.outputVariableName}}}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    `Synthesize the final deliverable "${node.data.title}".`,
    node.data.expectedOutput
      ? `Target format: ${node.data.expectedOutput}`
      : "Format as publication-ready Markdown.",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildUserPrompt(node: WorkflowNode): string {
  if (node.type === "gate") {
    return [
      `Evaluation Criteria:\n${node.data.branchCriteria || node.data.taskPrompt || "Check completeness, accuracy, and clarity."}`,
      "Content to Evaluate:\n{upstream_context}",
    ].join("\n\n");
  }
  if (node.type === "decision") {
    const qs = (node.data.decisionQuestions ?? [])
      .map((q) => `- ${q.key} [${q.type}]: ${q.instructions}`)
      .join("\n");
    return [
      `Decision Questions:\n${qs || "(No questions configured)"}`,
      node.data.taskPrompt ? `Additional Context:\n${node.data.taskPrompt}` : "",
      "Input to Evaluate:\n{upstream_context}",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  if (node.type === "subworkflow") {
    const binds = (node.data.variableBindings ?? [])
      .map((b) => `- ${b.targetVar} = ${b.valueTemplate}`)
      .join("\n");
    return [
      `Invoke sub-workflow "${node.data.subWorkflowName || node.data.subWorkflowId || "target"}".`,
      binds ? `Variable Bindings:\n${binds}` : "",
      "Upstream Context:\n{upstream_context}",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  if (node.type === "webhook") {
    return [
      `${node.data.webhookMethod ?? "POST"} ${node.data.webhookUrl || "<url>"}`,
      node.data.webhookBodyTemplate ? `Body:\n${node.data.webhookBodyTemplate}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  if (node.type === "code") {
    return node.data.codeSource || "return input;";
  }
  if (node.type === "output") {
    return [
      node.data.taskPrompt
        ? `Synthesis Instructions:\n${node.data.taskPrompt}`
        : "Combine all upstream outputs into a cohesive final brief.",
      "Collected Upstream Outputs:\n{upstream_context}",
    ].join("\n\n");
  }
  return [
    node.data.taskPrompt
      ? `Task Instructions:\n${node.data.taskPrompt}`
      : "Analyze the upstream input and fulfill your role.",
    node.data.expectedOutput
      ? `Expected Output:\n${node.data.expectedOutput}`
      : "",
    "Upstream Context:\n{upstream_context}",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function getLangChainLlmExpr(cfg: ProviderConfig): string {
  const temp = cfg.params.temperature ?? 0.4;
  const maxTokens = cfg.params.maxTokens ?? 2048;

  if (cfg.provider === "groq") {
    return `make_llm("groq", ${pyStr(cfg.model)}, temperature=${temp}, max_tokens=${maxTokens})`;
  }
  if (cfg.provider === "litellm") {
    const baseUrl = cfg.params.litellmBaseUrl || "";
    return `make_llm("litellm", ${pyStr(cfg.model)}, temperature=${temp}, max_tokens=${maxTokens}, base_url=${baseUrl ? pyStr(baseUrl) : "None"})`;
  }
  return `make_llm("gemini", ${pyStr(cfg.model)}, temperature=${temp}, max_tokens=${maxTokens})`;
}

/**
 * Generates a runnable LangChain LCEL Python pipeline mirroring the DAG topology.
 */
export function generateLangChainCode(workflow: Workflow): string {
  const { order } = getTopologicalOrder(workflow.nodes, workflow.edges);
  const slugs = buildUniqueSlugs(order);
  const inputNode = order.find((n) => n.type === "input");
  const inputVar = inputNode?.data.variableName || "topic";
  const defaultInput = inputNode?.data.inputValue || "Enter workflow input here";

  const usedProviders = new Set(
    order
      .filter((n) => n.type !== "input")
      .map((n) => resolveNodeProviderConfig(n, workflow).provider)
  );
  if (usedProviders.size === 0) usedProviders.add("gemini");

  const installPkgs = ["langchain-core"];
  if (usedProviders.has("gemini")) installPkgs.push("langchain-google-genai");
  if (usedProviders.has("groq")) installPkgs.push("langchain-groq");
  if (usedProviders.has("litellm")) installPkgs.push("langchain-openai");

  const stepBlocks = order
    .filter((n) => n.type !== "input")
    .map((n) => {
      const slug = slugs.get(n.id)!;
      const cfg = resolveNodeProviderConfig(n, workflow);
      const sysPrompt = buildSystemPrompt(n, workflow.crewGoal);
      const userPrompt = buildUserPrompt(n);
      const incoming = workflow.edges
        .filter((e) => e.target === n.id)
        .map((e) => {
          const srcNode = order.find((o) => o.id === e.source);
          const srcSlug = slugs.get(e.source);
          if (!srcNode || !srcSlug) return null;
          return `f"### From ${srcNode.data.title.replace(/"/g, '\\"')}:\\n{outputs['${srcSlug}']}"`;
        })
        .filter(Boolean);

      const contextExpr =
        incoming.length > 0
          ? `"\\n\\n".join([${incoming.join(", ")}])`
          : `f"### Input (${inputVar}):\\n{initial_input}"`;

      return [
        `    # Step: ${n.data.title} (${n.type})`,
        `    ${slug}_llm = ${getLangChainLlmExpr(cfg)}`,
        `    ${slug}_prompt = ChatPromptTemplate.from_messages([`,
        `        ("system", ${pyStr(sysPrompt)}),`,
        `        ("human", ${pyStr(userPrompt)}),`,
        `    ])`,
        `    ${slug}_chain = ${slug}_prompt | ${slug}_llm | StrOutputParser()`,
        `    ${slug}_context = ${contextExpr}`,
        `    outputs["${slug}"] = ${slug}_chain.invoke({"upstream_context": ${slug}_context})`,
      ].join("\n");
    });

  const inputBlocks = order
    .filter((n) => n.type === "input")
    .map((n) => {
      const slug = slugs.get(n.id)!;
      return `    outputs["${slug}"] = initial_input`;
    });

  const lastNode = order[order.length - 1];
  const lastSlug = lastNode ? slugs.get(lastNode.id) : null;

  return `"""
${workflow.name} — LangChain LCEL Pipeline
${workflow.description}

Install dependencies:
    pip install ${installPkgs.join(" ")}
"""

import os
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate


def make_llm(
    provider: str,
    model: str,
    temperature: float = 0.4,
    max_tokens: int = 2048,
    base_url: str | None = None,
):
    if provider == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(
            model=model,
            google_api_key=os.environ.get("GEMINI_API_KEY"),
            max_output_tokens=max_tokens,
        )
    if provider == "groq":
        from langchain_groq import ChatGroq

        return ChatGroq(
            model=model,
            api_key=os.environ.get("GROQ_API_KEY"),
            temperature=temperature,
            max_tokens=max_tokens,
        )
    if provider == "litellm":
        from langchain_openai import ChatOpenAI

        resolved_base = (base_url or os.environ.get("LITELLM_BASE_URL") or "http://localhost:4000").rstrip("/")
        if not resolved_base.endswith("/v1"):
            resolved_base = f"{resolved_base}/v1"
        return ChatOpenAI(
            model=model,
            api_key=os.environ.get("LITELLM_API_KEY", "sk-litellm"),
            base_url=resolved_base,
            temperature=temperature,
            max_tokens=max_tokens,
        )
    raise ValueError(f"Unsupported provider: {provider}")


def run_${slugify(workflow.name)}(initial_input: str) -> dict[str, str]:
    outputs: dict[str, str] = {}

${inputBlocks.length > 0 ? inputBlocks.join("\n") : "    # No input node defined"}

${stepBlocks.length > 0 ? stepBlocks.join("\n\n") : "    # Add Agent, Task, Gate, or Output nodes to generate steps"}

    return outputs


if __name__ == "__main__":
    result = run_${slugify(workflow.name)}(
        ${pyStr(defaultInput)}
    )
${lastSlug ? `    print(result["${lastSlug}"])` : "    print(result)"}
`;
}

/**
 * Generates a LangFlow-compatible flow JSON with visual node positions,
 * provider/model templates, and directed edges.
 */
export function generateLangFlowJson(workflow: Workflow): string {
  const { order } = getTopologicalOrder(workflow.nodes, workflow.edges);

  const lfNodes = order.map((node) => {
    const cfg = resolveNodeProviderConfig(node, workflow);

    let componentType = "Prompt";
    let displayName = node.data.title;
    let template: Record<string, unknown> = {};

    if (node.type === "input") {
      componentType = "ChatInput";
      template = {
        input_value: {
          type: "str",
          required: true,
          value: node.data.inputValue ?? "",
          display_name: node.data.variableName || "input_value",
        },
      };
    } else if (node.type === "output") {
      componentType = "ChatOutput";
      template = {
        input_value: {
          type: "str",
          required: true,
          value: "",
          display_name: "Text",
        },
        system_message: {
          type: "str",
          value: buildSystemPrompt(node, workflow.crewGoal),
          display_name: "Synthesis Prompt",
        },
        model_name: {
          type: "str",
          value: cfg.model,
          display_name: "Model Name",
        },
      };
      } else if (node.type === "decision") {
        componentType = "DecisionModel";
        template = {
          decision_engine: {
            type: "str",
            value: node.data.decisionEngine ?? "gemini-decision-2",
            display_name: "Decision Engine",
          },
          decision_endpoint: {
            type: "str",
            value: node.data.decisionEndpoint ?? "",
            display_name: "Endpoint URL",
          },
          confidence_threshold: {
            type: "float",
            value: node.data.decisionThreshold ?? 0.7,
            display_name: "Confidence Threshold",
          },
          questions_json: {
            type: "str",
            value: JSON.stringify(node.data.decisionQuestions ?? [], null, 2),
            display_name: "Decision Questions",
          },
        };
      } else if (node.type === "subworkflow") {
        componentType = "RunFlow";
        template = {
          flow_id: {
            type: "str",
            value: node.data.subWorkflowId ?? "",
            display_name: "Target Workflow ID",
          },
          flow_name: {
            type: "str",
            value: node.data.subWorkflowName ?? "",
            display_name: "Target Workflow Name",
          },
          variable_bindings: {
            type: "str",
            value: JSON.stringify(node.data.variableBindings ?? [], null, 2),
            display_name: "Variable Bindings",
          },
          output_variable: {
            type: "str",
            value: node.data.outputVariableName ?? "",
            display_name: "Output Variable Name",
          },
        };
      } else if (node.type === "webhook") {
        componentType = "APIRequest";
        template = {
          method: {
            type: "str",
            value: node.data.webhookMethod ?? "POST",
            display_name: "Method",
          },
          urls: {
            type: "str",
            value: node.data.webhookUrl ?? "",
            display_name: "URL",
          },
          body: {
            type: "str",
            value: node.data.webhookBodyTemplate ?? "",
            display_name: "Body Template",
          },
        };
      } else if (node.type === "code") {
        componentType = "CustomComponent";
        template = {
          code: {
            type: "code",
            value: node.data.codeSource ?? "return input;",
            display_name: "JavaScript Code",
          },
        };
      } else {
      componentType =
        cfg.provider === "groq"
          ? "GroqModel"
          : cfg.provider === "litellm"
            ? "OpenAIModel"
            : "GoogleGenerativeAIModel";

      template = {
        model_name: {
          type: "str",
          required: true,
          value: cfg.model,
          display_name: "Model Name",
        },
        system_message: {
          type: "str",
          value: buildSystemPrompt(node, workflow.crewGoal),
          display_name: "System Message",
        },
        input_value: {
          type: "str",
          value: buildUserPrompt(node),
          display_name: "Prompt Template",
        },
        temperature: {
          type: "float",
          value: cfg.params.temperature ?? 0.4,
          display_name: "Temperature",
        },
        max_tokens: {
          type: "int",
          value: cfg.params.maxTokens ?? 2048,
          display_name: "Max Tokens",
        },
        ...(cfg.provider === "litellm"
          ? {
              openai_api_base: {
                type: "str",
                value: cfg.params.litellmBaseUrl || "http://localhost:4000/v1",
                display_name: "LiteLLM Base URL",
              },
            }
          : {}),
        ...(cfg.provider === "gemini"
          ? {
              thinking_level: {
                type: "str",
                value: cfg.params.thinkingLevel ?? "medium",
                display_name: "Thinking Level",
              },
            }
          : {}),
      };
    }

    return {
      id: node.id,
      type: "genericNode",
      position: { x: node.position.x, y: node.position.y },
      data: {
        id: node.id,
        type: componentType,
        node: {
          display_name: displayName,
          description:
            node.data.role || node.data.goal || `${node.type} workflow step`,
          base_classes: ["Message", "Text"],
          template,
          metadata: {
            relay_node_type: node.type,
            provider: cfg.provider,
            tools: node.data.tools ?? [],
          },
        },
      },
    };
  });

  const lfEdges = workflow.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: `${edge.source}-output`,
    targetHandle: `${edge.target}-input`,
    data: {
      sourceHandle: { id: edge.source, name: "text_output", output_types: ["Message"] },
      targetHandle: { id: edge.target, fieldName: "input_value", inputTypes: ["Message"] },
    },
  }));

  const flow = {
    name: workflow.name,
    description: workflow.description,
    endpoint_name: slugify(workflow.name),
    is_component: false,
    data: {
      nodes: lfNodes,
      edges: lfEdges,
      viewport: { x: 0, y: 0, zoom: 1 },
    },
    tags: ["relay-studio", workflow.process],
  };

  return JSON.stringify(flow, null, 2);
}

/**
 * Generates an AutoGen Python script using AssistantAgent, UserProxyAgent,
 * and GroupChat / sequential chat orchestration.
 */
export function generateAutoGenCode(workflow: Workflow): string {
  const { order } = getTopologicalOrder(workflow.nodes, workflow.edges);
  const slugs = buildUniqueSlugs(order);
  const inputNode = order.find((n) => n.type === "input");
  const defaultInput = inputNode?.data.inputValue || "Enter workflow brief here";
  const executableNodes = order.filter((n) => n.type !== "input");

  const agentDefs = executableNodes.map((n) => {
    const slug = slugs.get(n.id)!;
    const cfg = resolveNodeProviderConfig(n, workflow);
    const sysMsg = `${buildSystemPrompt(n, workflow.crewGoal)}\n\n${buildUserPrompt(n).replace("{upstream_context}", "(Use the prior agent messages in this conversation.)")}`;
    const temp = cfg.params.temperature ?? 0.4;
    const maxTokens = cfg.params.maxTokens ?? 2048;
    const baseUrl =
      cfg.provider === "litellm" && cfg.params.litellmBaseUrl
        ? pyStr(cfg.params.litellmBaseUrl)
        : "None";

    return [
      `${slug} = AssistantAgent(`,
      `    name=${pyStr(slug)},`,
      `    system_message=${pyStr(sysMsg)},`,
      `    llm_config=build_llm_config(${pyStr(cfg.provider)}, ${pyStr(cfg.model)}, temperature=${temp}, max_tokens=${maxTokens}, base_url=${baseUrl}),`,
      `)`,
    ].join("\n");
  });

  const agentVarList = executableNodes.map((n) => slugs.get(n.id)!);

  const sequentialBody = executableNodes
    .map((n) => {
      const slug = slugs.get(n.id)!;
      const msgPrompt = n.data.taskPrompt || n.data.branchCriteria || `Complete step: ${n.data.title}`;
      return [
        `        {`,
        `            "recipient": ${slug},`,
        `            "message": f"${msgPrompt.replace(/"/g, '\\"')}\\n\\nInitial Brief:\\n{task_input}",`,
        `            "max_turns": 1,`,
        `            "summary_method": "last_msg",`,
        `        },`,
      ].join("\n");
    })
    .join("\n");

  const runSection =
    workflow.process === "hierarchical"
      ? `    groupchat = GroupChat(
        agents=[user_proxy${agentVarList.length ? `, ${agentVarList.join(", ")}` : ""}],
        messages=[],
        max_round=${Math.max(4, agentVarList.length * 2 + 2)},
        speaker_selection_method="auto",
    )
    manager = GroupChatManager(
        groupchat=groupchat,
        llm_config=build_llm_config(
            ${pyStr(workflow.defaultProviderConfig?.provider ?? "gemini")},
            ${pyStr(workflow.defaultProviderConfig?.model ?? "gemini-4-hydrogen")},
        ),
    )
    user_proxy.initiate_chat(manager, message=task_input)`
      : agentVarList.length > 0
        ? `    user_proxy.initiate_chats([
${sequentialBody}
    ])`
        : `    print("Add Agent, Task, Gate, or Output nodes to generate AutoGen chats.")`;

  return `"""
${workflow.name} — AutoGen Multi-Agent Script (${toClassName(workflow.name)})
${workflow.description}

Install dependencies:
    pip install autogen-agentchat pyautogen
"""

import os
from autogen import AssistantAgent, GroupChat, GroupChatManager, UserProxyAgent


def build_llm_config(
    provider: str,
    model: str,
    temperature: float = 0.4,
    max_tokens: int = 2048,
    base_url: str | None = None,
) -> dict:
    if provider == "gemini":
        entry = {
            "model": model,
            "api_type": "google",
            "api_key": os.environ.get("GEMINI_API_KEY", ""),
        }
    elif provider == "groq":
        entry = {
            "model": model,
            "base_url": "https://api.groq.com/openai/v1",
            "api_key": os.environ.get("GROQ_API_KEY", ""),
        }
    else:  # litellm
        resolved_base = (base_url or os.environ.get("LITELLM_BASE_URL") or "http://localhost:4000").rstrip("/")
        if not resolved_base.endswith("/v1"):
            resolved_base = f"{resolved_base}/v1"
        entry = {
            "model": model,
            "base_url": resolved_base,
            "api_key": os.environ.get("LITELLM_API_KEY", "sk-litellm"),
        }

    return {
        "config_list": [entry],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }


user_proxy = UserProxyAgent(
    name="orchestrator",
    human_input_mode="NEVER",
    max_consecutive_auto_reply=0,
    code_execution_config=False,
)

${agentDefs.length > 0 ? agentDefs.join("\n\n") : "# Add Agent, Task, Gate, or Output nodes on the canvas"}


def run_${slugify(workflow.name)}(task_input: str) -> None:
${runSection}


if __name__ == "__main__":
    run_${slugify(workflow.name)}(
        ${pyStr(defaultInput)}
    )
`;
}
