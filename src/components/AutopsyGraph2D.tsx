import React from 'react';
import { Network } from 'lucide-react';
import { GraphEdge2D, GraphNode2D } from '../types/necromancer';

interface AutopsyGraph2DProps {
  nodes: GraphNode2D[];
  edges: GraphEdge2D[];
  onSelectLine: (line: number) => void;
  highlightedLine: number | null;
}

export const AutopsyGraph2D: React.FC<AutopsyGraph2DProps> = ({
  nodes,
  edges,
  onSelectLine,
  highlightedLine,
}) => {
  const nodeMap = new Map<string, GraphNode2D>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  return (
    <div className="flex flex-col h-full bg-slate-900 border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="h-9 shrink-0 px-3 border-b border-slate-800/90 bg-slate-850 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Network className="w-3.5 h-3.5 text-violet-400" />
          <span className="text-xs font-semibold text-slate-200">
            Where the curses live
          </span>
        </div>
        <span className="text-[11px] text-slate-400 hidden sm:inline">
          Select a node to jump to its line
        </span>
      </div>

      {/* Crisp Interactive SVG Canvas */}
      <div className="relative flex-1 bg-[radial-gradient(#1b282d_1px,transparent_1px)] [background-size:18px_18px] overflow-hidden">
        <svg
          viewBox="0 0 640 280"
          className="w-full h-full"
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <marker
              id="arrow-clean"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#41555b" />
            </marker>
            <marker
              id="arrow-tainted"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ee4a44" />
            </marker>
          </defs>

          {/* Edges */}
          {edges.map((edge) => {
            const from = nodeMap.get(edge.from);
            const to = nodeMap.get(edge.to);
            if (!from || !to) return null;

            const halfWFrom = from.kind === 'CURSE' || from.kind === 'SINK' ? 84 : 66;
            const halfWTo = to.kind === 'CURSE' || to.kind === 'SINK' ? 84 : 66;

            const x1 = from.x + halfWFrom;
            const y1 = from.y;
            const x2 = to.x - halfWTo;
            const y2 = to.y;
            const cx1 = x1 + (x2 - x1) * 0.5;
            const cx2 = x2 - (x2 - x1) * 0.5;

            return (
              <path
                key={edge.id}
                d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={edge.tainted ? '#ee4a44' : '#41555b'}
                strokeWidth={edge.tainted ? 2 : 1.5}
                strokeDasharray={edge.tainted ? '5 4' : undefined}
                markerEnd={edge.tainted ? 'url(#arrow-tainted)' : 'url(#arrow-clean)'}
                              />
            );
          })}

          {/* Nodes */}
          {nodes.map((node) => {
            const isActive = highlightedLine === node.line;
            const palette =
              node.kind === 'CURSE'
                ? node.severity === 'CRITICAL'
                  ? { fill: '#2a1010', stroke: '#ee4a44', text: '#ffc4c1' }
                  : { fill: '#1f160a', stroke: '#f59e0b', text: '#fcd34d' }
                : node.kind === 'SINK'
                ? { fill: '#1a2408', stroke: '#c2ea45', text: '#e2f79b' }
                : node.kind === 'ENTRY'
                ? { fill: '#141e23', stroke: '#879a9d', text: '#d6d8cf' }
                : { fill: '#0c2c39', stroke: '#62c6e6', text: '#b6e8f8' };

            const boxW = node.kind === 'CURSE' || node.kind === 'SINK' ? 168 : 132;
            const maxChars = node.kind === 'CURSE' || node.kind === 'SINK' ? 24 : 18;
            const shortLabel =
              node.label.length > maxChars ? `${node.label.slice(0, maxChars - 2)}..` : node.label;

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                onClick={() => onSelectLine(node.line)}
                className="cursor-pointer group"
              >
                <rect
                  x={-boxW / 2}
                  y={-18}
                  width={boxW}
                  height={36}
                  rx={8}
                  fill={palette.fill}
                  stroke={isActive ? '#f4f1e6' : palette.stroke}
                  strokeWidth={isActive ? 2 : 1.4}
                />
                <text
                  x={0}
                  y={4}
                  textAnchor="middle"
                  fill={palette.text}
                  fontSize="10"
                  fontFamily="'JetBrains Mono', ui-monospace, monospace"
                  fontWeight="600"
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
