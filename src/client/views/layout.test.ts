import { describe, expect, it } from 'vitest'
import type { SwarmGraphNode } from '../../shared/graph.ts'
import {
  buildEdgeGeometry,
  edgeStrokeWidth,
  layoutGraphNodes,
  nodePillWidth,
  normalizeGraphWidth,
  pillWidth,
} from './layout.ts'

function node(name: string, isCoordinator = false): SwarmGraphNode {
  return {
    id: name,
    name,
    role: isCoordinator ? 'coordinator' : 'worker',
    status: 'working',
    isCoordinator,
    active: true,
    current: false,
  }
}

function roster(count: number, name = (index: number): string => `worker-${String(index).padStart(2, '0')}`): SwarmGraphNode[] {
  const nodes: SwarmGraphNode[] = [node('lead', true)]
  for (let index = 1; index < count; index += 1) nodes.push(node(name(index)))
  return nodes
}

describe('pill width', () => {
  it('uses 54 + ceil(len * 6.8), min 72', () => {
    expect(pillWidth('a')).toBe(72)
    expect(pillWidth('lead')).toBe(82)
    expect(pillWidth('worker-1')).toBe(109) // 54 + ceil(54.4)
    expect(pillWidth('researcher-1')).toBe(136) // 54 + ceil(81.6)
  })

  it('never shortens the coordinator but caps workers at maxW', () => {
    expect(nodePillWidth(node('lead', true), 60)).toBe(82)
    expect(nodePillWidth(node('researcher-1'), 100)).toBe(100)
    expect(nodePillWidth(node('worker-1'), 120)).toBe(109)
  })

  it('normalizes measured widths to at least 320', () => {
    expect(normalizeGraphWidth(368)).toBe(368)
    expect(normalizeGraphWidth(280)).toBe(320)
    expect(normalizeGraphWidth(0)).toBe(368)
    expect(normalizeGraphWidth(Number.NaN)).toBe(368)
  })
})

describe('ellipse layout (<= 16 nodes)', () => {
  it('lays out 5 nodes at 368 px with the reference geometry', () => {
    const layout = layoutGraphNodes(roster(5), 368)
    expect(layout.width).toBe(368)
    expect(layout.height).toBe(288)
    expect(layout.positions).toHaveLength(5)
    // Coordinator at the top (-pi/2); roster order around the ellipse.
    expect(layout.positions[0]!.id).toBe('lead')
    expect(layout.positions[0]!.x).toBeCloseTo(184, 6)
    expect(layout.positions[0]!.y).toBeCloseTo(34, 6)
    expect(layout.positions[0]!.width).toBe(82)
    // Worker 1 (angle -18 deg): rx = 112, ry = 110, cx = 184, cy = 144.
    expect(layout.positions[1]!.x).toBeCloseTo(184 + 112 * Math.cos((-18 * Math.PI) / 180), 6)
    expect(layout.positions[1]!.y).toBeCloseTo(144 + 110 * Math.sin((-18 * Math.PI) / 180), 6)
  })

  it('pins the coordinator first even if the roster order differs', () => {
    const nodes = [node('worker-a'), node('lead', true), node('worker-b')]
    const layout = layoutGraphNodes(nodes, 368)
    expect(layout.positions[0]!.id).toBe('lead')
    expect(layout.positions[0]!.x).toBeCloseTo(184, 6)
    expect(layout.positions[0]!.y).toBeCloseTo(34, 6)
  })

  it('matches the reference heights for 2, 10 and 16 nodes', () => {
    expect(layoutGraphNodes(roster(2), 368).height).toBe(188)
    expect(layoutGraphNodes(roster(10), 368).height).toBe(468)
    expect(layoutGraphNodes(roster(16), 368).height).toBe(508)
  })

  it('widens pills and ellipses at 728 px', () => {
    const layout = layoutGraphNodes(roster(5, index => `researcher-${index}`), 728)
    expect(layout.height).toBe(288)
    expect(layout.positions[0]!.x).toBeCloseTo(364, 6)
    expect(layout.positions[0]!.width).toBe(82)
    // 12-character worker name: full width 136, under the 162 maxW.
    expect(layout.positions[1]!.width).toBe(136)
  })

  it('caps worker pills at the ellipse maxW', () => {
    const layout = layoutGraphNodes(roster(6, index => `researcher-long-${index}`), 368)
    expect(layout.positions[1]!.width).toBe(116)
  })

  it('returns an empty layout for no nodes', () => {
    expect(layoutGraphNodes([], 368)).toEqual({ width: 368, height: 0, positions: [] })
  })
})

