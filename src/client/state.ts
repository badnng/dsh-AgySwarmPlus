/** Client wiring helpers: shared session store hooks, opener helpers, and storage keys. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SwarmCore, SwarmMember, SwarmOpenParams } from '../shared/protocol.ts'
import { swarmData, type SwarmClientState, type SwarmSessionStore } from './data-source.ts'

/** Hold one session's shared store while a surface is active. */
export function useSwarmSession(sessionId: string, active = true): {
  state: SwarmClientState
  store: SwarmSessionStore
} {
  const [store, setStore] = useState<SwarmSessionStore>(() => swarmData.store(sessionId))
  useEffect(() => {
    const next = swarmData.store(sessionId)
    setStore(next)
    if (!active) return undefined
    return next.acquire()
  }, [sessionId, active])
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return { state, store }
}

/** Structural face of the right Sidebar controller used by the opener helper. */
interface SidebarControllerLike {
  openTab(kind: string, options?: { params?: unknown; preferNewPane?: boolean }): void
  openTabIn?(sessionId: string, kind: string, options?: { params?: unknown; preferNewPane?: boolean }): void
  mounted?: { getSnapshot(): string | undefined }
}

/** Open (or reveal) the Swarm tab for a session. Returns false when the Sidebar is unavailable. */
export function openSwarmTab(ctx: ClientContext, sessionId: string, params: SwarmOpenParams = {}): boolean {
  const right = ctx.get('sidebarRight') as SidebarControllerLike | undefined
  if (right === undefined) return false
  const options = { params: { ...params, sessionId } }
  try {
    const mounted = right.mounted?.getSnapshot()
    if (mounted === sessionId || typeof right.openTabIn !== 'function') right.openTab('swarm', options)
    else right.openTabIn(sessionId, 'swarm', options)
    return true
  } catch {
    try {
      right.openTab('swarm', options)
      return true
    } catch {
      return false
    }
  }
}

/** DSH checks the immediate parent. Older teams launched workers directly from the root. */
export function memberParentSessionId(
  core: Pick<SwarmCore, 'members' | 'rootSessionId'>,
  member: SwarmMember,
): string | undefined {
  if (member.isCoordinator || member.sessionId === core.rootSessionId) return undefined
  const leader = core.members.find(m => m.name === 'swarm-leader' && m.role === 'swarm-leader')
  return !leader || leader.id === member.id ? core.rootSessionId : leader.sessionId
}

/** Open a member's child conversation in the main view when uiWorkspace is available. */
export function openMemberConversation(
  ctx: ClientContext,
  parentSessionId: string,
  childSessionId: string,
): boolean {
  const workspace = ctx.get('uiWorkspace') as {
    openSession?: (address: { parentSessionId: string; childSessionId: string; mode: 'continuable' }) => void
  } | undefined
  if (workspace?.openSession === undefined) return false
  try {
    workspace.openSession({
      parentSessionId,
      childSessionId,
      mode: 'continuable',
    })
    return true
  } catch {
    return false
  }
}

/** Canonical resource address for opening a child conversation in the right Sidebar. */
export function subagentChatAddress(parentSessionId: string, childSessionId: string): string {
  const query = new URLSearchParams({ parent: parentSessionId, mode: 'continuable' })
  return `dsh-resource://subagentchat/session/${encodeURIComponent(childSessionId)}?${query}`
}

/** Session-scoped storage keys. */
export function humanCursorKey(swarmId: string, sessionId: string): string {
  return `dsh-swarm.human.${swarmId}.${sessionId}`
}

export const DEBUG_STORAGE_KEY = 'dsh-swarm.debug'

/** Read a non-negative integer from localStorage safely. */
export function readStoredSeq(key: string): number | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined
    const raw = localStorage.getItem(key)
    if (raw === null) return undefined
    const value = Number(raw)
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined
  } catch {
    return undefined
  }
}

/** Write a non-negative integer to localStorage safely. */
export function writeStoredSeq(key: string, value: number): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(key, String(Math.max(0, Math.floor(value))))
  } catch {
    // Storage can be unavailable in private/embedded contexts; unread state is best-effort.
  }
}

/** Whether the local debug affordance (Raw tab) is on. */
export function debugFlagEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    return localStorage.getItem(DEBUG_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export type { SessionId }
