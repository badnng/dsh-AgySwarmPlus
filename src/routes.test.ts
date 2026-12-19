import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resultSource } from './client/results.ts'
import { zh } from './client/locales.ts'
import { filterSwarmReferences } from './index.ts'
import { resolveConfig, type ResolvedSwarmConfig } from './config.ts'
import { SwarmModeStore } from './mode.ts'
import { makeSwarmRoute } from './routes.ts'
import {
  SwarmService,
  type ActivationLike,
  type ActivationSpecLike,
  type AgentRef,
  type SubagentResultLike,
  type SubagentsLike,
  type SwarmContextLike,
  type ToolExecLike,
} from './service.ts'
import { SwarmStore } from './store.ts'
import { SwarmSettingsService } from './settings.ts'
import { SWARM_API_PREFIX } from './shared/protocol.ts'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

const OWNER = { signal: new AbortController().signal, principal: { kind: 'owner' } }
const NON_OWNER = { signal: new AbortController().signal, principal: { kind: 'guest' } }
const ABORTED = { signal: AbortSignal.abort(), principal: { kind: 'owner' } }

class FakeResponse {
  status = 0
  headers: Record<string, string | number> = {}
  body: Buffer | string | undefined
  headersSent = false
  readonly done: Promise<void>
  private finish!: () => void
  constructor() {
    this.done = new Promise<void>((resolve) => {
      this.finish = resolve
    })
  }
  writeHead(status: number, headers?: Record<string, string | number>): this {
    this.status = status
    this.headers = { ...(headers ?? {}) }
    this.headersSent = true
    return this
  }
  end(body?: Buffer | string): this {
    if (body !== undefined) this.body = body
    this.headersSent = true
    this.finish()
    return this
  }
}

interface RouteHarness {
  root: string
  cwd: string
  dataDir: string
  host: FakeHost
  service: SwarmService
  store: SwarmStore
  settings: SwarmSettingsService
  modeStore: SwarmModeStore
  route: ReturnType<typeof makeSwarmRoute>
  leadExec: ToolExecLike
  workerExec: (childId: string) => ToolExecLike
  activationChild: (name: string) => string
  invocation: (url: string, options?: { method?: string; peer?: unknown; headers?: Record<string, string>; body?: string }) => Promise<FakeResponse>
}

class FakeSubagents implements SubagentsLike {
  readonly root: AgentRef
  readonly children = new Map<string, AgentRef>()
  readonly names = new Map<string, string>()
  readonly started: ActivationSpecLike[] = []
  private counter = 0
  constructor(root: AgentRef) {
    this.root = root
  }
  async startActivation(spec: ActivationSpecLike): Promise<ActivationLike> {
    this.started.push(spec)
    this.counter += 1
    const name = spec.name ?? `agent-${this.counter}`
    const childId = `child-${this.counter}-${name}`
    const deferred = Promise.withResolvers<SubagentResultLike>()
    this.children.set(childId, { id: childId, status: 'running', model: { current: () => spec.agentOptions ?? ({ provider: 'deepseek', model: 'deepseek-chat' }) } })
    this.names.set(childId, name)
    return { childId, name, result: deferred.promise }
  }
  rootOf(): AgentRef {
    return this.root
  }
  namesOf(caller: unknown): { self: string } {
    const id = (caller as AgentRef).id
    if (id === this.root.id) return { self: 'lead' }
    return { self: this.names.get(id) ?? id }
  }
  capacityOf(): { running: number; limit: number } {
    return { running: 0, limit: 12 }
  }
  interrupt(): void {
    // no-op for API tests
  }
}

class FakeHost implements SwarmContextLike {
  readonly root: AgentRef
  readonly subagents: FakeSubagents
  readonly services: Record<string, unknown> = {}
  readonly logger = { info: () => {}, warn: () => {}, error: () => {} }
  constructor(cwd: string) {
    this.root = { id: 'root-1', status: 'running', session: { id: 'root-1', header: { cwd } }, model: { current: () => ({ provider: 'p', model: 'm' }) } }
    this.subagents = new FakeSubagents(this.root)
    const live = new Set(['root-1', 'other-live'])
    const persisted = new Set(['persisted-session'])
    this.services.agents = {
      get: (id: string) => (id === 'root-1' ? this.root : this.subagents.children.get(id)),
      list: () => [this.root, ...this.subagents.children.values()],
    }
    this.services.sessions = { get: (id: string) => (live.has(id) ? { header: { cwd } } : undefined) }
    this.services.sessionPersistence = { stat: async (id: string) => (persisted.has(id) ? { header: {} } : undefined) }
    this.services.modelController = {
      catalog: async () => ({
        default: { provider: 'p', model: 'm' },
        routableProviders: ['p'],
        groups: [{
          id: 'p',
          name: 'Provider P',
          models: [
            { id: 'm', name: 'Model M' },
            {
              id: 'alt',
              name: 'Alt',
              reasoning: {
                efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
                defaultEffort: 'low',
              },
            },
          ],
        }],
        failures: [],
      }),
    }
    this.services.agentDefaultModel = { currentSelection: () => ({ provider: 'p', model: 'm' }) }
  }
  get(name: string): unknown {
    return this.services[name]
  }
}

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // best effort
    }
  }
})

