/**
 * dsh-agyswarmplus Host plugin entry.
 *
 * Registers the seven model-facing swarm tools (`swarm_start`, `swarm_post`,
 * `swarm_read`, `swarm_update`, `swarm_stop`, `swarm_wait`), attaches the event-driven
 * member lifecycle listeners on the unscoped host context, and — when the
 * optional `webServer` service exists — mounts the read-only browser API under
 * `/api/dsh-swarm` (prefix route, `auth: 'required'`, owner-only).
 *
 * Top-level `inject` is `['tools', 'subagents']` so non-Web compositions still
 * load the tools; `webServer` is injected optionally with `ctx.inject`.
 * Nothing here reads or writes DSH profile files, credentials, or any path
 * outside the configured data directory (plus temp files inside it).
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-tools'
import { resolveConfig, type SwarmConfig, type ResolvedSwarmConfig } from './config.ts'
import {
  SwarmModeService,
  SwarmModeStore,
  type SwarmCommandsLike,
  type SwarmModeHostLike,
  type SwarmPromptRegistryLike,
} from './mode.ts'
import { makeSwarmRoute } from './routes.ts'
import {
  attachSwarmEvents,
  SwarmService,
  type SwarmContextLike,
  type SwarmEventHost,
} from './service.ts'
import { SwarmStore } from './store.ts'
import { SwarmSettingsService } from './settings.ts'
import { makeSwarmTools } from './tools.ts'

interface ReferenceResolver {
  listCandidates(agent: unknown, query?: string, limit?: number, signal?: AbortSignal): Promise<{ sessionId: string }[]>
}

/** DSH 0.3 has no candidate exclusion hook. Scope this adapter to the active resolver
 * and restore its original method on unload. Explicit swarm: searches still work. */
export function filterSwarmReferences(resolver: ReferenceResolver, store: SwarmStore): () => void {
  const original = resolver.listCandidates
  const own = Object.getOwnPropertyDescriptor(resolver, 'listCandidates')
  const filtered: ReferenceResolver['listCandidates'] = async function (this: ReferenceResolver, agent, query, limit, signal) {
    const rows = await original.call(this, agent, query, limit, signal)
    if (/^swarm[:：]/i.test(query ?? '')) return rows
    const visible = rows.filter(row => !store.isSwarmChild(row.sessionId))
    if (!limit || rows.length < limit || visible.length === rows.length) return visible
    // Refill the page if recent workers crowded ordinary conversations out.
    const more = await original.call(this, agent, query, Number.MAX_SAFE_INTEGER, signal)
    return more.filter(row => !store.isSwarmChild(row.sessionId)).slice(0, limit)
  }
  if (own?.configurable === false || !Object.isExtensible(resolver)) return () => {}
  Object.defineProperty(resolver, 'listCandidates', { value: filtered, writable: true, configurable: true })
  return () => {
    if (Object.getOwnPropertyDescriptor(resolver, 'listCandidates')?.value !== filtered) return
    if (own) Object.defineProperty(resolver, 'listCandidates', own)
    else Reflect.deleteProperty(resolver, 'listCandidates')
  }
}

/** Stable Cordis plugin name (matches `cordis.patch.yml` insert id). */
export const name = 'dsh-agyswarmplus'

/** Required services for the Host half; `webServer` is optional (see `apply`). */
export const inject = ['tools', 'subagents'] as const

/**
 * Mount the swarm Host plugin.
 *
 * Configuration is normalized once; an invalid configuration throws a
 * {@link import('./config.ts').SwarmConfigError} with every issue named (the
 * loader reports it as a plugin load failure instead of guessing limits).
 */
