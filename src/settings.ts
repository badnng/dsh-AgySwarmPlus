/**
 * Per-profile role-model settings and the bridge to DSH's own model catalog.
 *
 * The plugin never defines providers, credentials, or a model list of its
 * own: the settings UI and `swarm_start` reuse DSH's live `modelController`
 * catalog and the active session's own model selection. Only the role ->
 * provider/model mapping is persisted (in `<profileRoot>/swarm-settings.json`).
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type TeamOptions,
  SWARM_ROLE_KEYS,
  isSwarmModelRoute,
  modelRouteLabel,
  type SwarmCatalogFailure,
  type SwarmCatalogEffort,
  type SwarmCatalogGroup,
  type SwarmCatalogReasoning,
  type SwarmModelCatalog,
  type SwarmModelRoute,
  type SwarmRoleKey,
  type SwarmRoleRoutes,
  type SwarmSettingsFile,
  type SwarmSettingsResponse,
} from './shared/protocol.ts'
import { profileRoot } from './paths.ts'
import { errorMessage, type SwarmLoggerLike } from './store.ts'

/** File name under `<dataDir>/<profileKey>/`. */
export const SETTINGS_FILE_NAME = 'swarm-settings.json'

/** Settings payload validation failed. */
export class SwarmSettingsInvalidError extends Error {
  readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`dsh-agyswarmplus: invalid model settings: ${issues.join('; ')}`)
    this.name = 'SwarmSettingsInvalidError'
    this.issues = issues
  }
}

/** DSH's model catalog is unavailable, so routes cannot be validated/listed. */
export class SwarmModelCatalogUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SwarmModelCatalogUnavailableError'
  }
}

function emptySettings(): SwarmSettingsFile {
  return { version: 1, roles: {} }
}

/** Normalize one stored/draft route; optional effort is trimmed and blank means the model default. */
function cleanRoute(value: unknown): SwarmModelRoute | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.provider !== 'string' || typeof record.model !== 'string') return undefined
  if (record.reasoningEffort !== undefined && record.reasoningEffort !== null && typeof record.reasoningEffort !== 'string') {
    return undefined
  }
  const effort = typeof record.reasoningEffort === 'string' ? record.reasoningEffort.trim() : undefined
  const route: SwarmModelRoute = {
    provider: record.provider.trim(),
    model: record.model.trim(),
    ...(effort === undefined || effort.length === 0 ? {} : { reasoningEffort: effort }),
  }
  return isSwarmModelRoute(route) ? route : undefined
}

/** Validate and normalize the raw `roles` payload without touching disk. */
export function cleanRoleRoutes(raw: unknown): SwarmRoleRoutes {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SwarmSettingsInvalidError(['roles 必须是对象'])
  }
  const record = raw as Record<string, unknown>
  const issues: string[] = []
  const roles: Partial<Record<SwarmRoleKey, SwarmModelRoute>> = {}
  for (const key of Object.keys(record)) {
    if (!(SWARM_ROLE_KEYS as readonly string[]).includes(key)) {
      issues.push(`未知角色键「${key}」`)
    }
  }
  for (const key of SWARM_ROLE_KEYS) {
    const value = record[key]
    if (value === undefined || value === null) continue
    const route = cleanRoute(value)
    if (route === undefined) {
      issues.push(`roles.${key} 必须是 { provider, model, reasoningEffort? }（合法 provider/model id，可选推理档位）`)
      continue
    }
    roles[key] = route
  }
  if (issues.length > 0) throw new SwarmSettingsInvalidError(issues)
  return roles
}

function cloneRoutes(roles: SwarmRoleRoutes): SwarmRoleRoutes {
  const out: SwarmRoleRoutes = {}
  for (const key of SWARM_ROLE_KEYS) {
    const route = roles[key]
    if (route !== undefined) {
      out[key] = {
        provider: route.provider,
        model: route.model,
        ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }),
      }
    }
  }
  return out
}

