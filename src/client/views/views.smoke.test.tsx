/**
 * Server-render smoke tests for the three views. They do not exercise DOM
 * effects, but they catch render-time crashes across key data shapes and pin
 * the data attributes and accessible labels the pane/tests rely on.
 */
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SwarmCore, SwarmMember, SwarmMessage, SwarmViewer } from '../../shared/protocol.ts'
import { SwarmSessionStore } from '../data-source.ts'
import { en, type SwarmKey, type SwarmT } from '../locales.ts'
import { SettingsView } from '../SettingsView.tsx'
import { GraphView } from './GraphView.tsx'
import { MembersView } from './MembersView.tsx'
import { RawView } from './RawView.tsx'

function translate(key: SwarmKey, vars: Record<string, string | number> = {}): string {
  let text: string = en[key]
  for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value))
  return text
}
const t: SwarmT = translate
const now = 1_000_000
const locale = 'en'

function member(name: string, status: SwarmMember['status'], extra: Partial<SwarmMember> = {}): SwarmMember {
  const isCoordinator = name === 'lead'
  return {
    id: name,
    name,
    role: isCoordinator ? 'coordinator' : 'worker',
    task: `task for ${name}`,
    status,
    isCoordinator,
    model: 'provider/model-long-name',
    createdAt: 1_000,
    lastActiveAt: now - 30_000,
    lastReadSeq: 0,
    unread: 0,
    ...extra,
  }
}

function roster(): SwarmMember[] {
  return [
    member('lead', 'working', { task: 'coordinate the swarm' }),
    member('worker-a', 'working', { sessionId: 'child-a', unread: 2, task: 'build the panel' }),
    member('worker-b', 'waiting', { task: 'review the layout' }),
    member('worker-c', 'done', { sessionId: 'child-c', task: 'write tests' }),
    member('worker-d', 'failed', { sessionId: 'child-d', task: 'old attempt', error: 'child exited early' }),
    member('worker-e', 'stopped', { task: 'stopped task' }),
  ]
}

const rootViewer: SwarmViewer = {
  kind: 'root',
  name: 'lead',
  memberId: 'lead',
  sessionId: 'root-session',
  isCoordinator: true,
}

const lead = member('lead', 'working')
const workerA = member('worker-a', 'working', { sessionId: 'child-a' })
const workerB = member('worker-b', 'waiting')
const smallRoster = [lead, workerA, workerB]

function message(
  seq: number,
  agent: string,
  to: string[],
  broadcast: boolean,
  text = `message ${seq}`,
  kind: SwarmMessage['kind'] = 'post',
): SwarmMessage {
  return {
    seq,
    agent,
    to,
    broadcast,
    channel: 'main',
    text,
    time: seq * 60_000,
    kind,
  }
}

const graphMessages = [
  message(1, 'lead', ['worker-a'], false, 'please build the panel'),
  message(2, 'worker-a', ['lead'], false, 'on it'),
  message(3, 'worker-a', [], true, '@all progress update'),
  message(4, 'worker-b', [], false, 'no one to tell'),
  message(5, 'lead', ['worker-b'], false, 'review this'),
]

function core(extra: Partial<SwarmCore> = {}): SwarmCore {
  return {
    sessionId: 'session-1',
    swarmId: 'swarm-1',
    rootSessionId: 'root-session',
    title: 'Swarm demo',
    status: 'active',
    createdAt: 1_000,
    updatedAt: now,
    revision: 7,
    etag: 's1-1-7-5',
    head: 5,
    members: smallRoster,
    plan: { goal: { title: 'Demo', line: 'Demo line' }, threads: [], tasks: {} },
    channels: ['main'],
    screenshots: [],
    summary: { head: 5, counts: { workers: 2, working: 1, waiting: 1, starting: 0, done: 0, failed: 0, stopped: 0, removed: 0, active: 2 }, latestAt: now, latestMessageAt: now },
    viewer: rootViewer,
    ...extra,
  }
}

function membersView(extra: { members?: readonly SwarmMember[]; viewer?: SwarmViewer; focusMember?: string } = {}): string {
  return renderToStaticMarkup(
    <MembersView
      members={extra.members ?? roster()}
      viewer={extra.viewer ?? rootViewer}
      rootSessionId="root-session"
      t={t}
      locale={locale}
      now={now}
      focusMember={extra.focusMember}
      onSelectMember={() => {}}
      onOpenMember={() => {}}
      onOpenMemberAside={() => {}}
    />,
  )
}

