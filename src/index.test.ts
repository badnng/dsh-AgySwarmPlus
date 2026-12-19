import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Config,
  SwarmConfigError,
  SwarmService,
  SwarmToolError,
  apply,
  inject,
  name,
  resolveConfig,
  type AgentRef,
  type ActivationLike,
  type ActivationSpecLike,
  type SubagentResultLike,
  type SubagentsLike,
} from './index.ts'

interface ToolLike {
  readonly name: string
  execute(args: unknown, exec: unknown): Promise<unknown>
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

function makeTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-index-'))
  tempDirs.push(dir)
  return dir
}

/** Minimal subagent + agents + sessions runtime for tool-level wiring tests. */
class MiniRuntime {
  readonly root: AgentRef
  readonly children = new Map<string, AgentRef>()
  readonly names = new Map<string, string>()
  interrupts = 0
  private counter = 0
  readonly subagents: SubagentsLike

  constructor(cwd: string) {
    this.root = {
      id: 'root-1',
      status: 'running',
      session: { id: 'root-1', header: { cwd } },
      model: { current: () => ({ provider: 'deepseek', model: 'chat' }) },
    }
    const children = this.children
    const names = this.names
    const root = this.root
    const self = this
    this.subagents = {
      async startActivation(spec: ActivationSpecLike): Promise<ActivationLike> {
        void spec.parent
        self.counter += 1
        const childName = spec.name ?? `agent-${self.counter}`
        const childId = `child-${self.counter}-${childName}`
        const deferred = Promise.withResolvers<SubagentResultLike>()
        children.set(childId, { id: childId, status: 'running', model: { current: () => ({ provider: 'deepseek', model: 'chat' }) } })
        names.set(childId, childName)
        return { childId, name: childName, result: deferred.promise }
      },
      rootOf: () => root,
      namesOf: (caller: unknown) => {
        const id = (caller as AgentRef).id
        return { self: id === root.id ? 'lead' : names.get(id) ?? id }
      },
      capacityOf: () => ({ running: 0, limit: 12 }),
      interrupt: () => {
        self.interrupts += 1
      },
    }
  }
}

class FakeCtx {
  readonly registeredTools = new Map<string, ToolLike>()
  readonly routes: { kind?: string; path?: string; auth?: string; handler?: Function }[] = []
  readonly listeners = new Map<string, Set<Function>>()
  readonly cleanup: Array<() => unknown> = []
  readonly logs: string[] = []
  readonly commands?: {
    definitions: Map<string, { name: string; description: string; input?: { hint: string }; handler: Function }>
    register: (definition: { name: string; description: string; input?: { hint: string }; handler: Function }) => () => void
  }
  readonly systemPrompt?: {
    sections: Map<string, { name: string; order: number; text: string | Function; replacement?: string; retirement?: string }>
    section: (section: { name: string; order: number; text: string | Function; replacement?: string; retirement?: string }) => () => void
    getSectionOrder: (name: string) => number
  }
  readonly tools = {
    register: (tool: ToolLike) => {
      this.registeredTools.set(tool.name, tool)
      return () => {
        this.registeredTools.delete(tool.name)
      }
    },
  }
  readonly webServer: { register: (route: any) => () => void } | undefined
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

  constructor(readonly runtime: MiniRuntime, options: { webServer?: boolean; commands?: boolean; systemPrompt?: boolean } = {}) {
    if (options.webServer !== false) {
      this.webServer = {
        register: (route: any) => {
          this.routes.push(route)
          return () => {
            const index = this.routes.indexOf(route)
            if (index >= 0) this.routes.splice(index, 1)
          }
        },
      }
    }
    if (options.commands !== false) {
      const definitions = new Map<string, { name: string; description: string; input?: { hint: string }; handler: Function }>()
      this.commands = {
        definitions,
        register: (definition) => {
          definitions.set(definition.name, definition)
          return () => {
            definitions.delete(definition.name)
          }
        },
      }
    }
    if (options.systemPrompt !== false) {
      const sections = new Map<string, { name: string; order: number; text: string | Function; replacement?: string; retirement?: string }>()
      this.systemPrompt = {
        sections,
        section: (section) => {
          sections.set(section.name, section)
          return () => {
            sections.delete(section.name)
          }
        },
        getSectionOrder: (name) => {
          if (name === 'PLAN_POLICY') return 500
          throw new Error(`unexpected section order ${name}`)
        },
      }
    }
  }

  get subagents(): SubagentsLike {
    return this.runtime.subagents
  }

  effect(execute: () => unknown): () => void {
    const result = execute()
    const disposer = typeof result === 'function' ? (result as () => void) : () => {}
    this.cleanup.push(disposer)
    return disposer
  }