const signal = new AbortController().signal

function makeHarness(options: { devMode?: boolean; maxGraphMessages?: number } = {}): RouteHarness {
  const root = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-routes-'))
  tempDirs.push(root)
  const cwd = join(root, 'workspace')
  const dataDir = join(root, 'data')
  mkdirSync(cwd, { recursive: true })
  let clock = 5_000_000
  const config: ResolvedSwarmConfig = resolveConfig(
    { dataDir, devMode: options.devMode ?? false, maxGraphMessages: options.maxGraphMessages ?? 50_000 },
    { env: { DSH_PROFILE: 'test' }, cwd, home: root },
  )
  const host = new FakeHost(cwd)
  const store = new SwarmStore(config, { now: () => clock, logger: host.logger })
  const settings = new SwarmSettingsService({ host, config })
  const service = new SwarmService({ host, config, store, settings })
  const modeStore = new SwarmModeStore(config)
  const route = makeSwarmRoute(service, settings, modeStore)
  const invocation = async (url: string, opts: { method?: string; peer?: unknown; headers?: Record<string, string>; body?: string } = {}): Promise<FakeResponse> => {
    const res = new FakeResponse()
    const req = Readable.from(opts.body === undefined ? [] : [Buffer.from(opts.body)])
    Object.assign(req, { method: opts.method ?? 'GET', url, headers: opts.headers ?? {} })
    const peer = 'peer' in opts ? opts.peer : OWNER
    await route.handler(req as never, res as never, peer as never)
    await res.done
    return res
  }
  return {
    root,
    cwd,
    dataDir,
    host,
    service,
    store,
    settings,
    modeStore,
    route,
    leadExec: { agent: host.root, signal },
    workerExec: (childId: string) => ({ agent: { id: childId }, signal }),
    activationChild: (name: string) => {
      const found = [...host.subagents.names.entries()].find(([, value]) => value === name)
      if (found === undefined) throw new Error(`no child for ${name}`)
      return found[0]
    },
    invocation,
  }
}

function json(res: FakeResponse): any {
  return JSON.parse(String(res.body))
}

async function seed(h: RouteHarness) {
  await h.service.start({
    title: 'API test',
    goal: 'Exercise routes',
    workers: [
      { name: 'worker-a', task: 'A task' },
      { name: 'worker-b', task: 'B task' },
    ],
  }, h.leadExec)
  return { childA: h.activationChild('worker-a'), childB: h.activationChild('worker-b') }
}

describe('Swarm result references', () => {
  const path = SWARM_API_PREFIX + '/results?sessionId=other-live'
  it('groups completed teams, defers report loading until send, and keeps old teams addressable', async () => {
    const h = makeHarness()
    const { childA, childB } = await seed(h)
    expect(json(await h.invocation(path)).items).toEqual([])
    await h.service.post({ text: 'intermediate chatter', to: 'lead' }, h.workerExec(childA))
    await h.service.post({ text: 'done ' + childA, to: 'lead' }, h.workerExec(childA))
    for (const id of [childA, childB]) {
      await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'done ' + id }] })
    }
    const result = await h.service.update({ status: 'completed', finalReview: 'verified @file.ts' }, h.leadExec)
    expect(json(await h.invocation(path + '&q=missing')).items).toEqual([])
    const source = resultSource(key => zh[key])
    const fetch = vi.fn(async (url: string) => {
      const response = await h.invocation(url)
      return new Response(String(response.body), { status: response.status })
    })
    vi.stubGlobal('fetch', fetch)
    try {
      const session = { sessionId: 'other-live' }
      expect(await source.candidates(session, { query: '', signal, quoted: true })).toEqual([])
      const rows = await source.candidates(session, { query: 'swarm:API', signal })
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ section: 'Swarm 成果', name: 'API test' })
      const chip = source.onPick({ candidate: rows[0]! })!.insert
      expect(chip.ref).toContain(result.swarmId)
      expect(chip.ref).not.toContain('verified')
      expect(fetch).toHaveBeenCalledTimes(1)
      await seed(h)
      const text = await source.codec.serialize(chip.ref, signal)
      expect(text).toContain('done ' + childA)
      expect(text).toContain('done ' + childB)
      expect(text).toContain('verified \\u0040file.ts')
      expect(text).not.toContain('intermediate chatter')
      expect(text).not.toContain(h.cwd)
      expect(json(await h.invocation(path)).items).toHaveLength(1)
      const reopened = new SwarmService({ host: h.host, config: h.service.config })
      expect(await reopened.store.listResults('API')).toHaveLength(1)
      expect(await reopened.resultReference(result.swarmId)).toBe(text)
      reopened.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('guards both discovery and resolution, and rejects stale references', async () => {
    const h = makeHarness()
    for (const url of [path, path + '&swarmId=unknown']) {
      expect((await h.invocation(url, { peer: NON_OWNER })).status).toBe(403)
      expect((await h.invocation(url.replace('other-live', 'unknown'))).status).toBe(403)
    }
    expect((await h.invocation(path + '&swarmId=unknown')).status).toBe(404)
  })

  it('refills ordinary session candidates and restores the resolver on unload', async () => {
    const h = makeHarness()
    const { childA, childB } = await seed(h)
    const rows = [childA, childB, 'root-1', 'unrelated'].map(sessionId => ({ sessionId }))
    const original = async (_agent: unknown, _query = '', limit = 2) => rows.slice(0, limit)
    const resolver = { listCandidates: original }
    const dispose = filterSwarmReferences(resolver, h.store)
    expect(await resolver.listCandidates({}, '', 2)).toEqual(rows.slice(2))
    expect(await resolver.listCandidates({}, 'swarm:', 2)).toEqual(rows.slice(0, 2))
    dispose()
    expect(resolver.listCandidates).toBe(original)
  })
})

