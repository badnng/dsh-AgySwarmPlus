import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DATA_ROOT_SYMBOLIC_CONFIGURED,
  DATA_ROOT_SYMBOLIC_DEFAULT,
  ScreenshotPathError,
  dataRootLabel,
  defaultDataDir,
  detectImageKind,
  isPathInside,
  isSafeRelativePath,
  isScreenshotId,
  isSwarmId,
  newScreenshotId,
  newSwarmId,
  readScreenshotSource,
  resolveDataDir,
  resolveDshHome,
  resolveSwarmDir,
  sanitizeProfileKey,
  sessionDirSegment,
  swarmRelativeDir,
  workspaceKeyFor,
} from './paths.ts'

const HOME = resolve('/home/tester')
const CWD = resolve('/work/project')

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(4)])

const tempDirs: string[] = []

function makeTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-paths-'))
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

describe('data directory resolution', () => {
  it('uses $DSH_HOME when set', () => {
    expect(resolveDshHome({ env: { DSH_HOME: '/srv/dsh' }, cwd: CWD, home: HOME })).toBe(resolve('/srv/dsh'))
    expect(defaultDataDir({ env: { DSH_HOME: '/srv/dsh' }, cwd: CWD, home: HOME })).toBe(join(resolve('/srv/dsh'), 'swarm'))
  })

  it('ignores empty/whitespace DSH_HOME and falls back to ~/.dsh/swarm', () => {
    expect(resolveDshHome({ env: { DSH_HOME: '   ' }, cwd: CWD, home: HOME })).toBe(join(HOME, '.dsh'))
    expect(resolveDataDir('', { env: {}, cwd: CWD, home: HOME })).toBe(join(HOME, '.dsh', 'swarm'))
    expect(resolveDataDir(undefined, { env: {}, cwd: CWD, home: HOME })).toBe(join(HOME, '.dsh', 'swarm'))
  })

  it('expands ~ and resolves relative paths against cwd', () => {
    expect(resolveDataDir('~', { env: {}, cwd: CWD, home: HOME })).toBe(HOME)
    expect(resolveDataDir('~/swarm-data', { env: {}, cwd: CWD, home: HOME })).toBe(join(HOME, 'swarm-data'))
    expect(resolveDataDir('data/swarm', { env: {}, cwd: CWD, home: HOME })).toBe(join(CWD, 'data', 'swarm'))
    expect(resolveDataDir('/abs/swarm', { env: {}, cwd: CWD, home: HOME })).toBe(resolve('/abs/swarm'))
  })

  it('reports symbolic data root labels and never an absolute path', () => {
    expect(dataRootLabel('')).toBe(DATA_ROOT_SYMBOLIC_DEFAULT)
    expect(dataRootLabel('   ')).toBe(DATA_ROOT_SYMBOLIC_DEFAULT)
    expect(dataRootLabel('/var/swarm')).toBe(DATA_ROOT_SYMBOLIC_CONFIGURED)
    expect(DATA_ROOT_SYMBOLIC_DEFAULT).toBe('$DSH_HOME/swarm')
  })
})

describe('keys and segments', () => {
  it('sanitizes profile keys and defaults to default', () => {
    expect(sanitizeProfileKey(undefined)).toBe('default')
    expect(sanitizeProfileKey('')).toBe('default')
    expect(sanitizeProfileKey('  ')).toBe('default')
    expect(sanitizeProfileKey('web')).toBe('web')
    expect(sanitizeProfileKey('My Profile!')).toBe('my-profile')
    expect(sanitizeProfileKey('../evil')).toBe('evil')
    expect(sanitizeProfileKey('...')).toBe('default')
  })

  it('derives stable workspace keys from cwd', () => {
    expect(workspaceKeyFor(undefined)).toBe('ws-unknown')
    expect(workspaceKeyFor('')).toBe('ws-unknown')
    const key = workspaceKeyFor('C:\\work\\project')
    expect(key).toMatch(/^ws-[0-9a-f]{12}$/)
    expect(workspaceKeyFor('C:\\work\\project')).toBe(key)
    expect(workspaceKeyFor('C:\\work\\other')).not.toBe(key)
  })

  it('makes safe session directory segments without collapsing distinct ids', () => {
    expect(sessionDirSegment('session-abc_123')).toBe('session-abc_123')
    expect(sessionDirSegment('a/b:c')).toMatch(/^a_b_c-[0-9a-f]{8}$/)
    expect(sessionDirSegment('../..')).toMatch(/^[a-z0-9_]+-[0-9a-f]{8}$/)
    expect(sessionDirSegment('a:b')).not.toBe(sessionDirSegment('a_b'))
    expect(sessionDirSegment('')).toMatch(/^s-[0-9a-f]{8}$/)
  })

  it('mints valid swarm and screenshot ids', () => {
    const swarmId = newSwarmId(1_700_000_000_000)
    expect(isSwarmId(swarmId)).toBe(true)
    expect(isSwarmId('sw-nope')).toBe(false)
    expect(swarmId).toMatch(/^sw-[a-z0-9]+-[a-z0-9]{8}$/)
    const shotId = newScreenshotId(1_700_000_000_000)
    expect(isScreenshotId(shotId)).toBe(true)
    expect(isScreenshotId('../../etc/passwd')).toBe(false)
  })

  it('computes relative swarm directories and rejects traversal', () => {
    const workspace = workspaceKeyFor('/work/project')
    const swarmId = newSwarmId(1)
    const dir = swarmRelativeDir(workspace, 'session-1', swarmId)
    expect(dir).toBe(`${workspace}/session-1/${swarmId}`)
    expect(isSafeRelativePath(dir)).toBe(true)
    expect(resolveSwarmDir('/root/profile', dir)).toBe(resolve('/root/profile', ...dir.split('/')))
    expect(resolveSwarmDir('/root/profile', '../outside')).toBeUndefined()
    expect(resolveSwarmDir('/root/profile', 'a/../../b')).toBeUndefined()
    expect(resolveSwarmDir('/root/profile', '/etc/passwd')).toBeUndefined()
    expect(isPathInside('/a/b', '/a/b/c')).toBe(true)
    expect(isPathInside('/a/b', '/a/bc')).toBe(false)
    expect(isPathInside('/a/b', '/a')).toBe(false)
  })
})

