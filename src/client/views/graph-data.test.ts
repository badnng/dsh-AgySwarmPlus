import { describe, expect, it } from 'vitest'
import type { SwarmGraphMessage, SwarmGraphResponse, SwarmMessage } from '../../shared/protocol.ts'
import {
  REPLAY_FIRST_DELAY_MS,
  delayForReplayStep,
  mergeGraphWindow,
  resolveGraphScope,
} from './graph-data.ts'

let clock = 0

function message(
  seq: number,
  options: {
    agent?: string
    to?: string[]
    broadcast?: boolean
    kind?: SwarmMessage['kind']
    time?: number
  } = {},
): SwarmMessage {
  clock += 1
  const time = options.time ?? clock * 60_000
  return {
    seq,
    agent: options.agent ?? 'lead',
    to: options.to ?? [],
    broadcast: options.broadcast ?? false,
    channel: 'main',
    text: `message ${seq}`,
    time,
    kind: options.kind ?? 'post',
  }
}

function graphResponse(
  messages: readonly SwarmGraphMessage[],
  options: { toSeq?: number; head?: number; fromSeq?: number; complete?: boolean } = {},
): SwarmGraphResponse {
  const last = messages.length > 0 ? messages[messages.length - 1]!.seq : 0
  return {
    state: 'ready',
    sessionId: 'session-1',
    swarmId: 'swarm-1',
    head: options.head ?? last,
    messages: [...messages],
    complete: options.complete ?? true,
    fromSeq: options.fromSeq ?? (messages.length > 0 ? messages[0]!.seq : 0),
    toSeq: options.toSeq ?? last,
  }
}

function meta(seq: number, kind: SwarmMessage['kind'] = 'post', time = seq * 60_000): SwarmGraphMessage {
  return { seq, agent: 'lead', to: [], broadcast: false, channel: 'main', time, kind }
}