  inject(deps: string[], callback: (ctx: FakeCtx) => void): void {
    if (deps.includes('webServer') && this.webServer === undefined) return
    callback(this)
  }

  on(event: string, listener: Function): () => void {
    let set = this.listeners.get(event)
    if (set === undefined) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener)
    return () => {
      set!.delete(listener)
    }
  }

  get(service: string): unknown {
    if (service === 'agents') {
      return {
        get: (id: string) => (id === this.runtime.root.id ? this.runtime.root : this.runtime.children.get(id)),
        list: () => [this.runtime.root, ...this.runtime.children.values()],
      }
    }
    if (service === 'sessions') {
      return {
        get: (id: string) => (id === this.runtime.root.id ? { header: { cwd: this.runtime.root.session?.header?.cwd } } : undefined),
      }
    }
    return undefined
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args)
  }

  unload(): void {
    for (const dispose of this.cleanup.splice(0).reverse()) dispose()
  }
}

const signal = new AbortController().signal

function execOf(agent: AgentRef): unknown {
  return { agent, signal }
}

describe('plugin exports', () => {
  it('exports the Cordis plugin contract and schema', () => {
    expect(name).toBe('dsh-agyswarmplus')
    expect(inject).toEqual(['tools', 'subagents'])
    expect(typeof apply).toBe('function')
    expect(typeof Config).toBe('function')
    const parsed = Config({ dataDir: '', maxWorkers: 8, maxMessageChars: 8000, devMode: false })
    expect(parsed.maxWorkers).toBe(8)
    expect(resolveConfig({}, { env: {}, cwd: '/tmp', home: '/tmp' }).dataRootLabel).toBe('$DSH_HOME/swarm')
  })
})

