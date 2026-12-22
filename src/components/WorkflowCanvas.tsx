import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Grid,
  LayoutGrid,
  Maximize2,
  Minus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Sun,
  Trash2,
} from "lucide-react";
import type {
  NodeRunState,
  PaletteTemplate,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
} from "../types/workflow";
import { resolveNodeProviderConfig } from "../utils/workflowEngine";
import { FontSizeControl } from "./FontSizeControl";
import { ForkMeGithub } from "./ForkMeGithub";
import { NODE_WIDTH, NodeCard } from "./NodeCard";

interface WorkflowCanvasProps {
  workflow: Workflow;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  runStates: Record<string, NodeRunState>;
  isDark: boolean;
  fontSize: number;
  githubUrl?: string;
  showPalette?: boolean;
  showInspector?: boolean;
  onTogglePalette?: () => void;
  onToggleInspector?: () => void;
  onFontSizeChange: (nextSize: number) => void;
  onToggleTheme: () => void;
  onSelectNode: (nodeId: string | null) => void;
  onOpenInspector?: (nodeId: string) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onMoveNode: (nodeId: string, position: { x: number; y: number }) => void;
  onDropTemplate: (
    template: PaletteTemplate,
    position: { x: number; y: number }
  ) => void;
  onConnect: (sourceId: string, targetId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onRetryNode?: (nodeId: string) => void;
  isRunning?: boolean;
  onAutoLayout: () => void;
}

interface NodeSize {
  width: number;
  height: number;
}

interface EdgeGeometry {
  path: string;
  vertices: Array<{ x: number; y: number }>;
  midpoint: { x: number; y: number };
}

function buildEdgeGeometry(
  sx: number,
  sy: number,
  tx: number,
  ty: number
): EdgeGeometry {
  const dx = tx - sx;
  const dy = ty - sy;
  const absDy = Math.abs(dy);
  const dirY = dy >= 0 ? 1 : -1;

  // Straight line when nearly aligned horizontally
  if (dx >= 0 && absDy < 2) {
    return {
      path: `M ${sx} ${sy} L ${tx} ${ty}`,
      vertices: [],
      midpoint: { x: (sx + tx) / 2, y: (sy + ty) / 2 },
    };
  }

  // Forward connection: crisp 2-vertex path with subtle rounded corners
  if (dx >= 24) {
    const midX = (sx + tx) / 2;
    const r = Math.min(10, absDy / 2, dx / 4);
    const path = [
      `M ${sx} ${sy}`,
      `L ${midX - r} ${sy}`,
      `Q ${midX} ${sy}, ${midX} ${sy + dirY * r}`,
      `L ${midX} ${ty - dirY * r}`,
      `Q ${midX} ${ty}, ${midX + r} ${ty}`,
      `L ${tx} ${ty}`,
    ].join(" ");
    return {
      path,
      vertices: [
        { x: midX, y: sy },
        { x: midX, y: ty },
      ],
      midpoint: { x: midX, y: (sy + ty) / 2 },
    };
  }

  // Reverse / tight connection: clean stub-out with 2 vertical bend levels
  const stub = 28;
  const leftX = Math.min(sx, tx) - stub;
  const rightX = Math.max(sx, tx) + stub;
  const midY = absDy < 40 ? sy - 72 : (sy + ty) / 2;
  const r = Math.min(10, Math.abs(midY - sy) / 2, Math.abs(ty - midY) / 2, stub / 2);
  const dir1 = midY >= sy ? 1 : -1;
  const dir2 = ty >= midY ? 1 : -1;

  const path = [
    `M ${sx} ${sy}`,
    `L ${rightX - r} ${sy}`,
    `Q ${rightX} ${sy}, ${rightX} ${sy + dir1 * r}`,
    `L ${rightX} ${midY - dir1 * r}`,
    `Q ${rightX} ${midY}, ${rightX - r} ${midY}`,
    `L ${leftX + r} ${midY}`,
    `Q ${leftX} ${midY}, ${leftX} ${midY + dir2 * r}`,
    `L ${leftX} ${ty - dir2 * r}`,
    `Q ${leftX} ${ty}, ${leftX + r} ${ty}`,
    `L ${tx} ${ty}`,
  ].join(" ");

  return {
    path,
    vertices: [
      { x: rightX, y: midY },
      { x: leftX, y: midY },
    ],
    midpoint: { x: (leftX + rightX) / 2, y: midY },
  };
}

export const WorkflowCanvas: React.FC<WorkflowCanvasProps> = ({
  workflow,
  nodes,
  edges,
  selectedNodeId,
  selectedEdgeId,
  runStates,
  isDark,
  fontSize,
  githubUrl,
  showPalette = true,
  showInspector = true,
  onTogglePalette,
  onToggleInspector,
  onFontSizeChange,
  onToggleTheme,
  onSelectNode,
  onOpenInspector,
  onSelectEdge,
  onMoveNode,
  onDropTemplate,
  onConnect,
  onDeleteNode,
  onDeleteEdge,
  onRetryNode,
  isRunning = false,
  onAutoLayout,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 32, y: 32 });
  const [zoom, setZoom] = useState(1);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [nodeSizes, setNodeSizes] = useState<Record<string, NodeSize>>({});

