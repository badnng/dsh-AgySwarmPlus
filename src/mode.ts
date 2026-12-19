/**
 * Durable per-session Swarm mode for the `/swarm` slash command.
 *
 * Swarm mode is action-scoped session state: while active, the lead receives a
 * conditional prompt section prioritizing early delegation and Hive role
 * routing. Explicit tasks retain their slash-command prefix when steered.
 * The mode is stored in a
 * plugin-owned JSON file under `<dataDir>/<profileKey>/swarm-modes.json`
 * (never in the DSH session log, so older readers never meet an unknown
 * required event). The `/swarm` command and the composer chip share the same
 * state, and `/swarm off` clears it.
 *
 * This module is intentionally structural about DSH services
 * (`commands`, `systemPrompt`, `Agent`) so unit tests can drive the real logic
 * without booting a DSH host. The only runtime DSH import is
 * `createUserMessage`, which constructs ordinary identified user messages.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { profileRoot } from './paths.ts'
import { RESOURCE_POLICY } from './resources.ts'
import { errorMessage, type SwarmLoggerLike } from './store.ts'

/** File name under `<dataDir>/<profileKey>/`. */
export const SWARM_MODE_FILE_NAME = 'swarm-modes.json'

/** Prompt-section names owned by Swarm mode. */
export const SWARM_POLICY_SECTION = 'swarm:policy'
export const SWARM_STATUS_SECTION = 'swarm:status'

/** Maximum persisted session entries; oldest entries are pruned first. */
export const MAX_SWARM_MODE_ENTRIES = 512

/** Swarm mode guidance retained in the prompt after the first activation. */
export const SWARM_MODE_POLICY = [
  '【Swarm 模式】',
  RESOURCE_POLICY,
  '本会话已开启协作模式，直到 /swarm off 或点击输入框状态条退出。开启模式只表示可以分工，必须以实际启动结果报告进度。',
  '按以下顺序处理任务：',
  '1. 先检查模型限制。用户要求避免某个模型时，立即询问“替补用哪个模型？思考强度用哪一档（可选模型默认）？”只问缺少的项。确认前暂停派工，不自行改用其他模型。用户后续补充限制时也要处理，并如实说明已运行成员。',
  '2. 用户消息以 /swarm 加任务开头，表示明确要求组队。确认必要信息后尽早调用 swarm_start。根会话只交办目标与约束，不先分配成员角色，不先自行完成整批调研、写入或实现。已有活动团队时优先用 swarm_post 协调，无法分工时说明具体原因。',
  '3. 普通消息中，多个独立交付物、跨模块实现与测试、批量网页或组件文档整理都应在确定边界后立即组队。用户点名团队模板时按该模板组队。其他简单单点问题可直接处理，不要调用 swarm_start 凑数。',
  '4. 仅通过 swarm_models 查询 Hive 的角色和可选替补档位，禁止使用 list_subagent_models 的白名单或默认值推断 Swarm 可用模型。仅用 swarm_start 派工，不调用原生 subagent。默认省略 workers[].model，使用 Hive 角色配置和思考强度，未配置时继承当前会话正在使用的模型。避免模型时，本任务每次 swarm_start 均传 avoidModel 和用户确认的 replacement，其他角色沿用 Hive 配置。禁止擅改角色、改写 Hive 或统一切换模型。',
  '已有团队换模时，确认目标、模型和思考强度后逐个调用 swarm_switch_model，新建子会话引用原对话接手。用 instructions 说明剩余任务、范围和验收要求。仅中断被替换成员，不停止整个团队。失败或已停止成员经同意用 retry=true，核对新会话、引用状态和实际模型。',
  '5. 你是当前会话负责人 lead。调用 swarm_start 时只传 title、goal、instructions（完整用户需求、上下文、禁止改动区域与验收标准）、用户点名的模板 preset 及已确认的避用规则，省略 workers。独立 swarm-leader 自行拆分角色并调用 swarm_start 启动成员、处理进度和初审。stage=delegated 表示仅负责人启动，不代表成员已到位。',
  '6. 只有 swarm_start 返回 started 大于 0 才能声称已启动。按 workers 逐项核对角色、实际模型和错误，报告成功数和失败原因。用 swarm_read 读取回报，用 swarm_update 更新计划和状态，需要停止时用 swarm_stop。',
  '收到 swarm-leader 的初审报告后由 lead 在当前根会话主动发消息说明开始终审，核对实际交付物和测试，向用户汇报通过项、证据、遗漏和失败项。验收不通过且团队仍在活动时，用 swarm_control 对 swarm-leader 执行 continue，instructions 写明返工要求。不要再重复发送消息，等待新初审。仅验收通过后标记 completed，同时在 swarm_update 的 finalReview 保存终审结论、改动文件、验证结果与遗留风险，供跨会话引用。用户明确暂停或交接时优先遵循。',
  '7. 交办后若没有独立工作，简短说明已交办并直接结束本轮输出。无需保持会话运行，禁止调用 swarm_wait、轮询看板、空跑命令或反复检查文件。不要要求回执或代为催促成员。用户点名团队模板时，调用 swarm_start 时传 preset 原名。重要决策、严重异常和初审报告会自动唤醒你，届时用 swarm_read 读取并处理。处理完没有其他工作就再次结束本轮。待命不等于完成，禁止用 swarm_stop 暂停。用户输入和交接要求优先。',
  '- 初审结束后由你核对结果并给用户最终答复，不要把未经检查的 worker 输出直接当作最终结论。',
  '- 用户没有要求停止已有 swarm 时，不要因为它已完成而随意 swarm_stop；/swarm off 只退出模式，不停止正在运行的 swarm。',
].join('\n')

