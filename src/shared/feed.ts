/**
 * Message feed grouping and filtering.
 *
 * A group is built over the *raw* message sequence: same sender, adjacent raw
 * messages (`prev.seq + 1 === next.seq`), and at most ten minutes apart. The
 * filter runs while building, so hidden messages break adjacency instead of
 * causing two non-consecutive posts to merge.
 */

import type { SwarmMessage } from './protocol.ts'
import { FEED_GROUP_WINDOW_MS } from './protocol.ts'

/** One rendered sender group. */
export interface SwarmFeedGroup {
  readonly key: string
  readonly agent: string
  readonly firstSeq: number
  readonly lastSeq: number
  readonly firstTime: number
  readonly lastTime: number
  readonly messages: SwarmMessage[]
}

/** Feed entry: a grouped run of posts/results, or a standalone system notice. */
export type SwarmFeedEntry =
  | { readonly type: 'group'; readonly group: SwarmFeedGroup }
  | { readonly type: 'system'; readonly message: SwarmMessage }

/** Filter and grouping options for the Board view. */
export interface FeedOptions {
  /** Channel slug; undefined/empty means every channel. */
  readonly channel?: string
  /** Case-insensitive text search over body, sender, recipients, channel. */
  readonly search?: string
  /** Optional sender filter. */
  readonly agent?: string
}

/** Case-insensitive message search predicate. */
export function matchesSearch(message: SwarmMessage, rawQuery: string): boolean {
  const query = rawQuery.trim().toLocaleLowerCase()
  if (query.length === 0) return true
  const haystack = [
    message.text,
    message.agent,
    message.channel,
    ...message.to,
    message.broadcast ? 'all @all' : '',
  ].join('\n').toLocaleLowerCase()
  return query.split(/\s+/u).every(term => haystack.includes(term))
}

/** Whether one message survives the feed filter. */
export function matchesFeedFilter(message: SwarmMessage, options: FeedOptions): boolean {
  if (options.channel !== undefined && options.channel !== '' && message.channel !== options.channel) return false
  if (options.agent !== undefined && options.agent !== '' && message.agent !== options.agent) return false
  return matchesSearch(message, options.search ?? '')
}

/**
 * Build feed entries, optionally filtering.
 *
 * Filtered-out messages break adjacency. A group never spans a gap or a hidden
 * message, so filtering cannot make originally non-consecutive posts appear
 * merged.
 */
export function buildFeed(messages: readonly SwarmMessage[], options: FeedOptions = {}): SwarmFeedEntry[] {
  const entries: SwarmFeedEntry[] = []
  let current: SwarmFeedGroup | null = null
  let previousRaw: SwarmMessage | null = null
  const close = (): void => {
    if (current !== null) {
      entries.push({ type: 'group', group: current })
      current = null
    }
  }
  for (const message of messages) {
    const visible = matchesFeedFilter(message, options)
    if (!visible) {
      close()
      previousRaw = message
      continue
    }
    if (message.kind === 'system') {
      close()
      entries.push({ type: 'system', message })
      previousRaw = message
      continue
    }
    const adjacent = previousRaw !== null && previousRaw.seq + 1 === message.seq
    const canJoin = current !== null
      && current.agent === message.agent
      && adjacent
      && current.lastSeq + 1 === message.seq
      && message.time - current.lastTime <= FEED_GROUP_WINDOW_MS
      && message.time >= current.lastTime
    if (canJoin && current !== null) {
      const next: SwarmFeedGroup = {
        ...current,
        lastSeq: message.seq,
        lastTime: message.time,
        messages: [...current.messages, message],
      }
      current = next
      // Replace the mutable reference in the last entry. A group is only
      // emitted when it closes, so no entry references the old object yet.
    } else {
      close()
      current = {
        key: `${message.agent}:${message.seq}`,
        agent: message.agent,
        firstSeq: message.seq,
        lastSeq: message.seq,
        firstTime: message.time,
        lastTime: message.time,
        messages: [message],
      }
    }
    previousRaw = message
  }
  close()
  return entries
}

/** Flatten feed entries back into messages in display order. */
export function feedMessages(entries: readonly SwarmFeedEntry[]): SwarmMessage[] {
  const messages: SwarmMessage[] = []
  for (const entry of entries) {
    if (entry.type === 'system') messages.push(entry.message)
    else messages.push(...entry.group.messages)
  }
  return messages
}

/** The unread divider: first visible message with seq greater than the human cursor. */
export function firstUnreadSeq(messages: readonly SwarmMessage[], humanLastReadSeq: number): number | null {
  const found = messages.find(message => message.seq > humanLastReadSeq)
  return found === undefined ? null : found.seq
}
