/**
 * Client store tests for `loadSettings` / `saveSettings`: URL, method,
 * headers, body, error extraction, and abort passthrough. Fetch is stubbed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SwarmRoleRoutes, SwarmSettingsResponse } from '../../shared/protocol.ts'
import { SwarmSessionStore } from '../data-source.ts'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

interface FetchCall {
  readonly url: string
  readonly init: RequestInit | undefined
}

function stubFetch(handler: (url: string, init: RequestInit | undefined) => Promise<Response> | Response): FetchCall[] {
  const calls: FetchCall[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(input), init })
    return handler(String(input), init)
  }) as typeof fetch
  return calls
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  })
}

const roles: SwarmRoleRoutes = {
  researcher: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
  implementer: { provider: 'deepseek', model: 'deepseek-chat' },
}

const ready: SwarmSettingsResponse = {
  ok: true,
  state: 'ready',
  sessionId: 'session-1',
  settings: { roles, updatedAt: 12_345 },
  catalog: {
    default: { provider: 'deepseek', model: 'deepseek-chat' },
    groups: [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] }],
    failures: [],
  },
  inherited: { provider: 'deepseek', model: 'deepseek-chat' },
  roleKeys: ['researcher', 'implementer', 'verifier', 'reviewer', 'scribe', 'general'],
}

describe('SwarmSessionStore.loadSettings', () => {
  it('GETs /api/dsh-swarm/settings with the encoded sessionId and passes the abort signal', async () => {
    const calls = stubFetch(() => jsonResponse(ready))
    const store = new SwarmSessionStore('session/one two')
    const controller = new AbortController()
    const result = await store.loadSettings(controller.signal)
    expect(result).toEqual(ready)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('/api/dsh-swarm/settings?sessionId=session%2Fone+two')
    expect(calls[0]!.init?.method).toBe('GET')
    expect(calls[0]!.init?.headers).toEqual({ accept: 'application/json' })
    expect(calls[0]!.init?.credentials).toBe('same-origin')
    expect(calls[0]!.init?.body).toBeUndefined()
    expect(calls[0]!.init?.signal).toBe(controller.signal)
  })

  it('throws the Host error.message on a non-OK error response', async () => {
    stubFetch(() => jsonResponse({ ok: false, error: { code: 'forbidden', message: 'Host owner access is required' } }, 403, 'Forbidden'))
    const store = new SwarmSessionStore('session-1')
    await expect(store.loadSettings()).rejects.toThrow('Host owner access is required')
  })

  it('throws error.message even when an ok:false body arrives with HTTP 200', async () => {
    stubFetch(() => jsonResponse({ ok: false, error: { code: 'catalog-unavailable', message: 'catalog down' } }))
    const store = new SwarmSessionStore('session-1')
    await expect(store.loadSettings()).rejects.toThrow('catalog down')
  })

  it('falls back to a friendly status when no JSON error body is present', async () => {
    stubFetch(() => new Response('nope', { status: 503, statusText: 'Service Unavailable' }))
    const store = new SwarmSessionStore('session-1')
    await expect(store.loadSettings()).rejects.toThrow(/HTTP 503 Service Unavailable/)
  })

  it('wraps network failures with the underlying reason', async () => {
    stubFetch(() => { throw new TypeError('fetch failed: offline') })
    const store = new SwarmSessionStore('session-1')
    await expect(store.loadSettings()).rejects.toThrow(/settings request failed: fetch failed: offline/)
  })

  it('passes AbortError through unchanged', async () => {
    stubFetch(() => { throw new DOMException('The operation was aborted.', 'AbortError') })
    const store = new SwarmSessionStore('session-1')
    const error = await store.loadSettings().then(() => undefined, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).name).toBe('AbortError')
  })
})

describe('SwarmSessionStore.saveSettings', () => {
  it('PUTs the roles payload with JSON and action headers', async () => {
    const calls = stubFetch(() => jsonResponse({ ...ready, settings: { roles, updatedAt: 99_999 } }))
    const store = new SwarmSessionStore('session-1')
    const result = await store.saveSettings(roles)
    expect(result.settings.updatedAt).toBe(99_999)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('/api/dsh-swarm/settings?sessionId=session-1')
    expect(calls[0]!.init?.method).toBe('PUT')
    expect(calls[0]!.init?.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
      'x-dsh-swarm-action': 'save-settings',
    })
    expect(calls[0]!.init?.credentials).toBe('same-origin')
    expect(calls[0]!.init?.body).toBe(JSON.stringify({ roles }))
  })

  it('throws the Host validation message from a 400 response', async () => {
    stubFetch(() => jsonResponse({ ok: false, error: { code: 'invalid-settings', message: '角色 reviewer 选择的模型不在 DSH 当前模型目录中' } }, 400, 'Bad Request'))
    const store = new SwarmSessionStore('session-1')
    await expect(store.saveSettings(roles)).rejects.toThrow('角色 reviewer 选择的模型不在 DSH 当前模型目录中')
  })

  it('throws a friendly status when the error body is missing', async () => {
    stubFetch(() => new Response('', { status: 500, statusText: 'Internal Server Error' }))
    const store = new SwarmSessionStore('session-1')
    await expect(store.saveSettings({})).rejects.toThrow(/HTTP 500 Internal Server Error/)
  })

  it('rethrows network failures as Error with the reason', async () => {
    stubFetch(() => { throw new Error('socket hang up') })
    const store = new SwarmSessionStore('session-1')
    await expect(store.saveSettings(roles)).rejects.toThrow(/socket hang up/)
  })
})