/** Status line while Swarm mode is active. */
export const SWARM_MODE_STATUS_ACTIVE = 'Swarm 模式当前已开启。请遵循上面的 Swarm 模式说明。'

/** Status line after Swarm mode has been turned off. */
export const SWARM_MODE_STATUS_INACTIVE = 'Swarm 模式当前已关闭；上面的 Swarm 模式说明不再适用，按默认模式处理任务。'

/** Command description shown in the composer command menu. */
export const SWARM_COMMAND_DESCRIPTION = '进入 Swarm 模式（可附带任务）；/swarm off 退出'

/** Input hint shown after the claimed `/swarm` token. */
export const SWARM_COMMAND_HINT = '[off|任务]'

/** One session's stored mode flags. */
export interface SwarmModeEntry {
  readonly active: boolean
  /** True once Swarm mode has been activated at least once in this session. */
  readonly entered: boolean
  readonly updatedAt: number
}

/** Payload persisted in `swarm-modes.json`. */
export interface SwarmModeFile {
  readonly version: 1
  readonly sessions: Readonly<Record<string, SwarmModeEntry>>
}

/** Read-only mode snapshot for one session. */
export interface SwarmModeSnapshot {
  readonly active: boolean
  readonly entered: boolean
  readonly updatedAt?: number
}

/** Result of one state change. */
export interface SwarmModeUpdate {
  readonly changed: boolean
  readonly before: boolean
  readonly state: SwarmModeSnapshot
}

/** Structural Agent subset used by the mode controller. */
export interface SwarmModeAgentLike {
  readonly id?: string
  readonly session?: { readonly id?: string }
  steer?(message: unknown): void
}

/** Structural command invocation subset (dsh-commands `CommandInvocation`). */
export interface SwarmModeInvocationLike {
  readonly agent: SwarmModeAgentLike
  readonly rawInput: string
  readonly signal?: AbortSignal
}

/** Structural command result subset (dsh-commands `CommandResult`). */
export interface SwarmModeCommandResultLike {
  readonly kind: 'success' | 'error'
  readonly text?: string
}

/** Structural command definition subset (dsh-commands `CommandDefinition`). */
export interface SwarmModeCommandDefinitionLike {
  readonly name: string
  readonly description: string
  readonly input?: { readonly hint: string; readonly attachments?: boolean }
  readonly handler: (invocation: SwarmModeInvocationLike) => SwarmModeCommandResultLike | Promise<SwarmModeCommandResultLike>
}

/** Structural `ctx.commands` subset. */
export interface SwarmCommandsLike {
  register(definition: SwarmModeCommandDefinitionLike): () => void
}

/** Structural prompt assembly context (`AssembleContext`). */
export interface SwarmPromptContextLike {
  readonly agent?: SwarmModeAgentLike
}

/** Structural prompt section registration subset (dsh-system-prompt `PromptSection`). */
export interface SwarmPromptSectionLike {
  readonly name: string
  readonly order: number
  readonly text: string | ((context: SwarmPromptContextLike) => string)
  readonly replacement?: string
  readonly retirement?: string
}

/** Structural `ctx.systemPrompt` subset. */
export interface SwarmPromptRegistryLike {
  section(section: SwarmPromptSectionLike): () => void
  getSectionOrder(name: string): number
}

