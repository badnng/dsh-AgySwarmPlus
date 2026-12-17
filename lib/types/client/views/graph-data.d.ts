import type { SwarmGraphMessage, SwarmGraphResponse, SwarmMessage } from '../../shared/protocol.ts';
export type ReplayPacing = 'even' | 'real';
export declare const REPLAY_FIRST_DELAY_MS = 300;
export declare const REPLAY_EVEN_DELAY_MS = 1400;
export declare const REPLAY_REAL_DIVISOR = 60;
export declare const REPLAY_MIN_DELAY_MS = 250;
export declare const REPLAY_MAX_DELAY_MS = 4000;
export declare const REPLAY_DEFAULT_SPEED = 1;
export declare const REPLAY_SPEEDS: readonly [0.5, 1, 1.5, 2, 4, 8];
/** Messages available for graph construction after merging the live window. */
export interface GraphWindow {
    /** All covered messages (system notices included), ascending by seq. */
    readonly messages: readonly SwarmGraphMessage[];
    /** Graph-eligible messages only (`kind !== 'system'`), ascending by seq. */
    readonly graphMessages: readonly SwarmGraphMessage[];
    /** Replay step list: the seq of every graph-eligible message. */
    readonly steps: readonly number[];
    /** Highest sequence covered contiguously by the base full-graph response. */
    readonly baseLastSeq: number;
    /** First live-window sequence newer than the base graph (null when none). */
    readonly firstNewSeq: number | null;
    /** True when the live window starts after a gap in the base graph. */
    readonly gap: boolean;
    /** Highest graph-eligible seq among the merged messages. */
    readonly lastGraphSeq: number;
    /** Highest raw sequence covered by the merged window (base or live). */
    readonly coverageTo: number;
}
/** Replay scope resolved from the loaded window and any full-graph response. */
export interface GraphScope {
    /** True when replay covers the complete swarm history. */
    readonly complete: boolean;
    /** First sequence covered (for the partial-scope note). */
    readonly from: number;
    /** Last sequence covered (for the partial-scope note). */
    readonly to: number;
}
/**
 * Merge the current snapshot window onto a loaded full graph.
 *
 * With no full graph, the window is used as-is. With a full graph, messages
 * at or below the base's covered sequence come from the graph response, and
 * newer window messages are appended by seq. A gap is flagged when the first
 * appended sequence is more than one past the base coverage.
 */
export declare function mergeGraphWindow(fullGraph: SwarmGraphResponse | null, windowMessages: readonly SwarmMessage[]): GraphWindow;
/**
 * Resolve the replay scope label/boundaries. With a full graph loaded the
 * scope is complete only when the response is marked complete and no live gap
 * was detected; otherwise only the loaded window is covered.
 */
export declare function resolveGraphScope(input: {
    readonly fullGraph: SwarmGraphResponse | null;
    readonly window: GraphWindow;
    readonly windowStart: number;
    readonly head: number;
}): GraphScope;
export declare function clampNumber(value: number, min: number, max: number): number;
/**
 * Delay before entering the 1-based step `nextStepIndex` (>= 2) while playing.
 *
 * Even pacing waits 1400 ms / speed per step. Real pacing uses the gap between
 * the step being entered and the previous message, scaled 1 minute = 1 second
 * at 1x and clamped to 250..4000 ms. The very first step after pressing play
 * uses REPLAY_FIRST_DELAY_MS (300 ms) instead.
 */
export declare function delayForReplayStep(messages: readonly SwarmGraphMessage[], nextStepIndex: number, pacing: ReplayPacing, speed: number): number;
