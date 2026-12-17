/**
 * Browser fetch helper for the session's durable Swarm mode state.
 *
 * The composer chip polls this read-only endpoint and refreshes immediately
 * after the `/swarm` command runs in this browser. A failed request keeps the
 * last known state and never invents an active mode.
 */

import { SWARM_API_PREFIX, type SwarmModeResponse } from '../shared/protocol.ts'

/** Client-visible Swarm mode flags. */
export interface SwarmModeClientState {
  readonly active: boolean
  readonly entered: boolean
  readonly updatedAt?: number
}

/** Build the same-origin `/mode` route URL for one session. */
export function swarmModeUrl(sessionId: string): string {
  return `${SWARM_API_PREFIX}/mode?${new URLSearchParams({ sessionId }).toString()}`
}

/**
 * Read the current mode flags for one session.
 * @param sessionId - viewed session id.
 * @param signal - optional cancellation for unmount.
 * @returns the flags, or undefined when the host route is unavailable.
 */
export async function fetchSwarmMode(sessionId: string, signal?: AbortSignal): Promise<SwarmModeClientState | undefined> {
  try {
    const response = await fetch(swarmModeUrl(sessionId), {
      method: 'GET',
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      ...(signal === undefined ? {} : { signal }),
    })
    if (!response.ok) return undefined
    const body = await response.json() as Partial<SwarmModeResponse> | null
    if (body === null || typeof body !== 'object' || body.ok !== true) return undefined
    return {
      active: body.active === true, entered: body.entered === true,
      ...(typeof body.updatedAt === 'number' ? { updatedAt: body.updatedAt } : {}),
    }
  } catch {
    return undefined
  }
}