export function apply(ctx: Context, config: SwarmConfig = {}): void {
  const resolved: ResolvedSwarmConfig = resolveConfig(config)
  const store = new SwarmStore(resolved, { logger: ctx.logger })
  const settings = new SwarmSettingsService({
    host: ctx as unknown as { get(name: string): unknown },
    config: resolved,
    logger: ctx.logger,
  })
  const modeStore = new SwarmModeStore(resolved, { logger: ctx.logger })
  const mode = new SwarmModeService({
    store: modeStore,
    promptRoles: () => settings.store.promptRoles(),
    host: ctx as unknown as SwarmModeHostLike,
    logger: ctx.logger,
  })
  const service = new SwarmService({
    host: ctx as unknown as SwarmContextLike,
    config: resolved,
    store,
    settings,
    mode: modeStore,
  })

  // Model-facing tools: registered in the host plugin's global layer so both
  // the lead and spawned workers inherit them.
  ctx.effect(() => {
    const disposers = makeSwarmTools(service).map(tool => ctx.tools.register(tool))
    // The native tool's allowlist/default applies only to native delegation.
    // Swarm dispatch goes directly through startActivation, never this tool.
    const removeGuard = ctx.on('tools/pre-execute', async (exec, next) => {
      if (!exec.agent) return next()
      const denied = await service.resourceGuard(exec.agent, exec.name, exec.arguments, !!exec.host)
      if (denied) return { kind: 'deny' as const, reason: denied }
      if (exec.name !== 'list_subagent_models' && exec.name !== 'subagent') return next()
      const sessionId = exec.agent.session?.id || exec.agent.id
      if (!modeStore.isActive(sessionId) && !service.isLiveMember(sessionId)) return next()
      return {
        kind: 'deny' as const,
        reason: '本会话已启用 Swarm。请用 swarm_models 查询 Hive 的角色、替补和思考档位，用 swarm_start 派工。DSH 普通子代理列表不适用于 Swarm，不能据此限制候选模型。',
      }
    })
    return () => {
      removeGuard()
      for (const dispose of disposers.splice(0)) {
        try {
          dispose()
        } catch {
          // already disposed
        }
      }
    }
  }, 'dsh-agyswarmplus: tools')

  // Lifecycle listeners on the unscoped host context: they observe every
  // subagent tree (subagent/start, subagent/end, agent/status, agent/created).
  ctx.effect(() => {
    const dispose = attachSwarmEvents(ctx as unknown as SwarmEventHost, service)
    return () => {
      try {
        dispose()
      } catch {
        // ignore
      }
      service.dispose()
    }
  }, 'dsh-agyswarmplus: events')

  // Owner-only browser API, mounted only when the optional web server exists.
  // `auth: 'required'` plus the handler's owner check are the authorization
  // boundary; session scoping happens in SwarmService.access().
  ctx.inject(['webServer'], (webCtx) => {
    const route = makeSwarmRoute(service, settings, modeStore)
    webCtx.effect(() => webCtx.webServer.register(route), 'dsh-agyswarmplus: routes')
    webCtx.inject(['sessionReferenceResolver'], scope => {
      const resolver = scope.get('sessionReferenceResolver') as ReferenceResolver | undefined
      if (typeof resolver?.listCandidates !== 'function') return
      scope.effect(() => filterSwarmReferences(resolver, service.store), 'dsh-agyswarmplus: group member references')
    })
  })

  // `/swarm` human command: available whenever the host composes `commands`.
  ctx.inject(['commands'], (commandCtx) => {
    const commands = (commandCtx as unknown as { commands?: SwarmCommandsLike }).commands
    if (commands === undefined) return
    commandCtx.effect(() => mode.registerCommands(commands), 'dsh-agyswarmplus: mode command')
  })

  // Conditional Swarm-mode prompt sections; the prompt provider is optional
  // so non-agent compositions still load the tools and browser API.
  ctx.inject(['systemPrompt'], (promptCtx) => {
    const systemPrompt = (promptCtx as unknown as { systemPrompt?: SwarmPromptRegistryLike }).systemPrompt
    if (systemPrompt === undefined) return
    promptCtx.effect(() => mode.registerPrompt(systemPrompt), 'dsh-agyswarmplus: mode prompt')
  })

  // Best-effort reconciliation of persisted member status against live child
  // agents (e.g. after a plugin reload while workers kept running).
  void service.reconcileLiveAgents().catch((error: unknown) => {
    service.reportError('dsh-agyswarmplus: startup reconciliation failed', error)
  })

  try {
    ctx.logger.info(
      `dsh-agyswarmplus: host ready (dataRoot=${resolved.dataRootLabel}, profile=${resolved.profileKey}, `
      + `maxWorkers=${resolved.maxWorkers}, maxMessageChars=${resolved.maxMessageChars}, devMode=${resolved.devMode})`,
    )
  } catch {
    // logging is optional
  }
}

