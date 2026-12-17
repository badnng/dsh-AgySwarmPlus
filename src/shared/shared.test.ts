import { describe, expect, it } from 'vitest'
import type { SwarmGraphMessage, SwarmMember, SwarmMessage } from './protocol.ts'
import { buildPlan, countMembers, isValidWorkerName } from './protocol.ts'
import { parseMentionSpans, resolveRecipients, tokenizeMentions } from './mentions.ts'
import { buildGraphState, findEdge } from './graph.ts'
import { buildFeed, firstUnreadSeq, feedMessages } from './feed.ts'

function member(name: string, extra: Partial<SwarmMember> = {}): SwarmMember {
  return {
    id: name,
    name,
    role: name === 'lead' ? 'coordinator' : 'worker',
    task: '',
    status: name === 'lead' ? 'working' : 'done',
    isCoordinator: name === 'lead',
    createdAt: 1,
    lastActiveAt: 1,
    lastReadSeq: 0,
    unread: 0,
    ...extra,
  }
}

function msg(seq: number, agent: string, to: string[], text: string, broadcast = false, time = 1_000 + seq * 1_000): SwarmMessage {
  return { seq, agent, to, broadcast, channel: 'main', text, time, kind: 'post' }
}

const roster = [member('lead'), member('alpha'), member('beta'), member('gamma')]

describe('mentions', () => {
  it('parses word-start mentions case-insensitively and skips email-like text', () => {
    const spans = parseMentionSpans('@Alpha please check @beta-2. mail a@b.com; @ALL')
    expect(spans.map(span => span.name)).toEqual(['alpha', 'beta-2', 'all'])
    expect(spans.map(span => span.broadcast)).toEqual([false, false, true])
    expect(parseMentionSpans('foo@bar and @').length).toBe(0)
  })

  it('resolves direct targets, broadcast, self and unknown targets without duplicates', () => {
    const resolved = resolveRecipients({
      text: '@beta @beta @all @gamma',
      to: ['alpha', '@Beta', 'ghost'],
      members: roster,
      self: 'alpha',
    })
    expect(resolved).toEqual({ to: ['beta', 'gamma'], broadcast: true, unknown: ['ghost'] })
  })

  it('tokenizes mentions for safe rendering', () => {
    const tokens = tokenizeMentions('hi @alpha and @nobody @all', ['alpha'])
    expect(tokens).toEqual([
      { type: 'text', text: 'hi ' },
      { type: 'mention', text: '@alpha', name: 'alpha', broadcast: false, known: true },
      { type: 'text', text: ' and ' },
      { type: 'mention', text: '@nobody', name: 'nobody', broadcast: false, known: false },
      { type: 'text', text: ' ' },
      { type: 'mention', text: '@all', name: 'all', broadcast: true, known: true },
    ])
  })
})

describe('graph', () => {
  const messages: SwarmGraphMessage[] = [
    msg(1, 'alpha', ['beta'], 'alpha → beta one'),
    msg(2, 'alpha', ['beta'], 'alpha → beta two'),
    msg(3, 'beta', ['alpha'], 'beta → alpha'),
    { ...msg(4, 'alpha', [], '@all status', true), kind: 'post' },
  ]

  it('counts direct and broadcast edges separately when @all is collapsed', () => {
    const state = buildGraphState(messages, roster)
    expect(findEdge(state, 'alpha', 'beta')).toMatchObject({ direct: 2, broadcast: 0, total: 2 })
    expect(findEdge(state, 'beta', 'alpha')).toMatchObject({ direct: 1, broadcast: 0, total: 1 })
    expect(state.broadcasts.alpha).toBe(1)
    expect(state.edges.some(edge => edge.from === 'alpha' && edge.to === 'gamma')).toBe(false)
    expect(state.messageCount).toBe(4)
  })

  it('expands @all into broadcast edges without double-counting direct targets', () => {
    const state = buildGraphState(messages, roster, { expandAll: true })
    // The @all post also reaches beta, so alpha→beta carries both its two
    // direct mentions and one broadcast delivery; no single post is counted twice.
    expect(findEdge(state, 'alpha', 'beta')).toMatchObject({ direct: 2, broadcast: 1, total: 3 })
    expect(findEdge(state, 'alpha', 'lead')).toMatchObject({ direct: 0, broadcast: 1, total: 1 })
    expect(findEdge(state, 'alpha', 'gamma')).toMatchObject({ direct: 0, broadcast: 1, total: 1 })
  })

  it('replays only the prefix ending at uptoSeq', () => {
    const first = buildGraphState(messages, roster, { uptoSeq: 1, highlightCurrent: true })
    expect(findEdge(first, 'alpha', 'beta')).toMatchObject({ direct: 1, total: 1 })
    expect(findEdge(first, 'beta', 'alpha')).toBeUndefined()
    expect(first.current).toMatchObject({ seq: 1, from: 'alpha', targets: ['beta'] })
    const beforeAll = buildGraphState(messages, roster, { uptoSeq: 3 })
    expect(beforeAll.broadcasts.alpha).toBeUndefined()
    expect(findEdge(beforeAll, 'alpha', 'beta')?.direct).toBe(2)
  })

  it('ignores later messages and system notices when replaying', () => {
    const withSystem: SwarmGraphMessage[] = [
      msg(1, 'alpha', ['beta'], 'first'),
      { ...msg(2, 'system', ['lead'], 'notice'), kind: 'system' },
      msg(3, 'beta', ['alpha'], 'later'),
    ]
    const state = buildGraphState(withSystem, roster, { uptoSeq: 2 })
    expect(state.uptoSeq).toBe(2)
    expect(state.messageCount).toBe(1)
    expect(findEdge(state, 'beta', 'alpha')).toBeUndefined()
  })

  it('hides inactive nodes when requested without losing coordinator', () => {
    const state = buildGraphState([msg(1, 'alpha', ['beta'], 'hi')], roster, {
      uptoSeq: 1,
      hideInactive: true,
      highlightCurrent: true,
    })
    expect(state.nodes.map(node => node.name)).toEqual(['lead', 'alpha', 'beta'])
    expect(state.hiddenInactive).toBe(true)
  })
})