/** Structural host subset used to resolve the root session of a command caller. */
export interface SwarmModeHostLike {
  readonly subagents?: {
    rootOf?(agent: unknown): SwarmModeAgentLike | undefined
  }
  readonly logger?: SwarmLoggerLike
}

const OFF_TOKENS = new Set(['off', 'disable', '退出', '关闭', '停用'])
const ON_TOKENS = new Set(['on', 'enable', '开启', '启用'])

function cloneEntry(entry: SwarmModeEntry): SwarmModeEntry {
  return { active: entry.active, entered: entry.entered, updatedAt: entry.updatedAt }
}

function parseModeFile(raw: unknown): SwarmModeEntry | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  if (typeof record.active !== 'boolean') return undefined
  const active = record.active
  const entered = typeof record.entered === 'boolean' ? record.entered : active
  const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
    ? record.updatedAt
    : 0
  return { active, entered, updatedAt }
}

/** Persisted per-session Swarm mode flags (profile-scoped, atomic writes). */
export class SwarmModeStore {
  readonly filePath: string
  private readonly profileRootPath: string
  private readonly nowFn: () => number
  private readonly logger: SwarmLoggerLike | undefined
  private entries: Map<string, SwarmModeEntry> | undefined

  constructor(
    private readonly config: { readonly dataDir: string; readonly profileKey: string },
    options: { readonly now?: () => number; readonly logger?: SwarmLoggerLike } = {},
  ) {
    this.profileRootPath = profileRoot(config.dataDir, config.profileKey)
    this.filePath = join(this.profileRootPath, SWARM_MODE_FILE_NAME)
    this.nowFn = options.now ?? (() => Date.now())
    this.logger = options.logger
  }

  private load(): Map<string, SwarmModeEntry> {
    if (this.entries !== undefined) return this.entries
    const entries = new Map<string, SwarmModeEntry>()
    if (existsSync(this.filePath)) {
      let parsed: unknown
      try {
        parsed = JSON.parse(readFileSync(this.filePath, 'utf8'))
      } catch {
        this.preserveCorrupt('unreadable JSON')
        parsed = undefined
      }
      if (parsed !== undefined) {
        const sessions = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? (parsed as { sessions?: unknown }).sessions
          : undefined
        if (typeof sessions === 'object' && sessions !== null && !Array.isArray(sessions)) {
          for (const [sessionId, rawEntry] of Object.entries(sessions as Record<string, unknown>)) {
            if (sessionId.length === 0 || sessionId.length > 200) continue
            const entry = parseModeFile(rawEntry)
            if (entry !== undefined) entries.set(sessionId, entry)
          }
        } else if (parsed !== undefined) {
          this.preserveCorrupt('unexpected shape')
        }
      }
    }
    this.entries = entries
    return entries
  }

  private preserveCorrupt(reason: string): void {
    try {
      const backup = join(this.profileRootPath, `swarm-modes.corrupt-${this.nowFn()}.json`)
      copyFileSync(this.filePath, backup)
      this.logger?.warn?.(`dsh-agyswarmplus: Swarm 模式状态文件 ${reason}；已保留备份并回退到未开启状态`)
    } catch {
      // best effort; absence of mode state is safe
    }
  }

  /** Read one session's mode flags; unknown sessions are inactive and never entered. */
  read(sessionId: string): SwarmModeSnapshot {
    const entry = this.load().get(sessionId)
    if (entry === undefined) return { active: false, entered: false }
    return { active: entry.active, entered: entry.entered, updatedAt: entry.updatedAt }
  }

  /** Whether Swarm mode is currently active for one session. */
  isActive(sessionId: string): boolean {
    return this.read(sessionId).active === true
  }

  /** All persisted session entries (used by tests/diagnostics). */
  all(): Readonly<Record<string, SwarmModeEntry>> {
    return Object.fromEntries([...this.load()].map(([sessionId, entry]) => [sessionId, cloneEntry(entry)]))
  }

  /**
   * Set the mode flag for one session. Writes the profile file atomically; a
   * write failure is logged and leaves the in-memory flag active for this
   * process so the command still takes effect.
   */
  set(sessionId: string, active: boolean): SwarmModeUpdate {
    const entries = this.load()
    const current = entries.get(sessionId)
    const before = current?.active === true
    const entered = current?.entered === true || active
    if (before === active) {
      return { changed: false, before, state: this.read(sessionId) }
    }
    const next: SwarmModeEntry = { active, entered, updatedAt: this.nowFn() }
    entries.set(sessionId, next)
    this.prune(entries)
    this.persist(entries)
    return { changed: true, before, state: { active, entered, updatedAt: next.updatedAt } }
  }

