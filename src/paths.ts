/**
 * Deterministic data-path construction for dsh-agyswarmplus.
 *
 * Layout (all under the resolved data directory):
 *   <dataDir>/<profileKey>/session-index.json
 *   <dataDir>/<profileKey>/<workspaceKey>/<rootSessionSegment>/<swarmId>/
 *     meta.json  members.json  board.jsonl  events.jsonl  shots/
 *
 * Nothing here touches the filesystem except the explicit helpers used by the
 * store and the screenshot writer; pure path functions are exported for tests.
 */

import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'

/** Directory name under the DSH home used when `dataDir` is not configured. */
export const SWARM_DIR_NAME = 'swarm'

export const INDEX_FILE_NAME = 'session-index.json'
export const META_FILE_NAME = 'meta.json'
export const MEMBERS_FILE_NAME = 'members.json'
export const BOARD_FILE_NAME = 'board.jsonl'
export const EVENTS_FILE_NAME = 'events.jsonl'
export const SHOTS_DIR_NAME = 'shots'

export const DEFAULT_PROFILE_KEY = 'default'
export const DEFAULT_WORKSPACE_KEY = 'ws-unknown'

/** Symbolic data-root labels sent to the browser; absolute paths never leave the host. */
export const DATA_ROOT_SYMBOLIC_DEFAULT = '$DSH_HOME/swarm'
export const DATA_ROOT_SYMBOLIC_CONFIGURED = 'configured dataDir'

/** Hard cap for one copied screenshot (10 MiB). */
export const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024

/** Image extensions accepted for screenshots. */
export const SCREENSHOT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const

export type ScreenshotExtension = (typeof SCREENSHOT_EXTENSIONS)[number]

/** Image kind detected from magic bytes. */
export type ImageKind = 'png' | 'jpeg' | 'webp'

/** Inputs that make path resolution testable without touching process state. */
export interface PathResolutionOptions {
  /** Environment map; defaults to `process.env`. */
  env?: NodeJS.ProcessEnv
  /** Current working directory for relative paths; defaults to `process.cwd()`. */
  cwd?: string
  /** User home directory used for `~` and the `~/.dsh` fallback; defaults to `os.homedir()`. */
  home?: string
}

/** Resolve the effective environment/cwd/home inputs once. */
function resolveOptions(options: PathResolutionOptions = {}): Required<Omit<PathResolutionOptions, 'env'>> & { env: NodeJS.ProcessEnv } {
  return {
    env: options.env ?? process.env,
    cwd: options.cwd ?? process.cwd(),
    home: options.home ?? homedir(),
  }
}

/** Expand only a leading `~` (bare, `~/...`, or `~\...`). */
export function expandHomePath(path: string, home: string): string {
  const value = path.trim()
  if (value === '~') return home
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(home, value.slice(2))
  return value
}

/**
 * Resolve the DSH home directory: non-empty `$DSH_HOME` (whitespace ignored),
 * else `~/.dsh`. A relative `$DSH_HOME` resolves against cwd.
 */
export function resolveDshHome(options: PathResolutionOptions = {}): string {
  const { env, cwd, home } = resolveOptions(options)
  const configured = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  if (configured.length > 0) {
    const expanded = expandHomePath(configured, home)
    return isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded)
  }
  return join(home, '.dsh')
}

/** The default data directory, `<DSH_HOME>/swarm`. */
export function defaultDataDir(options: PathResolutionOptions = {}): string {
  return join(resolveDshHome(options), SWARM_DIR_NAME)
}

/**
 * Resolve the configured `dataDir`.
 *
 * Empty/whitespace-only values are ignored (the `cordis.patch.yml` default is
 * `''`), falling back to `$DSH_HOME/swarm` → `~/.dsh/swarm`. `~` expands to the
 * user home; relative paths resolve against cwd.
 */
export function resolveDataDir(dataDir: string | undefined | null, options: PathResolutionOptions = {}): string {
  const { cwd, home } = resolveOptions(options)
  const raw = typeof dataDir === 'string' ? dataDir.trim() : ''
  if (raw.length === 0) return defaultDataDir(options)
  const expanded = expandHomePath(raw, home)
  return isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded)
}

/** Symbolic label for the configured data root; never an absolute path. */
export function dataRootLabel(dataDir: string | undefined): string {
  const raw = typeof dataDir === 'string' ? dataDir.trim() : ''
  if (raw.length === 0) return DATA_ROOT_SYMBOLIC_DEFAULT
  // An explicitly configured path that happens to equal the default is still
  // reported as configured: the user chose it.
  return DATA_ROOT_SYMBOLIC_CONFIGURED
}

/** Sanitize `$DSH_PROFILE`; absent or unusable values become `default`. */
export function sanitizeProfileKey(raw: string | undefined | null): string {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (value.length === 0) return DEFAULT_PROFILE_KEY
  let key = value.replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '')
  if (key.length > 32) key = key.slice(0, 32).replace(/[-_]+$/g, '')
  if (key.length === 0 || key === '.' || key === '..') return DEFAULT_PROFILE_KEY
  return key
}