describe('route registration and authorization', () => {
  it('registers one prefix route with required auth and GET-only dispatch', async () => {
    const h = makeHarness()
    expect(h.route.kind).toBe('prefix')
    expect(h.route.path).toBe(SWARM_API_PREFIX)
    expect(h.route.auth).toBe('required')
    await seed(h)

    const post = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`, { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers.allow).toBe('GET')
    expect(post.headers['cache-control']).toBe('no-store')
    expect(json(post)).toEqual({ ok: false, error: { code: 'method-not-allowed', message: 'Only GET is supported' } })
  })

  it('rejects absent, aborted and non-owner peers with 403 and no swarm data', async () => {
    const h = makeHarness()
    await seed(h)
    for (const peer of [undefined, ABORTED, NON_OWNER]) {
      for (const target of [`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`, `${SWARM_API_PREFIX}/history?sessionId=root-1`, `${SWARM_API_PREFIX}/graph?sessionId=root-1`]) {
        const res = await h.invocation(target, { peer })
        expect(res.status).toBe(403)
        const body = json(res)
        expect(body).toEqual({ state: 'forbidden', sessionId: '', message: 'Host owner access is required' })
        expect(String(res.body)).not.toContain('worker-a')
        expect(String(res.body)).not.toContain('API test')
        expect(res.headers['cache-control']).toBe('no-store')
      }
    }
  })

  it('answers 404 for unknown endpoints and the prefix root', async () => {
    const h = makeHarness()
    for (const path of [SWARM_API_PREFIX, `${SWARM_API_PREFIX}/`, `${SWARM_API_PREFIX}/nope`, `${SWARM_API_PREFIX}/snapshot/extra`]) {
      const res = await h.invocation(path)
      expect(res.status).toBe(404)
      expect(json(res)).toEqual({ ok: false, error: { code: 'not-found', message: 'Unknown dsh-agyswarmplus API endpoint' } })
      expect(res.headers['cache-control']).toBe('no-store')
    }
  })
})

describe('Swarm mode route', () => {
  const modeUrl = (sessionId = 'root-1') => `${SWARM_API_PREFIX}/mode?sessionId=${encodeURIComponent(sessionId)}`

  it('reports inactive mode for accessible sessions without a swarm and rejects unknown or unauthorized callers', async () => {
    const h = makeHarness()
    const initial = await h.invocation(modeUrl())
    expect(initial.status).toBe(200)
    expect(initial.headers['cache-control']).toBe('no-store')
    expect(json(initial)).toEqual({
      ok: true,
      state: 'ready',
      sessionId: 'root-1',
      rootSessionId: 'root-1',
      active: false,
      entered: false,
    })
    const noSwarm = await h.invocation(modeUrl('other-live'))
    expect(noSwarm.status).toBe(200)
    expect(json(noSwarm)).toMatchObject({ sessionId: 'other-live', rootSessionId: 'other-live', active: false })

    expect((await h.invocation(modeUrl('stranger'))).status).toBe(403)
    expect((await h.invocation(`${SWARM_API_PREFIX}/mode`)).status).toBe(400)
    expect((await h.invocation(modeUrl(), { peer: NON_OWNER })).status).toBe(403)
    expect((await h.invocation(modeUrl(), { method: 'POST' })).status).toBe(405)
  })

  it('reads the root session mode for root and member child sessions', async () => {
    const h = makeHarness()
    h.modeStore.set('root-1', true)
    const rootView = await h.invocation(modeUrl())
    expect(rootView.status).toBe(200)
    expect(json(rootView)).toMatchObject({
      ok: true,
      sessionId: 'root-1',
      rootSessionId: 'root-1',
      active: true,
      entered: true,
    })
    expect(typeof json(rootView).updatedAt).toBe('number')

    const { childA } = await seed(h)
    const childView = await h.invocation(modeUrl(childA))
    expect(childView.status).toBe(200)
    expect(json(childView)).toMatchObject({
      sessionId: childA,
      rootSessionId: 'root-1',
      active: true,
      entered: true,
    })

    h.modeStore.set('root-1', false)
    const afterOff = await h.invocation(modeUrl())
    expect(json(afterOff)).toMatchObject({ active: false, entered: true })
  })
})

describe('role-model settings routes', () => {
  const SAVE_HEADERS = {
    host: '127.0.0.1:3091',
    origin: 'http://127.0.0.1:3091',
    'content-type': 'application/json',
    'x-dsh-swarm-action': 'save-settings',
  }
  const settingsUrl = (sessionId = 'root-1') => `${SWARM_API_PREFIX}/settings?sessionId=${encodeURIComponent(sessionId)}`

  it('saves presets, pins them across dispatches and keeps the default profile untouched', async () => {
    const h = makeHarness()
    const route = { provider: 'p', model: 'alt', reasoningEffort: 'high' }
    const preset = { name: '轻量组', roles: { 'swarm-leader': route, implementer: { ...route, reasoningEffort: 'low' } } }
    const put = (extra: unknown) => h.invocation(settingsUrl(), {
      method: 'PUT', headers: SAVE_HEADERS, body: JSON.stringify({ roles: {}, ...extra as object }),
    })
    expect((await put({ presets: [preset, preset] })).status).toBe(400)
    expect((await put({ presets: [{ name: 'bad', roles: { general: { provider: 'p', model: 'old' } } }] })).status).toBe(400)
    expect((await put({ presets: [preset], communication: 'balanced', mergeSeconds: 5 })).status).toBe(200)
    expect(json(await put({})).settings).toMatchObject({ roles: {}, presets: [preset], communication: 'balanced' })
    const task = { title: 'demo', goal: 'try presets' }
    await expect(h.service.start({ ...task, preset: 'missing' }, h.leadExec)).rejects.toThrow('无此团队模板')
    h.service.observeRequest('root-1', '/swarm 用轻量组模板完成任务')
    const result = await h.service.start(task, h.leadExec)
    expect(result.preset).toBe('轻量组')
    expect(h.host.subagents.started[0]!.agentOptions).toEqual(route)
    expect((await put({ presets: [] })).status).toBe(200)
    const boss = h.workerExec(result.workers[0]!.sessionId!)
    await h.service.start({ ...task, workers: [{ name: 'dev', task: 'code', role: 'implementer' }] }, boss)
    expect(h.host.subagents.started[1]!.agentOptions).toEqual(preset.roles.implementer)
    expect((await h.service.models(boss)).roles['swarm-leader']).toEqual(route)
    const fresh = new SwarmStore(h.service.config)
    expect((await fresh.resolveRoot('root-1'))?.state.meta.team?.roles).toEqual(preset.roles)
  })

  it('scopes web controls to same-origin owner requests for the exact current root team', async () => {
    const h = makeHarness()
    const { childA } = await seed(h)
    const url = SWARM_API_PREFIX + '/control?sessionId='
    const swarmId = (await h.store.resolveRoot('root-1'))!.location.swarmId
    const headers = { ...SAVE_HEADERS, 'x-dsh-swarm-action': 'control' }
    const body = JSON.stringify({ swarmId, member: 'worker-a', action: 'redirect', instructions: 'hold' })
    const opts = { method: 'POST', headers, body }
    expect((await h.invocation(url + 'root-1', { ...opts, peer: NON_OWNER })).status).toBe(403)
    expect((await h.invocation(url + childA, opts)).status).toBe(403)
    expect((await h.invocation(url + 'root-1', { ...opts, headers: SAVE_HEADERS })).status).toBe(403)
    expect((await h.invocation(url + 'root-1', { ...opts, body: body.replace(swarmId, 'other') })).status).toBe(409)
    expect((await h.invocation(url + 'root-1', opts)).status).toBe(200)
    expect((await h.service.read({}, h.workerExec(childA))).messages[0]?.intent).toBe('control')
  })

  it('serves DSH catalog + inherited model for accessible sessions, including no-swarm ones', async () => {
    const h = makeHarness()
    const before = await h.invocation(settingsUrl())
    expect(before.status).toBe(200)
    expect(json(before)).toMatchObject({
      ok: true,
      state: 'ready',
      sessionId: 'root-1',
      settings: { roles: {} },
      inherited: { provider: 'p', model: 'm' },
      roleKeys: ['swarm-leader', 'researcher', 'implementer', 'verifier', 'reviewer', 'scribe', 'general'],
    })
    expect(json(before).catalog.groups[0]).toEqual({
      id: 'p',
      name: 'Provider P',
      models: [
        { id: 'm', name: 'Model M' },
        {
          id: 'alt',
          name: 'Alt',
          reasoning: {
            efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
            defaultEffort: 'low',
          },
        },
      ],
    })
    expect(before.headers['cache-control']).toBe('no-store')
    // A live session without a swarm can still configure role models.
    const noSwarm = await h.invocation(settingsUrl('other-live'))
    expect(noSwarm.status).toBe(200)
    expect(json(noSwarm).settings.roles).toEqual({})
    // Unknown/foreign sessions fail closed.
    expect((await h.invocation(settingsUrl('stranger'))).status).toBe(403)
    await seed(h)
    expect((await h.invocation(settingsUrl('root-1'))).status).toBe(200)
  })

  it('rejects unauthorized, cross-origin, missing-header and malformed PUTs', async () => {
    const h = makeHarness()
    const body = JSON.stringify({ roles: { researcher: { provider: 'p', model: 'alt' } } })
    const withHeaders = (extra: Record<string, string>) => h.invocation(settingsUrl(), {
      method: 'PUT',
      body,
      headers: { ...SAVE_HEADERS, ...extra },
    })
    expect((await h.invocation(settingsUrl(), { method: 'PUT', body, headers: SAVE_HEADERS, peer: NON_OWNER })).status).toBe(403)
    expect((await withHeaders({ 'x-dsh-swarm-action': 'nope' })).status).toBe(403)
    expect((await withHeaders({ origin: 'https://evil.example' })).status).toBe(403)
    expect((await withHeaders({ 'content-type': 'text/plain' })).status).toBe(415)
    expect((await withHeaders({})).status).toBe(200)
    const malformed = await h.invocation(settingsUrl(), {
      method: 'PUT',
      body: '{bad',
      headers: SAVE_HEADERS,
    })
    expect(malformed.status).toBe(400)
    expect(json(malformed).error.code).toBe('invalid-body')
    const unknown = await h.invocation(settingsUrl(), {
      method: 'PUT',
      body: JSON.stringify({ roles: { ghost: { provider: 'p', model: 'm' } } }),
      headers: SAVE_HEADERS,
    })
    expect(unknown.status).toBe(400)
    expect(json(unknown).error.message).toContain('未知角色键')
    const notInCatalog = await h.invocation(settingsUrl(), {
      method: 'PUT',
      body: JSON.stringify({ roles: { researcher: { provider: 'p', model: 'missing' } } }),
      headers: SAVE_HEADERS,
    })
    expect(notInCatalog.status).toBe(400)
    expect(json(notInCatalog).error.code).toBe('invalid-settings')
    const badEffort = await h.invocation(settingsUrl(), {
      method: 'PUT',
      body: JSON.stringify({ roles: { researcher: { provider: 'p', model: 'alt', reasoningEffort: 'extreme' } } }),
      headers: SAVE_HEADERS,
    })
    expect(badEffort.status).toBe(400)
    expect(json(badEffort).error.code).toBe('invalid-settings')
    expect(json(badEffort).error.message).toContain('推理档位')
    const noEffort = await h.invocation(settingsUrl(), {
      method: 'PUT',
      body: JSON.stringify({ roles: { researcher: { provider: 'p', model: 'm', reasoningEffort: 'high' } } }),
      headers: SAVE_HEADERS,
    })
    expect(noEffort.status).toBe(400)
    expect(json(noEffort).error.message).toContain('没有可用的推理档位')
  })

  it('persists valid role mappings and serves them back; non-settings PUT stays 405', async () => {
    const h = makeHarness()
    const roles = {
      researcher: { provider: 'p', model: 'alt', reasoningEffort: 'high' },
      implementer: { provider: 'p', model: 'm' },
    }
    const put = await h.invocation(settingsUrl(), {
      method: 'PUT',
      body: JSON.stringify({ roles }),
      headers: SAVE_HEADERS,
    })
    expect(put.status).toBe(200)
    expect(json(put).settings.roles).toEqual(roles)
    expect(json(put).settings.updatedAt).toBeTypeOf('number')
    const get = await h.invocation(settingsUrl())
    expect(json(get).settings.roles).toEqual(roles)
    expect(await h.settings.roleRoutes()).toEqual(roles)
    // A subsequent swarm_start can consume the persisted mapping.
    const started = await h.service.start({
      title: 'Role model start',
      goal: 'Use persisted role route',
      workers: [
        { name: 'researcher', role: 'researcher', task: 'R' },
        { name: 'implementer', role: 'implementer', task: 'I' },
        { name: 'generalist', role: 'worker', task: 'G' },
      ],
    }, h.leadExec)
    const specs = h.host.subagents.started
    expect(specs.find(spec => spec.name === 'researcher')?.agentOptions).toEqual({
      provider: 'p',
      model: 'alt',
      reasoningEffort: 'high',
    })
    expect(specs.find(spec => spec.name === 'implementer')?.agentOptions).toEqual({ provider: 'p', model: 'm' })
    expect(specs.find(spec => spec.name === 'generalist')?.agentOptions).toBeUndefined()
    expect(started.workers.find(worker => worker.name === 'researcher')).toMatchObject({
      modelSource: 'role',
      modelRoute: { provider: 'p', model: 'alt', reasoningEffort: 'high' },
    })

    const snapshotPut = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`, { method: 'PUT' })
    expect(snapshotPut.status).toBe(405)
    expect(snapshotPut.headers.allow).toBe('GET')
  })
})

