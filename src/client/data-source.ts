/**
 * Client-side Swarm data source.
 *
 * One store per (session) owns the polling loop, the merged message window,
 * history/search paging, and offline behavior. The Session panel activity,
 * launcher section, and right-Sidebar tab all share the same store, so they
 * stay consistent and don't multiply requests. Polling only runs while at
 * least one surface holds the store, drops to 60 s while the page is hidden,
 * and stops when the panel/tab unmounts.
 */

import type {
  SwarmCore,
  SwarmHistoryResponse,
  SwarmMessage,
  SwarmRoleRoutes,
  SwarmSearchResponse,
  SwarmSettingsResponse,
  SwarmSnapshotReady,
  SwarmSnapshotResponse,
} from '../shared/protocol.ts'
import { SWARM_API_PREFIX, SNAPSHOT_TAIL } from '../shared/protocol.ts'

/** Client-visible phase; `ready` may still be `offline` with the last snapshot retained. */
export type SwarmClientPhase = 'loading' | 'ready' | 'no-swarm' | 'forbidden' | 'offline'

/** Immutable state published to subscribers. */
export interface SwarmClientState {
  readonly phase: SwarmClientPhase
  /** Latest swarm core (members, plan, summary, viewer, ...) without the message array. */
  readonly core?: SwarmCore
  /** Merged message window, sorted ascending by seq. */
  readonly messages: SwarmMessage[]
  /** First sequence currently represented in `messages` (0 when empty). */
  readonly windowStart: number
  /** Last sequence currently represented in `messages` (0 when empty). */
  readonly windowEnd: number
  readonly head: number
  readonly revision: number
  readonly etag: string
  readonly offline: boolean
  readonly error?: string
  readonly hasEarlier: boolean
  readonly loadingEarlier: boolean
  readonly lastUpdatedAt?: number
}

const EMPTY_STATE: SwarmClientState = {
  phase: 'loading',
  messages: [],
  windowStart: 0,
  windowEnd: 0,
  head: 0,
  revision: 0,
  etag: '',
  offline: false,
  hasEarlier: false,
  loadingEarlier: false,
}

/** Merge message arrays by seq, incoming entries winning, ascending order. */
export function mergeMessages(existing: readonly SwarmMessage[], incoming: readonly SwarmMessage[]): SwarmMessage[] {
  if (incoming.length === 0) return existing.slice()
  const bySeq = new Map<number, SwarmMessage>()
  for (const message of existing) bySeq.set(message.seq, message)
  for (const message of incoming) bySeq.set(message.seq, message)
  return [...bySeq.values()].sort((left, right) => left.seq - right.seq)
}

/** Fetch helper with a friendly error message and cancellation pass-through. */
async function getJson<T>(url: string, signal?: AbortSignal): Promise<{ status: number; body: T }> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  })
  let body: unknown
  try {
    body = await response.json()
  } catch {
    body = undefined
  }
  return { status: response.status, body: body as T }
}

function apiUrl(path: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return `${SWARM_API_PREFIX}/${path}?${query.toString()}`
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
    || (typeof error === 'object' && error !== null && 'name' in error && (error as { name?: unknown }).name === 'AbortError')
}

/** Extract `error.message` from an API error body, if present. */
function settingsErrorMessage(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const record = body as { ok?: unknown; error?: unknown }
  if (record.ok === true) return undefined
  const error = record.error
  if (typeof error !== 'object' || error === null) return undefined
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' && message.trim() !== '' ? message : undefined
}

function friendlyHttpStatus(response: Response): string {
  const status = `HTTP ${response.status}`
  return response.statusText.trim() === '' ? status : `${status} ${response.statusText.trim()}`
}

/** One polling store for one session's Swarm. */
export class SwarmSessionStore {
  private state: SwarmClientState = EMPTY_STATE
  private readonly listeners = new Set<() => void>()
  private refs = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private abort: AbortController | undefined
  private inFlight = false
  private needFull = false
  private visibilityHandler: (() => void) | undefined
  private disposed = false

  constructor(readonly sessionId: string) {}

  /** Subscribe to state changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Current immutable state; stable between changes for useSyncExternalStore. */
  getSnapshot = (): SwarmClientState => this.state