/** Profile key for the current process. */
export function resolveProfileKey(options: PathResolutionOptions = {}): string {
  const { env } = resolveOptions(options)
  return sanitizeProfileKey(env.DSH_PROFILE)
}

/** Workspace key derived from the root session's cwd (`ws-<sha256[:12]>`). */
export function workspaceKeyFor(cwd: string | undefined | null): string {
  const value = typeof cwd === 'string' ? cwd.trim() : ''
  if (value.length === 0) return DEFAULT_WORKSPACE_KEY
  return `ws-${createHash('sha256').update(value).digest('hex').slice(0, 12)}`
}

/** Windows device names that cannot be used as directory segments. */
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * Turn an arbitrary session id into a collision-resistant directory segment.
 * Safe ids are used verbatim; anything else gets a short hash suffix so two
 * distinct ids cannot collapse onto one directory.
 */
export function sessionDirSegment(sessionId: string): string {
  const raw = sessionId.trim()
  if (raw.length > 0 && /^[A-Za-z0-9_-]{1,80}$/.test(raw) && !WINDOWS_RESERVED.test(raw)) return raw
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64)
  const suffix = createHash('sha256').update(raw).digest('hex').slice(0, 8)
  return `${cleaned.length > 0 ? cleaned : 's'}-${suffix}`
}

/** Validate a swarm id generated by {@link newSwarmId} (directory-safe). */
export function isSwarmId(value: string): boolean {
  return /^sw-[a-z0-9]+-[a-z0-9]{8}$/.test(value)
}

/** Mint a filesystem-safe, sortable swarm id. */
export function newSwarmId(now: number = Date.now()): string {
  const stamp = Math.max(0, Math.floor(now)).toString(36)
  const random = randomUUID().replace(/-/g, '').slice(0, 8)
  return `sw-${stamp}-${random}`
}

/** Path of the profile directory under the data directory. */
export function profileRoot(dataDir: string, profileKey: string): string {
  return join(dataDir, sanitizeProfileKey(profileKey))
}

/** Absolute path of the profile's session index file. */
export function sessionIndexPath(dataDir: string, profileKey: string): string {
  return join(profileRoot(dataDir, profileKey), INDEX_FILE_NAME)
}

/**
 * Relative (POSIX-separated) directory of one swarm inside the profile root.
 * Stored in the session index so the data directory can move without rewrite.
 */
export function swarmRelativeDir(workspaceKey: string, rootSessionId: string, swarmId: string): string {
  if (!isSwarmId(swarmId)) throw new Error('invalid swarm id')
  const safeWorkspace = /^ws-[a-z0-9]{1,32}$/.test(workspaceKey) ? workspaceKey : DEFAULT_WORKSPACE_KEY
  return `${safeWorkspace}/${sessionDirSegment(rootSessionId)}/${swarmId}`
}

/** Whether a relative path is a safe, non-traversing POSIX relative path. */
export function isSafeRelativePath(relativePath: string): boolean {
  if (typeof relativePath !== 'string' || relativePath.length === 0 || relativePath.length > 400) return false
  if (relativePath.includes('\\') || relativePath.startsWith('/') || isAbsolute(relativePath)) return false
  const segments = relativePath.split('/')
  if (segments.length === 0 || segments.length > 8) return false
  return segments.every(segment => segment.length > 0 && segment !== '.' && segment !== '..' && /^[A-Za-z0-9._-]+$/.test(segment))
}

/**
 * Resolve a stored relative swarm directory against the profile root.
 * Rejects absolute paths, traversal, and directories that escape the root.
 */
export function resolveSwarmDir(profileRootPath: string, relativeDir: string): string | undefined {
  if (!isSafeRelativePath(relativeDir)) return undefined
  const root = resolve(profileRootPath)
  const absolute = resolve(root, ...relativeDir.split('/'))
  if (!isPathInside(root, absolute)) return undefined
  return absolute
}

/** Whether `candidate` is `root` or lies inside it (after lexical normalization). */
export function isPathInside(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate))
  if (rel === '') return true
  if (isAbsolute(rel)) return false
  return rel !== '..' && !rel.startsWith(`..${'\\'}`) && !rel.startsWith('../')
}

/** Absolute path of one file inside a swarm directory. */
export function swarmFilePath(profileRootPath: string, relativeDir: string, fileName: string): string {
  const dir = resolveSwarmDir(profileRootPath, relativeDir)
  if (dir === undefined) throw new Error('unsafe swarm directory')
  if (!/^[A-Za-z0-9._-]+$/.test(fileName) || fileName === '.' || fileName === '..') throw new Error('unsafe file name')
  return join(dir, fileName)
}

