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
import type { SwarmGraphNode } from '../../shared/graph.ts';
export declare const GRAPH_DEFAULT_WIDTH = 368;
export declare const GRAPH_MIN_WIDTH = 320;
export declare const GRAPH_NODE_HEIGHT = 28;
export declare const GRAPH_ELLIPSE_MAX_NODES = 16;
export declare const GRAPH_EDGE_BEND = 24;
export declare const GRAPH_EDGE_TRIM_GAP = 4;
export declare const GRAPH_EDGE_MAX_TRIM_RATIO = 0.45;
/** One positioned node pill; x/y are the pill center in graph-local pixels. */
export interface GraphNodePosition extends SwarmGraphNode {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface GraphLayout {
    readonly width: number;
    readonly height: number;
    readonly positions: readonly GraphNodePosition[];
}
/**
 * Normalize a measured container width: finite, floored to an integer (so the
 * canvas never exceeds its measured stage by a fraction of a pixel), and at
 * least 320 px. Invalid/zero measurements fall back to the 368 px default.
 */
export declare function normalizeGraphWidth(width: number): number;
/** Full, unshortened pill width for one name. */
export declare function pillWidth(name: string): number;
/**
 * Pill width for one node. The coordinator is never shortened; every other
 * name is capped at the layout's `maxW`.
 */
export declare function nodePillWidth(node: Pick<SwarmGraphNode, 'name' | 'isCoordinator'>, maxW: number): number;
/** Lay out graph nodes for one measured width. */
export declare function layoutGraphNodes(nodes: readonly SwarmGraphNode[], rawWidth: number): GraphLayout;
/** One endpoint rectangle for edge geometry. */
export interface EdgeEndpoint {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface EdgeGeometry {
    /** SVG path command for the trimmed quadratic curve. */
    readonly d: string;
    readonly startX: number;
    readonly startY: number;
    readonly endX: number;
    readonly endY: number;
    readonly controlX: number;
    readonly controlY: number;
    /** Point at t=0.5 on the curve, used for the edge count label. */
    readonly labelX: number;
    readonly labelY: number;
}
/**
 * Curved arrow geometry from one pill center to another. Both ends are trimmed
 * to the pill border + 4 px (never more than 45% of the center distance), and
 * the curve bows 24 px perpendicular to the straight line. Reciprocal edges
 * therefore bow to opposite sides. Returns null for coincident centers.
 */
export declare function buildEdgeGeometry(from: EdgeEndpoint, to: EdgeEndpoint, bend?: number): EdgeGeometry | null;
/** Stroke width for an edge: 1 + 3 * total / maxWeight, clamped to 1..4 px. */
export declare function edgeStrokeWidth(total: number, maxWeight: number): number;