describe('wrapped rows (> 16 nodes)', () => {
  it('pins the coordinator and wraps 2 per line at 368 px', () => {
    const layout = layoutGraphNodes(roster(18), 368)
    expect(layout.width).toBe(368)
    expect(layout.positions).toHaveLength(18)
    const coordinator = layout.positions[0]!
    expect(coordinator.id).toBe('lead')
    expect(coordinator.x).toBeCloseTo(184, 6)
    expect(coordinator.y).toBe(32)
    expect(coordinator.width).toBe(82)

    // First worker line: gap = 368 / 3, w capped at 114 (name length 9).
    const first = layout.positions[1]!
    expect(first.x).toBeCloseTo(368 / 3, 6)
    expect(first.y).toBe(96)
    expect(first.width).toBe(114)
    const second = layout.positions[2]!
    expect(second.x).toBeCloseTo((368 / 3) * 2, 6)
    expect(second.y).toBe(96)

    // 17 workers => 9 lines; height = last row center (928) + 14.
    expect(layout.height).toBe(942)
    const last = layout.positions[layout.positions.length - 1]!
    expect(last.y).toBe(928)
    expect(last.y + 14).toBe(layout.height)
  })

  it('wraps 5 per line at 728 px, staggers odd columns and centers short rows', () => {
    const layout = layoutGraphNodes(roster(18), 728)
    // Coordinator + workers: 5, 5, 5, 2.
    expect(layout.positions[1]!.y).toBe(96)
    expect(layout.positions[2]!.y).toBe(110) // staggered
    expect(layout.positions[3]!.y).toBe(96)
    expect(layout.positions[4]!.y).toBe(110)
    expect(layout.positions[5]!.y).toBe(96)
    expect(layout.positions[1]!.x).toBeCloseTo(728 / 6, 6)
    expect(layout.positions[5]!.x).toBeCloseTo((728 / 6) * 5, 6)
    // 5-per-line rows cap at 114 px; the final 2-node row has more room (158).
    expect(layout.positions[1]!.width).toBe(114)
    const lastLineStart = layout.positions.length - 2
    expect(layout.positions[lastLineStart]!.x).toBeCloseTo(728 / 3, 6)
    expect(layout.positions[lastLineStart]!.y).toBe(450)
    expect(layout.positions[lastLineStart]!.width).toBe(116)
    expect(layout.height).toBe(464)
  })
})

describe('edge geometry', () => {
  const pill = { width: 72, height: 28 }

  it('trims both ends to the pill border + 4 px and bows 24 px', () => {
    const geometry = buildEdgeGeometry(
      { x: 0, y: 0, ...pill },
      { x: 100, y: 0, ...pill },
      undefined,
    )
    expect(geometry).not.toBeNull()
    expect(geometry!.startX).toBe(40) // 36 + 4
    expect(geometry!.endX).toBe(60)
    expect(geometry!.controlX).toBe(50)
    expect(geometry!.controlY).toBe(24)
    expect(geometry!.labelX).toBe(50)
    expect(geometry!.labelY).toBe(12)
    expect(geometry!.d).toBe('M 40 0 Q 50 24 60 0')
  })

  it('bows reciprocal edges to opposite sides', () => {
    const forward = buildEdgeGeometry({ x: 0, y: 0, ...pill }, { x: 100, y: 0, ...pill })!
    const backward = buildEdgeGeometry({ x: 100, y: 0, ...pill }, { x: 0, y: 0, ...pill })!
    expect(forward.controlY).toBe(24)
    expect(backward.controlY).toBe(-24)
  })

  it('never trims more than 45% of the center distance', () => {
    const geometry = buildEdgeGeometry({ x: 0, y: 0, ...pill }, { x: 20, y: 0, ...pill })!
    expect(geometry.startX).toBeCloseTo(9, 6)
    expect(geometry.endX).toBeCloseTo(11, 6)
  })

  it('returns null for coincident centers', () => {
    expect(buildEdgeGeometry({ x: 10, y: 10, ...pill }, { x: 10, y: 10, ...pill })).toBeNull()
  })

  it('scales stroke width 1..4 with weight', () => {
    expect(edgeStrokeWidth(0, 0)).toBe(1)
    expect(edgeStrokeWidth(1, 1)).toBe(4)
    expect(edgeStrokeWidth(1, 3)).toBe(2)
    expect(edgeStrokeWidth(10, 1)).toBe(4)
    expect(edgeStrokeWidth(5, 10)).toBeCloseTo(2.5, 6)
  })
})