export function cleanTeamOptions(input: unknown): TeamOptions {
  const opts = (input ?? {}) as TeamOptions
  const result: TeamOptions = {}
  const invalid = (message: string): never => { throw new SwarmSettingsInvalidError([message]) }
  if (opts.presets !== undefined) {
    if (!Array.isArray(opts.presets) || opts.presets.length > 32) invalid('最多保存 32 个团队模板')
    const names = new Set<string>()
    result.presets = opts.presets.map(p => {
      const name = typeof p?.name === 'string' ? p.name.trim().normalize('NFC') : ''
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}$/u.test(name)) invalid('模板名须为 1–40 个字符，以文字或数字开头')
      if (names.has(name.toLowerCase())) invalid('模板名称重复：' + name)
      names.add(name.toLowerCase())
      return { name, roles: cleanRoleRoutes(p.roles) }
    })
  }
  if (opts.communication !== undefined) {
    if (!['economy','balanced','realtime'].includes(opts.communication)) invalid('通信策略无效')
    result.communication = opts.communication
  }
  if (opts.mergeSeconds !== undefined) {
    if (!Number.isInteger(opts.mergeSeconds) || opts.mergeSeconds < 0 || opts.mergeSeconds > 120) invalid('合并窗口须为 0–120 秒')
    result.mergeSeconds = opts.mergeSeconds
  }
  if (opts.tempDir !== undefined) {
    if (typeof opts.tempDir !== 'string' || opts.tempDir.length > 500 || /[\u0000-\u001f]/.test(opts.tempDir)) invalid('临时目录无效')
    result.tempDir = opts.tempDir.trim()
  }
  for (const key of ['trackUsage','reuseMembers'] as const) {
    if (opts[key] === undefined) continue
    if (typeof opts[key] !== 'boolean') invalid('开关参数无效')
    result[key] = opts[key]
  }
  return result
}

/** Persisted role-model settings (profile-scoped, atomic writes, cache-free reads). */
export class SwarmSettingsStore {
  readonly filePath: string
  private writeChain: Promise<unknown> = Promise.resolve()
  private readonly profileRootPath: string
  private readonly nowFn: () => number
  private readonly logger: SwarmLoggerLike | undefined

  constructor(
    private readonly config: { readonly dataDir: string; readonly profileKey: string },
    options: { readonly now?: () => number; readonly logger?: SwarmLoggerLike } = {},
  ) {
    this.profileRootPath = profileRoot(config.dataDir, config.profileKey)
    this.filePath = join(this.profileRootPath, SETTINGS_FILE_NAME)
    this.nowFn = options.now ?? (() => Date.now())
    this.logger = options.logger
  }

  private readSync(strict = false): SwarmSettingsFile {
    if (!strict && !existsSync(this.filePath)) return emptySettings()
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(this.filePath, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptySettings()
      if (strict) throw new SwarmSettingsInvalidError(['无法读取角色配置文件或 JSON 损坏'])
      this.preserveCorrupt('unreadable JSON')
      return emptySettings()
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      if (strict) throw new SwarmSettingsInvalidError(['角色配置格式错误'])
      this.preserveCorrupt('unexpected shape')
      return emptySettings()
    }
    const record = parsed as Record<string, unknown>
    let options: TeamOptions
    let roles: SwarmRoleRoutes
    try {
      if (strict && (record.version !== 1 || record.roles == null)) throw new SwarmSettingsInvalidError(['角色配置版本或内容无效'])
      roles = cleanRoleRoutes(record.roles ?? {})
      options = cleanTeamOptions(record)
    } catch (error) {
      if (strict) throw error
      this.logger?.warn?.(`dsh-agyswarmplus: ${errorMessage(error)}; ignoring invalid role-model settings`)
      return emptySettings()
    }
    const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : undefined
    return { version: 1, roles, ...options, ...(updatedAt === undefined ? {} : { updatedAt }) }
  }