function graphView(extra: {
  members?: readonly SwarmMember[]
  messages?: readonly SwarmMessage[]
  head?: number
  windowStart?: number
  focusMember?: string
} = {}): string {
  return renderToStaticMarkup(
    <GraphView
      members={extra.members ?? smallRoster}
      messages={extra.messages ?? graphMessages}
      head={extra.head ?? 5}
      windowStart={extra.windowStart ?? 1}
      sessionId="session-1"
      t={t}
      locale={locale}
      now={now}
      focusMember={extra.focusMember}
      onSelectMember={() => {}}
      onJumpSeq={() => {}}
      fetchGraph={async () => undefined}
    />,
  )
}

function rawView(extra: {
  snapshot?: SwarmCore
  messages?: readonly SwarmMessage[]
  hostDevMode?: boolean
} = {}): string {
  return renderToStaticMarkup(
    <RawView
      t={t}
      locale={locale}
      snapshot={extra.snapshot ?? core()}
      messages={extra.messages ?? graphMessages}
      hostDevMode={extra.hostDevMode ?? false}
    />,
  )
}

describe('MembersView smoke', () => {
  it('offers review rework on the supervisor alone after initial review', () => {
    const members = [lead, member('swarm-leader', 'done', { role: 'swarm-leader', sessionId: 'boss' }),
      member('worker-a', 'done', { sessionId: 'child' })]
    const html = renderToStaticMarkup(<MembersView members={members} viewer={rootViewer} rootSessionId="root-session"
      t={t} locale={locale} now={now} control={async () => {}} />)
    expect(html).toContain('Reopen review')
    expect(html).not.toContain('>Continue<')
    expect(membersView({ members })).not.toContain('Reopen review')
  })

  it('renders coordinator first, lifecycle groups, actions, and badges', () => {
    const html = membersView()
    expect(html).toContain('data-members-view')
    // Coordinator pinned before any worker row.
    const coordinatorIndex = html.indexOf('data-member-row="lead"')
    const firstWorkerIndex = html.indexOf('data-member-row="worker-a"')
    expect(coordinatorIndex).toBeGreaterThan(-1)
    expect(firstWorkerIndex).toBeGreaterThan(coordinatorIndex)
    // Groups appear in the required order.
    const working = html.indexOf('data-member-group="working"')
    const waiting = html.indexOf('data-member-group="waiting"')
    const done = html.indexOf('data-member-group="done"')
    const other = html.indexOf('data-member-group="other"')
    expect(working).toBeGreaterThan(-1)
    expect(waiting).toBeGreaterThan(working)
    expect(done).toBeGreaterThan(waiting)
    expect(other).toBeGreaterThan(done)
    // Stopped/failed is collapsed by default with count + aria-expanded.
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Stopped / failed (2)')
    expect(html).not.toContain('data-member-row="worker-d"')
    // Row details.
    expect(html).toContain('worker-a')
    expect(html).toContain('build the panel')
    expect(html).toContain('2 unread')
    expect(html).toContain('Last active </span>30s') // formatRelative: 30s at 1x
    expect(html).toContain('You are viewing this session') // coordinator is the current root session
    expect(html).toContain('Open child session')
    expect(html).toContain('Open in sidebar')
    expect(html).toContain('aria-label="Open worker-a in the main conversation"')
    expect(html).toContain('No child session recorded yet') // worker-b
    // Search field present because workers exist.
    expect(html).toContain('data-members-search')
    expect(html).toContain('Search swarm members')
  })

  it('shows the roster-empty state when there are no workers', () => {
    const html = membersView({ members: [lead] })
    expect(html).toContain('data-members-empty="roster"')
    expect(html).toContain('No workers have joined yet')
    expect(html).not.toContain('data-members-search')
    // Coordinator card is still shown.
    expect(html).toContain('data-member-row="lead"')
  })

  it('shows a fully empty roster without crashing', () => {
    const html = membersView({ members: [] })
    expect(html).toContain('data-members-empty="roster"')
    expect(html).not.toContain('data-member-row')
  })

  it('marks and highlights a focused member', () => {
    const html = membersView({ focusMember: 'worker-a' })
    expect(html).toContain('data-focus="true"')
    expect(html).toContain('data-member-row="worker-a"')
    // A focused worker is not the viewer's session.
    expect(html).toContain('You are viewing this session')
  })

  it('marks the viewer child session with the "you" chip', () => {
    const viewer: SwarmViewer = {
      kind: 'member',
      name: 'worker-c',
      memberId: 'worker-c',
      sessionId: 'child-c',
      isCoordinator: false,
    }
    const html = membersView({ viewer, focusMember: 'worker-c' })
    // worker-c lives in the Done group and is the row marked as the viewer.
    expect(html).toContain('data-member-row="worker-c"')
    expect(html).toContain('You are viewing this session')
    expect(html).toContain('data-member-group="done"')
  })

  it('disables actions when callbacks are absent', () => {
    const html = renderToStaticMarkup(
      <MembersView
        members={[lead, workerA]}
        viewer={rootViewer}
        rootSessionId="root-session"
        t={t}
        locale={locale}
        now={now}
      />,
    )
    expect(html).toContain('data-action="open-member"')
    expect(html).toContain('disabled=""')
  })
})