  /**
   * Hold this store live. The first holder starts polling and the last release
   * stops timers and cancels the in-flight request.
   */
  acquire(): () => void {
    if (this.disposed) return () => {}
    this.refs += 1
    if (this.refs === 1) {
      this.visibilityHandler = () => {
        if (typeof document === 'undefined') return
        if (document.visibilityState === 'visible') {
          void this.pollNow()
        } else {
          this.schedule(60_000)
        }
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.visibilityHandler)
      }
      void this.pollNow()
    }
    let released = false
    return () => {
      if (released || this.disposed) return
      released = true
      this.refs = Math.max(0, this.refs - 1)
      if (this.refs === 0) this.stop()
    }
  }

  /** Stop polling and prevent further updates. Called when the cache drops a store. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.stop()
    this.listeners.clear()
  }

  /** Whether any surface currently holds this store. */
  get holderCount(): number {
    return this.refs
  }

  /** Force a fresh full snapshot on the next poll. */
  async refresh(): Promise<void> {
    this.needFull = true
    await this.pollNow()
  }

  /** Load the page immediately before the current window. */
  async loadEarlier(): Promise<SwarmHistoryResponse | undefined> {
    if (this.state.loadingEarlier || this.state.phase !== 'ready' || this.state.windowStart <= 1) return undefined
    this.setState({ ...this.state, loadingEarlier: true })
    try {
      const before = this.state.windowStart
      const { status, body } = await getJson<SwarmHistoryResponse>(
        apiUrl('history', { sessionId: this.sessionId, before, limit: 100 }),
      )
      if (status !== 200 || body?.state !== 'ready') return undefined
      const current = this.state
      const merged = mergeMessages(current.messages, body.messages)
      const firstSeq = merged.length > 0 ? merged[0]!.seq : current.windowStart
      this.setState({
        ...current,
        messages: merged,
        windowStart: Math.min(current.windowStart || firstSeq, firstSeq),
        hasEarlier: body.hasMore,
        loadingEarlier: false,
      })
      return body
    } catch (error) {
      if (!isAbort(error)) {
        this.setState({ ...this.state, loadingEarlier: false, error: 'history-failed' })
      }
      return undefined
    }
  }

  /**
   * Search the complete board on the Host and merge matched messages into the
   * local window. Matched older messages become addressable in the feed; the
   * Host computes them, so search is not limited to the loaded tail.
   */
  async search(query: string, signal?: AbortSignal): Promise<SwarmSearchResponse | undefined> {
    const trimmed = query.trim()
    if (trimmed.length === 0 || this.state.phase !== 'ready') return undefined
    const { status, body } = await getJson<SwarmSearchResponse>(
      apiUrl('search', { sessionId: this.sessionId, q: trimmed, limit: 100 }),
      signal,
    )
    if (status !== 200 || body?.state !== 'ready') return undefined
    const current = this.state
    if (body.messages.length > 0) {
      const merged = mergeMessages(current.messages, body.messages)
      const firstSeq = merged[0]!.seq
      this.setState({
        ...current,
        messages: merged,
        windowStart: Math.min(current.windowStart || firstSeq, firstSeq),
      })
    }
    return body
  }

  /** Merge externally fetched messages (search hits, history around a citation). */
  mergeIncoming(messages: readonly SwarmMessage[]): void {
    if (messages.length === 0 || this.state.phase !== 'ready') return
    const current = this.state
    const merged = mergeMessages(current.messages, messages)
    const firstSeq = merged[0]!.seq
    this.setState({
      ...current,
      messages: merged,
      windowStart: Math.min(current.windowStart || firstSeq, firstSeq),
    })
  }

  /** Fetch a history page around a target seq and merge it. */
  async ensureSeq(seq: number): Promise<boolean> {
    if (this.state.phase !== 'ready') return false
    if (this.state.messages.some(message => message.seq === seq)) return true
    try {
      const { status, body } = await getJson<SwarmHistoryResponse>(
        apiUrl('history', { sessionId: this.sessionId, before: seq + 1, limit: 100 }),
      )
      if (status !== 200 || body?.state !== 'ready') return false
      this.mergeIncoming(body.messages)
      return this.state.messages.some(message => message.seq === seq)
    } catch {
      return false
    }
  }

  /** Fetch all graph metadata for replay over the complete board. */
  async fetchGraph(): Promise<import('../shared/protocol.ts').SwarmGraphResponse | undefined> {
    try {
      const { status, body } = await getJson<import('../shared/protocol.ts').SwarmGraphResponse>(
        apiUrl('graph', { sessionId: this.sessionId }),
      )
      if (status !== 200 || body?.state !== 'ready') return undefined
      return body
    } catch {
      return undefined
    }
  }

  /**
   * Load per-role model settings and DSH's own live model catalog for this
   * session. Rejects with the Host's `error.message` on a non-OK / `ok:false`
   * response; abort errors pass through unchanged.
   */
  async loadSettings(signal?: AbortSignal): Promise<SwarmSettingsResponse> {
    return this.settingsRequest('GET', undefined, signal)
  }

  /**
   * Persist the role -> DSH model mapping. The Host validates every route
   * against DSH's current catalog before writing; errors reject with the
   * Host's message.
   */
  async control(swarmId: string, member: string, action: string, instructions?: string): Promise<void> {
    const response = await fetch(apiUrl('control', { sessionId: this.sessionId }), {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-dsh-swarm-action': 'control' },
      body: JSON.stringify({ swarmId, member, action, instructions }),
    })
    if (!response.ok) throw new Error(settingsErrorMessage(await response.json()) ?? friendlyHttpStatus(response))
    this.refresh()
  }

  async saveSettings(roles: SwarmRoleRoutes, options?: import('../shared/protocol.ts').TeamOptions): Promise<SwarmSettingsResponse> {
    return this.settingsRequest('PUT', roles, undefined, options)
  }

  private async settingsRequest(
    method: 'GET' | 'PUT',
    roles: SwarmRoleRoutes | undefined,
    signal?: AbortSignal,
    options?: import('../shared/protocol.ts').TeamOptions,
  ): Promise<SwarmSettingsResponse> {
    const headers: Record<string, string> = { accept: 'application/json' }
    let body: string | undefined
    if (method === 'PUT') {
      headers['content-type'] = 'application/json'
      headers['x-dsh-swarm-action'] = 'save-settings'
      body = JSON.stringify({ ...options, roles: roles ?? {} })
    }
    let response: Response
    try {
      response = await fetch(apiUrl('settings', { sessionId: this.sessionId }), {
        method,
        headers,
        credentials: 'same-origin',
        ...(body === undefined ? {} : { body }),
        ...(signal === undefined ? {} : { signal }),
      })
    } catch (error) {
      if (isAbort(error)) throw error
      const reason = error instanceof Error && error.message !== '' ? error.message : 'network error'
      throw new Error(`dsh-agyswarmplus: settings request failed: ${reason}`)
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch (error) {
      if (isAbort(error)) throw error
      payload = undefined
    }
    const apiMessage = settingsErrorMessage(payload)
    const ok = typeof payload === 'object' && payload !== null && (payload as { ok?: unknown }).ok === true
    if (!response.ok || !ok) {
      throw new Error(apiMessage ?? `dsh-agyswarmplus: settings request failed (${friendlyHttpStatus(response)})`)
    }
    return payload as SwarmSettingsResponse
  }

  private setState(next: SwarmClientState): void {
    if (this.disposed) return
    this.state = next
    for (const listener of [...this.listeners]) listener()
  }

  private stop(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.abort?.abort()
    this.abort = undefined
    this.inFlight = false
    if (this.visibilityHandler !== undefined && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler)
      this.visibilityHandler = undefined
    }
  }

  private schedule(delay: number): void {
    if (this.disposed || this.refs === 0) return
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.pollNow()
    }, delay)
  }

  private nextDelay(): number {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    if (hidden) return 60_000
    if (this.state.phase === 'ready') return this.state.offline ? 2_000 : 1_000
    if (this.state.phase === 'no-swarm') return 1_500
    if (this.state.phase === 'forbidden') return 5_000
    return 2_000
  }

  private async pollNow(): Promise<void> {
    if (this.disposed || this.refs === 0 || this.inFlight) return
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.inFlight = true
    const controller = new AbortController()
    this.abort = controller
    const useDelta = !this.needFull
      && this.state.phase === 'ready'
      && this.state.etag !== ''
      && this.state.head > 0
    this.needFull = false
    try {
      const { status, body } = await getJson<SwarmSnapshotResponse>(
        apiUrl('snapshot', {
          sessionId: this.sessionId,
          ...(useDelta ? { etag: this.state.etag, since: this.state.head } : {}),
        }),
        controller.signal,
      )
      if (this.disposed) return
      if (status === 403 || (body !== undefined && (body as { state?: string }).state === 'forbidden')) {
        this.setState({
          ...EMPTY_STATE,
          phase: 'forbidden',
          error: (body as { message?: string } | undefined)?.message ?? 'forbidden',
          lastUpdatedAt: Date.now(),
        })
        return
      }
      if (status !== 200 || body === undefined) {
        throw new Error(`http-${status}`)
      }
      this.applySnapshot(body)
    } catch (error) {
      if (this.disposed || isAbort(error)) return
      const current = this.state
      const offline = current.core !== undefined && current.phase === 'ready'
      this.setState({
        ...current,
        phase: offline ? 'ready' : 'offline',
        offline: true,
        error: error instanceof Error ? error.message : 'network',
      })
    } finally {
      if (!this.disposed) {
        this.inFlight = false
        if (this.abort === controller) this.abort = undefined
        if (this.refs > 0) this.schedule(this.nextDelay())
      }
    }
  }

  private applySnapshot(response: SwarmSnapshotResponse): void {
    if (response.state === 'no-swarm') {
      this.setState({
        ...EMPTY_STATE,
        phase: 'no-swarm',
        lastUpdatedAt: Date.now(),
      })
      return
    }
    if (response.state === 'forbidden') {
      this.setState({
        ...EMPTY_STATE,
        phase: 'forbidden',
        error: response.message,
        lastUpdatedAt: Date.now(),
      })
      return
    }
    if (response.state === 'unchanged') {
      const current = this.state
      if (!current.offline && current.error === undefined) return
      this.setState({
        ...current,
        offline: false,
        error: undefined,
        lastUpdatedAt: Date.now(),
      })
      return
    }
    this.applyReady(response)
  }

  private applyReady(response: SwarmSnapshotReady): void {
    const { mode, messages: incoming, fromSeq, toSeq, ...core } = response
    const current = this.state
    const sameSwarm = current.core?.swarmId === core.swarmId && current.core?.rootSessionId === core.rootSessionId
    let messages: SwarmMessage[]
    let windowStart: number
    let windowEnd: number
    if (mode === 'delta') {
      const expected = current.windowEnd + 1
      if (current.windowEnd > 0 && incoming.length > 0 && incoming[0]!.seq !== expected) {
        // A gap means the tail moved past what we hold; force a full snapshot.
        this.needFull = true
        return
      }
      messages = mergeMessages(current.messages, incoming)
      windowStart = current.windowStart > 0 ? current.windowStart : fromSeq
      windowEnd = incoming.length > 0 ? incoming[incoming.length - 1]!.seq : current.windowEnd
      if (windowEnd < core.head) {
        // Delta did not reach the advertised head; request a full snapshot.
        this.needFull = true
      }
    } else if (sameSwarm && current.windowEnd > 0 && core.head >= current.windowEnd) {
      messages = mergeMessages(current.messages, incoming)
      const first = messages.length > 0 ? messages[0]!.seq : fromSeq
      windowStart = Math.min(current.windowStart > 0 ? current.windowStart : fromSeq, fromSeq || first)
      windowEnd = core.head
    } else {
      messages = incoming.slice()
      windowStart = fromSeq
      windowEnd = toSeq
    }
    this.setState({
      phase: 'ready',
      core,
      messages,
      windowStart,
      windowEnd,
      head: core.head,
      revision: core.revision,
      etag: core.etag,
      offline: false,
      error: undefined,
      hasEarlier: windowStart > 1,
      loadingEarlier: false,
      lastUpdatedAt: Date.now(),
    })
  }
}

/** Cache of one store per session; stores are dropped when the last holder leaves. */
export class SwarmDataSource {
  private readonly stores = new Map<string, SwarmSessionStore>()

  /** Get or create the store for a session. */
  store(sessionId: string): SwarmSessionStore {
    let store = this.stores.get(sessionId)
    if (store === undefined) {
      store = new SwarmSessionStore(sessionId)
      this.stores.set(sessionId, store)
    }
    return store
  }

  /** Acquire a session store and return its store plus release. */
  acquire(sessionId: string): { store: SwarmSessionStore; release: () => void } {
    const store = this.store(sessionId)
    const releaseStore = store.acquire()
    let released = false
    return {
      store,
      release: () => {
        if (released) return
        released = true
        releaseStore()
        // Drop the cache only when nothing else holds it. The activity
        // observer, launcher, and tab can share one store.
        if (store.holderCount === 0 && this.stores.get(sessionId) === store) {
          this.stores.delete(sessionId)
          store.dispose()
        }
      },
    }
  }

  /** Expose a session store for tests. */
  peek(sessionId: string): SwarmSessionStore | undefined {
    return this.stores.get(sessionId)
  }
}

/** Shared data source owned by the client plugin instance. */
export const swarmData = new SwarmDataSource()