describe('GET /snapshot', () => {
  it('validates query parameters', async () => {
    const h = makeHarness()
    const missing = await h.invocation(`${SWARM_API_PREFIX}/snapshot`)
    expect(missing.status).toBe(400)
    expect(json(missing).ok).toBe(false)
    expect(json(missing).error.code).toBe('invalid-parameter')
    expect((await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=${'a'.repeat(201)}`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&since=abc`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&since=-1`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&etag=bad%20etag`)).status).toBe(400)
  })

  it('returns forbidden for unknown sessions, no-swarm for valid unrelated ones', async () => {
    const h = makeHarness()
    const unknown = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=unknown-session`)
    expect(unknown.status).toBe(403)
    expect(json(unknown)).toMatchObject({ state: 'forbidden', sessionId: 'unknown-session' })
    expect(json(unknown).message).toEqual(expect.any(String))
    expect(json(unknown)).not.toHaveProperty('swarmId')
    expect(json(unknown)).not.toHaveProperty('messages')

    const malformed = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=${encodeURIComponent('../etc/passwd')}`)
    expect(malformed.status).toBe(403)
    expect(json(malformed).state).toBe('forbidden')

    const other = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=other-live`)
    expect(other.status).toBe(200)
    expect(json(other)).toEqual({ state: 'no-swarm', sessionId: 'other-live', protocol: 1 })

    const persisted = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=persisted-session`)
    expect(persisted.status).toBe(200)
    expect(json(persisted)).toEqual({ state: 'no-swarm', sessionId: 'persisted-session', protocol: 1 })

    // After a swarm exists, an unrelated live session still gets no-swarm.
    await seed(h)
    expect(json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=other-live`))).toEqual({ state: 'no-swarm', sessionId: 'other-live', protocol: 1 })
  })

  it('returns ready snapshots for the root and member sessions, with no absolute paths', async () => {
    const h = makeHarness({ devMode: true })
    const { childA } = await seed(h)
    await h.service.post({ text: 'hello @worker-a', channel: 'review' }, h.leadExec)
    writeFileSync(join(h.cwd, 'ui.png'), PNG)
    await h.service.update({ screenshots: [{ path: 'ui.png', caption: 'shot' }] }, h.leadExec)

    const rootRes = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`)
    expect(rootRes.status).toBe(200)
    expect(rootRes.headers['content-type']).toContain('application/json')
    expect(rootRes.headers['cache-control']).toBe('no-store')
    expect(rootRes.headers['x-content-type-options']).toBe('nosniff')
    const body = json(rootRes)
    expect(body).toMatchObject({ state: 'ready', protocol: 1, mode: 'full', sessionId: 'root-1', rootSessionId: 'root-1', title: 'API test', status: 'active' })
    expect(body.viewer).toEqual({ kind: 'root', name: 'lead', memberId: 'lead', sessionId: 'root-1', isCoordinator: true })
    expect(body.messages).toHaveLength(1)
    expect(body.members.map((member: any) => member.name)).toEqual(['lead', 'worker-a', 'worker-b'])
    expect(body.screenshots).toHaveLength(1)
    expect(body.dev).toMatchObject({ protocol: 1, dataRoot: 'configured dataDir', messageCount: 1 })
    expect(body.dev.events.length).toBeGreaterThan(0)
    const raw = String(rootRes.body)
    expect(raw).not.toContain(h.cwd)
    expect(raw).not.toContain(h.dataDir)
    expect(raw).not.toContain(h.root)
    expect(raw).not.toContain('ui.png')

    const memberRes = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=${encodeURIComponent(childA)}`)
    expect(memberRes.status).toBe(200)
    const memberBody = json(memberRes)
    expect(memberBody.state).toBe('ready')
    expect(memberBody.swarmId).toBe(body.swarmId)
    expect(memberBody.rootSessionId).toBe('root-1')
    expect(memberBody.viewer).toEqual({ kind: 'member', name: 'worker-a', memberId: 'worker-a', sessionId: childA, isCoordinator: false })
    // Members see the same board as the root.
    expect(memberBody.messages).toEqual(body.messages)
  })

  it('supports etag/unchanged and delta snapshots over HTTP', async () => {
    const h = makeHarness()
    await seed(h)
    await h.service.post({ text: 'first' }, h.leadExec)
    const first = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`))
    expect(first.mode).toBe('full')
    expect(first.etag).toEqual(expect.any(String))

    const unchanged = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&etag=${encodeURIComponent(first.etag)}&since=${first.head}`)
    expect(unchanged.status).toBe(200)
    expect(json(unchanged)).toEqual({ state: 'unchanged', sessionId: 'root-1', revision: first.revision, etag: first.etag, head: first.head })

    await h.service.post({ text: 'second' }, h.leadExec)
    const delta = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&since=${first.head}`)
    const deltaBody = json(delta)
    expect(deltaBody.state).toBe('ready')
    expect(deltaBody.mode).toBe('delta')
    expect(deltaBody.messages.map((message: any) => [message.seq, message.text])).toEqual([[2, 'second']])
    expect(deltaBody.fromSeq).toBe(2)
    expect(deltaBody.toSeq).toBe(2)
    expect(deltaBody.etag).not.toBe(first.etag)

    // A stale etag is never treated as unchanged.
    const stale = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&etag=${encodeURIComponent(first.etag)}&since=${first.head}`))
    expect(stale.state).toBe('ready')
    // Current etag with an older since still returns data.
    const fresh = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1&etag=${encodeURIComponent(deltaBody.etag)}&since=0`))
    expect(fresh.state).toBe('ready')
    expect(fresh.mode).toBe('delta')
  })

  it('hides dev diagnostics unless devMode is enabled', async () => {
    const h = makeHarness({ devMode: false })
    await seed(h)
    const body = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`))
    expect(body.dev).toBeUndefined()
    expect(String(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`)).length).toBeGreaterThan(0)
  })
})

