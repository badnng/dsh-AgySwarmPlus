/**
 * Pure graph-window and replay-timing helpers for the Graph view.
 *
 * The view can replay either the loaded message window or the complete graph
 * fetched from the Host. This module merges late-arriving snapshot messages
 * onto a loaded full graph, detects sequence gaps that require a refetch, and
 * resolves the replay scope. Replay timing (first step, even pacing, real-time
 * pacing) is also pure and unit-tested.
 */
import { graphHead, replaySeqs } from '../../shared/graph.ts'
import type { SwarmGraphMessage, SwarmGraphResponse, SwarmMessage } from '../../shared/protocol.ts'

export type ReplayPacing = 'even' | 'real'

export const REPLAY_FIRST_DELAY_MS = 300
export const REPLAY_EVEN_DELAY_MS = 1400
export const REPLAY_REAL_DIVISOR = 60
export const REPLAY_MIN_DELAY_MS = 250
export const REPLAY_MAX_DELAY_MS = 4000
export const REPLAY_DEFAULT_SPEED = 1
export const REPLAY_SPEEDS = [0.5, 1, 1.5, 2, 4, 8] as const

/** Messages available for graph construction after merging the live window. */
export interface GraphWindow {
  /** All covered messages (system notices included), ascending by seq. */
  readonly messages: readonly SwarmGraphMessage[]
  /** Graph-eligible messages only (`kind !== 'system'`), ascending by seq. */
  readonly graphMessages: readonly SwarmGraphMessage[]
  /** Replay step list: the seq of every graph-eligible message. */
  readonly steps: readonly number[]
  /** Highest sequence covered contiguously by the base full-graph response. */
  readonly baseLastSeq: number
  /** First live-window sequence newer than the base graph (null when none). */
  readonly firstNewSeq: number | null
  /** True when the live window starts after a gap in the base graph. */
  readonly gap: boolean
  /** Highest graph-eligible seq among the merged messages. */
  readonly lastGraphSeq: number
  /** Highest raw sequence covered by the merged window (base or live). */
  readonly coverageTo: number
}

/** Replay scope resolved from the loaded window and any full-graph response. */
export interface GraphScope {
  /** True when replay covers the complete swarm history. */
  readonly complete: boolean
  /** First sequence covered (for the partial-scope note). */
  readonly from: number
  /** Last sequence covered (for the partial-scope note). */
  readonly to: number
}

function toGraphMessage(message: SwarmMessage | SwarmGraphMessage): SwarmGraphMessage {
  // Spread keeps optional runtime fields (e.g. a Host that includes `text`)
  // available to the caption while still fitting the wire metadata type.
  return { ...message }
}

function bySeq(left: SwarmGraphMessage, right: SwarmGraphMessage): number {
  return left.seq - right.seq
}

/**
 * Merge the current snapshot window onto a loaded full graph.
 *
 * With no full graph, the window is used as-is. With a full graph, messages
 * at or below the base's covered sequence come from the graph response, and
 * newer window messages are appended by seq. A gap is flagged when the first
 * appended sequence is more than one past the base coverage.
 */
export function mergeGraphWindow(
  fullGraph: SwarmGraphResponse | null,
  windowMessages: readonly SwarmMessage[],
): GraphWindow {
  const live = windowMessages.map(toGraphMessage).sort(bySeq)
  const liveLastSeq = live.length > 0 ? live[live.length - 1]!.seq : 0

  if (fullGraph === null) {
    const graphMessages = live.filter(message => message.kind !== 'system')
    return {
      messages: live,
      graphMessages,
      steps: replaySeqs(graphMessages),
      baseLastSeq: 0,
      firstNewSeq: null,
      gap: false,
      lastGraphSeq: graphHead(graphMessages),
      coverageTo: liveLastSeq,
    }
  }

  const base = fullGraph.messages.map(toGraphMessage).sort(bySeq)
  const baseLastSeq = Math.max(
    fullGraph.toSeq > 0 ? fullGraph.toSeq : 0,
    base.length > 0 ? base[base.length - 1]!.seq : 0,
  )

  const merged = new Map<number, SwarmGraphMessage>()
  for (const message of base) merged.set(message.seq, message)

  let firstNewSeq: number | null = null
  let lastNewSeq = 0
  for (const message of live) {
    if (message.seq <= baseLastSeq) continue
    if (firstNewSeq === null) firstNewSeq = message.seq
    if (message.seq > lastNewSeq) lastNewSeq = message.seq
    if (!merged.has(message.seq)) merged.set(message.seq, message)
  }

  const messages = [...merged.values()].sort(bySeq)
  const graphMessages = messages.filter(message => message.kind !== 'system')
  return {
    messages,
    graphMessages,
    steps: replaySeqs(graphMessages),
    baseLastSeq,
    firstNewSeq,
    gap: firstNewSeq !== null && firstNewSeq > baseLastSeq + 1,
    lastGraphSeq: graphHead(graphMessages),
    coverageTo: Math.max(baseLastSeq, lastNewSeq),
  }
}

/**
 * Resolve the replay scope label/boundaries. With a full graph loaded the
 * scope is complete only when the response is marked complete and no live gap
 * was detected; otherwise only the loaded window is covered.
 */
export function resolveGraphScope(input: {
  readonly fullGraph: SwarmGraphResponse | null
  readonly window: GraphWindow
  readonly windowStart: number
  readonly head: number
}): GraphScope {
  const { fullGraph, window: graphWindow, windowStart, head } = input
  const lastLoadedSeq = graphWindow.messages.length > 0
    ? graphWindow.messages[graphWindow.messages.length - 1]!.seq
    : 0
  const coverageTo = Math.max(head, graphWindow.coverageTo, lastLoadedSeq, graphWindow.lastGraphSeq)

  if (fullGraph !== null) {
    const from = fullGraph.fromSeq > 0 ? fullGraph.fromSeq : 1
    const complete = fullGraph.complete !== false && graphWindow.gap === false
    return { complete, from, to: Math.max(from, coverageTo > 0 ? coverageTo : from) }
  }

  const complete = windowStart <= 1
  const from = windowStart > 0 ? windowStart : 1
  return { complete, from, to: Math.max(from, coverageTo > 0 ? coverageTo : from) }
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Delay before entering the 1-based step `nextStepIndex` (>= 2) while playing.
 *
 * Even pacing waits 1400 ms / speed per step. Real pacing uses the gap between
 * the step being entered and the previous message, scaled 1 minute = 1 second
 * at 1x and clamped to 250..4000 ms. The very first step after pressing play
 * uses REPLAY_FIRST_DELAY_MS (300 ms) instead.
 */
export function delayForReplayStep(
  messages: readonly SwarmGraphMessage[],
  nextStepIndex: number,
  pacing: ReplayPacing,
  speed: number,
): number {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1
  if (pacing === 'even') return REPLAY_EVEN_DELAY_MS / safeSpeed
  const next = messages[nextStepIndex - 1]
  const previous = messages[nextStepIndex - 2]
  const gapMs = next !== undefined && previous !== undefined ? Math.max(0, next.time - previous.time) : 0
  return clampNumber(gapMs / REPLAY_REAL_DIVISOR / safeSpeed, REPLAY_MIN_DELAY_MS, REPLAY_MAX_DELAY_MS)
}