describe('screenshot source validation', () => {
  it('detects image kinds from magic bytes', () => {
    expect(detectImageKind(PNG)).toBe('png')
    expect(detectImageKind(JPEG)).toBe('jpeg')
    expect(detectImageKind(WEBP)).toBe('webp')
    expect(detectImageKind(Buffer.from('not an image'))).toBeUndefined()
  })

  it('accepts a valid image inside the root cwd (relative path)', () => {
    const root = makeTemp()
    const cwd = join(root, 'workspace')
    const dataDir = join(root, 'data')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(cwd, 'shot.png'), PNG)
    const source = readScreenshotSource('shot.png', { rootCwd: cwd, dataDir, caption: '  hello   world  ' })
    expect(source.kind).toBe('png')
    expect(source.extension).toBe('png')
    expect(source.bytes.length).toBe(PNG.length)
    expect(source.caption).toBe('hello world')
  })

  it('accepts an absolute image inside the data directory', () => {
    const root = makeTemp()
    const cwd = join(root, 'workspace')
    const dataDir = join(root, 'data')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    const image = join(dataDir, 'capture.jpg')
    writeFileSync(image, JPEG)
    const source = readScreenshotSource(image, { rootCwd: cwd, dataDir })
    expect(source.kind).toBe('jpeg')
    expect(source.extension).toBe('jpg')
  })

  it('rejects paths outside the workspace and data directory', () => {
    const root = makeTemp()
    const cwd = join(root, 'workspace')
    const dataDir = join(root, 'data')
    const outside = join(root, 'outside')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, 'loot.png'), PNG)
    expect(() => readScreenshotSource('../outside/loot.png', { rootCwd: cwd, dataDir })).toThrow(ScreenshotPathError)
    expect(() => readScreenshotSource(join(outside, 'loot.png'), { rootCwd: cwd, dataDir })).toThrow(ScreenshotPathError)
  })

  it('rejects wrong extension, fake magic, directories, and missing files', () => {
    const root = makeTemp()
    const cwd = join(root, 'workspace')
    const dataDir = join(root, 'data')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(cwd, 'shot.png'), Buffer.from('plain text pretending to be an image'))
    writeFileSync(join(cwd, 'shot.txt'), PNG)
    writeFileSync(join(cwd, 'shot.gif'), PNG)
    mkdirSync(join(cwd, 'folder.png'))
    expect(() => readScreenshotSource('shot.png', { rootCwd: cwd, dataDir })).toThrow(/内容与扩展名/)
    expect(() => readScreenshotSource('shot.txt', { rootCwd: cwd, dataDir })).toThrow(/仅支持/)
    expect(() => readScreenshotSource('shot.gif', { rootCwd: cwd, dataDir })).toThrow(/仅支持/)
    expect(() => readScreenshotSource('folder.png', { rootCwd: cwd, dataDir })).toThrow(/普通文件/)
    expect(() => readScreenshotSource('missing.png', { rootCwd: cwd, dataDir })).toThrow(/不存在/)
    expect(() => readScreenshotSource('', { rootCwd: cwd, dataDir })).toThrow(ScreenshotPathError)
    expect(() => readScreenshotSource('shot.png', { dataDir })).toThrow(/相对路径/)
  })

  it('rejects an overly long caption', () => {
    const root = makeTemp()
    const cwd = join(root, 'workspace')
    const dataDir = join(root, 'data')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(cwd, 'shot.png'), PNG)
    expect(() => readScreenshotSource('shot.png', { rootCwd: cwd, dataDir, caption: 'x'.repeat(201) })).toThrow(/200/)
  })
})