  // Interaction refs
  const draggingNodeRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  const panningRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const [connectingFrom, setConnectingFrom] = useState<{
    sourceId: string;
    cursorX: number;
    cursorY: number;
  } | null>(null);

  const [hoverTargetNodeId, setHoverTargetNodeId] = useState<string | null>(
    null
  );

  const handleSizeChange = useCallback(
    (nodeId: string, size: NodeSize) => {
      setNodeSizes((prev) => {
        const cur = prev[nodeId];
        if (cur && cur.width === size.width && cur.height === size.height) {
          return prev;
        }
        return { ...prev, [nodeId]: size };
      });
    },
    []
  );

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  // Global pointer move / up listeners for smooth drag, pan, and wire connection
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (draggingNodeRef.current) {
        const d = draggingNodeRef.current;
        const dx = (e.clientX - d.startClientX) / zoom;
        const dy = (e.clientY - d.startClientY) / zoom;
        let nextX = d.startPosX + dx;
        let nextY = d.startPosY + dy;
        if (snapToGrid) {
          nextX = Math.round(nextX / 16) * 16;
          nextY = Math.round(nextY / 16) * 16;
        }
        onMoveNode(d.nodeId, { x: nextX, y: nextY });
        return;
      }

      if (panningRef.current) {
        const p = panningRef.current;
        setPan({
          x: p.startPanX + (e.clientX - p.startClientX),
          y: p.startPanY + (e.clientY - p.startClientY),
        });
        return;
      }

      if (connectingFrom) {
        const pt = screenToCanvas(e.clientX, e.clientY);
        setConnectingFrom((prev) =>
          prev ? { ...prev, cursorX: pt.x, cursorY: pt.y } : null
        );

        // Detect if hovering over an input port
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const portBtn = el?.closest('[data-port="input"]') as HTMLElement | null;
        const targetId = portBtn?.dataset.nodeId ?? null;
        setHoverTargetNodeId(
          targetId && targetId !== connectingFrom.sourceId ? targetId : null
        );
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      draggingNodeRef.current = null;
      panningRef.current = null;

      if (connectingFrom) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const portBtn = el?.closest('[data-port="input"]') as HTMLElement | null;
        const targetId = portBtn?.dataset.nodeId;
        if (targetId && targetId !== connectingFrom.sourceId) {
          onConnect(connectingFrom.sourceId, targetId);
        }
        setConnectingFrom(null);
        setHoverTargetNodeId(null);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [zoom, snapToGrid, connectingFrom, onMoveNode, onConnect, screenToCanvas]);

