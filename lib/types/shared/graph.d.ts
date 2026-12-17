/**
 * Pure mention-graph construction and replay accumulation.
 *
 * Replay correctness is a property of this module: `uptoSeq` only ever reads
 * messages whose `seq <= uptoSeq`, so an edge count at step N never depends on
 * later messages. `@all` contributes a separate broadcast count; edges are added
 * only when `expandAll` is enabled, and direct mentions are never double-counted
 * when a post also targets `@all`.
 */
import type { SwarmGraphMessage, SwarmMember } from './protocol.ts';
/** One node in the graph view. */
export interface SwarmGraphNode {
    readonly id: string;
    readonly name: string;
    readonly role: string;
    readonly status: SwarmMember['status'];
    readonly isCoordinator: boolean;
    /** Participated in (or was targeted by) a message within the replay prefix. */
    readonly active: boolean;
    /** Sender of the current replay message. */
    readonly current: boolean;
}
/** One directed, weighted edge. `direct` and `broadcast` are kept separate. */
export interface SwarmGraphEdge {
    readonly from: string;
    readonly to: string;
    readonly direct: number;
    readonly broadcast: number;
    readonly total: number;
    /** Edge touches the current replay message's sender/targets. */
    readonly current: boolean;
    /** Target is the immediate recipient of the current message (direct or expanded broadcast). */
    readonly currentTarget: boolean;
}
/** Current replay message context. */
export interface SwarmGraphCurrent {
    readonly seq: number;
    readonly from: string;
    readonly targets: string[];
    readonly direct: string[];
    readonly broadcast: boolean;
}
/** Complete graph state for one prefix. */
export interface SwarmGraphState {
    readonly nodes: SwarmGraphNode[];
    readonly edges: SwarmGraphEdge[];
    /** All members who participated up to this prefix (including coordinator). */
    readonly active: ReadonlySet<string>;
    readonly broadcasts: Readonly<Record<string, number>>;
    readonly unaddressed: Readonly<Record<string, number>>;
    readonly current: SwarmGraphCurrent | null;
    readonly uptoSeq: number;
    /** Number of graph-eligible messages (post/result, cheap) in the prefix. */
    readonly messageCount: number;
    readonly maxWeight: number;
    /** True when any node/edge was hidden by the hideInactive option. */
    readonly hiddenInactive: boolean;
}
export interface GraphOptions {
    /** Expand `@all` into broadcast edges. Default false. */
    readonly expandAll?: boolean;
    /** Show only participating nodes (coordinator is always shown). Default false. */
    readonly hideInactive?: boolean;
    /** Prefix boundary; defaults to the highest seq in `messages`. */
    readonly uptoSeq?: number | null;
    /** Whether a current (replay) message should be highlighted. */
    readonly highlightCurrent?: boolean;
}
/** Highest seq among graph-eligible messages. */
export declare function graphHead(messages: readonly SwarmGraphMessage[]): number;
/**
 * Build the graph for the prefix ending at `uptoSeq`.
 *
 * Nodes are all roster members by default; with `hideInactive`, nodes that did
 * not participate up to the prefix are removed (the coordinator always stays).
 * Replay highlights only messages in the prefix, and new messages after the
 * prefix do not affect nodes, counts, or edges.
 */
export declare function buildGraphState(messages: readonly SwarmGraphMessage[], members: readonly SwarmMember[], options?: GraphOptions): SwarmGraphState;
/** Edge key helper for tests and UI state. */
export declare function edgeKey(from: string, to: string): string;
/** Look up one edge in a graph state. */
export declare function findEdge(state: SwarmGraphState, from: string, to: string): SwarmGraphEdge | undefined;
/** Compute the replay step list: every message seq that can be stepped to. */
export declare function replaySeqs(messages: readonly SwarmGraphMessage[]): number[];
