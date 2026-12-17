import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveConfig } from './config.ts'
import { roleKeyFor, type SwarmRoleRoutes } from './shared/protocol.ts'
import {
  SETTINGS_FILE_NAME,
  SwarmModelCatalogUnavailableError,
  SwarmSettingsInvalidError,
  SwarmSettingsService,
  SwarmSettingsStore,
  cleanRoleRoutes,
  normalizeModelCatalog,
} from './settings.ts'
import { profileRoot } from './paths.ts'

const tempDirs: string[] = []
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-settings-'))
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

const DSH_CATALOG = {
  default: { provider: 'opencode-go-ws', model: 'deepseek-v4.1-flash' },
  routableProviders: ['opencode-go', 'opencode-go-ws'],
  groups: [
    {
      id: 'opencode-go',
      name: 'OpenCode Go',
      models: [
        {
          id: 'deepseek-v4.1-flash',
          name: 'DeepSeek V4.1 Flash 1017',
          reasoning: {
            efforts: [
              { id: 'off', name: '关闭' },
              { id: 'low', name: '低' },
              { id: 'high', name: '高' },
              { id: 'max', name: '最高' },
            ],
            defaultEffort: 'max',
          },
        },
        { id: 'muse-ember-1.1-free', name: 'Muse Ember 1.1 Free' },
      ],
    },
    { id: 'opencode-go-ws', name: 'OpenCode Go (WebSocket)', models: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' }] },
    { id: 'broken', name: 'Broken', models: [] },
  ],
  failures: [{ id: 'broken', name: 'Broken', message: '401 unauthorized' }],
}

function makeConfig() {
  const root = temp()
  const dataDir = join(root, 'data')
  return {
    root,
    dataDir,
    config: resolveConfig(
      { dataDir, maxWorkers: 8, maxMessageChars: 8000, devMode: false, maxGraphMessages: 50_000 },
      { env: { DSH_PROFILE: 'settings-test' }, cwd: root, home: root },
    ),
  }
}

function fakeHost(options: { catalog?: unknown; catalogError?: Error; agentModel?: unknown; defaultSelection?: unknown } = {}) {
  const services: Record<string, unknown> = {
    modelController: {
      catalog: async () => {
        if (options.catalogError !== undefined) throw options.catalogError
        return options.catalog ?? DSH_CATALOG
      },
    },
    agents: {
      get: (id: string) => (id === 'root-session-1'
        ? { id, model: { current: () => ('agentModel' in options
          ? options.agentModel
          : { provider: 'opencode-go-ws', model: 'deepseek-v4.1-flash' }) } }
        : undefined),
    },
    agentDefaultModel: {
      currentSelection: () => options.defaultSelection ?? { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
    },
  }
  return {
    services,
    get(name: string): unknown {
      return services[name]
    },
  }
}

describe('roleKeyFor', () => {
  it('maps canonical keys and common labels/Chinese aliases to role keys', () => {
    expect(roleKeyFor('researcher')).toBe('researcher')
    expect(roleKeyFor('检索')).toBe('researcher')
    expect(roleKeyFor('调查员')).toBe('researcher')
    expect(roleKeyFor('fixer')).toBe('implementer')
    expect(roleKeyFor('修改代码')).toBe('implementer')
    expect(roleKeyFor('Code Implementer')).toBe('implementer')
    expect(roleKeyFor('code reviewer')).toBe('reviewer')
    expect(roleKeyFor('测试')).toBe('verifier')
    expect(roleKeyFor('scribe')).toBe('scribe')
    expect(roleKeyFor('记录')).toBe('scribe')
    expect(roleKeyFor('worker')).toBe('general')
    expect(roleKeyFor('')).toBe('general')
    expect(roleKeyFor(undefined)).toBe('general')
  })
})

describe('cleanRoleRoutes', () => {
  it('accepts known roles with valid routes, trims ids, and ignores null entries', () => {
    expect(cleanRoleRoutes({
      researcher: { provider: ' opencode-go ', model: ' muse-ember-1.1-free ', reasoningEffort: ' max ' },
      reviewer: null,
    })).toEqual({ researcher: { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: 'max' } })
    expect(cleanRoleRoutes({
      researcher: { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: '   ' },
    })).toEqual({ researcher: { provider: 'opencode-go', model: 'muse-ember-1.1-free' } })
  })

  it('rejects unknown role keys and malformed routes', () => {
    expect(() => cleanRoleRoutes({ unknown: { provider: 'a', model: 'b' } })).toThrow(SwarmSettingsInvalidError)
    expect(() => cleanRoleRoutes({ researcher: { provider: '', model: 'b' } })).toThrow(/roles\.researcher/)
    expect(() => cleanRoleRoutes({ researcher: 'opencode-go/muse' })).toThrow(/roles\.researcher/)
    expect(() => cleanRoleRoutes(null)).toThrow(/roles 必须是对象/)
    expect(() => cleanRoleRoutes([])).toThrow(/roles 必须是对象/)
    expect(() => cleanRoleRoutes({ researcher: { provider: 'opencode-go', model: 'm', reasoningEffort: 7 } })).toThrow(/roles\.researcher/)
    expect(() => cleanRoleRoutes({ researcher: { provider: 'opencode-go', model: 'm', reasoningEffort: '' } }))
      .not.toThrow()
    expect(() => cleanRoleRoutes({ researcher: { provider: 'opencode-go', model: 'm', reasoningEffort: 'high\u0000' } })).toThrow(/roles\.researcher/)
  })
})

describe('normalizeModelCatalog', () => {
  it('projects provider groups, model ids/names, reasoning metadata and failures', () => {
    const catalog = normalizeModelCatalog(DSH_CATALOG)
    expect(catalog.default).toEqual({ provider: 'opencode-go-ws', model: 'deepseek-v4.1-flash' })
    expect(catalog.groups.map(group => group.id)).toEqual(['opencode-go', 'opencode-go-ws'])
    expect(catalog.groups[0]?.models.map(model => model.id)).toEqual(['deepseek-v4.1-flash', 'muse-ember-1.1-free'])
    expect(catalog.groups[0]?.models[0]?.reasoning).toEqual({
      efforts: [
        { id: 'off', name: '关闭' },
        { id: 'low', name: '低' },
        { id: 'high', name: '高' },
        { id: 'max', name: '最高' },
      ],
      defaultEffort: 'max',
    })
    expect(catalog.groups[0]?.models[1]?.reasoning).toBeUndefined()
    expect(catalog.failures).toEqual([{ id: 'broken', name: 'Broken', message: '401 unauthorized' }])
  })

  it('tolerates malformed catalog shapes', () => {
    expect(normalizeModelCatalog(undefined)).toEqual({ default: null, groups: [], failures: [] })
    expect(normalizeModelCatalog({ groups: [{ id: 'x' }, { id: 'ok', name: 'OK', models: [{ id: 'm' }] }] }))
      .toEqual({ default: null, groups: [], failures: [] })
    const malformed = normalizeModelCatalog({
      groups: [{
        id: 'p',
        name: 'P',
        models: [
          { id: 'a', name: 'A', reasoning: { efforts: [], defaultEffort: 'high' } },
          { id: 'b', name: 'B', reasoning: { efforts: [{ id: 'low' }, { id: '', name: 'X' }, { id: 'high', name: 'High' }] } },
          { id: 'c', name: 'C', reasoning: { efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'missing' } },
        ],
      }],
    })
    expect(malformed.groups[0]?.models[0]?.reasoning).toBeUndefined()
    expect(malformed.groups[0]?.models[1]?.reasoning).toEqual({ efforts: [{ id: 'high', name: 'High' }] })
    expect(malformed.groups[0]?.models[2]?.reasoning).toEqual({ efforts: [{ id: 'low', name: 'Low' }] })
  })
})

describe('SwarmSettingsStore', () => {
  it('reads defaults, persists atomically, and reads back the validated mapping', async () => {
    const { root, dataDir, config } = makeConfig()
    const store = new SwarmSettingsStore(config, { now: () => 1234 })
    expect(await store.read()).toEqual({ version: 1, roles: {} })
    const saved = await store.save({
      implementer: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
      verifier: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
    })
    expect(saved.updatedAt).toBe(1234)
    expect(saved.roles.implementer).toEqual({ provider: 'opencode-go', model: 'muse-ember-1.1-free' })
    expect(saved.roles.verifier).toEqual({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' })
    const file = join(profileRoot(dataDir, config.profileKey), SETTINGS_FILE_NAME)
    expect(existsSync(file)).toBe(true)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      version: 1,
      roles: {
        implementer: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
        verifier: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
      },
      updatedAt: 1234,
    })
    expect(await store.roleRoutes()).toEqual({
      implementer: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
      verifier: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
    })
    // No temporary file is left behind.
    expect(existsSync(`${file}.tmp-${process.pid}-1234`)).toBe(false)
    void root
  })

  it('backs up corrupt settings and falls back to defaults', async () => {
    const { dataDir, config } = makeConfig()
    const store = new SwarmSettingsStore(config, { now: () => 99 })
    const profileDir = profileRoot(dataDir, config.profileKey)
    const file = join(profileDir, SETTINGS_FILE_NAME)
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(file, '{ not json', 'utf8')
    await expect(store.roleRoutes()).rejects.toThrow(SwarmSettingsInvalidError)
    expect(await store.read()).toEqual({ version: 1, roles: {} })
    expect(existsSync(join(profileDir, 'swarm-settings.corrupt-99.json'))).toBe(true)
    await store.save({})
    expect(JSON.parse(readFileSync(file, 'utf8')).roles).toEqual({})
  })
})

describe('SwarmSettingsService', () => {
  it('returns DSH catalog, inherited lead model, and empty roles by default', async () => {
    const { config } = makeConfig()
    const host = fakeHost()
    const settings = new SwarmSettingsService({ host, config })
    const snapshot = await settings.snapshot('root-session-1', 'root-session-1')
    expect(snapshot).toMatchObject({
      ok: true,
      state: 'ready',
      sessionId: 'root-session-1',
      settings: { roles: {} },
      inherited: { provider: 'opencode-go-ws', model: 'deepseek-v4.1-flash' },
      roleKeys: ['swarm-leader', 'researcher', 'implementer', 'verifier', 'reviewer', 'scribe', 'general'],
    })
    expect(snapshot.catalog?.groups[0]?.models.map(model => model.id)).toEqual(['deepseek-v4.1-flash', 'muse-ember-1.1-free'])
    expect(snapshot.catalog?.groups[0]?.models[0]?.reasoning?.defaultEffort).toBe('max')
    expect(snapshot.catalogError).toBeUndefined()
  })

  it('saves only DSH-catalog routes and rejects unknown provider/model pairs', async () => {
    const { config } = makeConfig()
    const settings = new SwarmSettingsService({ host: fakeHost(), config })
    const roles: SwarmRoleRoutes = {
      researcher: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
      implementer: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
    }
    const saved = await settings.save('root-session-1', 'root-session-1', roles)
    expect(saved.settings.roles).toEqual(roles)
    expect(saved.settings.updatedAt).toBeTypeOf('number')
    await expect(settings.save('root-session-1', 'root-session-1', {
      researcher: { provider: 'opencode-go', model: 'not-in-catalog' },
    })).rejects.toThrow(SwarmSettingsInvalidError)
    await expect(settings.save('root-session-1', 'root-session-1', {
      researcher: { provider: 'ghost', model: 'muse-ember-1.1-free' },
    })).rejects.toThrow(/不在 DSH 当前模型目录中/)
    // The failed save did not clobber the previous mapping.
    expect((await settings.snapshot('root-session-1', 'root-session-1')).settings.roles).toEqual(roles)
  })

  it('validates reasoning efforts against the chosen model and keeps them on save', async () => {
    const { config } = makeConfig()
    const settings = new SwarmSettingsService({ host: fakeHost(), config })
    const roles: SwarmRoleRoutes = {
      'swarm-leader': { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
      researcher: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
      implementer: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
      reviewer: { provider: 'opencode-go', model: 'muse-ember-1.1-free' },
    }
    const saved = await settings.save('root-session-1', 'root-session-1', roles)
    expect(saved.settings.roles).toEqual(roles)
    await expect(settings.save('root-session-1', 'root-session-1', {
      researcher: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'xhigh' },
    })).rejects.toThrow(/推理档位「xhigh」.*可用档位.*off、low、high、max/)
    await expect(settings.save('root-session-1', 'root-session-1', {
      researcher: { provider: 'opencode-go', model: 'muse-ember-1.1-free', reasoningEffort: 'high' },
    })).rejects.toThrow(/没有可用的推理档位/)
    // The failed saves did not clobber the previous mapping.
    expect((await settings.snapshot('root-session-1', 'root-session-1')).settings.roles).toEqual(roles)
  })

  it('reports catalog unavailability and refuses saves that cannot be validated', async () => {
    const { config } = makeConfig()
    const host = fakeHost({ catalogError: new Error('boom'), agentModel: null })
    const settings = new SwarmSettingsService({ host, config })
    const snapshot = await settings.snapshot('root-session-1', 'root-session-1')
    expect(snapshot.catalog).toBeNull()
    expect(snapshot.catalogError).toContain('boom')
    // Inherited falls back to the default-model service selection when the catalog is missing.
    expect(snapshot.inherited).toEqual({ provider: 'opencode-go', model: 'muse-ember-1.1-free' })
    await expect(settings.save('root-session-1', 'root-session-1', {})).rejects.toThrow(SwarmModelCatalogUnavailableError)
  })

  it('falls back to DSH default-model selection and catalog default for inherited', async () => {
    const { config } = makeConfig()
    const noAgent = fakeHost({ agentModel: { provider: 'opencode-go', model: 'muse-ember-1.1-free' } })
    // Agent present returns its selection first.
    expect((await new SwarmSettingsService({ host: noAgent, config }).snapshot('root-session-1', 'root-session-1')).inherited)
      .toEqual({ provider: 'opencode-go', model: 'muse-ember-1.1-free' })
    // Remove the live agent: falls back to agentDefaultModel, then catalog.default.
    const services = noAgent.services as Record<string, unknown>
    services.agents = { get: () => undefined }
    services.agentDefaultModel = { currentSelection: () => undefined }
    const inherited = (await new SwarmSettingsService({ host: noAgent, config }).snapshot('root-session-1', 'root-session-1')).inherited
    expect(inherited).toEqual({ provider: 'opencode-go-ws', model: 'deepseek-v4.1-flash' })
  })

  it('keeps the lead session effort when resolving the inherited selection', async () => {
    const { config } = makeConfig()
    const host = fakeHost({ agentModel: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' } })
    const snapshot = await new SwarmSettingsService({ host, config }).snapshot('root-session-1', 'root-session-1')
    expect(snapshot.inherited).toEqual({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'max' })
  })
})
