/**
 * Mention and recipient resolution shared by the Host (which stores the
 * structured recipient list) and the Client (which highlights mentions).
 *
 * Matching rules: `@name` / `@all` at a word start, case-insensitive, not
 * followed by more name characters. A name is the full word, so `@ui-2` is one
 * mention rather than `@ui` plus text.
 */

import type { SwarmMember, SwarmMessage } from './protocol.ts'

const MENTION_RE = /(^|[^\p{L}\p{N}_-])@([\p{L}\p{N}_-]+)/gu
const NAME_CHAR_RE = /[\p{L}\p{N}_-]/u

/** A parsed mention token span in source text. */
export interface MentionSpan {
  readonly start: number
  readonly end: number
  /** Lower-cased name after `@`, or `all`. */
  readonly name: string
  readonly broadcast: boolean
}

/** Parse all `@name` / `@all` occurrences with their UTF-16 offsets. */
export function parseMentionSpans(text: string): MentionSpan[] {
  const spans: MentionSpan[] = []
  MENTION_RE.lastIndex = 0
  for (let match = MENTION_RE.exec(text); match !== null; match = MENTION_RE.exec(text)) {
    const prefix = match[1] ?? ''
    const raw = match[2] ?? ''
    if (raw.length === 0) continue
    const start = match.index + prefix.length
    const end = start + 1 + raw.length
    // Guard against a match that runs into a longer name token.
    const next = text[end]
    if (next !== undefined && NAME_CHAR_RE.test(next)) continue
    const name = raw.toLowerCase()
    spans.push({ start, end, name, broadcast: name === 'all' })
  }
  return spans
}

/** Normalize an explicit `to` value (array or single string) into raw targets. */
export function normalizeToInput(to: string | readonly string[] | undefined): string[] {
  if (to === undefined) return []
  const list = typeof to === 'string' ? to.split(/[\s,]+/) : to
  return list.map(value => value.trim().replace(/^@/, '').toLowerCase()).filter(Boolean)
}

/** Result of resolving one post's recipients against the roster. */
export interface ResolvedRecipients {
  /** Direct names, deduplicated and excluding `all` / the sender. */
  readonly to: string[]
  /** Whether `@all` / `all` was targeted. */
  readonly broadcast: boolean
  /** Explicit `to` names that are not on the roster (used to reject a bad tool call). */
  readonly unknown: string[]
}

/** Resolve explicit targets and `@` mentions to structured recipients. */
export function resolveRecipients(input: {
  readonly text: string
  readonly to?: string | readonly string[]
  readonly members: readonly SwarmMember[]
  readonly self: string
}): ResolvedRecipients {
  const names = new Set(input.members.map(member => member.name.toLowerCase()))
  const ordered: string[] = []
  const unknown: string[] = []
  let broadcast = false
  const add = (raw: string): void => {
    const name = raw.toLowerCase()
    if (name === 'all' || name === '*') {
      broadcast = true
      return
    }
    if (!names.has(name)) {
      if (!unknown.includes(name)) unknown.push(name)
      return
    }
    if (name === input.self.toLowerCase()) return
    if (!ordered.includes(name)) ordered.push(name)
  }
  for (const raw of normalizeToInput(input.to)) add(raw)
  for (const span of parseMentionSpans(input.text)) {
    if (span.broadcast) {
      broadcast = true
      continue
    }
    if (names.has(span.name) && span.name !== input.self.toLowerCase() && !ordered.includes(span.name)) {
      ordered.push(span.name)
    }
  }
  return { to: ordered, broadcast, unknown }
}

/** Direct and broadcast targets of a stored message for graph construction. */
export interface MessageTargets {
  readonly direct: string[]
  readonly viaAll: string[]
}

/**
 * Targets for one stored message. `expandAll` adds every other member for
 * `@all`; direct targets are always included. Self and unknown names are ignored.
 */
export function messageTargets(
  message: Pick<SwarmMessage, 'agent' | 'to' | 'broadcast'>,
  members: readonly SwarmMember[],
  expandAll: boolean,
): MessageTargets {
  const roster = new Set(members.map(member => member.name))
  const self = message.agent
  const direct = message.to.filter(name => name !== self && roster.has(name))
  const viaAll: string[] = []
  if (message.broadcast && expandAll) {
    for (const member of members) {
      if (member.name !== self && !direct.includes(member.name)) viaAll.push(member.name)
    }
  }
  return { direct, viaAll }
}

/** Whether a message addresses a member (used by `swarm_read` and unread counts). */
export function addressesMember(
  message: Pick<SwarmMessage, 'agent' | 'to' | 'broadcast' | 'kind'>,
  memberName: string,
): boolean {
  if (message.agent === memberName) return false
  if (message.broadcast) return true
  return message.to.includes(memberName)
}

/** Tokenized text used by the Client to render mentions without HTML injection. */
export type TextToken =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'mention'; readonly text: string; readonly name: string; readonly broadcast: boolean; readonly known: boolean }

/** Split message text into plain and mention tokens for safe React rendering. */
export function tokenizeMentions(text: string, memberNames: readonly string[]): TextToken[] {
  const spans = parseMentionSpans(text)
  if (spans.length === 0) return [{ type: 'text', text }]
  const known = new Set(memberNames.map(name => name.toLowerCase()))
  const tokens: TextToken[] = []
  let cursor = 0
  for (const span of spans) {
    if (span.start > cursor) tokens.push({ type: 'text', text: text.slice(cursor, span.start) })
    tokens.push({
      type: 'mention',
      text: text.slice(span.start, span.end),
      name: span.name,
      broadcast: span.broadcast,
      known: span.broadcast || known.has(span.name),
    })
    cursor = span.end
  }
  if (cursor < text.length) tokens.push({ type: 'text', text: text.slice(cursor) })
  return tokens
}