export { Config, resolveConfig, SwarmConfigError, defaultsFor } from './config.ts'
export type { SwarmConfig, ResolvedSwarmConfig } from './config.ts'

export {
  SwarmActiveError,
  SwarmStore,
  SwarmUnavailableError,
  errorMessage,
  sanitizeEventText,
  withUnread,
} from './store.ts'
export type {
  AddressedRead,
  AppendMessageInput,
  CreateSwarmInput,
  GraphRead,
  HistoryRead,
  MemberPatch,
  ScreenshotFileRead,
  SearchRead,
  SessionIndexEntry,
  SwarmLocation,
  SwarmLoggerLike,
  SwarmMemberRecord,
  SwarmMetaFile,
  SwarmResolution,
  SwarmState,
  SwarmStoreOptions,
  SwarmTx,
} from './store.ts'

export {
  DEFAULT_READ_LIMIT,
  MAX_READ_LIMIT,
  SYSTEM_AGENT,
  SwarmService,
  SwarmToolError,
  attachSwarmEvents,
  buildWorkerBriefing,
  computeViewer,
  flattenTextBlocks,
  isValidSessionId,
  readAgentModel,
  sanitizeErrorText,
  terminalStatusForStopReason,
} from './service.ts'
export type {
  ActivationLike,
  ActivationSpecLike,
  AgentRef,
  AgentsRegistryLike,
  ContentTextBlockLike,
  ControlInput,
  PostSwarmInput,
  ReadSwarmInput,
  ReadyAccess,
  ScreenshotInput,
  ServiceAccess,
  SessionPersistenceLike,
  SessionsLike,
  StartSwarmInput,
  StartThreadInput,
  StartWorkerInput,
  StopSwarmInput,
  SubagentResultLike,
  SubagentRunInfoLike,
  SubagentsLike,
  SwarmContextLike,
  SwarmEventHost,
  SwarmPostResult,
  SwarmReadResult,
  SwarmServiceDeps,
  SwarmStartResult,
  SwarmStopResult,
  SwarmUpdateResult,
  SwarmWorkerOutcome,
  ToolExecLike,
  UpdateSwarmInput,
  PhaseInput,
} from './service.ts'

export { makeSwarmTools } from './tools.ts'
export {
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
} from './mode.ts'
export type {
  SwarmCommandsLike,
  SwarmModeAgentLike,
  SwarmModeCommandDefinitionLike,
  SwarmModeCommandResultLike,
  SwarmModeEntry,
  SwarmModeFile,
  SwarmModeHostLike,
  SwarmModeInvocationLike,
  SwarmModeSnapshot,
  SwarmModeUpdate,
  SwarmPromptContextLike,
  SwarmPromptRegistryLike,
  SwarmPromptSectionLike,
} from './mode.ts'
export {
  cleanRoleRoutes,
  normalizeModelCatalog,
  SETTINGS_FILE_NAME,
  SwarmModelCatalogUnavailableError,
  SwarmSettingsInvalidError,
  SwarmSettingsService,
  SwarmSettingsStore,
} from './settings.ts'
export {
  API_PROTOCOL_VERSION,
  MAX_HISTORY_PAGE,
  MAX_SEARCH_QUERY,
  makeSwarmRoute,
} from './routes.ts'

export {
  dataRootLabel,
  defaultDataDir,
  isSafeRelativePath,
  isScreenshotId,
  newScreenshotId,
  resolveDataDir,
  resolveDshHome,
  resolveProfileKey,
  resolveSwarmDir,
  sanitizeProfileKey,
  workspaceKeyFor,
} from './paths.ts'