describe('feed', () => {
  const base = 10_000_000
  const messages: SwarmMessage[] = [
    msg(1, 'alpha', ['beta'], 'one', false, base),
    msg(2, 'alpha', ['beta'], 'two', false, base + 60_000),
    msg(3, 'alpha', ['beta'], 'three', false, base + 12 * 60_000),
    msg(4, 'beta', ['alpha'], 'four', false, base + 13 * 60_000),
    msg(5, 'beta', ['alpha'], 'five', false, base + 14 * 60_000),
  ]

  it('groups adjacent same-sender messages within ten minutes', () => {
    const feed = buildFeed(messages)
    expect(feed.filter(entry => entry.type === 'group').map(entry => entry.type === 'group' ? entry.group.messages.map(m => m.seq) : [])).toEqual([
      [1, 2],
      [3],
      [4, 5],
    ])
  })

  it('does not merge when a filtered-out message breaks adjacency', () => {
    const withChannel: SwarmMessage[] = [
      { ...messages[0]!, channel: 'main' },
      { ...msg(2, 'alpha', ['beta'], 'hidden', false, base + 60_000), channel: 'other' },
      { ...msg(3, 'alpha', ['beta'], 'after hidden', false, base + 120_000), channel: 'main' },
    ]
    const feed = buildFeed(withChannel, { channel: 'main' })
    const groups = feed.filter(entry => entry.type === 'group')
    expect(groups.map(entry => entry.type === 'group' ? entry.group.messages.map(m => m.seq) : [])).toEqual([[1], [3]])
  })

  it('keeps message order and reports first unread', () => {
    const feed = buildFeed(messages, { search: 'four' })
    expect(feedMessages(feed).map(m => m.seq)).toEqual([4])
    expect(firstUnreadSeq(messages, 2)).toBe(3)
    expect(firstUnreadSeq(messages, 5)).toBeNull()
  })

  it('does not merge across a system notice', () => {
    const withNotice: SwarmMessage[] = [
      messages[0]!,
      { ...msg(2, 'system', ['lead'], 'stopped'), kind: 'system' },
      { ...msg(3, 'alpha', ['beta'], 'after'), kind: 'post' },
    ]
    const feed = buildFeed(withNotice)
    expect(feed.map(entry => entry.type)).toEqual(['group', 'system', 'group'])
  })
})

describe('protocol helpers', () => {
  it('validates worker names and reserves lead', () => {
    expect(isValidWorkerName('reviewer-1')).toBe(true)
    expect(isValidWorkerName('lead')).toBe(false)
    expect(isValidWorkerName('Bad_Name')).toBe(false)
  })

  it('derives a plan with threads and auto-assigns unlisted workers', () => {
    const plan = buildPlan({
      title: 'Fix split panes',
      goal: 'Repair and verify',
      workers: [{ name: 'alpha', task: 'fix' }, { name: 'beta', task: 'verify' }],
      threads: [{ title: 'Repair', tasks: ['alpha'] }],
    })
    expect(plan.threads.map(thread => thread.tasks)).toEqual([['alpha'], ['beta']])
    expect(plan.tasks.beta).toBe('verify')
  })

  it('counts active and terminal workers but not the coordinator', () => {
    const counts = countMembers([
      member('lead', { status: 'working' }),
      member('a', { status: 'working' }),
      member('b', { status: 'waiting' }),
      member('c', { status: 'done' }),
      member('d', { status: 'failed' }),
    ])
    expect(counts).toMatchObject({ workers: 4, working: 1, waiting: 1, done: 1, failed: 1, active: 2 })
  })
})
