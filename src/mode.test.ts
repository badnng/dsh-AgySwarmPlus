import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MAX_SWARM_MODE_ENTRIES,
  SWARM_COMMAND_DESCRIPTION,
  SWARM_COMMAND_HINT,
  SWARM_MODE_FILE_NAME,
  SWARM_MODE_POLICY,
  SWARM_MODE_STATUS_ACTIVE,
  SWARM_MODE_STATUS_INACTIVE,
  SWARM_POLICY_SECTION,
  SWARM_STATUS_SECTION,
  SwarmModeService,
  SwarmModeStore,
  type SwarmModeAgentLike,
  type SwarmModeCommandDefinitionLike,
  type SwarmModeInvocationLike,
  type SwarmPromptContextLike,
  type SwarmPromptRegistryLike,
  type SwarmPromptSectionLike,
} from './mode.ts'

const tempDirs: string[] = []

function makeTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-mode-'))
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

interface FakeAgent extends SwarmModeAgentLike {
  readonly id: string
  readonly session: { readonly id: string }
  readonly steered: unknown[]
  inject?: (message: unknown) => void
}

function makeAgent(id = 'root-1', options: { steerError?: Error } = {}): FakeAgent {
  const steered: unknown[] = []
  const agent: FakeAgent = {
    id,
    session: { id },
    steered,
    steer(message) {
      if (options.steerError !== undefined) throw options.steerError
      steered.push(message)
    },
  }
  return agent
}

function makeStore(dir = makeTemp(), now: () => number = () => 1_000): SwarmModeStore {
  const dataDir = join(dir, 'data')
  return new SwarmModeStore({ dataDir, profileKey: 'test' }, { now })
}

function makeService(options: {
  store?: SwarmModeStore
  root?: FakeAgent
  now?: () => number
} = {}): { store: SwarmModeStore; service: SwarmModeService; root: FakeAgent } {
  const store = options.store ?? makeStore()
  const root = options.root ?? makeAgent()
  const service = new SwarmModeService({
    store,
    host: {
      subagents: {
        rootOf: (agent) => {
          const id = (agent as SwarmModeAgentLike | undefined)?.session?.id ?? (agent as SwarmModeAgentLike | undefined)?.id
          return id === undefined || id.startsWith('root') || id.startsWith('other') ? root : root
        },
      },
    },
  })
  return { store, service, root }
}

class FakeCommands {
  readonly definitions: SwarmModeCommandDefinitionLike[] = []
  register(definition: SwarmModeCommandDefinitionLike): () => void {
    this.definitions.push(definition)
    return () => {
      const index = this.definitions.indexOf(definition)
      if (index >= 0) this.definitions.splice(index, 1)
    }
  }
}

class FakePromptRegistry implements SwarmPromptRegistryLike {
  readonly sections: SwarmPromptSectionLike[] = []
  readonly disposed: string[] = []
  getSectionOrder(name: string): number {
    if (name !== 'PLAN_POLICY') throw new Error(`unexpected order name ${name}`)
    return 500
  }
  section(section: SwarmPromptSectionLike): () => void {
    this.sections.push(section)
    return () => {
      this.disposed.push(section.name)
      const index = this.sections.indexOf(section)
      if (index >= 0) this.sections.splice(index, 1)
    }
  }
  text(name: string, context: SwarmPromptContextLike): string {
    const section = this.sections.find(candidate => candidate.name === name)
    if (section === undefined) throw new Error(`missing section ${name}`)
    return typeof section.text === 'function' ? section.text(context) : section.text
  }
}

