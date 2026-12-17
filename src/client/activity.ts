/**
 * Session panel activity adapter: exposes Swarm workers as rows like native
 * subagents and feeds the header island count. Polling starts only when the
 * panel holds the observation and shares the same store as the Hive tab.
 */
import type { SessionPanelActivityItem } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { SwarmMember } from '../shared/protocol.ts'
import { shortModel } from './format.ts'
import type { SwarmT } from './locales.ts'
import { swarmData, type SwarmClientState, type SwarmSessionStore } from './data-source.ts'

/** The hub's structural ObservableSnapshot shape. */
export interface SwarmActivityObservation {
  getSnapshot(): readonly SessionPanelActivityItem[]
  subscribe(listener: () => void): () => void
}

const EMPTY: readonly SessionPanelActivityItem[] = []

function activityStatus(status: SwarmMember['status']): SessionPanelActivityItem['status'] {
  switch (status) {
    case 'working':
    case 'starting': return 'running'
    case 'waiting': return 'waiting'
    case 'done': return 'done'
    case 'failed': return 'failed'
    case 'stopped':
    case 'removed': return 'canceled'
    default: return 'inactive'
  }
}

function statusText(status: SwarmMember['status'], t: SwarmT): string {
  switch (status) {
    case 'working': return t('status.working')
    case 'starting': return t('status.starting')
    case 'waiting': return t('status.waiting')
    case 'done': return t('status.done')
    case 'failed': return t('status.failed')
    case 'stopped': return t('status.stopped')
    case 'removed': return t('status.removed')
  }
}

function weightOf(status: SessionPanelActivityItem['status']): number {
  switch (status) {
    case 'running':
    case 'attention': return 3
    case 'waiting': return 1.5
    case 'failed': return 1
    case 'done':
    case 'canceled': return 0.5
    default: return 1
  }
}

/** Build activity rows from one client state. Workers only; the coordinator is the current agent. */
export function swarmActivityItems(
  state: SwarmClientState,
  t: SwarmT,
  openMember: (memberName: string) => void,
): readonly SessionPanelActivityItem[] {
  if (state.phase !== 'ready' || state.core === undefined) return EMPTY
  const items: SessionPanelActivityItem[] = []
  for (const member of state.core.members) {
    if (member.isCoordinator === true) continue
    const status = activityStatus(member.status)
    const detailLines: string[] = []
    if (member.task.trim() !== '') detailLines.push(member.task)
    if (member.model !== undefined && member.model !== '') {
      detailLines.push(`${t('common.model')}: ${shortModel(member.model) ?? member.model}`)
    }
    if (member.unread > 0) detailLines.push(t('members.unread', { n: member.unread }))
    items.push({
      id: member.name,
      status,
      text: member.name,
      ...(status === 'running' || member.lastActiveAt <= 0 ? {} : { time: member.lastActiveAt }),
      action: {
        kind: 'goto',
        onClick: () => { openMember(member.name) },
      },
      details: {
        title: `${member.name} · ${member.role}`,
        statusText: statusText(member.status, t),
        description: detailLines,
      },
      weight: weightOf(status),
    })
  }
  return items
}

/** Build the observe() object for one session. */
export function createSwarmObservation(options: {
  readonly sessionId: string
  readonly t: () => SwarmT
  readonly localeRevision: () => number
  readonly subscribeLocale: (listener: () => void) => () => void
  readonly openMember: (memberName: string) => void
}): SwarmActivityObservation {
  let cachedState: SwarmClientState | undefined
  let cachedLocale = -1
  let cachedItems: readonly SessionPanelActivityItem[] = EMPTY
  return {
    getSnapshot: () => {
      const store = swarmData.peek(options.sessionId)
      if (store === undefined) return EMPTY
      const state = store.getSnapshot()
      const locale = options.localeRevision()
      if (state !== cachedState || locale !== cachedLocale) {
        cachedState = state
        cachedLocale = locale
        cachedItems = swarmActivityItems(state, options.t(), options.openMember)
      }
      return cachedItems
    },
    subscribe: (listener) => {
      const store: SwarmSessionStore = swarmData.store(options.sessionId)
      const release = store.acquire()
      const offState = store.subscribe(listener)
      const offLocale = options.subscribeLocale(listener)
      return () => {
        offState()
        offLocale()
        release()
      }
    },
  }
}