describe('mergeGraphWindow', () => {
  it('uses the loaded window as-is when no full graph is loaded', () => {
    const window = [message(1), message(2, { kind: 'system' }), message(3, { kind: 'result' })]
    const merged = mergeGraphWindow(null, window)
    expect(merged.messages.map(m => m.seq)).toEqual([1, 2, 3])
    expect(merged.graphMessages.map(m => m.seq)).toEqual([1, 3])
    expect(merged.steps).toEqual([1, 3])
    expect(merged.gap).toBe(false)
    expect(merged.firstNewSeq).toBeNull()
    expect(merged.coverageTo).toBe(3)
    expect(merged.lastGraphSeq).toBe(3)
  })

  it('appends live messages newer than a loaded full graph', () => {
    const full = graphResponse([meta(1), meta(2), meta(3), meta(4), meta(5)])
    const window = [message(4), message(5), message(6), message(7, { kind: 'system' })]
    const merged = mergeGraphWindow(full, window)
    expect(merged.messages.map(m => m.seq)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(merged.graphMessages.map(m => m.seq)).toEqual([1, 2, 3, 4, 5, 6])
    expect(merged.steps).toEqual([1, 2, 3, 4, 5, 6])
    expect(merged.baseLastSeq).toBe(5)
    expect(merged.firstNewSeq).toBe(6)
    expect(merged.gap).toBe(false)
    expect(merged.coverageTo).toBe(7)
    expect(merged.lastGraphSeq).toBe(6)
  })

  it('does not use system messages at the boundary as a false gap', () => {
    const full = graphResponse([meta(1), meta(2), meta(3), meta(4), meta(5)])
    const merged = mergeGraphWindow(full, [message(6, { kind: 'system' }), message(7)])
    expect(merged.firstNewSeq).toBe(6)
    expect(merged.gap).toBe(false)
    expect(merged.steps).toEqual([1, 2, 3, 4, 5, 7])
  })

  it('flags a gap when the live window starts more than one past the base', () => {
    const full = graphResponse([meta(1), meta(2), meta(3), meta(4), meta(5)])
    const merged = mergeGraphWindow(full, [message(8), message(9)])
    expect(merged.gap).toBe(true)
    expect(merged.firstNewSeq).toBe(8)
    expect(merged.messages.map(m => m.seq)).toEqual([1, 2, 3, 4, 5, 8, 9])
    expect(merged.steps).toEqual([1, 2, 3, 4, 5, 8, 9])
    expect(merged.coverageTo).toBe(9)
  })

  it('keeps the full graph prefix when the window is a later tail', () => {
    const full = graphResponse([meta(1), meta(2), meta(3), meta(4), meta(5)])
    const merged = mergeGraphWindow(full, [message(3), message(4), message(5)])
    expect(merged.messages.map(m => m.seq)).toEqual([1, 2, 3, 4, 5])
    expect(merged.firstNewSeq).toBeNull()
    expect(merged.gap).toBe(false)
  })
})

describe('resolveGraphScope', () => {
  it('is complete when the loaded window starts at sequence 1', () => {
    const windowMessages = [message(1), message(2)]
    const merged = mergeGraphWindow(null, windowMessages)
    expect(resolveGraphScope({ fullGraph: null, window: merged, windowStart: 1, head: 2 }))
      .toEqual({ complete: true, from: 1, to: 2 })
  })

  it('is partial when only a tail window is loaded', () => {
    const windowMessages = [message(10), message(11)]
    const merged = mergeGraphWindow(null, windowMessages)
    expect(resolveGraphScope({ fullGraph: null, window: merged, windowStart: 10, head: 11 }))
      .toEqual({ complete: false, from: 10, to: 11 })
  })

  it('becomes complete once a complete full graph is loaded', () => {
    const full = graphResponse([meta(1), meta(2), meta(3), meta(4), meta(5)])
    const merged = mergeGraphWindow(full, [message(5)])
    expect(resolveGraphScope({ fullGraph: full, window: merged, windowStart: 5, head: 5 }))
      .toEqual({ complete: true, from: 1, to: 5 })
  })

  it('stays partial when the full graph response is incomplete', () => {
    const full = graphResponse([meta(3), meta(4), meta(5)], { fromSeq: 3, toSeq: 5, head: 9, complete: false })
    const merged = mergeGraphWindow(full, [message(4), message(5)])
    expect(resolveGraphScope({ fullGraph: full, window: merged, windowStart: 4, head: 9 }))
      .toEqual({ complete: false, from: 3, to: 9 })
  })

  it('reports a partial scope when live messages arrive after a gap', () => {
    const full = graphResponse([meta(1), meta(2), meta(3), meta(4), meta(5)])
    const merged = mergeGraphWindow(full, [message(8), message(9)])
    expect(resolveGraphScope({ fullGraph: full, window: merged, windowStart: 8, head: 9 }))
      .toEqual({ complete: false, from: 1, to: 9 })
  })
})

describe('replay pacing', () => {
  it('uses a 300 ms first step after pressing play', () => {
    expect(REPLAY_FIRST_DELAY_MS).toBe(300)
  })

  it('paces evenly at 1400 ms / speed', () => {
    const messages = [meta(1, 'post', 0), meta(2, 'post', 60_000), meta(3, 'post', 120_000)]
    expect(delayForReplayStep(messages, 2, 'even', 1)).toBe(1400)
    expect(delayForReplayStep(messages, 3, 'even', 2)).toBe(700)
    expect(delayForReplayStep(messages, 3, 'even', 8)).toBe(175)
  })

  it('scales real gaps 1 minute = 1 second at 1x', () => {
    const messages = [meta(1, 'post', 0), meta(2, 'post', 60_000), meta(3, 'post', 180_000)]
    expect(delayForReplayStep(messages, 2, 'real', 1)).toBe(1000)
    expect(delayForReplayStep(messages, 3, 'real', 1)).toBe(2000)
    expect(delayForReplayStep(messages, 2, 'real', 2)).toBe(500)
  })

  it('clamps real gaps to 250..4000 ms', () => {
    const messages = [meta(1, 'post', 0), meta(2, 'post', 1000), meta(3, 'post', 2_000_000)]
    expect(delayForReplayStep(messages, 2, 'real', 1)).toBe(250)
    expect(delayForReplayStep(messages, 3, 'real', 1)).toBe(4000)
  })

  it('falls back to 1x for a non-positive speed', () => {
    const messages = [meta(1, 'post', 0), meta(2, 'post', 60_000)]
    expect(delayForReplayStep(messages, 2, 'even', 0)).toBe(1400)
    expect(delayForReplayStep(messages, 2, 'real', -2)).toBe(1000)
  })
})
