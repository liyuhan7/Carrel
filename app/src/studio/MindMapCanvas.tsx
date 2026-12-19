// Interactive React + SVG Mind Map canvas styled in Carrel's quiet-paper aesthetic.
// Supports pan, zoom, fit-to-view, branch collapse/expand, and a Node Learning Card
// for source backlinks, AI follow-up, node-focused quiz, and note capture.

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react'
import type { MindMapArtifact, MindMapNode, StudySourceRef } from './types'

interface LayoutNode {
  node: MindMapNode
  depth: number
  x: number
  y: number
  w: number
  h: number
  parentId?: string
  hasChildren: boolean
  collapsed: boolean
}

const NODE_H = 44
const X_GAP = 48
const Y_GAP = 14

function widthForNode (label: string, depth: number): number {
  const visualLen = Array.from(label).reduce((sum, ch) => sum + (/[\u4e00-\u9fff]/.test(ch) ? 14 : 8.2), 0)
  const base = depth === 0 ? 54 : 44
  return Math.max(depth === 0 ? 176 : 138, Math.min(268, Math.ceil(visualLen + base)))
}

function layoutTree (root: MindMapNode, collapsedIds: Set<string>): {
  nodes: LayoutNode[]
  edges: Array<{ from: LayoutNode; to: LayoutNode }>
  width: number
  height: number
} {
  const nodes: LayoutNode[] = []
  const byId = new Map<string, LayoutNode>()
  const edges: Array<{ from: LayoutNode; to: LayoutNode }> = []

  const measureHeight = (node: MindMapNode): number => {
    const children = node.children ?? []
    if (children.length === 0 || collapsedIds.has(node.id)) return NODE_H
    const total = children.reduce((sum, c) => sum + measureHeight(c), 0) + Y_GAP * (children.length - 1)
    return Math.max(NODE_H, total)
  }

  let maxX = 0
  let maxY = 0

  const place = (node: MindMapNode, depth: number, x: number, topY: number, parentId?: string) => {
    const w = widthForNode(node.label, depth)
    const subtreeH = measureHeight(node)
    const y = topY + (subtreeH - NODE_H) / 2
    const hasChildren = Boolean(node.children && node.children.length > 0)
    const collapsed = collapsedIds.has(node.id)
    const item: LayoutNode = { node, depth, x, y, w, h: NODE_H, parentId, hasChildren, collapsed }
    nodes.push(item)
    byId.set(node.id, item)
    maxX = Math.max(maxX, x + w)
    maxY = Math.max(maxY, y + NODE_H)

    if (parentId) {
      const parent = byId.get(parentId)
      if (parent) edges.push({ from: parent, to: item })
    }

    if (hasChildren && !collapsed) {
      let curY = topY
      for (const child of node.children ?? []) {
        const ch = measureHeight(child)
        place(child, depth + 1, x + w + X_GAP, curY, node.id)
        curY += ch + Y_GAP
      }
    }
  }

  place(root, 0, 20, 24)
  return { nodes, edges, width: maxX + 36, height: maxY + 40 }
}