/** Detect an image kind from its leading bytes. */
export function detectImageKind(bytes: Uint8Array): ImageKind | undefined {
  if (bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp'
  return undefined
}

/** Whether a filename extension names the same image kind as the detected bytes. */
export function extensionMatchesImageKind(extension: string, kind: ImageKind): boolean {
  const ext = extension.toLowerCase()
  if (kind === 'png') return ext === 'png'
  if (kind === 'jpeg') return ext === 'jpg' || ext === 'jpeg'
  return ext === 'webp'
}

/** Canonical stored extension for a detected image kind. */
export function canonicalImageExtension(kind: ImageKind): 'png' | 'jpg' | 'webp' {
  return kind === 'jpeg' ? 'jpg' : kind
}

/** Content type for a detected image kind. */
export function imageContentType(kind: ImageKind): string {
  if (kind === 'png') return 'image/png'
  if (kind === 'jpeg') return 'image/jpeg'
  return 'image/webp'
}

/**
 * Validate one screenshot source path and read its bytes.
 *
 * The path must be a regular image file inside the root session's cwd (when
 * known) or inside the swarm data directory; relative paths resolve against
 * the cwd. Real paths are checked after symlink resolution, so a symlink
 * inside the workspace cannot pull in an arbitrary file.
 */
export interface ScreenshotSource {
  readonly bytes: Buffer
  readonly extension: 'png' | 'jpg' | 'webp'
  readonly kind: ImageKind
  readonly caption: string
}

export class ScreenshotPathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ScreenshotPathError'
  }
}

export function readScreenshotSource(
  rawPath: string,
  options: { rootCwd?: string | undefined; dataDir: string; caption?: string | undefined },
): ScreenshotSource {
  if (typeof rawPath !== 'string') throw new ScreenshotPathError('screenshots[].path 必须是字符串')
  const requested = rawPath.trim()
  if (requested.length === 0) throw new ScreenshotPathError('screenshots[].path 不能为空')
  if (requested.length > 1024) throw new ScreenshotPathError('screenshots[].path 过长')
  if (requested.includes('\0')) throw new ScreenshotPathError('screenshots[].path 非法')

  const cwdRaw = typeof options.rootCwd === 'string' && options.rootCwd.trim().length > 0 ? options.rootCwd.trim() : undefined
  const extension = requested.toLowerCase().slice(requested.lastIndexOf('.') + 1)
  if (!(SCREENSHOT_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new ScreenshotPathError('截图仅支持 png、jpg、jpeg、webp 图片')
  }

  let candidate: string
  if (isAbsolute(requested)) {
    candidate = resolve(requested)
  } else if (cwdRaw !== undefined) {
    candidate = resolve(cwdRaw, requested)
  } else {
    throw new ScreenshotPathError('相对路径的截图需要根会话具有工作目录；请使用工作目录内的绝对路径')
  }

  let realCandidate: string
  try {
    realCandidate = realpathSync(candidate)
  } catch {
    throw new ScreenshotPathError('截图文件不存在或无法访问')
  }
  let stat
  try {
    stat = statSync(realCandidate)
  } catch {
    throw new ScreenshotPathError('截图文件不存在或无法访问')
  }
  if (!stat.isFile()) throw new ScreenshotPathError('截图路径必须是普通文件')
  if (stat.size <= 0) throw new ScreenshotPathError('截图文件为空')
  if (stat.size > MAX_SCREENSHOT_BYTES) throw new ScreenshotPathError('截图文件超过 10MB 上限')

  const insideCwd = (() => {
    if (cwdRaw === undefined) return false
    try {
      return isPathInside(realpathSync(cwdRaw), realCandidate)
    } catch {
      return false
    }
  })()
  const insideData = (() => {
    try {
      return isPathInside(realpathSync(options.dataDir), realCandidate)
    } catch {
      return false
    }
  })()
  if (!insideCwd && !insideData) {
    throw new ScreenshotPathError('截图必须位于根会话工作目录或 swarm 数据目录内')
  }

  let bytes: Buffer
  try {
    bytes = readFileSync(realCandidate)
  } catch {
    throw new ScreenshotPathError('截图文件读取失败')
  }
  if (bytes.length === 0 || bytes.length > MAX_SCREENSHOT_BYTES) throw new ScreenshotPathError('截图文件大小超出限制')
  const kind = detectImageKind(bytes)
  if (kind === undefined || !extensionMatchesImageKind(extension, kind)) {
    throw new ScreenshotPathError('截图内容与扩展名不匹配，或不是受支持的图片格式')
  }
  const rawCaption = options.caption ?? ''
  if (typeof rawCaption !== 'string') throw new ScreenshotPathError('screenshots[].caption 必须是字符串')
  const caption = rawCaption.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim()
  if (caption.length > 200) throw new ScreenshotPathError('截图说明不能超过 200 字符')

  return { bytes, extension: canonicalImageExtension(kind), kind, caption }
}

/** Mint a screenshot id (`shot-<base36 time>-<8 hex>`). */
export function newScreenshotId(now: number = Date.now()): string {
  return `shot-${Math.max(0, Math.floor(now)).toString(36)}-${randomUUID().replace(/-/g, '').slice(0, 8)}`
}

/** Validate a screenshot id (used before any filesystem lookup). */
export function isScreenshotId(value: string): boolean {
  return /^shot-[a-z0-9]+-[a-z0-9]{8}$/.test(value)
}

/** Best-effort base name for diagnostics; never returned to the browser. */
export function safeBaseName(filePath: string): string {
  try {
    return basename(filePath).slice(0, 80)
  } catch {
    return 'file'
  }
}