describe('apply() wiring', () => {
  it('registers the eight tools, one prefix route, and lifecycle listeners; cleanup removes them without killing children', async () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime)
    apply(ctx as never, { dataDir: join(dir, 'data'), maxWorkers: 4, devMode: false })

    expect([...ctx.registeredTools.keys()]).toEqual(['swarm_start', 'swarm_post', 'swarm_read', 'swarm_update', 'swarm_stop', 'swarm_wait', 'swarm_models', 'swarm_switch_model', 'swarm_control'])
    expect(ctx.routes).toHaveLength(1)
    expect(ctx.routes[0]).toMatchObject({ kind: 'prefix', path: '/api/dsh-swarm', auth: 'required' })
    expect(typeof ctx.routes[0]!.handler).toBe('function')
    for (const event of ['subagent/start', 'subagent/end', 'agent/status', 'agent/created', 'agent/inbox/inserted']) {
      expect(ctx.listeners.get(event)?.size ?? 0, `listener for ${event}`).toBe(1)
    }
    expect(ctx.logs.some(line => line.startsWith('info:dsh-agyswarmplus: host ready'))).toBe(true)

    // Removing the plugin releases tools, route and listeners; children stay running.
    ctx.unload()
    expect(ctx.registeredTools.size).toBe(0)
    expect(ctx.routes).toHaveLength(0)
    for (const event of ['subagent/start', 'subagent/end', 'agent/status', 'agent/created', 'agent/inbox/inserted']) {
      expect(ctx.listeners.get(event)?.size ?? 0, `listener for ${event} after unload`).toBe(0)
    }
    expect(runtime.interrupts).toBe(0)
  })

  it('loads without the optional webServer service (tools + events only)', () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime, { webServer: false })
    apply(ctx as never, { dataDir: join(dir, 'data') })
    expect([...ctx.registeredTools.keys()]).toEqual(['swarm_start', 'swarm_post', 'swarm_read', 'swarm_update', 'swarm_stop', 'swarm_wait', 'swarm_models', 'swarm_switch_model', 'swarm_control'])
    expect(ctx.routes).toHaveLength(0)
    expect(ctx.listeners.get('subagent/end')?.size ?? 0).toBe(1)
    ctx.unload()
    expect(ctx.registeredTools.size).toBe(0)
  })

  it('registers the /swarm command and Swarm-mode prompt sections, and removes them on unload', () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime)
    apply(ctx as never, { dataDir: join(dir, 'data') })

    const definition = ctx.commands!.definitions.get('swarm')
    expect(definition).toBeDefined()
    expect(definition!.description).toContain('Swarm')
    expect(definition!.input).toEqual({ hint: '[off|任务]' })
    expect([...ctx.systemPrompt!.sections.keys()].sort()).toEqual(['swarm:policy', 'swarm:status'])
    expect(ctx.systemPrompt!.sections.get('swarm:policy')!.order).toBe(510)
    expect(ctx.systemPrompt!.sections.get('swarm:status')!.order).toBe(511)

    // Before activation the conditional sections are empty for the root agent.
    const policy = ctx.systemPrompt!.sections.get('swarm:policy')!
    const status = ctx.systemPrompt!.sections.get('swarm:status')!
    const rootContext = { agent: runtime.root }
    expect((policy.text as Function)(rootContext)).toBe('')
    expect((status.text as Function)(rootContext)).toBe('')

    // The command handler activates the mode for the root session.
    const outcome = definition!.handler({ agent: { id: 'root-1', session: { id: 'root-1' } }, rawInput: '' })
    expect(outcome).toMatchObject({ kind: 'success' })
    expect(outcome.text).toContain('Swarm 模式已开启')
    expect((policy.text as Function)(rootContext)).toContain('不要调用 swarm_start')
    expect((policy.text as Function)(rootContext)).toContain('当前会话正在使用的模型')
    expect((status.text as Function)(rootContext)).toContain('当前已开启')

    ctx.unload()
    expect(ctx.commands!.definitions.size).toBe(0)
    expect(ctx.systemPrompt!.sections.size).toBe(0)
  })

  it('isolates native delegation and list only in the active Swarm session', async () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime)
    apply(ctx as never, { dataDir: join(dir, 'data') })
    const guard = [...ctx.listeners.get('tools/pre-execute')!][0]!
    const run = (name: string, agent: AgentRef = runtime.root) => guard({ agent, name }, async () => ({ kind: 'allow' }))
    const command = ctx.commands!.definitions.get('swarm')!
    expect(await run('subagent')).toEqual({ kind: 'allow' })
    command.handler({ agent: runtime.root, rawInput: '' })
    for (const name of ['list_subagent_models', 'subagent']) {
      expect(await run(name)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('swarm_models') })
      expect(await run(name, { id: 'other' })).toEqual({ kind: 'allow' })
    }
    expect(await run('swarm_start')).toEqual({ kind: 'allow' })
    const query = ctx.registeredTools.get('swarm_models')!
    const result = JSON.parse(String(await query.execute({}, execOf(runtime.root))))
    expect(result).toMatchObject({ source: 'Hive', catalogAvailable: false, roles: { reviewer: 'inherit' } })
    command.handler({ agent: runtime.root, rawInput: 'off' })
    expect(await run('list_subagent_models')).toEqual({ kind: 'allow' })
    ctx.unload()
    expect(ctx.listeners.get('tools/pre-execute')?.size).toBe(0)
  })

  it('still loads when commands and systemPrompt are not composed', () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime, { commands: false, systemPrompt: false })
    expect(() => apply(ctx as never, { dataDir: join(dir, 'data') })).not.toThrow()
    expect([...ctx.registeredTools.keys()]).toEqual(['swarm_start', 'swarm_post', 'swarm_read', 'swarm_update', 'swarm_stop', 'swarm_wait', 'swarm_models', 'swarm_switch_model', 'swarm_control'])
    ctx.unload()
  })

  it('rejects invalid configuration with a SwarmConfigError and registers nothing', () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime)
    expect(() => apply(ctx as never, { dataDir: join(dir, 'data'), maxWorkers: 99 })).toThrow(SwarmConfigError)
    expect(ctx.registeredTools.size).toBe(0)
    expect(ctx.routes).toHaveLength(0)
    expect(ctx.listeners.size).toBe(0)
  })
})