export function MindMapCanvas ({
  artifact,
  onOpenSource,
  onAskNode,
  onQuizNode,
  onSaveBranchToNote
}: {
  artifact: MindMapArtifact
  onOpenSource: (source: StudySourceRef) => void
  onAskNode: (node: MindMapNode) => void
  onQuizNode: (node: MindMapNode) => void
  onSaveBranchToNote: (node: MindMapNode) => void
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [selectedId, setSelectedId] = useState<string>(artifact.root.id)
  const [zoom, setZoom] = useState(0.84)
  const [pan, setPan] = useState({ x: 8, y: 8 })
  const svgRef = useRef<SVGSVGElement>(null)
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const layout = useMemo(() => layoutTree(artifact.root, collapsed), [artifact.root, collapsed])
  const selectedNode = useMemo(
    () => layout.nodes.find((n) => n.node.id === selectedId)?.node ?? artifact.root,
    [layout.nodes, selectedId, artifact.root]
  )

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const resetView = useCallback(() => {
    const svg = svgRef.current
    if (!svg) {
      setZoom(0.82)
      setPan({ x: 8, y: 8 })
      return
    }
    const vw = svg.clientWidth || 680
    const vh = svg.clientHeight || 560
    const fit = Math.max(0.48, Math.min(1, Number(Math.min((vw - 24) / layout.width, (vh - 24) / layout.height).toFixed(2))))
    const offsetX = Math.max(8, Math.round((vw - layout.width * fit) / 2))
    const offsetY = Math.max(8, Math.round((vh - layout.height * fit) / 2))
    setZoom(fit)
    setPan({ x: offsetX, y: offsetY })
  }, [layout.width, layout.height])

  useEffect(() => {
    resetView()
  }, [artifact.id, resetView])

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest('[data-node-hit="1"]')) return
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY)
    })
  }

  const onPointerUp = () => {
    dragRef.current = null
  }

  const onWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      setZoom((z) => Math.max(0.45, Math.min(1.8, Number((z - e.deltaY * 0.0012).toFixed(2)))))
    } else {
      setPan((p) => ({ x: p.x - e.deltaX * 0.6, y: p.y - e.deltaY * 0.6 }))
    }
  }

  return (
    <div className="mm-wrap">
      <div className="mm-toolbar">
        <div className="mm-title-box">
          <h4>{artifact.title}</h4>
          {artifact.isDemo ? <span className="studio-demo-pill">HCI 本地演示</span> : null}
        </div>
        <div className="mm-controls">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.12).toFixed(2))))}>
            −
          </button>
          <span className="mm-zoom-val">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.12).toFixed(2))))}>
            ＋
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={resetView}>
            适应画布
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setCollapsed(new Set())}>
            全部展开
          </button>
        </div>
      </div>

      <div className="mm-stage">
        <svg
          ref={svgRef}
          className="mm-svg"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onWheel={onWheel}
        >
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Cubic Bézier connectors */}
            {layout.edges.map(({ from, to }) => {
              const x1 = from.x + from.w
              const y1 = from.y + from.h / 2
              const x2 = to.x
              const y2 = to.y + to.h / 2
              const mx = (x1 + x2) / 2
              return (
                <path
                  key={`${from.node.id}-${to.node.id}`}
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={to.depth === 1 ? '#8fa194' : '#cfc9ba'}
                  strokeWidth={to.depth === 1 ? 2 : 1.5}
                />
              )
            })}

            {/* Nodes */}
            {layout.nodes.map((item) => {
              const isSelected = item.node.id === selectedNode.id
              const fill =
                item.depth === 0
                  ? 'var(--brand-primary)'
                  : item.depth === 1
                    ? 'var(--brand-soft)'
                    : 'var(--bg-paper)'
              const stroke = isSelected
                ? '#b89352'
                : item.depth === 0
                  ? '#3e5446'
                  : item.depth === 1
                    ? '#bfd0c3'
                    : '#dcd6c8'
              const textFill = item.depth === 0 ? 'var(--text-inverse)' : item.depth === 1 ? 'var(--brand-strong)' : 'var(--ink)'

              return (
                <g
                  key={item.node.id}
                  data-node-hit="1"
                  transform={`translate(${item.x}, ${item.y})`}
                  className="mm-node"
                  onClick={() => setSelectedId(item.node.id)}
                >
                  <rect
                    width={item.w}
                    height={item.h}
                    rx={item.depth === 0 ? 12 : 10}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isSelected ? 2.4 : 1.3}
                  />
                  {item.node.source && item.depth > 0 ? (
                    <circle cx={14} cy={item.h / 2} r={3.5} fill="#b89352" />
                  ) : null}
                  <text
                    x={item.node.source && item.depth > 0 ? 25 : 16}
                    y={item.h / 2 + 5}
                    fontSize={item.depth === 0 ? 'var(--type-panel)' : 'var(--type-body)'}
                    fontWeight={item.depth <= 1 ? 600 : 500}
                    fill={textFill}
                  >
                    {item.node.label.length > 16 ? `${item.node.label.slice(0, 15)}…` : item.node.label}
                  </text>
                  {item.hasChildren ? (
                    <g
                      transform={`translate(${item.w - 11}, ${item.h / 2})`}
                      className="mm-toggle"
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleCollapse(item.node.id)
                      }}
                    >
                      <circle r={9.5} fill="var(--bg-surface)" stroke="#c8c2b4" strokeWidth={1.2} />
                      <text textAnchor="middle" y={4} fontSize={12} fontWeight={700} fill="var(--brand-primary)">
                        {item.collapsed ? '+' : '−'}
                      </text>
                    </g>
                  ) : null}
                </g>
              )
            })}
          </g>
        </svg>

        {/* Node Learning Card */}
        <aside className="mm-detail">
          <div className="mm-detail-head">
            <span className="mm-detail-tag">节点学习卡</span>
            <h5>{selectedNode.label}</h5>
          </div>
          {selectedNode.summary ? (
            <p className="mm-detail-summary">{selectedNode.summary}</p>
          ) : null}

          {selectedNode.source ? (
            <button
              type="button"
              className="studio-source-chip"
              onClick={() => onOpenSource(selectedNode.source!)}
              title="点击回跳到对应资料或笔记"
            >
              ↗ {selectedNode.source.title}
              {selectedNode.source.page ? ` · 第 ${selectedNode.source.page} 页` : ''}
            </button>
          ) : !artifact.isDemo ? <span className="hint">来源未核实</span> : null}

          <div className="mm-detail-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={() => onAskNode(selectedNode)}>
              围绕此节点向 AI 提问
            </button>
            <button type="button" className="btn btn-small" onClick={() => onQuizNode(selectedNode)}>
              针对此节点出专项题
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => onSaveBranchToNote(selectedNode)}>
              摘录该分支到笔记
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}