describe('GET /history, /search, /graph', () => {
  it('maps access failures to 403/404 JSON errors and validates parameters', async () => {
    const h = makeHarness()
    for (const endpoint of ['history', 'search', 'graph']) {
      const unknown = await h.invocation(`${SWARM_API_PREFIX}/${endpoint}?sessionId=unknown-session${endpoint === 'search' ? '&q=x' : ''}`)
      expect(unknown.status).toBe(403)
      expect(json(unknown)).toEqual({ ok: false, error: { code: 'forbidden', message: expect.any(String) } })
      const noSwarm = await h.invocation(`${SWARM_API_PREFIX}/${endpoint}?sessionId=other-live${endpoint === 'search' ? '&q=x' : ''}`)
      expect(noSwarm.status).toBe(404)
      expect(json(noSwarm)).toEqual({ ok: false, error: { code: 'no-swarm', message: 'No swarm is associated with this session' } })
    }
    expect((await h.invocation(`${SWARM_API_PREFIX}/history?sessionId=root-1&before=x`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/history?sessionId=root-1&limit=0`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/search?sessionId=root-1`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/search?sessionId=root-1&q=%20%20`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/search?sessionId=root-1&q=${'x'.repeat(201)}`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/search?sessionId=root-1&q=x&limit=0`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=root-1`)).status).toBe(400)
    expect((await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=root-1&id=bad`)).status).toBe(400)
  })

  it('pages history, searches, and graphs over HTTP including from a member session', async () => {
    const h = makeHarness({ maxGraphMessages: 2 })
    const { childA } = await seed(h)
    const texts = ['alpha needle', 'beta needle', 'gamma']
    for (let index = 0; index < texts.length; index += 1) {
      await h.service.post({ text: texts[index]!, to: index === 0 ? ['worker-a'] : ['lead'], channel: index === 0 ? 'review' : 'main' }, h.leadExec)
    }

    const history = await h.invocation(`${SWARM_API_PREFIX}/history?sessionId=root-1&before=3&limit=2`)
    expect(history.status).toBe(200)
    expect(json(history)).toMatchObject({ state: 'ready', sessionId: 'root-1', head: 3, hasMore: false, earliestLoadedSeq: 1 })
    expect(json(history).messages.map((message: any) => message.seq)).toEqual([1, 2])

    const historyMember = await h.invocation(`${SWARM_API_PREFIX}/history?sessionId=${encodeURIComponent(childA)}&limit=1`)
    expect(historyMember.status).toBe(200)
    expect(json(historyMember).messages.map((message: any) => message.seq)).toEqual([3])
    expect(json(historyMember).hasMore).toBe(true)

    const search = await h.invocation(`${SWARM_API_PREFIX}/search?sessionId=root-1&q=NEEDLE&limit=1`)
    expect(search.status).toBe(200)
    expect(json(search)).toMatchObject({ state: 'ready', query: 'NEEDLE', total: 2, truncated: true, head: 3 })
    expect(json(search).messages.map((message: any) => message.seq)).toEqual([2])

    const graph = await h.invocation(`${SWARM_API_PREFIX}/graph?sessionId=${encodeURIComponent(childA)}`)
    expect(graph.status).toBe(200)
    expect(json(graph)).toMatchObject({ state: 'ready', sessionId: childA, head: 3, complete: false, fromSeq: 2, toSeq: 3 })
    expect(json(graph).messages.map((message: any) => message.seq)).toEqual([2, 3])
    expect(json(graph).messages.every((message: any) => typeof message.kind === 'string')).toBe(true)
  })
})

describe('GET /screenshot', () => {
  it('serves copied screenshot bytes with safe headers and 404/403 handling', async () => {
    const h = makeHarness()
    const { childA } = await seed(h)
    writeFileSync(join(h.cwd, 'ui.png'), PNG)
    const update = await h.service.update({ screenshots: [{ path: 'ui.png', caption: 'Overview' }] }, h.leadExec)
    const id = update.screenshots[0]!

    const res = await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=root-1&id=${id}`)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('image/png')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['content-length']).toBe(String(PNG.length))
    expect(Buffer.isBuffer(res.body)).toBe(true)
    expect((res.body as Buffer).equals(PNG)).toBe(true)

    // A member session may fetch its own swarm's screenshot.
    const memberRes = await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=${encodeURIComponent(childA)}&id=${id}`)
    expect(memberRes.status).toBe(200)

    const unknownId = await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=root-1&id=shot-abc-00000000`)
    expect(unknownId.status).toBe(404)
    expect(json(unknownId)).toEqual({ ok: false, error: { code: 'not-found', message: '截图不存在' } })

    const other = await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=other-live&id=${id}`)
    expect(other.status).toBe(404)
    expect(json(other).error.code).toBe('no-swarm')

    const unknown = await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=unknown-session&id=${id}`)
    expect(unknown.status).toBe(403)
    expect(json(unknown).error.code).toBe('forbidden')

    // Missing copied file answers 404 without leaking the path.
    const loc = (await h.store.resolveRoot('root-1'))!.location
    unlinkSync(join(h.store.profileRoot, ...loc.dir.split('/'), 'shots', `${id}.png`))
    const gone = await h.invocation(`${SWARM_API_PREFIX}/screenshot?sessionId=root-1&id=${id}`)
    expect(gone.status).toBe(404)
    expect(String(gone.body)).not.toContain(h.root)
  })
})

