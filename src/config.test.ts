import { describe, expect, it } from 'vitest'
import { join, resolve } from 'node:path'
import {
  Config,
  DEFAULT_MAX_GRAPH_MESSAGES,
  MAX_MAX_WORKERS,
  SwarmConfigError,
  resolveConfig,
} from './config.ts'
import { DEFAULT_MAX_MESSAGE_CHARS, DEFAULT_MAX_WORKERS } from './shared/protocol.ts'

const HOME = resolve('/home/tester')
const CWD = resolve('/work/project')

describe('Config schema', () => {
  it('accepts the cordis.patch.yml shape and materializes defaults', () => {
    const parsed = Config({ dataDir: '', maxWorkers: 8, maxMessageChars: 8000, devMode: false })
    expect(parsed).toEqual({ dataDir: '', maxWorkers: 8, maxMessageChars: 8000, devMode: false, maxGraphMessages: DEFAULT_MAX_GRAPH_MESSAGES, syncFullAccess: false, minFreeMiB: 2048 })
  })

  it('fills defaults for omitted fields', () => {
    const parsed = Config({})
    expect(parsed.maxWorkers).toBe(DEFAULT_MAX_WORKERS)
    expect(parsed.maxMessageChars).toBe(DEFAULT_MAX_MESSAGE_CHARS)
    expect(parsed.devMode).toBe(false)
    expect(parsed.dataDir).toBe('')
  })

  it('rejects values outside the bounds', () => {
    expect(() => Config({ maxWorkers: 0 })).toThrow(/maxWorkers/)
    expect(() => Config({ maxWorkers: MAX_MAX_WORKERS + 1 })).toThrow(/maxWorkers/)
    expect(() => Config({ maxWorkers: 4.5 })).toThrow()
    expect(() => Config({ maxMessageChars: 10 })).toThrow(/maxMessageChars/)
    expect(() => Config({ maxMessageChars: 99_999 })).toThrow(/maxMessageChars/)
    expect(() => Config({ maxGraphMessages: 0 })).toThrow(/maxGraphMessages/)
    expect(() => Config({ devMode: 'yes' as unknown as boolean })).toThrow(/devMode/)
  })
})

describe('resolveConfig', () => {
  it('resolves defaults: $DSH_HOME/swarm, profile default, limits', () => {
    const resolved = resolveConfig({}, { env: {}, cwd: CWD, home: HOME })
    expect(resolved.dataDir).toBe(join(HOME, '.dsh', 'swarm'))
    expect(resolved.dataRootLabel).toBe('$DSH_HOME/swarm')
    expect(resolved.profileKey).toBe('default')
    expect(resolved.maxWorkers).toBe(DEFAULT_MAX_WORKERS)
    expect(resolved.maxMessageChars).toBe(DEFAULT_MAX_MESSAGE_CHARS)
    expect(resolved.devMode).toBe(false)
    expect(resolved.maxGraphMessages).toBe(DEFAULT_MAX_GRAPH_MESSAGES)
  })

  it('honors DSH_HOME, DSH_PROFILE, and explicit dataDir', () => {
    const env = { DSH_HOME: '/srv/dsh', DSH_PROFILE: 'Web Profile!!' }
    const defaults = resolveConfig({}, { env, cwd: CWD, home: HOME })
    expect(defaults.dataDir).toBe(join(resolve('/srv/dsh'), 'swarm'))
    expect(defaults.dataRootLabel).toBe('$DSH_HOME/swarm')
    expect(defaults.profileKey).toBe('web-profile')

    const explicit = resolveConfig({ dataDir: '/var/swarm-data', maxWorkers: 12, maxMessageChars: 500, devMode: true }, { env, cwd: CWD, home: HOME })
    expect(explicit.dataDir).toBe(resolve('/var/swarm-data'))
    expect(explicit.dataRootLabel).toBe('configured dataDir')
    expect(explicit.maxWorkers).toBe(12)
    expect(explicit.maxMessageChars).toBe(500)
    expect(explicit.devMode).toBe(true)
  })

  it('ignores empty or whitespace-only dataDir and env values', () => {
    const resolved = resolveConfig({ dataDir: '   ' }, { env: { DSH_HOME: '  ', DSH_PROFILE: '   ' }, cwd: CWD, home: HOME })
    expect(resolved.dataDir).toBe(join(HOME, '.dsh', 'swarm'))
    expect(resolved.dataRootLabel).toBe('$DSH_HOME/swarm')
    expect(resolved.profileKey).toBe('default')
  })

  it('accepts a direct config object without loader defaults', () => {
    const resolved = resolveConfig(undefined, { env: {}, cwd: CWD, home: HOME })
    expect(resolved.maxWorkers).toBe(8)
    expect(resolved.devMode).toBe(false)
  })

  it('rejects invalid values with a SwarmConfigError naming every issue', () => {
    let caught: unknown
    try {
      resolveConfig({ maxWorkers: 99, maxMessageChars: 5, devMode: 'nope' as unknown as boolean, maxGraphMessages: 0 }, { env: {}, cwd: CWD, home: HOME })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(SwarmConfigError)
    const issues = (caught as SwarmConfigError).issues
    expect(issues.length).toBe(4)
    expect(issues.join(' | ')).toMatch(/maxWorkers/)
    expect(issues.join(' | ')).toMatch(/maxMessageChars/)
    expect(issues.join(' | ')).toMatch(/devMode/)
    expect(issues.join(' | ')).toMatch(/maxGraphMessages/)
  })

  it('rejects non-integer and non-number numeric fields', () => {
    expect(() => resolveConfig({ maxWorkers: 2.5 }, { env: {}, cwd: CWD, home: HOME })).toThrow(SwarmConfigError)
    expect(() => resolveConfig({ maxWorkers: '8' as unknown as number }, { env: {}, cwd: CWD, home: HOME })).toThrow(SwarmConfigError)
    expect(() => resolveConfig({ dataDir: 5 as unknown as string }, { env: {}, cwd: CWD, home: HOME })).toThrow(SwarmConfigError)
  })
})