describe('SwarmModeStore', () => {
  it('persists per-session active/entered flags across store instances and keeps entered after off', () => {
    const dir = makeTemp()
    let clock = 10
    const store = makeStore(dir, () => clock)
    expect(store.read('root-1')).toEqual({ active: false, entered: false })
    expect(store.isActive('root-1')).toBe(false)

    clock = 20
    const on = store.set('root-1', true)
    expect(on).toMatchObject({ changed: true, before: false, state: { active: true, entered: true, updatedAt: 20 } })
    expect(store.read('root-1')).toEqual({ active: true, entered: true, updatedAt: 20 })
    expect(store.isActive('root-1')).toBe(true)

    // Persisted under <dataDir>/<profileKey>/swarm-modes.json.
    const file = join(dir, 'data', 'test', SWARM_MODE_FILE_NAME)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      sessions: { 'root-1': { active: true, entered: true, updatedAt: 20 } },
    })

    // A fresh store reads the same durable state (resume/restart).
    const restarted = makeStore(dir, () => 999)
    expect(restarted.read('root-1')).toEqual({ active: true, entered: true, updatedAt: 20 })
    expect(restarted.isActive('root-1')).toBe(true)

    clock = 30
    const off = restarted.set('root-1', false)
    expect(off).toMatchObject({ changed: true, before: true, state: { active: false, entered: true, updatedAt: 999 } })
    expect(restarted.read('root-1')).toEqual({ active: false, entered: true, updatedAt: 999 })

    // Repeated off is a no-op and does not create entries for unknown sessions.
    expect(restarted.set('root-1', false)).toMatchObject({ changed: false, before: false })
    expect(restarted.set('never-seen', false)).toMatchObject({ changed: false, before: false })
    expect(restarted.read('never-seen')).toEqual({ active: false, entered: false })
    expect(Object.keys(restarted.all())).toEqual(['root-1'])
  })

  it('backs up corrupt state files and falls back to inactive mode', () => {
    const dir = makeTemp()
    const file = join(dir, 'data', 'test', SWARM_MODE_FILE_NAME)
    mkdirSync(join(dir, 'data', 'test'), { recursive: true })
    writeFileSync(file, '{ not json', 'utf8')
    const store = new SwarmModeStore({ dataDir: join(dir, 'data'), profileKey: 'test' }, { now: () => 777 })
    expect(store.read('root-1')).toEqual({ active: false, entered: false })
    const backups = readdirSync(join(dir, 'data', 'test')).filter(name => name.startsWith('swarm-modes.corrupt-'))
    expect(backups).toEqual(['swarm-modes.corrupt-777.json'])
    expect(readFileSync(join(dir, 'data', 'test', backups[0]!), 'utf8')).toBe('{ not json')

    // A wrong top-level shape is treated as corrupt as well; malformed entries are skipped.
    const dir2 = makeTemp()
    const file2 = join(dir2, 'data', 'test', SWARM_MODE_FILE_NAME)
    mkdirSync(join(dir2, 'data', 'test'), { recursive: true })
    writeFileSync(file2, JSON.stringify({ sessions: { good: { active: true }, bad: { active: 'yes' }, empty: null } }), 'utf8')
    const store2 = makeStore(dir2)
    expect(store2.read('good')).toEqual({ active: true, entered: true, updatedAt: 0 })
    expect(store2.read('bad')).toEqual({ active: false, entered: false })
    expect(store2.read('empty')).toEqual({ active: false, entered: false })
  })

  it('bounds persisted entries to MAX_SWARM_MODE_ENTRIES and keeps the newest', () => {
    expect(MAX_SWARM_MODE_ENTRIES).toBeGreaterThanOrEqual(1)
    const dir = makeTemp()
    let clock = 0
    const store = makeStore(dir, () => clock)
    for (let index = 0; index < MAX_SWARM_MODE_ENTRIES + 3; index += 1) {
      clock = index + 1
      store.set(`s-${index}`, true)
    }
    const all = store.all()
    expect(Object.keys(all)).toHaveLength(MAX_SWARM_MODE_ENTRIES)
    expect(store.read('s-0').active).toBe(false)
    expect(store.read(`s-${MAX_SWARM_MODE_ENTRIES + 2}`).active).toBe(true)
  })
})