describe('GraphView smoke', () => {
  it('renders nodes, edges, legend, replay controls and live state for a full window', () => {
    const html = graphView()
    expect(html).toContain('data-swarm-graph')
    expect(html).toContain('data-graph-full="true"')
    expect(html).not.toContain('data-graph-partial')
    // Nodes: coordinator + two workers.
    expect((html.match(/data-graph-node="/g) ?? []).length).toBe(3)
    expect(html).toContain('data-graph-node="lead"')
    expect(html).toContain('data-graph-node="worker-a"')
    expect(html).toContain('data-graph-node="worker-b"')
    // Edges come from buildGraphState: lead→a, a→lead, lead→b (the @all post
    // is not expanded by default).
    expect(html).toContain('data-edge-from="lead" data-edge-to="worker-a"')
    expect(html).toContain('data-edge-from="worker-a" data-edge-to="lead"')
    expect(html).toContain('data-edge-from="lead" data-edge-to="worker-b"')
    expect((html.match(/data-edge-from=/g) ?? []).length).toBe(3)
    // Edge title carries both counts separately.
    expect(html).toContain('lead → worker-a: 1 direct, 0 via @all')
    // @all badge on worker-a (one @all post), unaddressed in worker-b tooltip.
    expect(html).toContain('@all 1')
    expect(html).toContain('1 unaddressed')
    // Node aria-label includes direct/broadcast/unaddressed counts.
    expect(html).toContain('worker-a, Working, 1 direct mentions, 1 broadcasts, 0 unaddressed')
    expect(html).toContain('worker-b, Waiting, 0 direct mentions, 0 broadcasts, 1 unaddressed')
    // Legend entries.
    expect(html).toContain('direct mention')
    expect(html).toContain('via @all')
    expect(html).toContain('posted with no mention')
    expect(html).toContain('@all post count')
    // Replay controls, live default, scope.
    expect(html).toContain('data-replay-bar')
    expect(html).toContain('aria-label="Play replay"')
    expect(html).toContain('aria-label="Replay position"')
  })

  it('starts live at the end of the slider with all messages covered', () => {
    const html = graphView()
    expect(html).toContain('data-replay-state="live"')
    expect(html).toContain('5 messages over 4m')
    expect(html).toContain('min="0" max="5"')
    expect(html).toContain('aria-pressed="true"') // Live button active
    expect(html).toContain('aria-pressed="false"') // toggles off by default
    expect(html).toContain('Replay covers all 5 messages in this swarm.')
    expect(html).not.toContain('data-graph-current')
  })

  it('renders a partial scope with load button for a tail window', () => {
    const html = graphView({ messages: graphMessages.slice(2), windowStart: 3, head: 5 })
    expect(html).toContain('data-graph-partial="true"')
    expect(html).not.toContain('data-graph-full')
    expect(html).toContain('Replay covers loaded messages #3–#5; earlier messages are not counted.')
    expect(html).toContain('Load full replay data')
    expect(html).toContain('min="0" max="3"')
    // seq 1/2 edges are outside the window; only lead→worker-b remains.
    expect(html).toContain('data-edge-from="lead" data-edge-to="worker-b"')
    expect(html).not.toContain('data-edge-from="worker-a" data-edge-to="lead"')
  })

  it('renders the empty card without replay controls when there are no graph messages', () => {
    const html = graphView({ messages: [], windowStart: 0, head: 0 })
    expect(html).toContain('data-graph-empty')
    expect(html).toContain('No mention data yet')
    expect(html).not.toContain('data-replay-bar')
    expect(html).not.toContain('data-graph-node')
    // Toggles and legend remain available.
    expect(html).toContain('data-graph-toggle="hideInactive"')
    expect(html).toContain('data-graph-toggle="expandAll"')
    expect(html).toContain('direct mention')
  })

  it('uses the wrapped-row layout for more than 16 nodes', () => {
    const many = [member('lead', 'working'), ...Array.from({ length: 17 }, (_, i) => member(`worker-${String(i + 1).padStart(2, '0')}`, 'working'))]
    const first = message(1, 'lead', ['worker-01'], false, 'hello')
    const html = graphView({ members: many, messages: [first], head: 1, windowStart: 1 })
    expect((html.match(/data-graph-node="/g) ?? []).length).toBe(18)
    // 18 nodes => rows: 2 per line at 368 px; height = 942.
    expect(html).toContain('viewBox="0 0 368 942"')
    expect(html).toContain('height="942"')
  })

  it('highlights the focused member node', () => {
    const html = graphView({ focusMember: 'worker-a' })
    expect(html).toContain('data-graph-focus="true"')
  })
})

describe('RawView smoke', () => {
  it('shows the dev-disabled state when the Host did not enable dev mode', () => {
    const html = rawView({ hostDevMode: false })
    expect(html).toContain('data-raw-view')
    expect(html).toContain('data-raw-disabled="true"')
    expect(html).toContain('Raw diagnostics are disabled')
    expect(html).not.toContain('data-raw-events')
    expect(html).not.toContain('data-raw-snapshot')
  })

  it('renders events, meta, and a sanitized JSON snapshot in dev mode', () => {
    const dev = {
      protocol: 1,
      dataRoot: '~/.dsh/swarm-data',
      messageCount: 25,
      events: [
        { time: 1_500_000, kind: 'post', text: 'worker-a posted' },
        { time: 2_000_000, kind: 'status', text: 'worker-b moved to waiting' },
      ],
    }
    const messages = Array.from({ length: 25 }, (_, index) => message(index + 1, 'lead', [], false, `snapshot text ${index + 1}`))
    const html = rawView({ snapshot: core({ dev, head: 25 }), messages, hostDevMode: true })
    expect(html).toContain('data-raw-view')
    expect(html).not.toContain('data-raw-disabled')
    expect(html).toContain('data-raw-events')
    expect(html).toContain('data-raw-snapshot')
    expect(html).toContain('data-raw-json')
    expect(html).toContain('data-order="newest-first"')
    // Newest event first, both listed.
    expect(html.indexOf('worker-b moved to waiting')).toBeLessThan(html.indexOf('worker-a posted'))
    // Meta grid.
    expect(html).toContain('~/.dsh/swarm-data')
    expect(html).toContain('v1')
    expect(html).toContain('#25 · rev 7')
    // Last-20 note and windowed messages inside the JSON.
    expect(html).toContain('(last 20)')
    const jsonStart = html.indexOf('data-raw-json')
    const jsonOpen = html.indexOf('>', jsonStart)
    const jsonClose = html.indexOf('</pre>', jsonOpen)
    const rawJson = html.slice(jsonOpen + 1, jsonClose)
      .replaceAll('&quot;', '"')
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
    const parsed = JSON.parse(rawJson) as Record<string, unknown>
    expect(parsed.swarmId).toBe('swarm-1')
    expect(Array.isArray(parsed.messages)).toBe(true)
    expect((parsed.messages as SwarmMessage[]).length).toBe(20)
    expect((parsed.messages as SwarmMessage[])[0]!.seq).toBe(6)
    // dev is included without duplicating the event stream.
    const devOut = parsed.dev as Record<string, unknown>
    expect(devOut).toEqual({ protocol: 1, dataRoot: '~/.dsh/swarm-data', messageCount: 25 })
    expect(rawJson).not.toContain('"events"')
  })

  it('stays usable when host dev mode is on but no dev payload arrived', () => {
    const html = rawView({ hostDevMode: true })
    expect(html).not.toContain('data-raw-disabled')
    expect(html).toContain('data-raw-events')
    expect(html).toContain('(empty)')
    expect(html).toContain('Unknown')
    expect(html).toContain('v1')
  })
})

describe('SettingsView smoke', () => {
  it('renders the loading state and the settings hooks before data arrives', () => {
    const store = new SwarmSessionStore('session-1')
    const html = renderToStaticMarkup(
      <SettingsView sessionId="session-1" store={store} t={t} locale={locale} />,
    )
    expect(html).toContain('data-settings-view')
    expect(html).toContain('data-settings-status="loading"')
    expect(html).toContain('data-settings-loading')
    expect(html).toContain('Per-role models')
    expect(html).toContain('Loading model settings')
    expect(html).not.toContain('data-save-settings')
    expect(html).not.toContain('data-role-row')
  })
})