describe('cross-swarm isolation', () => {
  it('keeps two root swarms separate and resolves each member session to its own swarm', async () => {
    const h = makeHarness()
    const { childA } = await seed(h)
    const rootOne = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-1`))

    // A second root session with its own swarm in the same data directory.
    const second = await h.store.createSwarm({
      rootSessionId: 'root-2',
      rootCwd: h.cwd,
      title: 'Second swarm',
      goal: 'Isolation check',
      workers: [{ name: 'worker-x', role: 'worker', task: 'X task' }],
      plan: { goal: { title: 'Second swarm', line: 'Isolation check' }, threads: [{ id: 't-main', title: '任务分组', tasks: ['worker-x'] }], tasks: { 'worker-x': 'X task' } },
      channels: [],
    })
    await h.store.bindMemberSession(second.location, 'worker-x', 'child-x')
    await h.store.transact(second.location, (tx) => {
      tx.updateMember('worker-x', { sessionId: 'child-x', status: 'working' })
    })

    const rootTwo = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=root-2`))
    expect(rootTwo.state).toBe('ready')
    expect(rootTwo.swarmId).toBe(second.location.swarmId)
    expect(rootTwo.swarmId).not.toBe(rootOne.swarmId)
    expect(rootTwo.title).toBe('Second swarm')
    expect(rootTwo.messages).toEqual([])

    // root-1's member child still resolves to root-1's swarm, never root-2's.
    const childSnap = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=${encodeURIComponent(childA)}`))
    expect(childSnap.swarmId).toBe(rootOne.swarmId)
    expect(childSnap.rootSessionId).toBe('root-1')

    // The second swarm's member child resolves only to the second swarm.
    const childX = json(await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=child-x`))
    expect(childX.swarmId).toBe(second.location.swarmId)
    expect(childX.viewer.name).toBe('worker-x')

    // A session that is neither mapped nor live gets forbidden, never another swarm.
    const stranger = await h.invocation(`${SWARM_API_PREFIX}/snapshot?sessionId=stranger`)
    expect(stranger.status).toBe(403)
    expect(json(stranger).state).toBe('forbidden')

    // History for root-2 cannot read root-1's board.
    const historyTwo = json(await h.invocation(`${SWARM_API_PREFIX}/history?sessionId=root-2`))
    expect(historyTwo.messages).toEqual([])
  })
})
