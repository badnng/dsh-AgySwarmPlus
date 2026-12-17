/**
 * Pure geometry helpers for the Graph view.
 *
 * Node pills use an ellipse up to 16 nodes and wrapped rows above that; both
 * are adapted from the reference spec (docs/research/antigravity-ui.md §5.2)
 * to the measured panel width. Edges are quadratic curves trimmed to the pill
 * borders with a 24 px bend and a 4 px gap before the arrowhead.
 *
 * Everything here is DOM-free so the formulas can be unit-tested directly.
 */
import type { SwarmGraphNode } from '../../shared/graph.ts'

export const GRAPH_DEFAULT_WIDTH = 368
export const GRAPH_MIN_WIDTH = 320
export const GRAPH_NODE_HEIGHT = 28
export const GRAPH_ELLIPSE_MAX_NODES = 16
export const GRAPH_EDGE_BEND = 24
export const GRAPH_EDGE_TRIM_GAP = 4
export const GRAPH_EDGE_MAX_TRIM_RATIO = 0.45

/** One positioned node pill; x/y are the pill center in graph-local pixels. */
export interface GraphNodePosition extends SwarmGraphNode {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface GraphLayout {
  readonly width: number
  readonly height: number
  readonly positions: readonly GraphNodePosition[]
}

/**
 * Normalize a measured container width: finite, floored to an integer (so the
 * canvas never exceeds its measured stage by a fraction of a pixel), and at
 * least 320 px. Invalid/zero measurements fall back to the 368 px default.
 */
export function normalizeGraphWidth(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return GRAPH_DEFAULT_WIDTH
  return Math.max(GRAPH_MIN_WIDTH, Math.floor(width))
}

/** Full, unshortened pill width for one name. */
export function pillWidth(name: string): number {
  return Math.max(72, 54 + Math.ceil(name.length * 6.8))
}

/**
 * Pill width for one node. The coordinator is never shortened; every other
 * name is capped at the layout's `maxW`.
 */
export function nodePillWidth(node: Pick<SwarmGraphNode, 'name' | 'isCoordinator'>, maxW: number): number {
  const full = pillWidth(node.name)
  if (node.isCoordinator) return full
  return Math.min(maxW, full)
}

/** Roster order with the coordinator pinned first (the layout's row 0). */
function orderNodes(nodes: readonly SwarmGraphNode[]): SwarmGraphNode[] {
  const coordinator = nodes.find(node => node.isCoordinator)
  if (coordinator === undefined) return nodes.slice()
  return [coordinator, ...nodes.filter(node => node !== coordinator)]
}

/** Lay out graph nodes for one measured width. */
export function layoutGraphNodes(nodes: readonly SwarmGraphNode[], rawWidth: number): GraphLayout {
  const width = normalizeGraphWidth(rawWidth)
  const ordered = orderNodes(nodes)
  const count = ordered.length
  if (count === 0) return { width, height: 0, positions: [] }

  const positions: GraphNodePosition[] = []

  if (count <= GRAPH_ELLIPSE_MAX_NODES) {
    const w = Math.min(162, Math.max(116, width / Math.max(4, Math.ceil(count / 2) + 1) - 10))
    const rx = Math.max(60, width / 2 - w / 2 - 14)
    const ry = count <= 2 ? 60 : Math.min(220, Math.max(110, count * 20))
    const cx = width / 2
    const cy = ry + 14 + 20
    for (let index = 0; index < count; index += 1) {
      const node = ordered[index]!
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / count
      positions.push({
        ...node,
        x: cx + rx * Math.cos(angle),
        y: cy + ry * Math.sin(angle),
        width: nodePillWidth(node, w),
        height: GRAPH_NODE_HEIGHT,
      })
    }
    return { width, height: 2 * ry + 68, positions }
  }

  // More than 16 nodes: pinned coordinator row, then wrapped worker rows.
  const minNodeW = 114
  const lineH = 64
  const rowGap = 40
  const perLine = Math.max(1, Math.floor(width / 126))
  const coordinator = ordered[0]!
  positions.push({
    ...coordinator,
    x: width / 2,
    y: 32,
    width: nodePillWidth(coordinator, pillWidth(coordinator.name)),
    height: GRAPH_NODE_HEIGHT,
  })

  const workers = ordered.slice(1)
  let cursor = 32
  for (let offset = 0; offset < workers.length; offset += perLine) {
    const line = workers.slice(offset, offset + perLine)
    cursor += lineH
    const gap = width / (line.length + 1)
    const rowW = Math.min(158, Math.max(minNodeW, gap - 12))
    const staggered = line.length > 3
    line.forEach((node, column) => {
      const y = cursor + (staggered && column % 2 === 1 ? 14 : 0)
      positions.push({
        ...node,
        x: gap * (column + 1),
        y,
        width: nodePillWidth(node, rowW),
        height: GRAPH_NODE_HEIGHT,
      })
    })
    if (staggered) cursor += 14
    cursor += rowGap
  }
  return { width, height: cursor - rowGap + 14, positions }
}

/** One endpoint rectangle for edge geometry. */
export interface EdgeEndpoint {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface EdgeGeometry {
  /** SVG path command for the trimmed quadratic curve. */
  readonly d: string
  readonly startX: number
  readonly startY: number
  readonly endX: number
  readonly endY: number
  readonly controlX: number
  readonly controlY: number
  /** Point at t=0.5 on the curve, used for the edge count label. */
  readonly labelX: number
  readonly labelY: number
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Distance from a pill center to its rectangle border along a unit ray. */
function exitDistance(endpoint: EdgeEndpoint, ux: number, uy: number): number {
  const tx = Math.abs(ux) > 1e-6 ? endpoint.width / 2 / Math.abs(ux) : Number.POSITIVE_INFINITY
  const ty = Math.abs(uy) > 1e-6 ? endpoint.height / 2 / Math.abs(uy) : Number.POSITIVE_INFINITY
  return Math.min(tx, ty)
}

/**
 * Curved arrow geometry from one pill center to another. Both ends are trimmed
 * to the pill border + 4 px (never more than 45% of the center distance), and
 * the curve bows 24 px perpendicular to the straight line. Reciprocal edges
 * therefore bow to opposite sides. Returns null for coincident centers.
 */
export function buildEdgeGeometry(
  from: EdgeEndpoint,
  to: EdgeEndpoint,
  bend: number = GRAPH_EDGE_BEND,
): EdgeGeometry | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (!Number.isFinite(length) || length < 1e-6) return null