describe('SwarmModeService /swarm command', () => {
  it('activates mode on bare /swarm without sending a message', () => {
    const { store, service, root } = makeService()
    const result = service.handleInvocation({ agent: root, rawInput: '  ' })
    expect(result.kind).toBe('success')
    expect(result.text).toContain('Swarm 模式已开启')
    expect(result.text).toContain('/swarm off')
    expect(root.steered).toHaveLength(0)
    expect(store.read('root-1')).toMatchObject({ active: true, entered: true })
  })

  it('activates mode and steers /swarm <task> as one user message on the current session', () => {
    const { store, service, root } = makeService()
    const result = service.handleInvocation({ agent: root, rawInput: '  修复登录重试，并补测试  ' })
    expect(result.kind).toBe('success')
    expect(result.text).toContain('任务已发送')
    expect(store.isActive('root-1')).toBe(true)
    expect(root.steered).toHaveLength(1)
    const message = root.steered[0] as { id: string; role: string; content: { type: string; text: string }[]; source: { kind: string } }
    expect(message.role).toBe('user')
    expect(typeof message.id).toBe('string')
    expect(message.id.length).toBeGreaterThan(0)
    expect(message.content).toEqual([{ type: 'text', text: '/swarm 修复登录重试，并补测试' }])
    expect(message.source).toEqual({ kind: 'user' })

    // A second task while mode is already active steers without toggling state.
    const second = service.handleInvocation({ agent: root, rawInput: '顺便更新文档' })
    expect(second.kind).toBe('success')
    expect(second.text).toContain('等待 lead 按 Hive 角色配置分工')
    expect(root.steered[1]).toMatchObject({ content: [{ type: 'text', text: '/swarm 顺便更新文档' }] })
    expect(root.steered).toHaveLength(2)
  })

  it('treats /swarm on as activation and /swarm off as leaving without stopping swarms', () => {
    const { store, service, root } = makeService()
    const on = service.handleInvocation({ agent: root, rawInput: 'on' })
    expect(on.kind).toBe('success')
    expect(root.steered).toHaveLength(0)
    expect(store.isActive('root-1')).toBe(true)

    const off = service.handleInvocation({ agent: root, rawInput: ' off ' })
    expect(off.kind).toBe('success')
    expect(off.text).toContain('已退出 Swarm 模式')
    expect(off.text).toContain('不会被停止')
    expect(store.read('root-1')).toMatchObject({ active: false, entered: true })
    expect(root.steered).toHaveLength(0)

    const again = service.handleInvocation({ agent: root, rawInput: 'off' })
    expect(again.kind).toBe('success')
    expect(again.text).toContain('未开启')
  })

  it('rejects child-session callers, aborted calls, and missing agents', () => {
    const { store, service, root } = makeService()
    const child = makeAgent('child-1', {})
    // rootOf resolves the root agent for every caller in this fake host.
    const childResult = service.handleInvocation({ agent: child, rawInput: 'fix it' })
    expect(childResult.kind).toBe('error')
    expect(childResult.text).toContain('主会话')
    expect(store.isActive('root-1')).toBe(false)
    expect(child.steered).toHaveLength(0)

    const abort = new AbortController()
    abort.abort()
    const aborted = service.handleInvocation({ agent: root, rawInput: 'fix it', signal: abort.signal })
    expect(aborted.kind).toBe('error')
    expect(store.isActive('root-1')).toBe(false)

    const missing = service.handleInvocation({ agent: undefined as unknown as SwarmModeAgentLike, rawInput: '' })
    expect(missing.kind).toBe('error')
  })

  it('reports a steer failure while keeping the mode active', () => {
    const dir = makeTemp()
    const store = makeStore(dir)
    const root = makeAgent('root-1', { steerError: new Error('inbox closed') })
    const service = new SwarmModeService({ store, host: { subagents: { rootOf: () => root } } })
    const result = service.handleInvocation({ agent: root, rawInput: 'do the work' })
    expect(result.kind).toBe('error')
    expect(result.text).toContain('任务发送失败')
    expect(result.text).toContain('inbox closed')
    expect(store.isActive('root-1')).toBe(true)
  })

  it('registers the /swarm command definition with discovery metadata and disposer', async () => {
    const { service } = makeService()
    const commands = new FakeCommands()
    const dispose = service.registerCommands(commands)
    expect(commands.definitions).toHaveLength(1)
    const definition = commands.definitions[0]!
    expect(definition.name).toBe('swarm')
    expect(definition.description).toBe(SWARM_COMMAND_DESCRIPTION)
    expect(definition.input).toEqual({ hint: SWARM_COMMAND_HINT })
    const invocation: SwarmModeInvocationLike = { agent: makeAgent('root-1'), rawInput: '任务' }
    const outcome = await definition.handler(invocation)
    expect(outcome.kind).toBe('success')
    // The def's own command output is sync; verify it activates the shared store.
    expect(service.isActive('root-1')).toBe(true)
    dispose()
    expect(commands.definitions).toHaveLength(0)
  })
})