  // Keyboard shortcuts for deleting selected node or edge
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedEdgeId) {
          e.preventDefault();
          onDeleteEdge(selectedEdgeId);
        } else if (selectedNodeId) {
          e.preventDefault();
          onDeleteNode(selectedNodeId);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedEdgeId, selectedNodeId, onDeleteEdge, onDeleteNode]);

  const handleStartDragNode = useCallback(
    (e: React.PointerEvent, nodeId: string) => {
      if (e.button !== 0) return;
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return;
      draggingNodeRef.current = {
        nodeId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPosX: node.position.x,
        startPosY: node.position.y,
      };
    },
    [nodes]
  );

  const handleStartConnect = useCallback(
    (e: React.PointerEvent, sourceId: string) => {
      if (e.button !== 0) return;
      const pt = screenToCanvas(e.clientX, e.clientY);
      setConnectingFrom({
        sourceId,
        cursorX: pt.x,
        cursorY: pt.y,
      });
    },
    [screenToCanvas]
  );

  const handleCompleteConnect = useCallback(
    (targetId: string) => {
      if (connectingFrom && connectingFrom.sourceId !== targetId) {
        onConnect(connectingFrom.sourceId, targetId);
      }
      setConnectingFrom(null);
      setHoverTargetNodeId(null);
    },
    [connectingFrom, onConnect]
  );

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    onSelectNode(null);
    onSelectEdge(null);
    panningRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
  };

  const handleWheel = (e: React.WheelEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    const nextZoom = Math.min(1.8, Math.max(0.45, Number((zoom + delta).toFixed(2))));
    if (nextZoom === zoom) return;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const worldX = (mouseX - pan.x) / zoom;
    const worldY = (mouseY - pan.y) / zoom;

    setZoom(nextZoom);
    setPan({
      x: mouseX - worldX * nextZoom,
      y: mouseY - worldY * nextZoom,
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData("application/relay-node-template");
    if (!raw) return;
    try {
      const template = JSON.parse(raw) as PaletteTemplate;
      const pt = screenToCanvas(e.clientX, e.clientY);
      const x = snapToGrid
        ? Math.round((pt.x - NODE_WIDTH / 2) / 16) * 16
        : Math.round(pt.x - NODE_WIDTH / 2);
      const y = snapToGrid
        ? Math.round((pt.y - 60) / 16) * 16
        : Math.round(pt.y - 60);
      onDropTemplate(template, { x, y });
    } catch {
      // Ignore malformed drops
    }
  };

  const handleFitView = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || nodes.length === 0) {
      setPan({ x: 32, y: 32 });
      setZoom(1);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of nodes) {
      const size = nodeSizes[n.id] ?? { width: NODE_WIDTH, height: 140 };
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + size.width);
      maxY = Math.max(maxY, n.position.y + size.height);
    }

    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(200, maxY - minY);
    const pad = 72;

    const nextZoom = Math.min(
      1.15,
      Math.max(
        0.5,
        Math.min(
          (rect.width - pad * 2) / contentW,
          (rect.height - pad * 2) / contentH
        )
      )
    );

    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: (rect.width - contentW * nextZoom) / 2 - minX * nextZoom,
      y: (rect.height - contentH * nextZoom) / 2 - minY * nextZoom,
    });
  }, [nodes, nodeSizes]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, WorkflowNode>();
    for (const n of nodes) m.set(n.id, n);
    return m;
  }, [nodes]);

  const getPortCoords = useCallback(
    (nodeId: string, port: "input" | "output") => {
      const node = nodeMap.get(nodeId);
      if (!node) return null;
      const size = nodeSizes[nodeId] ?? { width: NODE_WIDTH, height: 136 };
      return {
        x: node.position.x + (port === "output" ? size.width : 0),
        y: node.position.y + size.height / 2,
      };
    },
    [nodeMap, nodeSizes]
  );

  const selectedEdgeMidpoint = useMemo(() => {
    if (!selectedEdgeId) return null;
    const edge = edges.find((e) => e.id === selectedEdgeId);
    if (!edge) return null;
    const s = getPortCoords(edge.source, "output");
    const t = getPortCoords(edge.target, "input");
    if (!s || !t) return null;
    return buildEdgeGeometry(s.x, s.y, t.x, t.y).midpoint;
  }, [selectedEdgeId, edges, getPortCoords]);

  const liveWirePath = useMemo(() => {
    if (!connectingFrom) return null;
    const start = getPortCoords(connectingFrom.sourceId, "output");
    if (!start) return null;
    return buildEdgeGeometry(
      start.x,
      start.y,
      connectingFrom.cursorX,
      connectingFrom.cursorY
    ).path;
  }, [connectingFrom, getPortCoords]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handleCanvasPointerDown}
      onWheel={handleWheel}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={handleDrop}
      className="canvas-dot-grid relative flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950"
      style={{
        backgroundPosition: `${pan.x}px ${pan.y}px`,
        backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
      }}
    >
      {/* Empty Canvas Prompt */}
      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
          <div className="max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Empty workflow canvas
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Drag any agent or task block from the Node Library onto this canvas to begin designing your crew.
            </p>
          </div>
        </div>
      )}

      {/* Transformed World Layer */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        {/* SVG Wire Layer */}
        <svg
          className="pointer-events-none overflow-visible"
          width="1"
          height="1"
        >
          <defs>
            <marker
              id="arrow-default"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path
                d="M 0 1.5 L 8 5 L 0 8.5 z"
                fill={isDark ? "#475569" : "#94A3B8"}
              />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#2563EB" />
            </marker>
            <marker
              id="arrow-running"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#D97706" />
            </marker>
          </defs>

          {edges.map((edge) => {
            const s = getPortCoords(edge.source, "output");
            const t = getPortCoords(edge.target, "input");
            if (!s || !t) return null;

            const { path, vertices } = buildEdgeGeometry(s.x, s.y, t.x, t.y);
            const isSelected = selectedEdgeId === edge.id;
            const sourceStatus = runStates[edge.source]?.status;
            const targetStatus = runStates[edge.target]?.status;
            const isFlowing =
              sourceStatus === "completed" && targetStatus === "running";
            const isCompleted =
              sourceStatus === "completed" && targetStatus === "completed";

            const stroke = isSelected
              ? "#2563EB"
              : isFlowing
                ? "#D97706"
                : isCompleted
                  ? "#16A34A"
                  : isDark
                    ? "#475569"
                    : "#94A3B8";

            const marker = isSelected
              ? "url(#arrow-active)"
              : isFlowing
                ? "url(#arrow-running)"
                : "url(#arrow-default)";

            return (
              <g key={edge.id} className="pointer-events-auto cursor-pointer">
                {/* Invisible wide hit-area for effortless clicking */}
                <path
                  d={path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectNode(null);
                    onSelectEdge(edge.id);
                  }}
                />
                <path
                  d={path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected || isFlowing ? 2.5 : 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  markerEnd={marker}
                  className={isFlowing ? "animate-edge-flow" : ""}
                />
                {isSelected &&
                  vertices.map((v, vIdx) => (
                    <circle
                      key={vIdx}
                      cx={v.x}
                      cy={v.y}
                      r={3.5}
                      fill={isDark ? "#0F172A" : "#FFFFFF"}
                      stroke="#2563EB"
                      strokeWidth={2}
                    />
                  ))}
              </g>
            );
          })}

          {liveWirePath && (
            <path
              d={liveWirePath}
              fill="none"
              stroke="#2563EB"
              strokeWidth={2}
              strokeDasharray="5 5"
              markerEnd="url(#arrow-active)"
            />
          )}
        </svg>

        {/* Selected Edge Delete Floating Action */}
        {selectedEdgeId && selectedEdgeMidpoint && (
          <button
            type="button"
            style={{
              transform: `translate3d(${selectedEdgeMidpoint.x - 44}px, ${selectedEdgeMidpoint.y - 16}px, 0)`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDeleteEdge(selectedEdgeId);
            }}
            className="absolute top-0 left-0 z-30 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 shadow-sm hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-slate-800"
          >
            <Trash2 className="h-3 w-3" />
            Disconnect
          </button>
        )}

        {/* Nodes Layer */}
        {nodes.map((node) => {
          let resolvedModelLabel = "";
          if (node.type === "decision") {
            const engine = node.data.decisionEngine ?? "gemini-decision-2";
            const engineLabel =
              engine === "gemini-decision-2"
                ? "Gemini Decision 2"
                : engine === "gemini-decision-1"
                  ? "Gemini Decision 1"
                  : engine === "jev"
                    ? "Jev"
                    : "Laya";
            resolvedModelLabel = engineLabel;
          } else if (node.type === "subworkflow") {
            const bindCount = node.data.variableBindings?.length ?? 0;
            resolvedModelLabel = bindCount
              ? `${bindCount} ${bindCount === 1 ? "var" : "vars"}`
              : "Sub-flow";
          } else if (node.type === "input") {
            resolvedModelLabel =
              node.data.inputExecutionMode ?? workflow.executionMode ?? "sequential";
          } else if (node.type === "webhook") {
            resolvedModelLabel = node.data.webhookMethod ?? "POST";
          } else if (node.type === "code") {
            resolvedModelLabel = "JavaScript";
          } else {
            const cfg = resolveNodeProviderConfig(node, workflow);
            const providerLabel =
              cfg.provider === "gemini"
                ? "Gemini"
                : cfg.provider === "groq"
                  ? "Groq"
                  : "LiteLLM";
            const shortModel = cfg.model.includes("/")
              ? cfg.model.split("/").slice(1).join("/")
              : cfg.model;
            resolvedModelLabel = `${providerLabel} · ${shortModel}`;
          }
          return (
            <NodeCard
              key={node.id}
              node={node}
              selected={selectedNodeId === node.id}
              runState={runStates[node.id]}
              resolvedModelLabel={resolvedModelLabel}
              isConnectingTarget={hoverTargetNodeId === node.id}
              onSelect={(id) => {
                onSelectEdge(null);
                onSelectNode(id);
              }}
              onDoubleClick={onOpenInspector}
              onStartDrag={handleStartDragNode}
              onStartConnect={handleStartConnect}
              onCompleteConnect={handleCompleteConnect}
              onDelete={onDeleteNode}
              onRetry={onRetryNode}
              isRunning={isRunning}
              onSizeChange={handleSizeChange}
            />
          );
        })}
      </div>

      {/* Top-Left Panel Visibility Toggles */}
      {(onTogglePalette || onToggleInspector) && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-3 left-3 z-30 flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-xs sm:left-4 dark:border-slate-800 dark:bg-slate-900"
        >
          {onTogglePalette && (
            <button
              type="button"
              onClick={onTogglePalette}
              aria-pressed={showPalette}
              aria-label={showPalette ? "Hide Node Library" : "Show Node Library"}
              title={showPalette ? "Hide Node Library" : "Show Node Library"}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                showPalette
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              }`}
            >
              {showPalette ? (
                <PanelLeftClose className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <PanelLeftOpen className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">Node Library</span>
              <span className="sm:hidden">Nodes</span>
            </button>
          )}
          {onTogglePalette && onToggleInspector && (
            <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />
          )}
          {onToggleInspector && (
            <button
              type="button"
              onClick={onToggleInspector}
              aria-pressed={showInspector}
              aria-label={
                showInspector
                  ? "Hide Crew Configuration"
                  : "Show Crew Configuration"
              }
              title={
                showInspector
                  ? "Hide Crew Configuration"
                  : "Show Crew Configuration"
              }
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                showInspector
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              }`}
            >
              {showInspector ? (
                <PanelRightClose className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {selectedNodeId ? "Inspector" : "Crew Config"}
              </span>
              <span className="sm:hidden">Config</span>
            </button>
          )}
        </div>
      )}

      {/* Top-Right Fork Me on GitHub */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-3 right-3 z-30 hidden sm:block sm:right-4"
      >
        <ForkMeGithub repoUrl={githubUrl} />
      </div>

      {/* Bottom-Left Canvas Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-3 left-3 z-30 flex max-w-[calc(100%-1.5rem)] items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xs sm:bottom-4 sm:left-4 sm:max-w-[calc(100%-2rem)] dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
          aria-label="Zoom out"
          title="Zoom out"
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 32, y: 32 });
          }}
          title="Reset zoom to 100%"
          className="min-w-[52px] rounded-md px-2 py-1 font-mono text-xs font-medium tabular-nums text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))}
          aria-label="Zoom in"
          title="Zoom in"
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-800" />

        <button
          type="button"
          onClick={handleFitView}
          title="Fit workflow to viewport"
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          Fit
        </button>
        <button
          type="button"
          onClick={onAutoLayout}
          title="Auto-arrange nodes into clean columns"
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          Auto Layout
        </button>
        <button
          type="button"
          onClick={() => setSnapToGrid((s) => !s)}
          title="Toggle grid snapping"
          className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            snapToGrid
              ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <Grid className="h-3.5 w-3.5" />
          Snap
        </button>

        <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-800" />

        <FontSizeControl fontSize={fontSize} onChange={onFontSizeChange} />

        <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-800" />

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          title={isDark ? "Light mode" : "Dark mode"}
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          {isDark ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
};
