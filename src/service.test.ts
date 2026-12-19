import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveConfig, type ResolvedSwarmConfig } from './config.ts'
import { preflight, tempReminder } from './resources.ts'
import {
  SwarmService,
  SwarmToolError,
  buildWorkerBriefing,
  flattenTextBlocks,
  readAgentModel,
  terminalStatusForStopReason,
  type ActivationLike,
  type ActivationSpecLike,
  type AgentRef,
  type AgentsRegistryLike,
  type ScreenshotInput,
  type SubagentResultLike,
  type SubagentsLike,
  type SwarmContextLike,
  type ToolExecLike,
} from './service.ts'
import { SwarmStore, type SwarmState } from './store.ts'
import { snapshotEtag, type SwarmSnapshotReady, type SwarmSnapshotResponse } from './shared/protocol.ts'

// ---------------------------------------------------------------------------
// Fake DSH runtime
// ---------------------------------------------------------------------------

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])

interface FakeActivationEvent {
  childId: string
  name: string
  spec: ActivationSpecLike
  resolve: (result: SubagentResultLike) => void
  reject: (error: unknown) => void
}

class FakeSubagents implements SubagentsLike {
  readonly root: AgentRef
  readonly children = new Map<string, AgentRef>()
  readonly started: ActivationSpecLike[] = []
  readonly activations: FakeActivationEvent[] = []
  readonly interrupts: { sessionId: string; authority: unknown }[] = []
  readonly failFor = new Map<string, Error>()
  readonly nameOverrides = new Map<string, string>()
  capacity: { running: number; limit: number } = { running: 0, limit: 12 }
  interruptError: Error | undefined
  startHook: ((spec: ActivationSpecLike) => Promise<void> | void) | undefined
  private counter = 0

  constructor(root: AgentRef) {
    this.root = root
  }

  async startActivation(spec: ActivationSpecLike): Promise<ActivationLike> {
    this.started.push(spec)
    if (this.startHook !== undefined) await this.startHook(spec)
    const name = spec.name ?? `agent-${this.counter + 1}`
    const failure = this.failFor.get(name)
    if (failure !== undefined) {
      this.failFor.delete(name)
      throw failure
    }
    this.counter += 1
    const childId = `child-${this.counter}-${name}`
    const deferred = Promise.withResolvers<SubagentResultLike>()
    const child: AgentRef = {
      id: childId,
      status: 'running',
      model: { current: () => spec.agentOptions ?? ({ provider: 'deepseek', model: 'deepseek-chat' }) },
    }
    this.children.set(childId, child)
    this.activations.push({ childId, name, spec, resolve: deferred.resolve, reject: deferred.reject })
    return { childId, name, result: deferred.promise }
  }

  rootOf(caller: unknown): AgentRef {
    void caller
    return this.root
  }

  namesOf(caller: unknown): { self: string } {
    const id = (caller as AgentRef).id
    if (id === this.root.id) return { self: 'lead' }
    const override = this.nameOverrides.get(id)
    if (override !== undefined) return { self: override }
    const found = this.activations.find(activation => activation.childId === id)
    return { self: found?.name ?? id }
  }

  capacityOf(): { running: number; limit: number } {
    return this.capacity
  }

  interrupt(sessionId: string, authority: unknown): void {
    this.interrupts.push({ sessionId, authority })
    if (this.interruptError !== undefined) {
      const error = this.interruptError
      this.interruptError = undefined
      throw error
    }
  }

  activationOf(name: string): FakeActivationEvent {
    const found = this.activations.find(activation => activation.name === name)
    if (found === undefined) throw new Error(`no activation for ${name}`)
    return found
  }

  finish(name: string, result: SubagentResultLike): void {
    this.activationOf(name).resolve(result)
  }
}

interface FakeHostOptions {
  rootCwd?: string
  liveSessions?: string[]
  persistedSessions?: string[]
  agents?: AgentsRegistryLike
}

class FakeHost implements SwarmContextLike {
  readonly subagents: FakeSubagents
  readonly root: AgentRef
  readonly logs: string[] = []
  readonly services: Record<string, unknown> = {}
  readonly logger = {
    info: (message: string) => {
      this.logs.push(`info:${message}`)
    },
    warn: (message: string) => {
      this.logs.push(`warn:${message}`)
    },
    error: (message: string) => {
      this.logs.push(`error:${message}`)
    },
  }

  constructor(options: FakeHostOptions = {}) {
    this.root = {
      id: 'root-session-1',
      status: 'running',
      session: { id: 'root-session-1', header: { cwd: options.rootCwd } },
      model: { current: () => ({ provider: 'deepseek', model: 'deepseek-v4' }) },
    }
    this.subagents = new FakeSubagents(this.root)
    const liveSessions = new Set(options.liveSessions ?? ['root-session-1'])
    const persistedSessions = new Set(options.persistedSessions ?? [])
    this.services.agents = options.agents ?? {
      get: (id: string) => (id === this.root.id ? this.root : this.subagents.children.get(id)),
      list: () => [this.root, ...this.subagents.children.values()],
    }
    this.services.sessions = {
      get: (id: string) => (liveSessions.has(id) ? { header: { cwd: options.rootCwd } } : undefined),
    }
    this.services.sessionPersistence = {
      stat: async (id: string) => (persistedSessions.has(id) ? { header: {} } : undefined),
    }
  }

  get(name: string): unknown {
    return this.services[name]
  }
}

// ---------------------------------------------------------------------------
// Harness helpers
// ---------------------------------------------------------------------------

const tempDirs: string[] = []

function makeTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-service-'))
  tempDirs.push(dir)
  return dir
}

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

interface Harness {
  root: string
  cwd: string
  dataDir: string
  config: ResolvedSwarmConfig
  store: SwarmStore
  host: FakeHost
  service: SwarmService
  leadExec: ToolExecLike
  workerExec: (childId: string) => ToolExecLike
  setClock: (value: number) => void
  advance: (delta: number) => void
}

function makeHarness(options: {
  config?: Partial<ResolvedSwarmConfig>
  host?: FakeHostOptions
  clock?: number
  settings?: { roleRoutes(): Promise<Record<string, { provider: string; model: string; reasoningEffort?: string }>> }
  mode?: { isActive(sessionId: string): boolean }
} = {}): Harness {
  const root = makeTemp()
  const cwd = join(root, 'workspace')
  const dataDir = join(root, 'data')
  mkdirSync(cwd, { recursive: true })
  let clock = options.clock ?? 1_000_000
  const config = resolveConfig(
    {
      dataDir,
      maxWorkers: options.config?.maxWorkers ?? 8,
      maxMessageChars: options.config?.maxMessageChars ?? 8000,
      devMode: options.config?.devMode ?? false,
      maxGraphMessages: options.config?.maxGraphMessages ?? 50_000,
      syncFullAccess: options.config?.syncFullAccess,
      minFreeMiB: options.config?.minFreeMiB,
    },
    { env: { DSH_PROFILE: 'test' }, cwd, home: root },
  )
  const host = new FakeHost({ rootCwd: cwd, ...options.host })
  const store = new SwarmStore(config, { now: () => clock, logger: host.logger })
  const service = new SwarmService({
    host,
    config,
    store,
    ...(options.settings === undefined ? {} : { settings: options.settings }),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
  })
  return {
    root,
    cwd,
    dataDir,
    config,
    store,
    host,
    service,
    leadExec: { agent: host.root, signal },
    workerExec: (childId: string) => ({ agent: { id: childId }, signal }),
    setClock: (value: number) => {
      clock = value
    },
    advance: (delta: number) => {
      clock += delta
    },
  }
}