describe('tool definitions end-to-end', () => {
  it('routes the manager through registered tools and wakes only the addressed wait by a host inbox event', async () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime)
    apply(ctx as never, { dataDir: join(dir, 'data') })
    ctx.commands!.definitions.get('swarm')!.handler({ agent: runtime.root, rawInput: '' })
    const call = async (name: string, agent: AgentRef, args = {}) =>
      JSON.parse(String(await ctx.registeredTools.get(name)!.execute(args, execOf(agent))))
    const delegation = await call('swarm_start', runtime.root, { title: 'Delegate', goal: 'Verify' })
    const manager = runtime.children.get(delegation.workers[0].sessionId)!
    expect(delegation.stage).toBe('delegated')
    const guard = [...ctx.listeners.get('tools/pre-execute')!][0]!
    expect(await guard({ name: 'subagent', agent: manager }, async () => ({ kind: 'allow' }))).toMatchObject({ kind: 'deny' })
    await expect(call('swarm_start', manager, { title: 'A', goal: 'B', workers: [{ name: 'a', task: 'test' }] })).rejects.toThrow('role')
    const batch = await call('swarm_start', manager, { title: 'A', goal: 'B', workers: [{ name: 'a', role: 'verifier', task: 'test' }] })
    expect(batch.stage).toBe('dispatched')
    const wakes: string[] = []
    const parked = (a: AgentRef) => call('swarm_wait', a).then(r => { wakes.push(a.id); return r.reason })
    const parentWait = parked(runtime.root)
    const managerWait = parked(manager)
    await new Promise(resolve => setImmediate(resolve))
    const inserted = [...ctx.listeners.get('agent/inbox/inserted')!][0]!
    inserted({ agent: manager })
    expect(await managerWait).toBe('input')
    expect(wakes).toEqual([manager.id])
    inserted({ agent: runtime.root })
    expect(await parentWait).toBe('input')
    ctx.unload()
  })

  it('runs swarm_start -> swarm_post -> swarm_read -> swarm_update -> swarm_stop through defineTool', async () => {
    const dir = makeTemp()
    const runtime = new MiniRuntime(dir)
    const ctx = new FakeCtx(runtime)
    apply(ctx as never, { dataDir: join(dir, 'data'), maxMessageChars: 8000 })

    const call = async (toolName: string, args: unknown, agent: AgentRef): Promise<any> => {
      const tool = ctx.registeredTools.get(toolName)
      if (tool === undefined) throw new Error(`missing tool ${toolName}`)
      const raw = await tool.execute(args, execOf(agent))
      return JSON.parse(String(raw))
    }

    const start = await call('swarm_start', {
      title: 'Tool path',
      goal: 'Exercise every tool',
      workers: [{ name: 'worker-a', task: 'Do the thing', role: 'implementer' }, { name: 'worker-b', task: 'Check the thing' }],
    }, runtime.root)
    expect(start.ok).toBe(true)
    expect(start.started).toBe(2)
    expect(start.workers[0]).toMatchObject({ name: 'worker-a', role: 'implementer', status: 'working' })
    const childA = start.workers[0].sessionId as string
    const childB = start.workers[1].sessionId as string

    const posted = await call('swarm_post', { intent: 'progress', text: 'status @lead', channel: 'main' }, { id: childA })
    expect(posted).toMatchObject({ ok: true, seq: 1, to: ['lead'], broadcast: false })

    expect(await call('swarm_wait', {}, runtime.root)).toMatchObject({ reason: 'message' })
    const reading = await call('swarm_read', { limit: 10 }, runtime.root)
    expect(reading.ok).toBe(true)
    expect(reading.messages.map((message: any) => [message.seq, message.agent, message.text])).toEqual([[1, 'worker-a', 'status @lead']])

    const leadPost = await call('swarm_post', { intent: 'coordination', text: 'please @worker-b review too', to: ['worker-a'] }, runtime.root)
    expect(leadPost).toMatchObject({ seq: 2, to: ['worker-a', 'worker-b'], broadcast: false })
    // An explicit unknown recipient surfaces as a tool error message.
    await expect(call('swarm_post', { intent: 'progress', text: 'x', to: ['ghost'] }, runtime.root)).rejects.toThrow(/未知收件人/)

    const updated = await call('swarm_update', { title: 'Tool path v2', status: 'completed' }, runtime.root)
    expect(updated).toMatchObject({ ok: true, status: 'completed' })
    expect(updated.updated).toEqual(['title', 'status'])

    // Workers cannot stop/update the swarm.
    await expect(call('swarm_stop', {}, { id: childB })).rejects.toThrow(/只能由 lead/)
    await expect(call('swarm_update', { title: 'nope' }, { id: childB })).rejects.toThrow(/只能由 lead/)

    const stopped = await call('swarm_stop', { reason: 'all done' }, runtime.root)
    expect(stopped).toMatchObject({ ok: true, status: 'stopped' })
    expect(stopped.stopped).toEqual(['worker-a', 'worker-b'])
    expect(runtime.interrupts).toBe(2)

    // Arguments are validated by defineTool before reaching the service.
    await expect(call('swarm_post', { text: 42 }, runtime.root)).rejects.toThrow()
    await expect(call('swarm_read', { limit: 'many' }, runtime.root)).rejects.toThrow()
    // Errors from the service are thrown and carry the model-facing message.
    await expect(call('swarm_start', { title: 'Again', goal: 'x', workers: [{ name: 'lead', task: 't' }] }, runtime.root)).rejects.toThrow(/无效的 worker 名称/)
    expect(new SwarmToolError('x', 'y').code).toBe('x')
    expect(SwarmService).toBeTypeOf('function')
  })
})