describe('SwarmModeService prompt sections', () => {
  it('exposes current role settings only while active and refreshes after a settings change', () => {
    const { store, root } = makeService()
    let route = 'muse'
    const service = new SwarmModeService({ store, promptRoles: () => route })
    const prompts = new FakePromptRegistry()
    service.registerPrompt(prompts)
    store.set(root.id, true)
    expect(prompts.text(SWARM_STATUS_SECTION, { agent: root })).toContain('muse')
    route = 'glm'
    expect(prompts.text(SWARM_STATUS_SECTION, { agent: root })).toContain('glm')
    store.set(root.id, false)
    expect(prompts.text(SWARM_STATUS_SECTION, { agent: root })).not.toContain('glm')
  })

  it('registers conditional policy/status sections that follow active and entered state', () => {
    const { store, service, root } = makeService()
    const prompts = new FakePromptRegistry()
    const dispose = service.registerPrompt(prompts)
    expect(prompts.sections.map(section => [section.name, section.order])).toEqual([
      [SWARM_POLICY_SECTION, 510],
      [SWARM_STATUS_SECTION, 511],
    ])
    expect(prompts.sections[0]!.retirement).toContain('Swarm 模式')
    expect(prompts.sections[1]!.replacement).toBe('')

    const rootContext: SwarmPromptContextLike = { agent: root }
    const otherContext: SwarmPromptContextLike = { agent: makeAgent('other-1') }
    const emptyContext: SwarmPromptContextLike = {}

    // Before activation, nothing is contributed for any session.
    expect(prompts.text(SWARM_POLICY_SECTION, rootContext)).toBe('')
    expect(prompts.text(SWARM_STATUS_SECTION, rootContext)).toBe('')
    expect(prompts.text(SWARM_POLICY_SECTION, emptyContext)).toBe('')

    service.handleInvocation({ agent: root, rawInput: '' })
    expect(prompts.text(SWARM_POLICY_SECTION, rootContext)).toBe(SWARM_MODE_POLICY)
    const policy = prompts.text(SWARM_POLICY_SECTION, rootContext)
    expect(policy).toContain('确认前暂停派工')
    expect(policy).toContain('尽早调用 swarm_start')
    expect(policy).toContain('默认省略 workers[].model')
    expect(policy).toContain('started 大于 0')
    expect(policy).toContain('avoidModel')
    expect(policy).toContain('禁止改动区域')
    expect(prompts.text(SWARM_POLICY_SECTION, rootContext)).toContain('不要调用 swarm_start')
    expect(prompts.text(SWARM_POLICY_SECTION, rootContext)).toContain('当前会话正在使用的模型')
    expect(prompts.text(SWARM_STATUS_SECTION, rootContext)).toBe(SWARM_MODE_STATUS_ACTIVE)
    // Other sessions and worker-like agents without the root id stay unaffected.
    expect(prompts.text(SWARM_POLICY_SECTION, otherContext)).toBe('')
    expect(prompts.text(SWARM_STATUS_SECTION, otherContext)).toBe('')

    service.handleInvocation({ agent: root, rawInput: 'off' })
    // Policy stays after the first entry (cache-friendly, like plan:policy); only status flips.
    expect(prompts.text(SWARM_POLICY_SECTION, rootContext)).toBe(SWARM_MODE_POLICY)
    expect(prompts.text(SWARM_STATUS_SECTION, rootContext)).toBe(SWARM_MODE_STATUS_INACTIVE)
    expect(store.read('root-1')).toMatchObject({ active: false, entered: true })

    dispose()
    expect(prompts.sections).toHaveLength(0)
    expect(prompts.disposed.sort()).toEqual([SWARM_POLICY_SECTION, SWARM_STATUS_SECTION].sort())
  })

  it('does not require the store to have been written before first prompt assembly', () => {
    const { service } = makeService()
    const prompts = new FakePromptRegistry()
    service.registerPrompt(prompts)
    expect(prompts.text(SWARM_POLICY_SECTION, { agent: makeAgent('root-1') })).toBe('')
  })
})