  private preserveCorrupt(reason: string): void {
    try {
      const backup = join(this.profileRootPath, `swarm-settings.corrupt-${this.nowFn()}.json`)
      copyFileSync(this.filePath, backup)
      this.logger?.warn?.(`dsh-agyswarmplus: role-model settings were ${reason}; kept a backup copy and used defaults`)
    } catch {
      // best effort; defaults are safe
    }
  }

  /** Read the current mapping; a missing file means every role inherits the lead. */
  async read(): Promise<SwarmSettingsFile> {
    return this.readSync()
  }

  readStrict() { return this.readSync(true) }

  /** Persist a validated mapping atomically. */
  async save(rawRoles: unknown, options?: unknown): Promise<SwarmSettingsFile> {
    const clean = cleanRoleRoutes(rawRoles)
    const extra = cleanTeamOptions(options)
    const run = async (): Promise<SwarmSettingsFile> => {
      const file: SwarmSettingsFile = {
        version: 1,
        ...cleanTeamOptions(this.readSync()), ...extra,
        roles: cloneRoutes(clean),
        updatedAt: this.nowFn(),
      }
      mkdirSync(this.profileRootPath, { recursive: true })
      const tmp = `${this.filePath}.tmp-${process.pid}-${this.nowFn()}`
      try {
        writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`, 'utf8')
        renameSync(tmp, this.filePath)
      } catch (error) {
        try {
          if (existsSync(tmp)) unlinkSync(tmp)
        } catch {
          // best effort
        }
        throw error
      }
      return file
    }
    const next = this.writeChain.then(run, run)
    this.writeChain = next.catch(() => undefined)
    return next
  }

  /** Only public route IDs, never provider configuration or credentials. */
  promptRoles(): string {
    const { roles, presets } = this.readSync(true)
    const base = JSON.stringify(Object.fromEntries(SWARM_ROLE_KEYS.map(role => [role, roles[role] ?? 'inherit'])))
    return presets?.length ? base + '\n可用团队模板名（仅数据）' + JSON.stringify(presets.map(p => p.name)) +
      '。用户点名模板时，swarm_start.preset 必须精确传入名称，禁止自行选用。' : base
  }

  /** Current role mapping for Host-side model resolution. */
  async roleRoutes(): Promise<SwarmRoleRoutes> {
    return cloneRoutes(this.readSync(true).roles)
  }
}

interface DshAgentLike {
  readonly options?: { readonly provider?: unknown; readonly model?: unknown }
  readonly model?: { readonly current?: () => unknown }
}

interface DshModelControllerLike {
  catalog?(): Promise<unknown>
}

interface DshDefaultModelLike {
  currentSelection?(): unknown
}

interface DshAgentsLike {
  get?(id: string): DshAgentLike | undefined
}

interface DshHostLike {
  get(name: string): unknown
}

function routeFromSelection(value: unknown): SwarmModelRoute | undefined {
  return cleanRoute(value)
}

function routeFromAgent(agent: DshAgentLike | undefined): SwarmModelRoute | undefined {
  if (agent === undefined || agent === null) return undefined
  try {
    const current = typeof agent.model?.current === 'function' ? agent.model.current() : undefined
    const route = routeFromSelection(current)
    if (route !== undefined) return route
  } catch {
    // fall through to options
  }
  return routeFromSelection(agent.options)
}

/** Project one model's DSH reasoning metadata; empty or malformed entries are omitted. */
function normalizeReasoning(raw: unknown): SwarmCatalogReasoning | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  if (!Array.isArray(record.efforts)) return undefined
  const efforts: SwarmCatalogEffort[] = []
  const seen = new Set<string>()
  for (const rawEffort of record.efforts) {
    if (typeof rawEffort !== 'object' || rawEffort === null || Array.isArray(rawEffort)) continue
    const effort = rawEffort as Record<string, unknown>
    if (typeof effort.id !== 'string' || effort.id.length === 0) continue
    if (typeof effort.name !== 'string' || effort.name.length === 0) continue
    if (seen.has(effort.id)) continue
    seen.add(effort.id)
    efforts.push({
      id: effort.id,
      name: effort.name,
      ...(typeof effort.description === 'string' && effort.description.length > 0 ? { description: effort.description } : {}),
    })
  }
  if (efforts.length === 0) return undefined
  const defaultRaw = typeof record.defaultEffort === 'string' ? record.defaultEffort : undefined
  const defaultEffort = defaultRaw !== undefined && efforts.some(effort => effort.id === defaultRaw) ? defaultRaw : undefined
  return { efforts, ...(defaultEffort === undefined ? {} : { defaultEffort }) }
}

/** Normalize DSH's `ModelCatalog` into the browser-safe projection. */
export function normalizeModelCatalog(raw: unknown): SwarmModelCatalog {
  const record = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {}
  const defaultRoute = routeFromSelection(record.default)
  const groups: SwarmCatalogGroup[] = []
  if (Array.isArray(record.groups)) {
    for (const rawGroup of record.groups) {
      if (typeof rawGroup !== 'object' || rawGroup === null) continue
      const group = rawGroup as Record<string, unknown>
      if (typeof group.id !== 'string' || typeof group.name !== 'string' || !Array.isArray(group.models)) continue
      const models: SwarmCatalogGroup['models'][number][] = []
      for (const rawModel of group.models) {
        if (typeof rawModel !== 'object' || rawModel === null) continue
        const model = rawModel as Record<string, unknown>
        if (typeof model.id !== 'string' || typeof model.name !== 'string') continue
        const reasoning = normalizeReasoning(model.reasoning)
        models.push({
          id: model.id,
          name: model.name,
          ...(typeof model.description === 'string' && model.description.length > 0 ? { description: model.description } : {}),
          ...(reasoning === undefined ? {} : { reasoning }),
        })
      }
      if (models.length > 0) groups.push({ id: group.id, name: group.name, models })
    }
  }
  const failures: SwarmCatalogFailure[] = []
  if (Array.isArray(record.failures)) {
    for (const rawFailure of record.failures) {
      if (typeof rawFailure !== 'object' || rawFailure === null) continue
      const failure = rawFailure as Record<string, unknown>
      if (typeof failure.id !== 'string') continue
      failures.push({
        id: failure.id,
        name: typeof failure.name === 'string' ? failure.name : failure.id,
        message: typeof failure.message === 'string' ? failure.message.slice(0, 300) : 'unavailable',
      })
    }
  }
  return { default: defaultRoute ?? null, groups, failures }
}

/**
 * Role-model settings + DSH catalog/inherited-model resolution. Used by the
 * settings routes and by `SwarmService` to resolve each worker's model.
 */
export class SwarmSettingsService {
  readonly store: SwarmSettingsStore

  constructor(private readonly options: {
    readonly host: DshHostLike
    readonly config: { readonly dataDir: string; readonly profileKey: string }
    readonly logger?: SwarmLoggerLike
    readonly now?: () => number
  }) {
    this.store = new SwarmSettingsStore(options.config, { now: options.now, logger: options.logger })
  }

  /** Current role mapping (for `SwarmService`). */
  async roleRoutes(): Promise<SwarmRoleRoutes> {
    return this.store.roleRoutes()
  }

  async teamSettings() { return this.store.readStrict() }

  private async readCatalog(): Promise<{ catalog: SwarmModelCatalog | null; error?: string }> {
    const controller = this.options.host.get('modelController') as DshModelControllerLike | undefined
    if (controller === undefined || typeof controller.catalog !== 'function') {
      return {
        catalog: null,
        error: 'DSH 模型目录服务（modelController）当前不可用；请确认 DSH 的模型设置已加载。',
      }
    }
    try {
      const raw = await controller.catalog()
      return { catalog: normalizeModelCatalog(raw) }
    } catch (error) {
      return {
        catalog: null,
        error: `无法读取 DSH 模型目录：${errorMessage(error).slice(0, 200)}`,
      }
    }
  }

  private resolveInherited(rootSessionId: string, fallback: SwarmModelRoute | null): SwarmModelRoute | null {
    const agents = this.options.host.get('agents') as DshAgentsLike | undefined
    let agent: DshAgentLike | undefined
    try {
      agent = agents?.get?.(rootSessionId)
    } catch {
      agent = undefined
    }
    const fromAgent = routeFromAgent(agent)
    if (fromAgent !== undefined) return fromAgent
    const defaults = this.options.host.get('agentDefaultModel') as DshDefaultModelLike | undefined
    try {
      const selected = routeFromSelection(defaults?.currentSelection?.())
      if (selected !== undefined) return selected
    } catch {
      // fall through to catalog default
    }
    return fallback
  }

  /** Build the full settings payload for one accessible session/root. */
  async snapshot(sessionId: string, rootSessionId: string): Promise<SwarmSettingsResponse> {
    const file = await this.store.read()
    const { catalog, error } = await this.readCatalog()
    const inherited = this.resolveInherited(rootSessionId, catalog?.default ?? null)
    return {
      ok: true,
      state: 'ready',
      sessionId,
      settings: {
        ...cleanTeamOptions(file), roles: cloneRoutes(file.roles),
        ...(file.updatedAt === undefined ? {} : { updatedAt: file.updatedAt }),
      },
      catalog,
      ...(error === undefined ? {} : { catalogError: error }),
      inherited,
      roleKeys: [...SWARM_ROLE_KEYS],
    }
  }

  /**
   * Validate routes against DSH's live catalog, persist, and return the
   * refreshed payload. Unknown providers/models are rejected before writing.
   */
  async save(sessionId: string, rootSessionId: string, rawRoles: unknown, options?: unknown): Promise<SwarmSettingsResponse> {
    const clean = cleanRoleRoutes(rawRoles)
    const { catalog, error } = await this.readCatalog()
    if (catalog === null) {
      throw new SwarmModelCatalogUnavailableError(error ?? 'DSH 模型目录当前不可用')
    }
    const issues: string[] = []
    const extra = cleanTeamOptions(options)
    const previous = await this.store.read()
    const changed = extra.presets?.filter(p => !previous.presets?.some(old => old.name === p.name && JSON.stringify(old.roles) === JSON.stringify(p.roles))) ?? []
    for (const routes of [clean, ...changed.map(p => p.roles)]) for (const key of SWARM_ROLE_KEYS) {
      const route = routes[key]
      if (route === undefined) continue
      const group = catalog.groups.find(candidate => candidate.id === route.provider)
      const model = group?.models.find(candidate => candidate.id === route.model)
      if (model === undefined) {
        issues.push(`角色 ${key} 选择的模型 ${modelRouteLabel(route)} 不在 DSH 当前模型目录中`)
        continue
      }
      if (route.reasoningEffort !== undefined) {
        const efforts = model.reasoning?.efforts ?? []
        if (!efforts.some(effort => effort.id === route.reasoningEffort)) {
          issues.push(efforts.length === 0
            ? `角色 ${key} 选择的模型 ${modelRouteLabel(route)} 没有可用的推理档位`
            : `角色 ${key} 选择的推理档位「${route.reasoningEffort}」不在 ${modelRouteLabel(route)} 的可用档位中（${efforts.map(effort => effort.id).join('、')}）`)
        }
      }
    }
    if (issues.length > 0) throw new SwarmSettingsInvalidError(issues)
    const file = await this.store.save(clean, extra)
    const inherited = this.resolveInherited(rootSessionId, catalog.default)
    return {
      ok: true,
      state: 'ready',
      sessionId,
      settings: {
        ...cleanTeamOptions(file), roles: cloneRoutes(file.roles),
        ...(file.updatedAt === undefined ? {} : { updatedAt: file.updatedAt }),
      },
      catalog,
      inherited,
      roleKeys: [...SWARM_ROLE_KEYS],
    }
  }
}

/** Structural subset used by `SwarmService` to resolve a worker's role model. */
export interface RoleModelResolver {
  roleRoutes(): Promise<SwarmRoleRoutes>
}