  const ux = dx / length
  const uy = dy / length
  const maxTrim = length * GRAPH_EDGE_MAX_TRIM_RATIO
  const startTrim = Math.min(maxTrim, exitDistance(from, ux, uy) + GRAPH_EDGE_TRIM_GAP)
  const endTrim = Math.min(maxTrim, exitDistance(to, ux, uy) + GRAPH_EDGE_TRIM_GAP)

  const startX = from.x + ux * startTrim
  const startY = from.y + uy * startTrim
  const endX = to.x - ux * endTrim
  const endY = to.y - uy * endTrim

  // Perpendicular to the center-to-center direction; reciprocal edges flip it.
  const nx = -uy
  const ny = ux
  const controlX = (startX + endX) / 2 + nx * bend
  const controlY = (startY + endY) / 2 + ny * bend
  const labelX = 0.25 * startX + 0.5 * controlX + 0.25 * endX
  const labelY = 0.25 * startY + 0.5 * controlY + 0.25 * endY

  return {
    d: `M ${round2(startX)} ${round2(startY)} Q ${round2(controlX)} ${round2(controlY)} ${round2(endX)} ${round2(endY)}`,
    startX: round2(startX),
    startY: round2(startY),
    endX: round2(endX),
    endY: round2(endY),
    controlX: round2(controlX),
    controlY: round2(controlY),
    labelX: round2(labelX),
    labelY: round2(labelY),
  }
}

/** Stroke width for an edge: 1 + 3 * total / maxWeight, clamped to 1..4 px. */
export function edgeStrokeWidth(total: number, maxWeight: number): number {
  const max = Math.max(1, maxWeight)
  return Math.min(4, Math.max(1, 1 + (3 * total) / max))
}