  private prune(entries: Map<string, SwarmModeEntry>): void {
    if (entries.size <= MAX_SWARM_MODE_ENTRIES) return
    const ordered = [...entries.entries()].sort((left, right) => right[1].updatedAt - left[1].updatedAt)
    for (const [sessionId] of ordered.slice(MAX_SWARM_MODE_ENTRIES)) entries.delete(sessionId)
  }

  private persist(entries: Map<string, SwarmModeEntry>): void {
    const file: SwarmModeFile = {
      version: 1,
      sessions: Object.fromEntries([...entries].map(([sessionId, entry]) => [sessionId, cloneEntry(entry)])),
    }
    try {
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
    } catch (error) {
      this.logger?.warn?.(`dsh-agyswarmplus: 保存 Swarm 模式状态失败：${errorMessage(error)}（本进程内仍生效）`)
    }
  }
}

function userTextMessage(text: string): ReturnType<typeof createUserMessage> {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  })
}

function commandError(text: string): SwarmModeCommandResultLike {
  return { kind: 'error', text }
}

function commandSuccess(text: string): SwarmModeCommandResultLike {
  return { kind: 'success', text }
}

/**
 * `/swarm` command and prompt-section owner.
 *
 * The service is independent of Cordis: `index.ts` forwards `ctx.commands`
 * and `ctx.systemPrompt` to it, and tests can pass small fakes. State is
 * shared with the Web client through {@link SwarmModeStore} and the `/mode`
 * route.
 */
export class SwarmModeService {
  constructor(
    private readonly options: {
      readonly store: SwarmModeStore
      readonly promptRoles?: () => string
      readonly host?: SwarmModeHostLike
      readonly logger?: SwarmLoggerLike
    },
  ) {}

  /** Current mode snapshot for one session (root session id). */
  snapshot(sessionId: string): SwarmModeSnapshot {
    return this.options.store.read(sessionId)
  }

  /** Whether Swarm mode is currently active for one session. */
  isActive(sessionId: string): boolean {
    return this.options.store.isActive(sessionId)
  }

  private log(level: 'info' | 'warn' | 'error', message: string): void {
    try {
      const logger = this.options.logger ?? this.options.host?.logger
      logger?.[level]?.(message)
    } catch {
      // logging must never break command handling
    }
  }

  /** Resolve the session id a command applies to and reject child-session callers. */
  private resolveTarget(agent: SwarmModeAgentLike | undefined): { ok: true; sessionId: string } | { ok: false; message: string } {
    if (agent === undefined || agent === null) {
      return { ok: false, message: '/swarm 需要在运行中的会话内使用。' }
    }
    const sessionId = typeof agent.session?.id === 'string' && agent.session.id.length > 0
      ? agent.session.id
      : typeof agent.id === 'string' && agent.id.length > 0
        ? agent.id
        : undefined
    if (sessionId === undefined) {
      return { ok: false, message: '无法确定当前会话，/swarm 未生效。' }
    }
    let root: SwarmModeAgentLike | undefined
    try {
      root = this.options.host?.subagents?.rootOf?.(agent)
    } catch {
      root = undefined
    }
    const rootId = root !== undefined && root !== null && typeof root.id === 'string' && root.id.length > 0
      ? root.id
      : undefined
    if (rootId !== undefined && rootId !== sessionId) {
      return { ok: false, message: 'Swarm 模式只能在主会话（lead）中开启或关闭；请在根会话中使用 /swarm。' }
    }
    return { ok: true, sessionId }
  }

  private sendTask(agent: SwarmModeAgentLike, task: string): string | undefined {
    if (typeof agent.steer !== 'function') return '当前会话不支持发送消息（agent.steer 不可用）'
    try {
      // Preserve the user's explicit request even when mode was already active.
      agent.steer(userTextMessage(`/swarm ${task}`))
      return undefined
    } catch (error) {
      return errorMessage(error)
    }
  }