async function waitFor(check: () => boolean | Promise<boolean>, label = 'condition', timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${label}`)
}

const WORKERS = [
  { name: 'worker-a', task: 'Build the parser', role: 'implementer' },
  { name: 'worker-b', task: 'Review the parser', role: 'reviewer' },
]

async function startTwo(h: Harness) {
  return h.service.start({ title: 'Parser work', goal: 'Ship a safe parser', workers: WORKERS }, h.leadExec)
}

function activationChild(h: Harness, name: string): string {
  return h.host.subagents.activationOf(name).childId
}

async function snapshot(h: Harness, sessionId = 'root-session-1'): Promise<SwarmSnapshotResponse> {
  return h.service.snapshot(sessionId)
}

function ready(response: SwarmSnapshotResponse): SwarmSnapshotReady {
  if (response.state !== 'ready') throw new Error(`expected ready, got ${response.state}`)
  return response
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

describe('swarm_start', () => {
  it('launches real spawn subagents in parallel, records members, and returns worker details', async () => {
    const h = makeHarness()
    const result = await startTwo(h)
    expect(result.ok).toBe(true)
    expect(result.started).toBe(2)
    expect(result.failed).toBe(0)
    expect(result.title).toBe('Parser work')
    expect(result.channels).toEqual(['main'])
    expect(result.workers.map(worker => worker.name)).toEqual(['worker-a', 'worker-b'])
    expect(result.workers.every(worker => worker.status === 'working')).toBe(true)
    expect(result.workers.every(worker => typeof worker.sessionId === 'string')).toBe(true)
    expect(result.workers.every(worker => worker.model === 'deepseek/deepseek-chat')).toBe(true)
    expect(result.swarmId).toMatch(/^sw-/)

    // Two parallel activations, both real spawn workers under the lead.
    expect(h.host.subagents.started).toHaveLength(2)
    for (const spec of h.host.subagents.started) {
      expect(spec.provider).toBe('spawn')
      expect(spec.delivery).toBe('parent')
      expect(spec.parent).toBe(h.host.root)
      expect(spec.maxDepth).toBe(1)
      expect(spec.signal).toBe(signal)
      expect(spec.prompt).toHaveLength(1)
      expect(spec.prompt[0]!.type).toBe('text')
    }
    const promptA = h.host.subagents.started.find(spec => spec.name === 'worker-a')!.prompt[0]!.text
    expect(promptA).toContain('worker-a')
    expect(promptA).toContain('Build the parser')
    expect(promptA).toContain('Ship a safe parser')
    expect(promptA).toContain('swarm_post')
    expect(promptA).toContain('swarm_read')
    expect(promptA).toContain('不要调用 swarm_start')
    expect(promptA).toContain('result')

    // Roster, plan and index.
    const snap = ready(await snapshot(h))
    expect(snap.members.map(member => member.name)).toEqual(['lead', 'worker-a', 'worker-b'])
    expect(snap.members[0]).toMatchObject({ isCoordinator: true, role: 'coordinator', sessionId: 'root-session-1', status: 'working' })
    expect(snap.members[1]).toMatchObject({ role: 'implementer', task: 'Build the parser', status: 'working', sessionId: activationChild(h, 'worker-a') })
    expect(snap.plan.goal).toEqual({ title: 'Parser work', line: 'Ship a safe parser' })
    expect(snap.plan.tasks).toEqual({ 'worker-a': 'Build the parser', 'worker-b': 'Review the parser' })
    expect(snap.plan.threads[0]).toMatchObject({ id: 't-main', tasks: ['worker-a', 'worker-b'] })
    expect(snap.viewer).toEqual({ kind: 'root', name: 'lead', memberId: 'lead', sessionId: 'root-session-1', isCoordinator: true })

    // Member child sessions resolve to the same swarm with a member viewer.
    const childA = activationChild(h, 'worker-a')
    const childSnap = ready(await snapshot(h, childA))
    expect(childSnap.swarmId).toBe(snap.swarmId)
    expect(childSnap.rootSessionId).toBe('root-session-1')
    expect(childSnap.viewer).toEqual({ kind: 'member', name: 'worker-a', memberId: 'worker-a', sessionId: childA, isCoordinator: false })
  })

  it('resolves explicit and role-selected DSH model routes and leaves others inherited', async () => {
    const h = makeHarness({
      settings: {
        roleRoutes: async () => ({ implementer: { provider: 'opencode-go', model: 'muse-ember-1.1-free' } }),
      },
    })
    const result = await h.service.start({
      title: 'Model routing',
      goal: 'Route workers to DSH models',
      workers: [
        { name: 'researcher', role: 'researcher', task: 'Search the codebase' },
        { name: 'coder', role: 'Code Implementer', task: 'Write the fix' },
        { name: 'tester', role: 'verifier', task: 'Run the tests' },
        {
          name: 'writer',
          role: 'scribe',
          task: 'Summarize the change',
          model: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
        },
      ],
    }, h.leadExec)
    const specOf = (name: string) => h.host.subagents.started.find(spec => spec.name === name)!
    expect(specOf('researcher').agentOptions).toBeUndefined()
    expect(specOf('tester').agentOptions).toBeUndefined()
    // Role alias "Code Implementer" maps to the implementer role setting.
    expect(specOf('coder').agentOptions).toEqual({ provider: 'opencode-go', model: 'muse-ember-1.1-free' })
    // Explicit worker.model wins over the role setting.
    expect(specOf('writer').agentOptions).toEqual({ provider: 'opencode-go', model: 'deepseek-v4.1-flash' })
    const outcome = (name: string) => result.workers.find(worker => worker.name === name)!
    expect(outcome('researcher')).toMatchObject({ modelSource: 'inherited' })
    expect(outcome('coder')).toMatchObject({
      modelSource: 'role',
      modelRoute: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
    })
    expect(outcome('writer')).toMatchObject({
      modelSource: 'explicit',
      modelRoute: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
    })
  })

  it('protects Hive from stale explicit overrides and keeps unconfigured inheritance in Swarm mode', async () => {
    const muse = { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: 'max' }
    const flash = { provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
    const h = makeHarness({
      settings: { roleRoutes: async () => ({ implementer: muse, scribe: muse }) },
      mode: { isActive: () => true },
    })
    const delegation = await h.service.start({ title: 'Test', goal: 'Delegate' }, h.leadExec)
    const result = await h.service.start({
      title: 'Keep Hive routes',
      goal: 'Respect each role in Swarm mode',
      workers: [
        { name: 'researcher', role: 'researcher', task: 'Search', model: flash },
        { name: 'coder', role: 'Code Implementer', task: 'Implement' },
        { name: 'writer', role: 'scribe', task: 'Write', model: flash },
      ],
    }, h.workerExec(delegation.workers[0]!.sessionId!))
    expect(h.host.subagents.started.slice(1).map(spec => spec.agentOptions)).toEqual([{provider:'deepseek',model:'deepseek-v4'}, muse, muse])
    expect(result.workers.map(worker => worker.modelSource)).toEqual(['inherited', 'role', 'role'])
    expect(result.warning).toContain('writer')
  })

  it('does not silently inherit on an unreadable settings file', async () => {
    const h = makeHarness({ settings: { roleRoutes: async () => { throw new Error('invalid JSON') } } })
    await expect(h.service.start({ title: 'Test', goal: 'Test', workers: WORKERS }, h.leadExec)).rejects.toThrow('无法读取 Hive')
    expect(h.host.subagents.started).toHaveLength(0)
  })

  it('detects host route mismatch and requests interruption of that child only', async () => {
    const h = makeHarness({
      host: { agents: { get: id => ({ id, model: { current: () => ({ provider: 'p', model: 'actual' }) } }), list: () => [] } },
      settings: { roleRoutes: async () => ({ scribe: { provider: 'p', model: 'requested' }, general: { provider: 'p', model: 'actual' } }) },
    })
    const result = await h.service.start({ title: 'Test', goal: 'Test', workers: [
      { name: 'one', role: 'scribe', task: 'Write' }, { name: 'two', role: 'general', task: 'Check' },
    ] }, h.leadExec)
    expect(h.host.subagents.interrupts.map(i => i.sessionId)).toEqual([result.workers[0].sessionId])
    expect(result.warning).toContain('模型不一致')
  })

  it('returns Hive role settings and replacement options outside native tool defaults', async () => {
    const settings = {
      roleRoutes: async () => ({ reviewer: { provider: 'p', model: 'review', reasoningEffort: 'high' } }),
      snapshot: async () => ({
        ok: true, state: 'ready', sessionId: 'lead', inherited: null, roleKeys: ['reviewer', 'scribe'],
        settings: { roles: {} }, catalog: { default: null, failures: [], groups: [
          { id: 'p', name: 'Provider', models: [{ id: 'review', name: 'Review' }, { id: 'alternative', name: 'Alt', reasoning: { efforts: [{ id: 'low', name: 'Low' }] } }] },
        ] },
      } as const),
    }
    const h = makeHarness({ settings })
    const result = await h.service.models(h.leadExec)
    expect(result.roles.reviewer).toMatchObject({ model: 'review', reasoningEffort: 'high' })
    expect(result.roles.scribe).toBe('inherit')
    expect(result.candidates[0].models[1]).toEqual({ model: 'alternative', efforts: ['default', 'low'] })
    await expect(h.service.models(h.workerExec('worker'))).rejects.toThrow('只能由 lead')
  })

  it('checks the catalog and accepts an explicitly chosen default without changing other roles', async () => {
    const routes = { researcher: { provider: 'p', model: 'kimi-k3.1-pro' }, general: { provider: 'p', model: 'other' } }
    const settings = {
      roleRoutes: async () => routes,
      snapshot: async () => ({
        ok: true, state: 'ready', sessionId: 'lead', inherited: null, roleKeys: [],
        settings: { roles: routes },
        catalog: { default: null, failures: [], groups: [{ id: 'p', name: 'P', models: [{ id: 'alt', name: 'Alt' }] }] },
      } as const),
    }
    const h = makeHarness({ settings })
    const request = {
      title: 'Substitution', goal: 'Check default', avoidModel: 'K3.1pro',
      workers: [{ name: 'one', task: 'Search', role: 'researcher' },
        { name: 'two', task: 'Other', role: 'general', model: routes.researcher }],
    }
    const replacement = { provider: 'p', model: 'alt', reasoningEffort: 'default' }
    await expect(h.service.start({ ...request, replacement: { ...replacement, model: 'missing' } }, h.leadExec)).rejects.toThrow('目录')
    await expect(h.service.start({ ...request, replacement: { ...replacement, reasoningEffort: 'high' } }, h.leadExec)).rejects.toThrow('思考强度')
    expect(h.host.subagents.started).toHaveLength(0)
    await h.service.start({ ...request, replacement }, h.leadExec)
    expect(h.host.subagents.started.map(spec => spec.agentOptions)).toEqual([{ provider: 'p', model: 'alt' }, routes.general])
  })

  it('requires the replacement and its effort before starting any worker, then replaces only matching models', async () => {
    const kimi = { provider: 'opencode-go', model: 'kimi-k3.1-pro', reasoningEffort: 'low' }
    const muse = { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: 'max' }
    const routes = { researcher: kimi, reviewer: { ...kimi, reasoningEffort: 'high' }, implementer: muse }
    const h = makeHarness({
      settings: { roleRoutes: async () => routes },
      mode: { isActive: () => true },
    })
    const request = {
      title: 'Avoid Kimi',
      goal: 'Use one replacement across every affected role',
      avoidModel: kimi.model,
      workers: [
        { name: 'researcher', role: 'researcher', task: 'Search' },
        { name: 'reviewer', role: 'reviewer', task: 'Review' },
        { name: 'coder', role: 'implementer', task: 'Implement' },
      ],
    }
    const alternate = { provider: 'opencode-go', model: 'glm-5.3' }
    await expect(h.service.start(request, h.leadExec)).rejects.toThrow()
    await expect(h.service.start({ ...request, replacement: alternate as never }, h.leadExec)).rejects.toThrow()
    await expect(h.service.start({ ...request, replacement: kimi }, h.leadExec)).rejects.toThrow()
    expect(h.host.subagents.started).toHaveLength(0)
    const replacement = { ...alternate, reasoningEffort: 'medium' }
    const delegation = await h.service.start({ ...request, replacement }, h.leadExec)
    await h.service.start({ title: request.title, goal: request.goal, workers: request.workers }, h.workerExec(delegation.workers[0]!.sessionId!))
    expect(h.host.subagents.started.slice(1).map(spec => spec.agentOptions)).toEqual([replacement, replacement, muse])
    expect(routes.researcher.model).toBe('kimi-k3.1-pro')
    expect(routes.reviewer.reasoningEffort).toBe('high')
  })

  it('keeps role-model routing outside Swarm mode when mode is inactive', async () => {
    const h = makeHarness({
      settings: { roleRoutes: async () => ({ implementer: { provider: 'opencode-go', model: 'muse-ember-1.1-free' } }) },
      mode: { isActive: () => false },
    })
    const result = await h.service.start({
      title: 'Normal mode',
      goal: 'Keep role settings outside Swarm mode',
      workers: [{ name: 'coder', role: 'implementer', task: 'Implement' }],
    }, h.leadExec)
    expect(h.host.subagents.started[0]!.agentOptions).toEqual({ provider: 'opencode-go', model: 'muse-ember-1.1-free' })
    expect(result.workers[0]).toMatchObject({ modelSource: 'role' })
    expect(result.warning).toBeUndefined()
  })

  it('passes role and explicit reasoning efforts to worker agentOptions', async () => {
    const h = makeHarness({
      settings: {
        roleRoutes: async () => ({
          implementer: { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: 'high' },
        }),
      },
    })
    const result = await h.service.start({
      title: 'Effort routing',
      goal: 'Pass preset efforts to workers',
      workers: [
        { name: 'coder', role: 'implementer', task: 'Implement' },
        {
          name: 'writer',
          role: 'scribe',
          task: 'Write',
          model: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
        },
        { name: 'researcher', role: 'researcher', task: 'Search' },
      ],
    }, h.leadExec)
    const specOf = (name: string) => h.host.subagents.started.find(spec => spec.name === name)!
    expect(specOf('coder').agentOptions).toEqual({
      provider: 'opencode-go',
      model: 'muse-ember-1.1-free',
      reasoningEffort: 'high',
    })
    expect(specOf('writer').agentOptions).toEqual({
      provider: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      reasoningEffort: 'max',
    })
    expect(specOf('researcher').agentOptions).toBeUndefined()
    expect(result.workers.find(worker => worker.name === 'coder')).toMatchObject({
      modelSource: 'role',
      modelRoute: { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: 'high' },
    })
    expect(result.workers.find(worker => worker.name === 'writer')).toMatchObject({
      modelSource: 'explicit',
      modelRoute: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' },
    })
  })

  it('rejects malformed explicit worker model routes before creating a swarm', async () => {
    const h = makeHarness()
    await expect(h.service.start({
      title: 'Bad model',
      goal: 'Reject invalid model',
      workers: [{ name: 'worker-a', task: 't', model: { provider: '', model: 'x' } }],
    }, h.leadExec)).rejects.toThrow(/workers\[0\]\.model/)
    await expect(h.service.start({
      title: 'Bad model',
      goal: 'Reject invalid model',
      workers: [{ name: 'worker-a', task: 't', model: 'opencode-go/muse-ember-1.1-free' as never }],
    }, h.leadExec)).rejects.toThrow(/workers\[0\]\.model/)
    await expect(h.service.start({
      title: 'Bad model',
      goal: 'Reject invalid effort',
      workers: [{ name: 'worker-a', task: 't', model: { provider: 'opencode-go', model: 'm', reasoningEffort: '' } }],
    }, h.leadExec)).rejects.toThrow(/workers\[0\]\.model/)
    await expect(h.service.start({
      title: 'Bad model',
      goal: 'Reject non-string effort',
      workers: [{ name: 'worker-a', task: 't', model: { provider: 'opencode-go', model: 'm', reasoningEffort: 7 as never } }],
    }, h.leadExec)).rejects.toThrow(/workers\[0\]\.model/)
    expect((await snapshot(h)).state).toBe('no-swarm')
  })

  it('rejects callers that are not the live root lead', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    await expect(h.service.start({ title: 'Other', goal: 'Other', workers: [{ name: 'worker-c', task: 'C' }] }, h.workerExec(childA)))
      .rejects.toThrow(/只能由 lead/)
    await expect(h.service.update({ title: 'x' }, h.workerExec(childA))).rejects.toThrow(/swarm_update 只能由 lead/)
    await expect(h.service.stop({}, h.workerExec(childA))).rejects.toThrow(/swarm_stop 只能由 lead/)

    // A nested subagent of a worker is not a swarm member.
    h.host.subagents.nameOverrides.set('nested-1', 'worker-a/helper')
    await expect(h.service.post({ text: 'hi' }, h.workerExec('nested-1'))).rejects.toThrow(/不是当前 swarm 的成员/)
  })

  it('rejects missing exec.agent with a context error', async () => {
    const h = makeHarness()
    await expect(h.service.start({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }] }, { agent: undefined, signal }))
      .rejects.toMatchObject({ name: 'SwarmToolError', code: 'context' })
    await expect(h.service.post({ text: 'x' }, { agent: undefined, signal })).rejects.toMatchObject({ code: 'context' })
  })

  it('validates workers, channels, threads and phase before creating a swarm', async () => {
    const h = makeHarness({ config: { maxWorkers: 2 } })
    const bad = async (input: Parameters<SwarmService['start']>[0], pattern: RegExp) => {
      await expect(h.service.start(input, h.leadExec)).rejects.toThrow(pattern)
    }
    await bad({ title: 'T', goal: 'G', workers: [] }, /至少需要 1 个/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'lead', task: 't' }] }, /无效的 worker 名称/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'Worker-A', task: 't' }] }, /无效的 worker 名称/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }, { name: 'a', task: 't2' }] }, /重复/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }, { name: 'b', task: 't' }, { name: 'c', task: 't' }] }, /超过上限 2/)
    await bad({ title: '   ', goal: 'G', workers: [{ name: 'a', task: 't' }] }, /title 不能为空/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: '  ' }] }, /task 不能为空/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }], channels: ['Bad Channel'] }, /无效的 channel/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }], threads: [{ title: 'x', tasks: ['ghost'] }] }, /未知成员「ghost」/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }], phase: { label: 'p', index: 2, total: 2 } }, /index 必须小于/)
    await bad({ title: 'T', goal: 'G', workers: [{ name: 'a', task: 't' }], phase: { label: '', index: 0, total: 2 } }, /phase\.label/)
    // Nothing was created by any rejected call.
    expect(h.host.subagents.started).toHaveLength(0)
    expect((await snapshot(h)).state).toBe('no-swarm')
  })

  it('maps threads, phase and channels into the plan and roster', async () => {
    const h = makeHarness()
    const result = await h.service.start({
      title: 'Parser work',
      goal: 'Ship a safe parser',
      workers: WORKERS,
      threads: [
        { id: 'build', title: 'Build', goal: 'Parser code', tasks: ['worker-a'] },
        { title: 'Verify', tasks: ['worker-b'] },
      ],
      phase: { label: '调研', index: 0, total: 3 },
      channels: ['review', 'review', 'main'],
    }, h.leadExec)
    expect(result.channels).toEqual(['main', 'review'])
    const snap = ready(await snapshot(h))
    expect(snap.plan.phase).toEqual({ label: '调研', index: 0, total: 3 })
    expect(snap.plan.threads.map(thread => [thread.id, thread.title, thread.tasks])).toEqual([
      ['build', 'Build', ['worker-a']],
      ['t-2', 'Verify', ['worker-b']],
    ])
    expect(snap.members.find(member => member.name === 'worker-a')?.threadId).toBe('build')
    expect(snap.channels).toEqual(['main', 'review'])
  })

  it('rejects an early capacity shortfall without creating a swarm', async () => {
    const h = makeHarness()
    h.host.subagents.capacity = { running: 11, limit: 12 }
    await expect(startTwo(h)).rejects.toThrow(/并发容量上限为 12/)
    expect(h.host.subagents.started).toHaveLength(0)
    expect((await snapshot(h)).state).toBe('no-swarm')
  })

  it('surfaces an activation rejection caused by capacity to the model while keeping the launched worker', async () => {
    const h = makeHarness()
    const capacityError = Object.assign(new Error('subagent capacity reached (ACTIVATION_LIMIT_REACHED)'), { code: 'ACTIVATION_LIMIT_REACHED' })
    h.host.subagents.failFor.set('worker-b', capacityError)
    await expect(startTwo(h)).rejects.toMatchObject({ name: 'SwarmToolError', code: 'capacity' })
    const snap = ready(await snapshot(h))
    const byName = Object.fromEntries(snap.members.map(member => [member.name, member]))
    expect(byName['worker-a']?.status).toBe('working')
    expect(byName['worker-b']?.status).toBe('failed')
    expect(byName['worker-b']?.error).toContain('capacity')
    expect(snap.messages.some(message => message.kind === 'system' && message.text.includes('worker-b') && message.text.includes('启动失败'))).toBe(true)
  })

  it('marks one failed start and continues with the remaining workers', async () => {
    const h = makeHarness()
    h.host.subagents.failFor.set('worker-b', new Error('provider exploded at C:\\secret\\path\\key.txt'))
    const result = await startTwo(h)
    expect(result.ok).toBe(true)
    expect(result.started).toBe(1)
    expect(result.failed).toBe(1)
    expect(result.warning).toContain('1 个 worker 启动失败')
    const failed = result.workers.find(worker => worker.name === 'worker-b')
    expect(failed?.status).toBe('failed')
    expect(failed?.error).toContain('provider exploded')
    // Machine paths are scrubbed from stored errors and system notices.
    expect(failed?.error).not.toContain('C:\\secret\\path\\key.txt')
    const snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-b')?.status).toBe('failed')
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('working')
    const notice = snap.messages.find(message => message.kind === 'system')
    expect(notice?.text).toContain('成员 worker-b 启动失败')
    expect(notice?.text).not.toContain('C:\\secret')
  })

  it('throws when no worker could be started and avoids a second active swarm while members run', async () => {
    const h = makeHarness()
    h.host.subagents.failFor.set('worker-a', new Error('spawn unavailable'))
    h.host.subagents.failFor.set('worker-b', new Error('spawn unavailable'))
    await expect(startTwo(h)).rejects.toMatchObject({ code: 'start-failed' })
    const snap = ready(await snapshot(h))
    expect(snap.members.filter(member => member.name !== 'lead').every(member => member.status === 'failed')).toBe(true)

    // No active members remain → a fresh start is allowed and archives the old one.
    const second = await h.service.start({ title: 'Second', goal: 'Try again', workers: [{ name: 'worker-c', task: 'C' }] }, h.leadExec)
    expect(second.swarmId).not.toBe(snap.swarmId)
    const old = await h.store.resolveRoot('root-session-1')
    expect(old?.location.swarmId).toBe(second.swarmId)
    const archived = await h.service.snapshot('root-session-1')
    expect(archived.state).toBe('ready')
  })

  it('rejects a second start while the current swarm still has active members', async () => {
    const h = makeHarness()
    await startTwo(h)
    await expect(startTwo(h)).rejects.toMatchObject({ code: 'conflict' })
    await expect(startTwo(h)).rejects.toThrow(/swarm_stop/)
  })
})

// ---------------------------------------------------------------------------
// Post / read
// ---------------------------------------------------------------------------

describe('swarm_post and swarm_read', () => {
  it('resolves recipients from `to` and @mentions, stores structured targets, and tracks unread', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const childB = activationChild(h, 'worker-b')

    // Lead mentions worker-a directly.
    const leadPost = await h.service.post({ text: 'Start with @worker-a please', channel: 'review' }, h.leadExec)
    expect(leadPost).toMatchObject({ ok: true, seq: 1, head: 1, to: ['worker-a'], broadcast: false, channel: 'review' })

    // worker-b broadcasts to all.
    const broadcast = await h.service.post({ text: 'FYI @all', to: ['all'] }, h.workerExec(childB))
    expect(broadcast).toMatchObject({ seq: 2, to: [], broadcast: true })

    // worker-a posts to lead with explicit recipients.
    const toLead = await h.service.post({ text: 'Need input', to: ['lead'] }, h.workerExec(childA))
    expect(toLead).toMatchObject({ seq: 3, to: ['lead'], broadcast: false })

    // Unaddressed progress post.
    const unaddressed = await h.service.post({ text: 'progress' }, h.workerExec(childA))
    expect(unaddressed).toMatchObject({ seq: 4, to: [], broadcast: false })

    const snap = ready(await snapshot(h))
    expect(snap.messages.map(message => [message.seq, message.agent, message.to, message.broadcast, message.channel, message.kind])).toEqual([
      [1, 'lead', ['worker-a'], false, 'review', 'post'],
      [2, 'worker-b', [], true, 'main', 'post'],
      [3, 'worker-a', ['lead'], false, 'main', 'post'],
      [4, 'worker-a', [], false, 'main', 'post'],
    ])
    expect(snap.channels).toEqual(['main', 'review'])
    const unread = Object.fromEntries(snap.members.map(member => [member.name, member.unread]))
    // lead: seq 3 direct + seq 2 broadcast = 2
    expect(unread.lead).toBe(2)
    // worker-a: seq 1 direct + seq 2 broadcast = 2 (seq 4 is own)
    expect(unread['worker-a']).toBe(2)
    // worker-b: seq 2 is own; no other addressed message = 0
    expect(unread['worker-b']).toBe(0)

    // Read advances only the caller's cursor.
    const readA = await h.service.read({}, h.workerExec(childA))
    expect(readA.messages.map(message => message.seq)).toEqual([1, 2])
    expect(readA.readThrough).toBe(4)
    expect(readA.counts).toEqual({ total: 2, returned: 2, remaining: 0 })
    const secondReadA = await h.service.read({ limit: 50 }, h.workerExec(childA))
    expect(secondReadA.messages).toEqual([])
    expect(secondReadA.readThrough).toBe(4)
    const afterA = ready(await snapshot(h))
    expect(afterA.members.find(member => member.name === 'worker-a')?.unread).toBe(0)
    expect(afterA.members.find(member => member.name === 'lead')?.unread).toBe(2)

    // Lead inbox: worker-a's direct + broadcast, as a result-like message would be.
    const readLead = await h.service.read({ limit: 1 }, h.leadExec)
    expect(readLead.messages.map(message => message.seq)).toEqual([2])
    expect(readLead.readThrough).toBe(2)
    expect(readLead.counts).toEqual({ total: 2, returned: 1, remaining: 1 })
    const readLead2 = await h.service.read({}, h.leadExec)
    expect(readLead2.messages.map(message => message.seq)).toEqual([3])
    expect(readLead2.readThrough).toBe(4)
  })

  it('rejects empty, oversized, unknown-recipient, bad-channel and non-member posts', async () => {
    const h = makeHarness({ config: { maxMessageChars: 200 } })
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    await expect(h.service.post({ text: '   ' }, h.leadExec)).rejects.toMatchObject({ code: 'invalid-argument' })
    await expect(h.service.post({ text: 'x'.repeat(201) }, h.leadExec)).rejects.toThrow(/超过 200 字符上限/)
    await expect(h.service.post({ text: 'hi', to: ['ghost'] }, h.leadExec)).rejects.toMatchObject({ code: 'invalid-recipient' })
    await expect(h.service.post({ text: 'hi', to: ['ghost'] }, h.leadExec)).rejects.toThrow(/当前成员：lead、worker-a、worker-b/)
    await expect(h.service.post({ text: 'hi', channel: 'Bad Channel' }, h.leadExec)).rejects.toThrow(/无效的 channel/)
    await expect(h.service.post({ text: 'hi' }, h.workerExec('not-a-member'))).rejects.toMatchObject({ code: 'forbidden' })
    // System kind cannot be selected by the caller: the stored kind is always post.
    const posted = await h.service.post({ text: 'plain', kind: 'system' } as unknown as { text: string }, h.leadExec)
    expect(posted.ok).toBe(true)
    const snap = ready(await snapshot(h))
    expect(snap.messages[0]?.kind).toBe('post')
    // Limit validation on read.
    await expect(h.service.read({ limit: 0 }, h.workerExec(childA))).rejects.toMatchObject({ code: 'invalid-argument' })
    await expect(h.service.read({ limit: 2.5 }, h.workerExec(childA))).rejects.toMatchObject({ code: 'invalid-argument' })
  })

  it('caps read limits and handles messages addressed to a worker after it read everything', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    await h.service.post({ text: 'one', to: ['worker-a'] }, h.leadExec)
    const capped = await h.service.read({ limit: 500 }, h.workerExec(childA))
    expect(capped.messages).toHaveLength(1)
    expect(capped.readThrough).toBe(1)
    // A later message arrives after the cursor was at head.
    await h.service.post({ text: 'two', to: ['worker-a'] }, h.leadExec)
    const next = await h.service.read({}, h.workerExec(childA))
    expect(next.messages.map(message => message.text)).toEqual(['two'])
    expect(next.readThrough).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// Update / stop
// ---------------------------------------------------------------------------

describe('swarm_update', () => {
  it('updates title, goal, phase and threads, merging worker task text', async () => {
    const h = makeHarness()
    await startTwo(h)
    const result = await h.service.update({
      title: 'Parser v2',
      goal: 'Ship a parser with tests',
      phase: { label: '实现', index: 1, total: 3 },
      threads: [{ id: 'impl', title: '实现', tasks: ['worker-a'] }],
    }, h.leadExec)
    expect(result.ok).toBe(true)
    expect(result.updated).toEqual(['title', 'goal', 'phase', 'threads'])
    expect(result.head).toBe(0)
    const snap = ready(await snapshot(h))
    expect(snap.title).toBe('Parser v2')
    expect(snap.plan.goal).toEqual({ title: 'Parser v2', line: 'Ship a parser with tests' })
    expect(snap.plan.phase).toEqual({ label: '实现', index: 1, total: 3 })
    expect(snap.plan.tasks).toEqual({ 'worker-a': 'Build the parser', 'worker-b': 'Review the parser' })
    expect(snap.plan.threads.map(thread => [thread.id, thread.tasks])).toEqual([
      ['impl', ['worker-a']],
      ['t-main', ['worker-b']],
    ])
    expect(snap.members.find(member => member.name === 'worker-a')?.threadId).toBe('impl')
    expect(snap.members.find(member => member.name === 'worker-b')?.threadId).toBe('t-main')
    expect(snap.summary.phase).toEqual({ label: '实现', index: 1, total: 3 })
  })

  it('rejects unknown thread members, empty updates, and invalid status', async () => {
    const h = makeHarness()
    await startTwo(h)
    await expect(h.service.update({}, h.leadExec)).rejects.toMatchObject({ code: 'invalid-argument' })
    await expect(h.service.update({ threads: [{ title: 'x', tasks: ['ghost'] }] }, h.leadExec)).rejects.toThrow(/未知成员/)
    await expect(h.service.update({ status: 'stopped' as unknown as 'completed' }, h.leadExec)).rejects.toThrow(/swarm_stop/)
    await expect(h.service.update({ phase: { label: 'p', index: 0, total: 0 } }, h.leadExec)).rejects.toThrow(/phase\.total/)
  })

  it('copies validated screenshots into the data directory and never exposes their source path', async () => {
    const h = makeHarness()
    await startTwo(h)
    writeFileSync(join(h.cwd, 'ui.png'), PNG)
    mkdirSync(join(h.cwd, 'nested'), { recursive: true })
    writeFileSync(join(h.cwd, 'nested', 'detail.jpg'), JPEG)

    const result = await h.service.update({
      screenshots: [
        { path: 'ui.png', caption: 'Overview' },
        { path: join(h.cwd, 'nested', 'detail.jpg') },
      ],
    }, h.leadExec)
    expect(result.updated).toEqual(['screenshots'])
    expect(result.screenshots).toHaveLength(2)
    expect(result.screenshots.every(id => /^shot-/.test(id))).toBe(true)

    const snap = ready(await snapshot(h))
    expect(snap.screenshots.map(shot => shot.caption)).toEqual(['Overview', ''])
    expect(snap.screenshots.every(shot => shot.seq === 0 && typeof shot.time === 'number')).toBe(true)
    const serialized = JSON.stringify(snap)
    expect(serialized).not.toContain(h.cwd)
    expect(serialized).not.toContain(h.dataDir)
    expect(serialized).not.toContain('ui.png')
    expect(serialized).not.toContain('detail.jpg')

    // Screenshot bytes are served by id through the access-checked service.
    const access = await h.service.access('root-session-1')
    expect(access.state).toBe('ready')
    if (access.state !== 'ready') return
    const png = await h.service.screenshot(access, result.screenshots[0]!)
    expect(png?.contentType).toBe('image/png')
    expect(png?.bytes.equals(PNG)).toBe(true)
    const jpg = await h.service.screenshot(access, result.screenshots[1]!)
    expect(jpg?.contentType).toBe('image/jpeg')
    // Screenshots are copied into shots/ inside the swarm directory.
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    const absDir = join(h.store.profileRoot, ...loc.dir.split('/'))
    expect(existsSync(join(absDir, 'shots', `${result.screenshots[0]}.png`))).toBe(true)
    expect(existsSync(join(absDir, 'shots', `${result.screenshots[1]}.jpg`))).toBe(true)
  })

  it('rejects screenshots outside the workspace, with wrong magic, or missing files without changing state', async () => {
    const h = makeHarness()
    await startTwo(h)
    const outside = join(h.root, 'outside.png')
    writeFileSync(outside, PNG)
    writeFileSync(join(h.cwd, 'fake.png'), Buffer.from('not an image'))
    writeFileSync(join(h.cwd, 'note.txt'), PNG)
    const rejects = async (shots: ScreenshotInput[], pattern: RegExp) => {
      await expect(h.service.update({ screenshots: shots }, h.leadExec)).rejects.toThrow(pattern)
    }
    await rejects([{ path: outside }], /工作目录或 swarm 数据目录/)
    await rejects([{ path: '../outside.png' }], /工作目录或 swarm 数据目录/)
    await rejects([{ path: 'fake.png' }], /内容与扩展名/)
    await rejects([{ path: 'note.txt' }], /仅支持/)
    await rejects([{ path: 'missing.png' }], /不存在/)
    await rejects([{ path: 'ui-ok.png' }], /不存在/)
    const snap = ready(await snapshot(h))
    expect(snap.screenshots).toEqual([])
    expect(snap.messages).toEqual([])
  })

  it('sets status to completed (coordinator done) and can reopen to active', async () => {
    const h = makeHarness()
    await startTwo(h)
    const completed = await h.service.update({ status: 'completed' }, h.leadExec)
    expect(completed.status).toBe('completed')
    const snap = ready(await snapshot(h))
    expect(snap.status).toBe('completed')
    expect(snap.members.find(member => member.isCoordinator)?.status).toBe('done')
    const reopened = await h.service.update({ status: 'active' }, h.leadExec)
    expect(reopened.status).toBe('active')
    const snap2 = ready(await snapshot(h))
    expect(snap2.members.find(member => member.isCoordinator)?.status).toBe('working')
  })
})

describe('swarm_wait', () => {
  it('stays parked for an idle hour and still wakes on input', async () => {
    const h = makeHarness()
    await startTwo(h)
    const nextStep: string[] = []
    Object.assign(h.host.root, { inbox: { nextStep } })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    try {
      const resumed = vi.fn()
      const waiting = h.service.wait(h.leadExec).then(result => {
        resumed(result.reason)
        return result
      })
      await new Promise(resolve => setImmediate(resolve))
      await vi.advanceTimersByTimeAsync(3_600_000)
      expect(resumed).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
      nextStep.push('save progress')
      h.service.handleInboxInserted(h.host.root.id)
      await vi.advanceTimersByTimeAsync(500)
      expect((await waiting).reason).toBe('input')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits through unrelated work and wakes on a lead message without consuming it', async () => {
    const h = makeHarness()
    await startTwo(h)
    const worker = h.workerExec(activationChild(h, 'worker-a'))
    await expect(h.service.wait(worker)).rejects.toThrow('只能由 lead')
    const pending = h.service.wait(h.leadExec)
    await h.service.post({ text: 'for peer', to: ['worker-b'] }, worker)
    await h.service.post({ text: 'need decision', to: ['lead'] }, worker)
    expect((await pending).reason).toBe('message')
    expect((await h.service.read({}, h.leadExec)).messages.map(m => m.text)).toEqual(['need decision'])
    const settled = h.service.wait(h.leadExec)
    await new Promise(resolve => setImmediate(resolve))
    h.host.subagents.finish('worker-a', { output: [], stopReason: 'completed' })
    expect((await settled).reason).toBe('settled')
  })
  it('cancels only the wait and handles stop and disposal', async () => {
    const h = makeHarness()
    await startTwo(h)
    const controller = new AbortController()
    const pending = h.service.wait({ agent: h.host.root, signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toThrow('已取消等待')
    expect(h.host.subagents.interrupts).toHaveLength(0)
    const stopped = h.service.wait(h.leadExec)
    await h.service.stop({}, h.leadExec)
    expect((await stopped).reason).toBe('stopped')
    h.service.dispose()
    await expect(h.service.wait(h.leadExec)).rejects.toThrow('已取消等待')
  })
  it('hands control back for queued user input', async () => {
    const h = makeHarness()
    await startTwo(h)
    const nextStep: string[] = []
    Object.assign(h.host.root, { inbox: { nextStep } })
    const waiting = h.service.wait(h.leadExec)
    await new Promise(resolve => setImmediate(resolve))
    nextStep.push('user')
    h.service.handleInboxInserted(h.host.root.id)
    expect((await waiting).reason).toBe('input')
    expect(h.host.subagents.interrupts).toHaveLength(0)
  })
})

describe('swarm_stop', () => {
  it('interrupts active workers, marks nonterminal members stopped, and posts one system notice', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const childB = activationChild(h, 'worker-b')
    // worker-a finishes naturally before the stop.
    await h.service.finalizeMember({ location: (await h.store.resolveRoot('root-session-1'))!.location, memberName: 'worker-a', sessionId: childA, stopReason: 'completed', output: [{ type: 'text', text: 'A done' }] })
    h.advance(500)

    const stopped = await h.service.stop({ reason: '需求变更' }, h.leadExec)
    expect(stopped.ok).toBe(true)
    expect(stopped.status).toBe('stopped')
    expect(stopped.stopped).toEqual(['worker-b'])
    expect(stopped.alreadyStopped).toBe(false)
    expect(stopped.interruptErrors).toEqual([])
    expect(stopped.counts).toMatchObject({ workers: 2, done: 1, stopped: 1, active: 0 })
    // Only the still-active worker was interrupted, with ancestor authority.
    expect(h.host.subagents.interrupts).toEqual([{ sessionId: childB, authority: { kind: 'ancestor', agent: h.host.root } }])

    const snap = ready(await snapshot(h))
    expect(snap.status).toBe('stopped')
    expect(snap.members.map(member => [member.name, member.status])).toEqual([
      ['lead', 'stopped'],
      ['worker-a', 'done'],
      ['worker-b', 'stopped'],
    ])
    const stopNotices = snap.messages.filter(message => message.kind === 'system')
    expect(stopNotices).toHaveLength(1)
    expect(stopNotices[0]?.text).toBe('Swarm 已停止：需求变更')
    expect(stopNotices[0]?.agent).toBe('system')
    expect(stopNotices[0]?.to).toEqual([])
    expect(stopNotices[0]?.broadcast).toBe(false)

    // Idempotent repeat: no duplicate notice, no new interrupt.
    const before = snap.head
    const again = await h.service.stop({}, h.leadExec)
    expect(again.alreadyStopped).toBe(true)
    expect(again.stopped).toEqual([])
    expect(again.head).toBe(before)
    expect(h.host.subagents.interrupts).toHaveLength(1)
    expect(ready(await snapshot(h)).messages.filter(message => message.kind === 'system')).toHaveLength(1)
  })

  it('records interrupt failures without failing the stop', async () => {
    const h = makeHarness()
    await startTwo(h)
    h.host.subagents.interruptError = new Error('target already gone')
    const stopped = await h.service.stop({}, h.leadExec)
    expect(stopped.ok).toBe(true)
    expect(stopped.stopped).toEqual(['worker-a', 'worker-b'])
    expect(stopped.interruptErrors).toHaveLength(1)
    expect(stopped.interruptErrors[0]?.message).toContain('target already gone')
    // Default reason is used when none is provided.
    const snap = ready(await snapshot(h))
    expect(snap.messages.some(message => message.text === 'Swarm 已停止：lead 请求停止')).toBe(true)
  })

  it('rejects a stop reason that is too long', async () => {
    const h = makeHarness()
    await startTwo(h)
    await expect(h.service.stop({ reason: 'x'.repeat(201) }, h.leadExec)).rejects.toMatchObject({ code: 'invalid-argument' })
  })

  it('interrupts a worker whose child id appears after a concurrent stop', async () => {
    const h = makeHarness()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let hookCalls = 0
    h.host.subagents.startHook = async () => {
      hookCalls += 1
      await gate
    }
    const startPromise = h.service.start({ title: 'Race', goal: 'Stop during startup', workers: [{ name: 'worker-a', task: 'A' }] }, h.leadExec)
    await waitFor(() => hookCalls === 1, 'activation request in flight')

    // The lead stops the swarm while the activation is still being established.
    const stopped = await h.service.stop({ reason: 'cancel during startup' }, h.leadExec)
    expect(stopped.stopped).toEqual(['worker-a'])
    expect(stopped.counts).toMatchObject({ workers: 1, stopped: 1, active: 0 })
    expect(h.host.subagents.interrupts).toHaveLength(0) // no child id existed at stop time

    release()
    const result = await startPromise
    expect(result.ok).toBe(true)
    expect(result.workers[0]?.status).toBe('stopped')
    const childId = result.workers[0]?.sessionId
    expect(childId).toEqual(expect.any(String))
    // Once the child id is known, the late-starting worker is interrupted so it
    // is not left running under a stopped swarm.
    expect(h.host.subagents.interrupts).toEqual([{ sessionId: childId, authority: { kind: 'ancestor', agent: h.host.root } }])
    expect(h.host.subagents.activations.find(item => item.name === 'worker-a')?.spec.name).toBe('worker-a')
    const snap = ready(await snapshot(h))
    expect(snap.status).toBe('stopped')
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('stopped')
    expect(snap.messages.filter(message => message.kind === 'system')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Result capture and lifecycle
// ---------------------------------------------------------------------------

describe('review handoff', () => {
  it('notifies the root exactly once after the last worker, even with duplicate events', async () => {
    const h = makeHarness()
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    const team = await startTwo(h)
    const finish = (name: string) => h.service.handleSubagentEnd({ id: activationChild(h, name), stopReason: 'completed' })
    await finish('worker-a')
    expect(steer).not.toHaveBeenCalled()
    const waiting = h.service.wait(h.leadExec)
    await Promise.all([finish('worker-b'), finish('worker-b')])
    expect((await waiting).reason).toBe('message')
    expect(steer).toHaveBeenCalledTimes(1)
    expect(steer.mock.calls[0][0].source).toMatchObject({ kind: 'swarm-review', swarmId: team.swarmId })
    const snap = ready(await snapshot(h))
    expect(snap.status).toBe('active')
    expect(snap.messages.filter(m => m.kind === 'system' && m.to.includes('lead'))).toHaveLength(1)
    expect(snap.messages.at(-1)?.text).toContain('完成 2/2')
  })
  it('reports failures to an idle lead and does not claim acceptance', async () => {
    const h = makeHarness()
    const steer = vi.fn()
    Object.assign(h.host.root, { steer, status: 'idle' })
    await startTwo(h)
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-a'), stopReason: 'error' })
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-b'), stopReason: 'completed' })
    expect(steer).toHaveBeenCalledTimes(1)
    expect(steer.mock.calls[0][0].content[0].text).toContain('worker-a (failed)')
    expect(ready(await snapshot(h)).status).toBe('active')
  })
  it('does not request acceptance on manual stop or late results', async () => {
    const h = makeHarness()
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    await startTwo(h)
    await h.service.stop({}, h.leadExec)
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-a'), stopReason: 'completed' })
    expect(steer).not.toHaveBeenCalled()
  })
})

describe('member lifecycle and result capture', () => {
  it('captures the final answer as a result message and marks the member done (once)', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const childB = activationChild(h, 'worker-b')

    h.host.subagents.finish('worker-a', { output: [{ type: 'text', text: 'Parser implemented in src/parser.ts' }], stopReason: 'completed' })
    await waitFor(async () => {
      const snap = ready(await snapshot(h))
      return snap.members.find(member => member.name === 'worker-a')?.status === 'done'
    }, 'worker-a done')
    let snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('done')
    const resultMsg = snap.messages.find(message => message.kind === 'result')
    expect(resultMsg).toMatchObject({ agent: 'worker-a', to: ['lead'], broadcast: false, channel: 'main', kind: 'result', text: 'Parser implemented in src/parser.ts' })
    expect(snap.members.find(member => member.name === 'lead')?.unread).toBe(1)

    // Late duplicate signals (subagent/end + result) do not duplicate the post.
    await h.service.handleSubagentEnd({ id: childA, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'Parser implemented in src/parser.ts' }] })
    h.host.subagents.finish('worker-a', { output: [{ type: 'text', text: 'Parser implemented in src/parser.ts' }], stopReason: 'completed' })
    await new Promise(resolve => setTimeout(resolve, 20))
    snap = ready(await snapshot(h))
    expect(snap.messages.filter(message => message.kind === 'result')).toHaveLength(1)
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('done')

    // subagent/end is the terminal authority for a failed run.
    await h.service.handleSubagentEnd({ id: childB, stopReason: 'error' })
    await waitFor(async () => {
      const current = ready(await snapshot(h))
      return current.members.find(member => member.name === 'worker-b')?.status === 'failed'
    }, 'worker-b failed')
    snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-b')?.status).toBe('failed')
    expect(snap.members.find(member => member.name === 'worker-b')?.error).toContain('error')
    expect(snap.messages.filter(message => message.kind === 'result')).toHaveLength(1)
  })

  it('maps stopReason completed/aborted/error/max-tokens/refusal correctly', () => {
    expect(terminalStatusForStopReason('completed')).toBe('done')
    expect(terminalStatusForStopReason('aborted')).toBe('stopped')
    expect(terminalStatusForStopReason('error')).toBe('failed')
    expect(terminalStatusForStopReason('max-tokens')).toBe('failed')
    expect(terminalStatusForStopReason('refusal')).toBe('failed')
    expect(terminalStatusForStopReason('something-new')).toBe('failed')
  })

  it('skips empty or repeated final answers', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const childB = activationChild(h, 'worker-b')
    const loc = (await h.store.resolveRoot('root-session-1'))!.location

    // Empty output: failed status, no result post.
    await h.service.finalizeMember({ location: loc, memberName: 'worker-b', sessionId: childB, stopReason: 'refusal', output: [] })
    let snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-b')?.status).toBe('failed')
    expect(snap.messages.filter(message => message.kind === 'result')).toHaveLength(0)

    // Same text as the worker's latest authored message: skipped.
    await h.service.post({ text: 'All done', to: ['lead'] }, h.workerExec(childA))
    await h.service.finalizeMember({ location: loc, memberName: 'worker-a', sessionId: childA, stopReason: 'completed', output: [{ type: 'text', text: 'All done' }] })
    snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('done')
    expect(snap.messages.filter(message => message.kind === 'result')).toHaveLength(0)
  })

  it('caps the automatic result text at maxMessageChars', async () => {
    const h = makeHarness({ config: { maxMessageChars: 200 } })
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    await h.service.finalizeMember({ location: loc, memberName: 'worker-a', sessionId: childA, stopReason: 'completed', output: [{ type: 'text', text: 'y'.repeat(500) }] })
    const snap = ready(await snapshot(h))
    const result = snap.messages.find(message => message.kind === 'result')
    expect(result?.text).toHaveLength(200)
  })

  it('maps agent/status running->working and idle->waiting, never terminal', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    await h.service.handleAgentStatus(childA, 'idle')
    let snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('waiting')
    await h.service.handleAgentStatus(childA, 'running')
    snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('working')

    // Terminal status is not overwritten by a later idle.
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    await h.service.finalizeMember({ location: loc, memberName: 'worker-a', sessionId: childA, stopReason: 'completed', output: [] })
    await h.service.handleAgentStatus(childA, 'idle')
    await h.service.handleSubagentStart({ id: childA })
    snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('done')
  })

  it('uses subagent/start and agent/created to move a member to working and capture the model', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    await h.store.transact(loc, (tx) => {
      tx.updateMember('worker-a', { status: 'starting' })
    })
    await h.service.handleSubagentStart({ id: childA })
    let snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('working')
    expect(snap.members.find(member => member.name === 'worker-a')?.model).toBe('deepseek/deepseek-chat')

    // agent/created with a new model updates the stored model.
    await h.service.handleAgentCreated({ id: childA, status: 'running', model: { current: () => ({ provider: 'openai', model: 'gpt-x' }) } })
    snap = ready(await snapshot(h))
    expect(snap.members.find(member => member.name === 'worker-a')?.model).toBe('openai/gpt-x')
    expect(snap.members.find(member => member.name === 'worker-a')?.status).toBe('working')
  })

  it('reconciles live agents after reload without fabricating status for gone agents', async () => {
    const h = makeHarness()
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    const childB = activationChild(h, 'worker-b')
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    await h.store.transact(loc, (tx) => {
      tx.updateMember('worker-a', { status: 'starting' })
      tx.updateMember('worker-b', { status: 'working' })
    })
    // The plugin reloads: a fresh service + store share the on-disk data; only
    // child A's agent is still live (running), child B's is gone.
    const host2 = new FakeHost({ rootCwd: h.cwd })
    host2.services.agents = {
      get: (id: string) => (id === childA ? host2.subagents.children.get(id) ?? { id: childA, status: 'running' } : undefined),
      list: () => [{ id: childA, status: 'running' }],
    }
    const store2 = new SwarmStore(h.config, { now: () => 2_000_000, logger: host2.logger })
    const service2 = new SwarmService({ host: host2, config: h.config, store: store2 })
    const touched = await service2.reconcileLiveAgents()
    expect(touched).toBe(1)
    const resolved = await store2.resolveRoot('root-session-1')
    expect(resolved).not.toBeUndefined()
    const byName = Object.fromEntries(resolved!.state.members.map(member => [member.name, member.status]))
    expect(byName['worker-a']).toBe('working')
    // Unrelated root agent is ignored; gone child B keeps its stored status.
    expect(byName['worker-b']).toBe('working')
    // A live idle agent is mapped to waiting on a later reconcile.
    host2.services.agents = {
      get: () => undefined,
      list: () => [{ id: childA, status: 'idle' }],
    }
    await service2.reconcileLiveAgents()
    const resolvedAgain = await store2.resolveRoot('root-session-1')
    expect(resolvedAgain!.state.members.find(member => member.name === 'worker-a')?.status).toBe('waiting')
    // Gone agent: its stored status is left untouched (not fabricated).
    expect(resolvedAgain!.state.members.find(member => member.name === 'worker-b')?.status).toBe('working')
  })
})

// ---------------------------------------------------------------------------
// Browser read model / access control
// ---------------------------------------------------------------------------

describe('access control and snapshots', () => {
  it('forbids unknown/malformed sessions, returns no-swarm for valid unrelated sessions', async () => {
    const h = makeHarness({ host: { liveSessions: ['root-session-1', 'other-live'], persistedSessions: ['old-persisted'] } })
    expect((await snapshot(h, 'unknown-session')).state).toBe('forbidden')
    expect((await snapshot(h, '../evil')).state).toBe('forbidden')
    expect((await snapshot(h, '')).state).toBe('forbidden')
    expect((await snapshot(h, 'a'.repeat(250))).state).toBe('forbidden')
    expect(await snapshot(h, 'other-live')).toEqual({ state: 'no-swarm', sessionId: 'other-live', protocol: 1 })
    expect(await snapshot(h, 'old-persisted')).toEqual({ state: 'no-swarm', sessionId: 'old-persisted', protocol: 1 })

    await startTwo(h)
    // A mapping in the index does not make an unrelated session resolvable, and
    // the unrelated live session never sees this swarm.
    expect(await snapshot(h, 'other-live')).toEqual({ state: 'no-swarm', sessionId: 'other-live', protocol: 1 })
    const readyRoot = ready(await snapshot(h))
    expect(readyRoot.swarmId).toMatch(/^sw-/)
  })

  it('returns no-swarm when the mapped swarm data is gone', async () => {
    const h = makeHarness()
    await startTwo(h)
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    rmSync(join(h.store.profileRoot, ...loc.dir.split('/')), { recursive: true, force: true })
    const fresh = new SwarmService({ host: h.host, config: h.config, store: new SwarmStore(h.config, { now: () => 3_000_000 }) })
    expect((await fresh.snapshot('root-session-1')).state).toBe('no-swarm')
  })

  it('supports full snapshots, etag/unchanged, and delta vs full modes', async () => {
    const h = makeHarness()
    await startTwo(h)
    await h.service.post({ text: 'first', to: ['worker-a'] }, h.leadExec)
    const full = ready(await snapshot(h))
    expect(full.mode).toBe('full')
    expect(full.protocol).toBe(1)
    expect(full.fromSeq).toBe(1)
    expect(full.toSeq).toBe(1)
    expect(full.head).toBe(1)
    expect(full.etag).toBe(snapshotEtag('root-session-1', full.revision, full.head))
    expect(full.messages).toHaveLength(1)
    expect(full.viewer.kind).toBe('root')

    // Same etag + since === head → unchanged.
    const unchanged = await h.service.snapshot('root-session-1', { etag: full.etag, since: full.head })
    expect(unchanged).toEqual({ state: 'unchanged', sessionId: 'root-session-1', revision: full.revision, etag: full.etag, head: full.head })
    // Same etag without since → unchanged.
    expect((await h.service.snapshot('root-session-1', { etag: full.etag })).state).toBe('unchanged')
    // Same etag with an older since → delta, not unchanged.
    expect((await h.service.snapshot('root-session-1', { etag: full.etag, since: 0 })).state).toBe('ready')

    await h.service.post({ text: 'second', to: ['lead'] }, h.workerExec(activationChild(h, 'worker-a')))
    const delta = ready(await h.service.snapshot('root-session-1', { since: 1 }))
    expect(delta.mode).toBe('delta')
    expect(delta.messages.map(message => [message.seq, message.text])).toEqual([[2, 'second']])
    expect(delta.fromSeq).toBe(2)
    expect(delta.toSeq).toBe(2)
    expect(delta.head).toBe(2)
    expect(delta.etag).not.toBe(full.etag)

    // Client ahead of head or gap too large → full tail.
    const ahead = ready(await h.service.snapshot('root-session-1', { since: 99 }))
    expect(ahead.mode).toBe('full')
    expect(ahead.messages.map(message => message.seq)).toEqual([1, 2])
    // A delta at head with no new messages is empty.
    const emptyDelta = ready(await h.service.snapshot('root-session-1', { since: 2 }))
    expect(emptyDelta.mode).toBe('delta')
    expect(emptyDelta.messages).toEqual([])
    expect(emptyDelta.fromSeq).toBe(0)
    expect(emptyDelta.toSeq).toBe(0)
  })

  it('returns only the SNAPSHOT_TAIL tail in full mode and switches to full when the delta is too large', async () => {
    const h = makeHarness()
    await startTwo(h)
    const loc = (await h.store.resolveRoot('root-session-1'))!.location
    await h.store.transact(loc, (tx) => {
      for (let index = 0; index < 205; index += 1) {
        tx.appendMessage({ agent: 'lead', to: [], broadcast: false, channel: 'main', text: `m${index}`, kind: 'post' })
      }
    })
    const full = ready(await snapshot(h))
    expect(full.mode).toBe('full')
    expect(full.head).toBe(205)
    expect(full.messages).toHaveLength(200)
    expect(full.fromSeq).toBe(6)
    expect(full.toSeq).toBe(205)
    const gap = ready(await h.service.snapshot('root-session-1', { since: 1 }))
    expect(gap.mode).toBe('full')
    expect(gap.messages).toHaveLength(200)
    const delta = ready(await h.service.snapshot('root-session-1', { since: 100 }))
    expect(delta.mode).toBe('delta')
    expect(delta.messages).toHaveLength(105)
    expect(delta.fromSeq).toBe(101)
    expect(delta.toSeq).toBe(205)
  })

  it('does not include absolute paths, cwd or env values in any snapshot/history/search/graph payload', async () => {
    const h = makeHarness({ config: { devMode: true } })
    await startTwo(h)
    writeFileSync(join(h.cwd, 'ui.png'), PNG)
    await h.service.post({ text: 'hello', to: ['worker-a'] }, h.leadExec)
    await h.service.update({ screenshots: [{ path: 'ui.png', caption: 'ok' }] }, h.leadExec)
    const access = await h.service.access('root-session-1')
    expect(access.state).toBe('ready')
    if (access.state !== 'ready') return
    const payloads = [
      await snapshot(h),
      await h.service.history(access, {}),
      await h.service.search(access, 'hello', 100),
      await h.service.graph(access),
    ]
    for (const payload of payloads) {
      const serialized = JSON.stringify(payload)
      expect(serialized).not.toContain(h.cwd)
      expect(serialized).not.toContain(h.dataDir)
      expect(serialized).not.toContain(h.root)
      expect(serialized).not.toContain('ui.png')
    }
    const snap = ready(payloads[0] as SwarmSnapshotResponse)
    expect(snap.dev?.dataRoot).toBe('configured dataDir')
    expect(snap.dev?.messageCount).toBe(snap.head)
    expect(snap.dev?.protocol).toBe(1)
    expect((snap.dev?.events.length ?? 0)).toBeGreaterThan(0)
    expect(snap.dev?.events.length).toBeLessThanOrEqual(100)
  })

  it('serves history, search and graph for the root and for a member session', async () => {
    const h = makeHarness({ config: { maxGraphMessages: 2 } })
    await startTwo(h)
    const childA = activationChild(h, 'worker-a')
    await h.service.post({ text: 'alpha needle', to: ['worker-a'], channel: 'review' }, h.leadExec)
    await h.service.post({ text: 'beta needle', to: ['lead'] }, h.workerExec(childA))
    await h.service.post({ text: 'gamma', to: ['lead'] }, h.workerExec(childA))

    const root = await h.service.access('root-session-1')
    const member = await h.service.access(childA)
    expect(root.state).toBe('ready')
    expect(member.state).toBe('ready')
    if (root.state !== 'ready' || member.state !== 'ready') return
    expect(member.viewer.name).toBe('worker-a')

    const history = await h.service.history(root, { before: 3, limit: 2 })
    expect(history).toMatchObject({ state: 'ready', sessionId: 'root-session-1', head: 3, hasMore: false, earliestLoadedSeq: 1 })
    expect(history.messages.map(message => message.seq)).toEqual([1, 2])

    const search = await h.service.search(root, 'NEEDLE', 100)
    expect(search).toMatchObject({ state: 'ready', query: 'NEEDLE', total: 2, truncated: false, head: 3 })
    expect(search.messages.map(message => message.seq)).toEqual([1, 2])

    const graph = await h.service.graph(member)
    expect(graph).toMatchObject({ state: 'ready', sessionId: childA, head: 3, complete: false, fromSeq: 2, toSeq: 3 })
    expect(graph.messages.map(message => message.seq)).toEqual([2, 3])
    // A member's graph response describes the same swarm.
    expect(graph.swarmId).toBe((await snapshot(h)).state === 'ready' ? ready(await snapshot(h)).swarmId : '')
  })
})

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('helpers', () => {
  it('flattens text blocks and reads model routes', () => {
    expect(flattenTextBlocks([{ type: 'text', text: ' a ' }, { type: 'image' }, { type: 'text', text: 'b' }])).toBe('a\n\nb')
    expect(flattenTextBlocks(undefined)).toBe('')
    expect(readAgentModel({ id: 'x', model: { current: () => ({ provider: 'p', model: 'm' }) } })).toBe('p/m')
    expect(readAgentModel({ id: 'x', model: { current: () => undefined }, options: { provider: 'o', model: 'n' } })).toBe('o/n')
    expect(readAgentModel({ id: 'x', model: { current: () => { throw new Error('boom') } } })).toBeUndefined()
    expect(readAgentModel(undefined)).toBeUndefined()
  })

  it('builds a self-contained worker briefing', () => {
    const briefing = buildWorkerBriefing({
      name: 'worker-b',
      role: 'reviewer',
      task: 'Review the diff',
      title: 'Parser work',
      goal: 'Ship a safe parser',
      memberNames: ['lead', 'worker-a', 'worker-b'],
    })
    expect(briefing).toContain('worker-b')
    expect(briefing).toContain('reviewer')
    expect(briefing).toContain('Review the diff')
    expect(briefing).toContain('Parser work')
    expect(briefing).toContain('Ship a safe parser')
    expect(briefing).toContain('swarm_post')
    expect(briefing).toContain('swarm_read')
    expect(briefing).toContain('lead、worker-a')
    expect(briefing).not.toContain('lead、worker-a、worker-b')
  })

  it('exposes SwarmToolError with a code', () => {
    const error = new SwarmToolError('forbidden', 'no')
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('SwarmToolError')
    expect(error.code).toBe('forbidden')
  })

  it('keeps snapshots free of internal store fields', async () => {
    const h = makeHarness()
    await startTwo(h)
    const snap = ready(await snapshot(h))
    const keys = Object.keys(snap).sort()
    expect(keys).toEqual([
      'channels', 'createdAt', 'etag', 'fromSeq', 'head', 'members', 'messages', 'mode', 'plan',
      'protocol', 'revision', 'rootSessionId', 'screenshots', 'sessionId', 'state', 'status',
      'summary', 'swarmId', 'title', 'toSeq', 'updatedAt', 'viewer',
    ])
    expect(JSON.stringify(snap)).not.toContain('rootCwd')
    expect(JSON.stringify(snap)).not.toContain('workspaceKey')
    // Stored state has the internal fields but the DTO does not.
    const state = await h.store.inspect((await h.store.resolveRoot('root-session-1'))!.location, (snapshotState: Readonly<SwarmState>) => snapshotState)
    expect(state.meta.rootCwd).toBe(h.cwd)
  })
})

describe('swarm_switch_model', () => {
  const route = { provider: 'p', model: 'alt', reasoningEffort: 'default' }
  const settings = {
    roleRoutes: async () => ({}),
    snapshot: async () => ({
      ok: true, state: 'ready', sessionId: 'lead', inherited: null, roleKeys: [],
      settings: { roles: {} }, catalog: { default: null, failures: [], groups: [
        { id: 'p', name: 'P', models: [{ id: 'alt', name: 'Alt', reasoning: { efforts: [{ id: 'high', name: 'High' }] } }] },
      ] },
    } as const),
  }
  it('hands off a fresh DSH snapshot after confirmed shutdown without changing siblings', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    const member = 'worker-a'
    const id = activationChild(h, member)
    const prepare = vi.fn().mockResolvedValueOnce({ additionalContext: { content: [{ type: 'text', text: 'before-stop' }] } })
      .mockResolvedValue({ additionalContext: { content: [{ type: 'text', text: 'latest-session-snapshot' }] } })
    h.host.services.sessionReferenceResolver = { prepare }
    await h.service.post({ text: 'checkpoint', to: ['lead'] }, h.workerExec(id))
    await expect(h.service.switchModel({ member, route }, h.workerExec(id))).rejects.toThrow('只能由 lead')
    await expect(h.service.switchModel({ member, route: { ...route, reasoningEffort: 'low' } }, h.leadExec)).rejects.toThrow('不可用')
    const input = { member, route: { ...route, reasoningEffort: 'high' }, instructions: 'verify parser fixtures' }
    const pending = h.service.switchModel(input, h.leadExec)
    await waitFor(() => h.host.subagents.interrupts.length === 1)
    expect(h.host.subagents.started).toHaveLength(2)
    expect(h.host.subagents.interrupts[0]?.sessionId).toBe(id)
    await expect(h.service.switchModel(input, h.leadExec)).rejects.toThrow('已存在')
    await h.service.handleSubagentEnd({ id, stopReason: 'aborted' })
    const result = await pending
    expect(result).toMatchObject({ ok: true, previousSessionId: id, reference: 'session-reference' })
    expect(result.worker.sessionId).not.toBe(id)
    expect(prepare.mock.calls.at(-1)?.[2]).toEqual([{ sessionId: id, label: 'swarm:worker-a' }])
    const spec = h.host.subagents.started.at(-1)!
    expect(spec.agentOptions).toEqual(input.route)
    const prompt = spec.prompt[0]!.text
    expect(prompt).toContain('dsh-session:' + Buffer.from(JSON.stringify(id)).toString('base64url'))
    expect(prompt).toContain('latest-session-snapshot')
    expect(prompt).toContain('checkpoint')
    expect(prompt.indexOf('Build the parser')).toBeGreaterThan(prompt.indexOf('latest-session-snapshot'))
    expect(prompt.endsWith(input.instructions)).toBe(true)
    const members = ready(await snapshot(h)).members
    expect(members.find(m => m.name === member)).toMatchObject({ status: 'stopped', sessionId: id })
    expect(members.find(m => m.name === 'worker-b')?.status).toBe('working')
    expect(h.host.subagents.interrupts).toHaveLength(1)
  })
  it('retries a terminated child with its native session reference and no interruption', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    const id = activationChild(h, 'worker-a')
    await h.service.handleSubagentEnd({ id, stopReason: 'error' })
    h.host.services.sessionReferenceResolver = { prepare: async () => ({ additionalContext: { content: [{ type: 'text', text: 'prior failure' }] } }) }
    const result = await h.service.switchModel({ member: 'worker-a', route, retry: true }, h.leadExec)
    expect(result).toMatchObject({ ok: true, previousSessionId: id, reference: 'session-reference' })
    expect(h.host.subagents.started.at(-1)?.prompt[0]?.text).toContain('prior failure')
    expect(h.host.subagents.started.at(-1)?.agentOptions).toEqual({ provider: 'p', model: 'alt' })
    expect(h.host.subagents.interrupts).toHaveLength(0)
  })
  it('does not repeat work if the original finishes during interruption', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    h.host.services.sessionReferenceResolver = { prepare: async () => ({ additionalContext: { content: [{ type: 'text', text: 'ok' }] } }) }
    const pending = h.service.switchModel({ member: 'worker-a', route }, h.leadExec)
    await waitFor(() => h.host.subagents.interrupts.length === 1)
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-a'), stopReason: 'completed' })
    await expect(pending).rejects.toThrow('自然完成')
    expect(h.host.subagents.started).toHaveLength(2)
    expect(ready(await snapshot(h)).members).toHaveLength(3)
  })
  it('leaves the original running if the reference cannot be prepared', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    await expect(h.service.switchModel({ member: 'worker-a', route }, h.leadExec)).rejects.toThrow('原会话引用')
    expect(h.host.subagents.interrupts).toHaveLength(0)
    expect(ready(await snapshot(h)).members).toHaveLength(3)
  })
  it('releases reservations on failed interruption or cancellation', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    h.host.services.sessionReferenceResolver = { prepare: async () => ({ additionalContext: { content: [{ type: 'text', text: 'ok' }] } }) }
    const input = { member: 'worker-a', route }
    h.host.subagents.interruptError = new Error('cannot interrupt')
    await expect(h.service.switchModel(input, h.leadExec)).rejects.toThrow('cannot interrupt')
    const controller = new AbortController()
    const pending = h.service.switchModel(input, { ...h.leadExec, signal: controller.signal })
    await waitFor(() => h.host.subagents.interrupts.length === 2)
    controller.abort()
    await expect(pending).rejects.toThrow('取消')
    expect(ready(await snapshot(h)).members).toHaveLength(3)
    expect(h.host.subagents.started).toHaveLength(2)
  })
  it('does not launch a replacement when the swarm is stopped mid-handoff', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    h.host.services.sessionReferenceResolver = { prepare: async () => ({ additionalContext: { content: [{ type: 'text', text: 'ok' }] } }) }
    const pending = h.service.switchModel({ member: 'worker-a', route }, h.leadExec)
    await waitFor(() => h.host.subagents.interrupts.length === 1)
    await h.service.stop({}, h.leadExec)
    await expect(pending).rejects.toThrow('团队已停止')
    expect(h.host.subagents.started).toHaveLength(2)
  })
  it('refuses unavailable, non-worker and stopped targets without launching anything', async () => {
    const h = makeHarness({ settings })
    await startTwo(h)
    const change = (member: string) => h.service.switchModel({ member, route }, h.leadExec)
    await expect(change('lead')).rejects.toThrow('worker')
    h.host.subagents.children.delete(activationChild(h, 'worker-a'))
    await expect(change('worker-a')).rejects.toThrow('在线会话')
    await expect(h.service.switchModel({ member: 'worker-a', route, retry: true }, h.leadExec)).rejects.toThrow('失败成员')
    await h.service.stop({}, h.leadExec)
    await expect(change('worker-b')).rejects.toThrow('活动团队')
    expect(h.host.subagents.started).toHaveLength(2)
  })
  it('retries one failed member exactly once without stopping siblings', async () => {
    const h = makeHarness({ settings })
    h.host.subagents.failFor.set('worker-a', new Error('410'))
    const team = await startTwo(h)
    const input = { member: 'worker-a', route, retry: true }
    const results = await Promise.allSettled([1, 2].map(() => h.service.switchModel(input, h.leadExec)))
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const snap = ready(await snapshot(h))
    expect(snap.swarmId).toBe(team.swarmId)
    expect(snap.members.at(-1)).toMatchObject({ role: 'implementer', model: 'p/alt', task: WORKERS[0].task, status: 'working' })
    expect(h.host.subagents.interrupts).toHaveLength(0)
    expect(h.host.subagents.started).toHaveLength(3)
  })
})

describe('delegated resource policy', () => {
  async function team(syncFullAccess = false) {
    const h = makeHarness({ config: { syncFullAccess, minFreeMiB: 0 } })
    const modes = new Map<string, string>()
    const root = h.host.root
    const set = vi.fn((session: { id: string }, mode: string) => modes.set(session.id, mode))
    h.host.services.sandboxPolicy = {
      resolve: ({ session }: {session: {id: string}}) => ({ mode: modes.get(session.id) ?? 'workspace-write' }),
    }
    h.host.services.permissionPresets = {
      current: () => modes.get(root.id), resolve: (sandbox: string) => ({ sandbox, approval: 'never' }), set,
    }
    await startTwo(h)
    const children = [...h.host.subagents.children.values()]
    for (const child of children) Object.assign(child, { session: { id: child.id } })
    return { h, root, modes, set, child: children[0]! }
  }

  it('keeps existing scopes by default and stops wider children after the lead tightens permissions', async () => {
    const { h, root, modes, set, child } = await team()
    h.service.handlePreset(root, 'danger-full-access')
    modes.set(root.id, 'danger-full-access')
    await Promise.resolve()
    expect(set).not.toHaveBeenCalled()
    modes.set(root.id, 'read-only')
    expect(await h.service.resourceGuard(child, 'pwsh', { command: 'make' })).toContain('沙箱')
    expect(await h.service.resourceGuard(child, 'swarm_post', {})).toBeUndefined()
    expect(await h.service.resourceGuard({ id: 'unrelated' }, 'pwsh', { command: 'make' })).toBeUndefined()
  })

  it('syncs only opted-in, matching live children after an explicit root switch', async () => {
    const { h, root, modes, set, child } = await team(true)
    modes.set(child.id, 'read-only')
    h.service.handlePreset(child, 'danger-full-access')
    await Promise.resolve()
    expect(set).not.toHaveBeenCalled()
    h.service.handlePreset(root, 'danger-full-access')
    modes.set(root.id, 'danger-full-access')
    await Promise.resolve()
    expect(set).toHaveBeenCalledTimes(1)
    expect(modes.get(child.id)).toBe('read-only')
    expect(modes.get(activationChild(h, 'worker-b'))).toBe('danger-full-access')
  })

  it('reports a permission failure once, omits raw output and stops fallback cache mirrors', async () => {
    const { h, child } = await team()
    const failure = { isError: true, content: [{ type: 'text', text: 'java.nio.file.AccessDeniedException: private-location' }] }
    for (let i = 0; i < 2; i++) h.service.observeToolResult(child.id, 'pwsh', failure)
    const inbox = await h.service.read({}, h.leadExec)
    expect(inbox.messages).toHaveLength(1)
    expect(inbox.messages[0]?.text).toContain('权限不足')
    expect(inbox.messages[0]?.text).not.toContain('private-location')
    expect(await h.service.resourceGuard(child, 'pwsh', { command: 'robocopy . $env:TEMP /MIR' })).toContain('复制')
    expect(await h.service.resourceGuard(child, 'bash', { command: 'cp -r . /tmp/project' })).toContain('复制')
    expect(await h.service.resourceGuard(child, 'bash', { command: 'git status' })).toBeUndefined()
  })

  it('checks free space before builds and skips inspection commands and disabled checks', async () => {
    const space = vi.fn(async (path: string) => path === 'workspace' ? 6000 : 100)
    expect(await preflight('./gradlew assembleDebug', 'workspace', 2048, false, space)).toBe('space')
    expect(space).toHaveBeenCalledTimes(2)
    expect(await preflight('robocopy . $env:TEMP /MIR', 'workspace', 0, false, space)).toBe('copy')
    expect(await preflight('cp -R ./ "$TMPDIR/build-src"', 'workspace', 0, false, space)).toBe('copy')
    expect(await preflight('rsync -a ./ /tmp/work/', 'workspace', 0, false, space)).toBe('copy')
    expect(await preflight('cp report.txt /tmp/report.txt', 'workspace', 0, false, space)).toBeUndefined()
    expect(await preflight('ls build/', 'workspace', 2048, false, space)).toBeUndefined()
    expect(await preflight('npm run build', 'workspace', 0, false, space)).toBeUndefined()
    expect(space).toHaveBeenCalledTimes(2)
  })

  it('tracks temporary directory ownership independently and never trusts a different member to clear it', () => {
    const created = { agent: 'one', channel: 'swarm-temp', text: '创建 temp folder' }
    const removed = { ...created, text: '清理 temp folder' }
    expect(tempReminder([created, { ...removed, agent: 'two' }])).toContain('one')
    expect(tempReminder([created, removed])).toBe('')
  })

  it('reminds the reviewer of outstanding temporary files without echoing paths', async () => {
    const h = makeHarness()
    await startTwo(h)
    const id = activationChild(h, 'worker-a')
    await h.service.post({ channel: 'swarm-temp', text: '创建 private-location' }, h.workerExec(id))
    await h.service.handleSubagentEnd({ id, stopReason: 'completed' })
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-b'), stopReason: 'completed' })
    const system = (await h.service.read({}, h.leadExec)).messages.find(m => m.kind === 'system')
    expect(system?.text).toContain('1 项未确认清理')
    expect(system?.text).not.toContain('private-location')
  })
})

describe('independent swarm-leader', () => {
  const route = { provider: 'p', model: 'planner', reasoningEffort: 'high' }
  async function delegate(sendMessage?: SubagentsLike['sendMessage']) {
    const h = makeHarness({ mode: { isActive: () => true }, settings: { roleRoutes: async () => ({
      'swarm-leader': route, implementer: { provider: 'p', model: 'coder' },
    }) } })
    if (sendMessage) Object.assign(h.host.subagents, { sendMessage })
    const team = await h.service.start({ title: 'Parser', goal: 'Test parser', instructions: 'Check edge cases' }, h.leadExec)
    const id = team.workers[0]!.sessionId!
    const boss = { ...h.workerExec(id), agent: h.host.subagents.children.get(id)! }
    return { h, team, boss, id }
  }

  it('keeps acknowledgements silent, routes a real decision, and resolves the exact DSH alias', async () => {
    const send = vi.fn().mockResolvedValue('ok')
    const { h, boss, team } = await delegate(send)
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    for (const intent of ['progress', 'ack', 'finding', 'milestone']) {
      await h.service.post({ intent, text: 'update', to: 'lead' }, boss)
    }
    expect(steer).not.toHaveBeenCalled()
    await h.service.post({ intent: 'decision', text: 'choose' }, boss)
    expect(steer).toHaveBeenCalledTimes(1)
    expect((await h.service.read({}, h.leadExec)).messages).toHaveLength(5)
    await h.service.post({ intent: 'critical', text: 'hold', to: 'swarm-leader-' + team.swarmId.slice(-8) }, h.leadExec)
    expect(send).toHaveBeenCalledOnce()
    await expect(h.service.post({ intent: 'unknown', text: 'bad' }, boss)).rejects.toThrow('用途')
  })

  it('merges coordination notifications, lets a decision bypass the window and cancels stale timers', async () => {
    const { h, boss } = await delegate(vi.fn().mockResolvedValue('ok'))
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    vi.useFakeTimers()
    try {
      const post = (intent: string) => h.service.post({ text: intent, to: 'lead', intent }, boss)
      await post('coordination')
      await post('coordination')
      expect(steer).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(15000)
      expect(steer).toHaveBeenCalledOnce()
      await h.service.read({}, h.leadExec)
      await post('coordination')
      await post('decision')
      expect(steer).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(15000)
      expect(steer).toHaveBeenCalledTimes(2)
    } finally { vi.useRealTimers() }
  })

  it('requires a read and acknowledgement before resuming tools after a redirect', async () => {
    const { h, boss } = await delegate(vi.fn().mockResolvedValue('ok'))
    await h.service.start({ title: 'Test', goal: 'Run', workers: WORKERS }, boss)
    const id = activationChild(h, 'worker-a')
    const child = h.host.subagents.children.get(id)!
    const steer = vi.fn()
    Object.assign(child, { steer })
    const actor = h.workerExec(id)
    const update = { action: 'redirect', member: 'worker-a', instructions: 'use the new destination' }
    await expect(h.service.control(update, actor)).rejects.toThrow()
    await h.service.control(update, boss)
    expect(steer).toHaveBeenCalledOnce()
    expect(await h.service.resourceGuard(child, 'write', {})).toContain('swarm_read')
    const ack = { intent: 'ack', text: 'adopted', confirms: 1 }
    await expect(h.service.post(ack, actor)).rejects.toThrow()
    await h.service.read({}, actor)
    await h.service.post(ack, actor)
    expect(await h.service.resourceGuard(child, 'write', {})).toBeUndefined()
    await h.service.control({ action: 'pause', member: 'worker-a' }, boss)
    expect(await h.service.resourceGuard(child, 'write', {})).toContain('暂停')
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: '【待命】' }] })
    await h.service.control({ action: 'resume', member: 'worker-a' }, boss)
    expect(await h.service.resourceGuard(child, 'write', {})).toBeUndefined()
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'first' }] })
    await h.service.control({ action: 'continue', instructions: 'fix', member: 'worker-a' }, boss)
    expect(h.host.subagents.started).toHaveLength(3)
    const stop = h.service.control({ action: 'stop', member: 'worker-a' }, boss)
    await waitFor(() => h.host.subagents.interrupts.length === 1)
    await h.service.handleSubagentEnd({ id, stopReason: 'aborted' })
    await expect(stop).resolves.toMatchObject({ ok: true })
  })

  it('records tokens only for the current member and wakes for a declared downstream dependency', async () => {
    const send = vi.fn().mockResolvedValue('ok')
    const { h, boss } = await delegate(send)
    await h.service.start({ title: 'Test', goal: 'Run', workers: WORKERS.map(w => ({ ...w, notifyOnFinish: true })) }, boss)
    const id = activationChild(h, 'worker-a')
    h.service.recordUsage(id, { inputTokens: 11, outputTokens: 5, cacheReadTokens: 90, workbuddyCredits: 0.2 })
    await waitFor(async () => !!ready(await snapshot(h)).members.find(m => m.sessionId === id)?.usage)
    expect(ready(await snapshot(h)).members.find(m => m.sessionId === id)?.usage).toEqual({
      input: 11, cached: 90, output: 5, credits: 0.2, steps: 1, wakes: 0,
    })
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'x'.repeat(9000) }] })
    expect(send).toHaveBeenCalledOnce()
    expect((await h.service.read({}, boss)).messages[0]?.truncated).toBe(true)
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-b'), stopReason: 'completed' })
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('delivers exactly one successful review after an earlier failed review warning', async () => {
    const { h, id, boss } = await delegate(vi.fn().mockResolvedValue('ok'))
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    await h.service.start({ title: 'Test', goal: 'Run', workers: [WORKERS[0]!] }, boss)
    await h.service.handleSubagentEnd({ id, stopReason: 'interrupted' })
    expect(steer.mock.calls[0]![0].content[0].text).toContain('未完成有效初审')
    steer.mockClear()
    await h.service.handleSubagentStart({ id })
    await h.service.handleSubagentEnd({ id: activationChild(h,'worker-a'), stopReason: 'completed' })
    const report = { id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'review' }] }
    await h.service.handleSubagentEnd(report)
    await h.service.handleSubagentEnd(report)
    expect(steer).toHaveBeenCalledOnce()
    expect(steer.mock.calls[0]![0].content[0].text).toContain('已提交初审')
  })

  async function reviewedTeam() {
    const send = vi.fn().mockResolvedValue('ok')
    const ctx = await delegate(send)
    const { h, boss, id } = ctx
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    await h.service.start({ title: 'Test', goal: 'Run', workers: [WORKERS[0]!] }, boss)
    const worker = activationChild(h, 'worker-a')
    const finish = (id: string, text: string, runId?: string) => h.service.handleSubagentEnd({
      id, runId, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text }],
    })
    await finish(worker, 'done')
    await h.service.read({}, boss)
    await finish(id, 'first review', 'first')
    send.mockClear()
    steer.mockClear()
    return { ...ctx, worker, send, steer, finish }
  }

  it('lets lead request rework after initial review, then accepts only a fresh review', async () => {
    const { h, id, boss, worker, send, finish, steer } = await reviewedTeam()
    const rework = { member: 'swarm-leader', action: 'continue', instructions: 'correct the implementation' }
    await expect(h.service.control(rework, h.workerExec(worker))).rejects.toMatchObject({ code: 'forbidden' })
    await h.service.control(rework, h.leadExec)
    expect(send).toHaveBeenCalledExactlyOnceWith(h.host.root, id, expect.any(Array), expect.any(Object))
    await expect(h.service.update({ status: 'completed' }, h.leadExec)).rejects.toThrow()
    await h.service.handleSubagentStart({ id, parentSessionId: h.host.root.id, runId: 'second' })
    await finish(id, 'late first end', 'first')
    expect((await h.service.read({}, boss)).messages.at(-1)?.text).toContain('correct the implementation')
    await h.service.control({ ...rework, member: 'worker-a' }, boss)
    await finish(id, '【待命】', 'second')
    await finish(worker, 'revised')
    await h.service.handleSubagentStart({ id, parentSessionId: h.host.root.id, runId: 'third' })
    await finish(id, 'second review', 'third')
    expect(steer).toHaveBeenCalledOnce()
    expect((await h.service.update({ status: 'completed' }, h.leadExec)).status).toBe('completed')
    await expect(h.service.control(rework, h.leadExec)).rejects.toThrow()
    await h.service.handleSubagentStart({ id, parentSessionId: h.host.root.id, runId: 'fourth' })
    expect(h.service.isLiveMember(id)).toBe(false)
  })

  it('reconnects an active team on a native DSH supervisor restart, never on status alone', async () => {
    const { h, id, boss, worker } = await reviewedTeam()
    const request = { member: 'worker-a', action: 'continue', instructions: 'correct the implementation' }
    await h.service.handleAgentStatus(id, 'running')
    await h.service.handleSubagentStart({ id, parentSessionId: 'other', runId: 'wrong-parent' })
    await expect(h.service.control(request, boss)).rejects.toThrow()
    await h.service.handleSubagentStart({ id, parentSessionId: h.host.root.id, runId: 'return' })
    expect(h.service.isLiveMember(id)).toBe(true)
    await expect(h.service.control(request, boss)).resolves.toMatchObject({ ok: true })
    await expect(h.service.control(request, h.workerExec(worker))).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('rejects rework after stop and ignores further native activations', async () => {
    const { h, id, send } = await reviewedTeam()
    await h.service.stop({}, h.leadExec)
    await expect(h.service.control({ member: 'swarm-leader', action: 'continue', instructions: 'redo' }, h.leadExec)).rejects.toThrow()
    await h.service.handleSubagentStart({ id, parentSessionId: h.host.root.id, runId: 'closed' })
    expect(h.service.isLiveMember(id)).toBe(false)
    expect(ready(await snapshot(h)).status).toBe('stopped')
    expect(send).not.toHaveBeenCalled()
  })

  it('tracks a native worker restart under the original supervisor and records its revised result', async () => {
    const { h, id, worker, finish, boss } = await reviewedTeam()
    await h.service.handleSubagentStart({ id, parentSessionId: h.host.root.id, runId: 'rework' })
    await h.service.handleSubagentStart({ id: worker, parentSessionId: id, runId: 'revise' })
    expect(h.service.isLiveMember(worker)).toBe(true)
    await finish(worker, 'updated result', 'revise')
    const messages = (await h.service.read({}, boss)).messages
    expect(messages.some(m => m.text === 'updated result' && m.kind === 'result')).toBe(true)
  })

  it('only reopens for directed lead decisions, and allows retry after delivery fails', async () => {
    const { h, id, boss, send, worker } = await reviewedTeam()
    const decision = { intent: 'decision', to: 'swarm-leader', text: 'please redo' }
    await h.service.post({ ...decision, intent: 'ack' }, h.leadExec)
    await h.service.post(decision, h.workerExec(worker))
    expect(send).not.toHaveBeenCalled()
    send.mockRejectedValueOnce(new Error('capacity'))
    await expect(h.service.post(decision, h.leadExec)).rejects.toThrow('唤醒')
    expect(h.service.isLiveMember(id)).toBe(false)
    await expect(h.service.update({ status: 'completed' }, h.leadExec)).rejects.toThrow()
    await h.service.post(decision, h.leadExec)
    expect(send).toHaveBeenCalledTimes(2)
    await expect(h.service.control({ member: 'worker-a', action: 'continue', instructions: 'redo' }, boss)).resolves.toMatchObject({ ok: true })
  })

  it('prevents a supervisor with a stale permission scope from spawning another batch', async () => {
    const { h, boss, id } = await delegate()
    Object.assign(boss.agent, { session: { id } })
    h.host.services.sandboxPolicy = {
      resolve: ({ session }: { session: { id: string } }) => ({ mode: session.id === id ? 'workspace-write' : 'danger-full-access' }),
    }
    await expect(h.service.start({ title: 'Rebuild', goal: 'Test', workers: WORKERS }, boss)).rejects.toThrow('swarm-leader=workspace-write')
    expect(h.host.subagents.started).toHaveLength(1)
    expect((await h.service.read({}, h.leadExec)).messages[0]?.text).toContain('沙箱范围不一致')
  })

  it('parks without a report, restores the supervisor on direct messages and escalates only to lead', async () => {
    const send = vi.fn().mockResolvedValue('accepted')
    const { h, boss, id } = await delegate(send)
    const steer = vi.fn()
    Object.assign(h.host.root, { steer, status: 'idle' })
    await h.service.start({ title: 'Dev', goal: 'Code', workers: WORKERS }, boss)
    const a = activationChild(h, 'worker-a')
    const b = activationChild(h, 'worker-b')
    const idle = [{ type: 'text', text: '【待命】' }]
    await h.service.handleAgentStatus(h.host.root.id, 'idle')
    expect(ready(await snapshot(h)).members[0]?.status).toBe('waiting')
    h.host.subagents.children.delete(id)
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: idle })
    h.host.subagents.activations[0]!.resolve({ stopReason: 'completed', output: idle })
    expect(ready(await snapshot(h)).members.find(m => m.sessionId === id)?.status).toBe('waiting')
    expect((await h.service.read({}, h.leadExec)).messages).toHaveLength(0)
    await h.service.post({ text: 'progress @all' }, h.workerExec(a))
    await h.service.post({ text: 'coordination @worker-b' }, h.workerExec(a))
    expect(send).not.toHaveBeenCalled()
    await h.service.post({ text: 'blocked @swarm-leader' }, h.workerExec(a))
    expect(send).toHaveBeenCalledExactlyOnceWith(h.host.root, id, expect.any(Array), expect.any(Object))
    expect(steer).not.toHaveBeenCalled()
    await h.service.handleSubagentStart({ id })
    await h.service.read({}, boss)
    await h.service.post({ text: 'decision @lead' }, boss)
    expect(steer).toHaveBeenCalledTimes(1)
    await h.service.handleAgentStatus(h.host.root.id, 'running')
    expect(ready(await snapshot(h)).members[0]?.status).toBe('working')
    await h.service.post({ text: 'continue', to: 'swarm-leader' }, h.leadExec)
    expect(send).toHaveBeenCalledTimes(2)
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: idle })
    await h.service.handleSubagentEnd({ id: a, stopReason: 'completed' })
    expect(send).toHaveBeenCalledTimes(2)
    await h.service.handleSubagentEnd({ id: b, stopReason: 'error' })
    await h.service.handleSubagentEnd({ id: b, stopReason: 'error' })
    expect(send).toHaveBeenCalledTimes(3)
    expect(steer).toHaveBeenCalledTimes(1)
    await h.service.handleSubagentStart({ id })
    await h.service.read({}, boss)
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'review' }] })
    expect(steer).toHaveBeenCalledTimes(2)
    expect((await h.service.read({}, h.leadExec)).messages.filter(m => m.kind === 'result').map(m => m.text)).toEqual(['review'])
  })

  it('retains messages on failed wake and alerts lead without a retry loop', async () => {
    const send = vi.fn().mockRejectedValue(new Error('at capacity'))
    const { h, boss } = await delegate(send)
    const steer = vi.fn()
    Object.assign(h.host.root, { steer })
    await h.service.start({ title: 'Dev', goal: 'Code', workers: WORKERS }, boss)
    const a = h.workerExec(activationChild(h, 'worker-a'))
    await h.service.post({ text: 'need help @lead' }, a)
    expect(send).toHaveBeenCalledTimes(1)
    expect(steer).toHaveBeenCalledTimes(1)
    expect(steer.mock.calls[0][0].content[0].text).toContain('唤醒失败')
    expect((await h.service.read({}, boss)).messages.map(m => m.text)).toContain('need help @lead')
    await h.service.stop({}, h.leadExec)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('filters only managed settlement notices and handles the last worker racing a pause', async () => {
    const send = vi.fn().mockResolvedValue('accepted')
    const { h, boss, id } = await delegate(send)
    const remove = vi.fn().mockReturnValue(true)
    Object.assign(h.host.root, { inbox: { remove } })
    for (const senderSessionId of [id, 'unrelated']) {
      h.service.handleInboxInserted(h.host.root.id, {
        id: 'notice-' + senderSessionId, source: { kind: 'subagent-settled', senderSessionId },
      } as never, h.host.root)
    }
    expect(remove).toHaveBeenCalledExactlyOnceWith('notice-' + id)
    await h.service.start({ title: 'Dev', goal: 'Code', workers: WORKERS }, boss)
    for (const name of ['worker-a', 'worker-b']) {
      await h.service.handleSubagentEnd({ id: activationChild(h, name), stopReason: 'completed' })
    }
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: '【待命】' }] })
    expect(send).toHaveBeenCalledTimes(1)
    await expect(h.service.update({ status: 'completed' }, h.leadExec)).rejects.toThrow('初审')
    expect((await h.service.wait(boss)).reason).toContain('结束本轮')
  })

  it('delegates first, nests workers and sends only the reviewed report up for final acceptance', async () => {
    const { h, team, boss, id } = await delegate()
    const { started } = h.host.subagents
    expect(team.stage).toBe('delegated')
    expect(started).toHaveLength(1)
    expect(started[0]!.agentOptions).toEqual(route)
    expect(started[0]!.prompt[0]!.text).toContain('Check edge cases')
    const resumed = vi.fn()
    const waiting = h.service.wait(h.leadExec).then(v => { resumed(); return v })
    await new Promise(resolve => setImmediate(resolve))
    const batch = await h.service.start({ title: 'Dev', goal: 'Code', workers: WORKERS }, boss)
    expect(batch.stage).toBe('dispatched')
    expect(batch.swarmId).toBe(team.swarmId)
    expect(started[1]!.parent).toBe(boss.agent)
    expect(started[1]!.maxDepth).toBe(2)
    expect(started[1]!.agentOptions?.model).toBe('coder')
    expect(started[2]!.agentOptions?.model).toBe('deepseek-v4')
    const a = activationChild(h, 'worker-a')
    const b = activationChild(h, 'worker-b')
    h.host.subagents.nameOverrides.set(a, 'swarm-leader-1234/worker-a')
    const report = await h.service.post({ text: 'progress @lead' }, h.workerExec(a))
    expect(report.to).toEqual(['swarm-leader'])
    expect((await h.service.wait(boss)).reason).toBe('message')
    await h.service.read({}, boss)
    await h.service.handleSubagentEnd({ id: a, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'output A' }] })
    await h.service.handleSubagentEnd({ id: b, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'output B' }] })
    expect((await h.service.read({}, boss)).messages.filter(m => m.kind === 'result')).toHaveLength(2)
    expect((await h.service.read({}, h.leadExec)).messages).toHaveLength(0)
    expect(resumed).not.toHaveBeenCalled()
    await expect(h.service.update({ status: 'completed' }, h.leadExec)).rejects.toThrow('初审')
    await expect(h.service.update({ status: 'completed' }, boss)).rejects.toThrow('只能由 lead')
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'review with test evidence' }] })
    expect((await waiting).reason).toBe('message')
    const inbox = await h.service.read({}, h.leadExec)
    expect(inbox.messages.filter(m => m.kind === 'result').map(m => m.agent)).toEqual(['swarm-leader'])
    expect((await h.service.update({ status: 'completed', finalReview: 'verified by lead' }, h.leadExec)).status).toBe('completed')
    const reference = await h.service.resultReference(team.swarmId)
    expect(reference).toContain('review with test evidence')
    expect(reference).toContain('verified by lead')
    expect(reference).not.toContain('progress')
  })

  it('only accepts the bound manager and permits a separate rework batch', async () => {
    const { h, boss } = await delegate()
    const batch = { title: 'Dev', goal: 'Code', workers: WORKERS }
    h.host.subagents.nameOverrides.set('impostor', 'swarm-leader')
    await expect(h.service.start(batch, h.workerExec('impostor'))).rejects.toThrow('只能由')
    await h.service.start(batch, boss)
    await expect(h.service.start(batch, h.workerExec(activationChild(h, 'worker-a')))).rejects.toThrow('只能由')
    await expect(h.service.start(batch, boss)).rejects.toThrow('名称已使用')
    await h.service.handleSubagentEnd({ id: activationChild(h, 'worker-a'), stopReason: 'completed' })
    const extra = await h.service.start({ ...batch, workers: [{ name: 'fix-parser', task: 'repair edge cases', role: 'implementer' }] }, boss)
    expect(extra.started).toBe(1)
    expect(ready(await snapshot(h)).plan.tasks['fix-parser']).toBe('repair edge cases')
  })

  it('wakes the owner for an escalation, rejects premature completion', async () => {
    const { h, boss, id } = await delegate()
    const waiting = h.service.wait(h.leadExec)
    await h.service.post({ to: ['lead'], text: 'decision needed' }, boss)
    expect((await waiting).reason).toBe('message')
    await h.service.handleSubagentEnd({ id, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'no delegation' }] })
    expect(ready(await snapshot(h)).members.find(m => m.name === 'swarm-leader')?.status).toBe('failed')
    await expect(h.service.update({ status: 'completed' }, h.leadExec)).rejects.toThrow('初审')
  })
})