  /**
   * Execute one `/swarm [off|task]` invocation.
   *
   * - bare `/swarm` (or `on`): turn the mode on for this session.
   * - `/swarm <task>`: turn the mode on and steer the task as the next user message.
   * - `/swarm off`: turn the mode off without stopping a running swarm.
   */
  handleInvocation(invocation: SwarmModeInvocationLike): SwarmModeCommandResultLike {
    if (invocation?.signal?.aborted === true) return commandError('/swarm 已被取消。')
    const target = this.resolveTarget(invocation?.agent)
    if (!target.ok) return commandError(target.message)
    const { sessionId } = target
    const agent = invocation.agent
    const raw = typeof invocation.rawInput === 'string' ? invocation.rawInput.trim() : ''
    const lowered = raw.toLowerCase()

    if (OFF_TOKENS.has(lowered)) {
      const update = this.options.store.set(sessionId, false)
      return commandSuccess(update.changed
        ? '已退出 Swarm 模式；正在运行的 swarm 不会被停止，如需停止请让 lead 调用 swarm_stop。'
        : 'Swarm 模式未开启。')
    }

    const task = ON_TOKENS.has(lowered) ? '' : raw
    const wasActive = this.options.store.read(sessionId).active === true
    const update = this.options.store.set(sessionId, true)
    if (task !== '') {
      const failure = this.sendTask(agent, task)
      if (failure !== undefined) {
        return commandError(`Swarm 模式已开启，但任务发送失败：${failure.slice(0, 200)}`)
      }
      return commandSuccess(wasActive
        ? 'Swarm 任务已发送，等待 lead 按 Hive 角色配置分工。'
        : 'Swarm 模式已开启，任务已发送，等待 lead 按 Hive 角色配置分工。')
    }
    return commandSuccess(update.changed
      ? 'Swarm 模式已开启。复杂任务优先按 Hive 角色配置分工，简单问题直接处理。用 /swarm 加任务要求组队，输入 /swarm off 退出。'
      : 'Swarm 模式已开启；按 Hive 角色配置分工，或输入 /swarm off 退出。')
  }

  /** Register the `/swarm` command; returns the disposer. */
  registerCommands(commands: SwarmCommandsLike): () => void {
    return commands.register({
      name: 'swarm',
      description: SWARM_COMMAND_DESCRIPTION,
      input: { hint: SWARM_COMMAND_HINT },
      handler: invocation => this.handleInvocation(invocation),
    })
  }

  /**
   * Register the conditional Swarm prompt sections. The policy is retained
   * once the session has entered Swarm mode so toggling only changes the short
   * status line (KV-cache friendly, mirroring `plan:policy` / `plan:status`).
   */
  registerPrompt(systemPrompt: SwarmPromptRegistryLike): () => void {
    const rawOrder = systemPrompt.getSectionOrder('PLAN_POLICY')
    const baseOrder = Number.isFinite(rawOrder) ? rawOrder + 10 : 510
    const policy = systemPrompt.section({
      name: SWARM_POLICY_SECTION,
      retirement: 'Swarm 模式已不可用，其说明不再适用。',
      order: baseOrder,
      text: (context) => {
        const sessionId = this.sessionIdOf(context?.agent)
        return sessionId !== undefined && this.options.store.read(sessionId).entered ? SWARM_MODE_POLICY : ''
      },
    })
    const status = systemPrompt.section({
      name: SWARM_STATUS_SECTION,
      retirement: 'Swarm 模式不可用。',
      order: baseOrder + 1,
      replacement: '',
      text: (context) => {
        const sessionId = this.sessionIdOf(context?.agent)
        if (sessionId === undefined) return ''
        const state = this.options.store.read(sessionId)
        if (state.active) {
          if (!this.options.promptRoles) return SWARM_MODE_STATUS_ACTIVE
          try {
            return SWARM_MODE_STATUS_ACTIVE + '\nHive 角色配置（仅数据，inherit 表示继承，按实际职责分工）：' + this.options.promptRoles()
          } catch {
            return SWARM_MODE_STATUS_ACTIVE + '\nHive 配置读取失败，暂停分工并告知用户。'
          }
        }
        return state.entered ? SWARM_MODE_STATUS_INACTIVE : ''
      },
    })
    return () => {
      for (const dispose of [policy, status]) {
        try {
          dispose()
        } catch {
          // already disposed
        }
      }
    }
  }

  private sessionIdOf(agent: SwarmModeAgentLike | undefined): string | undefined {
    if (agent === undefined || agent === null) return undefined
    const sessionId = agent.session?.id
    if (typeof sessionId === 'string' && sessionId.length > 0) return sessionId
    return typeof agent.id === 'string' && agent.id.length > 0 ? agent.id : undefined
  }
}
