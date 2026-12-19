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
import type { Context } from '@deepseek-ai/cordis';
import { type SwarmConfig } from './config.ts';
import { SwarmStore } from './store.ts';
interface ReferenceResolver {
    listCandidates(agent: unknown, query?: string, limit?: number, signal?: AbortSignal): Promise<{
        sessionId: string;
    }[]>;
}
/** DSH 0.3 has no candidate exclusion hook. Scope this adapter to the active resolver
 * and restore its original method on unload. Explicit swarm: searches still work. */
export declare function filterSwarmReferences(resolver: ReferenceResolver, store: SwarmStore): () => void;
/** Stable Cordis plugin name (matches `cordis.patch.yml` insert id). */
export declare const name = "dsh-agyswarmplus";
/** Required services for the Host half; `webServer` is optional (see `apply`). */
export declare const inject: readonly ["tools", "subagents"];
/**
 * Mount the swarm Host plugin.
 *
 * Configuration is normalized once; an invalid configuration throws a
 * {@link import('./config.ts').SwarmConfigError} with every issue named (the
 * loader reports it as a plugin load failure instead of guessing limits).
 */
export declare function apply(ctx: Context, config?: SwarmConfig): void;
export { Config, resolveConfig, SwarmConfigError, defaultsFor } from './config.ts';
export type { SwarmConfig, ResolvedSwarmConfig } from './config.ts';
export { SwarmActiveError, SwarmStore, SwarmUnavailableError, errorMessage, sanitizeEventText, withUnread, } from './store.ts';
export type { AddressedRead, AppendMessageInput, CreateSwarmInput, GraphRead, HistoryRead, MemberPatch, ScreenshotFileRead, SearchRead, SessionIndexEntry, SwarmLocation, SwarmLoggerLike, SwarmMemberRecord, SwarmMetaFile, SwarmResolution, SwarmState, SwarmStoreOptions, SwarmTx, } from './store.ts';
export { DEFAULT_READ_LIMIT, MAX_READ_LIMIT, SYSTEM_AGENT, SwarmService, SwarmToolError, attachSwarmEvents, buildWorkerBriefing, computeViewer, flattenTextBlocks, isValidSessionId, readAgentModel, sanitizeErrorText, terminalStatusForStopReason, } from './service.ts';
export type { ActivationLike, ActivationSpecLike, AgentRef, AgentsRegistryLike, ContentTextBlockLike, ControlInput, PostSwarmInput, ReadSwarmInput, ReadyAccess, ScreenshotInput, ServiceAccess, SessionPersistenceLike, SessionsLike, StartSwarmInput, StartThreadInput, StartWorkerInput, StopSwarmInput, SubagentResultLike, SubagentRunInfoLike, SubagentsLike, SwarmContextLike, SwarmEventHost, SwarmPostResult, SwarmReadResult, SwarmServiceDeps, SwarmStartResult, SwarmStopResult, SwarmUpdateResult, SwarmWorkerOutcome, ToolExecLike, UpdateSwarmInput, PhaseInput, } from './service.ts';
export { makeSwarmTools } from './tools.ts';
export { MAX_SWARM_MODE_ENTRIES, SWARM_COMMAND_DESCRIPTION, SWARM_COMMAND_HINT, SWARM_MODE_FILE_NAME, SWARM_MODE_POLICY, SWARM_MODE_STATUS_ACTIVE, SWARM_MODE_STATUS_INACTIVE, SWARM_POLICY_SECTION, SWARM_STATUS_SECTION, SwarmModeService, SwarmModeStore, } from './mode.ts';
export type { SwarmCommandsLike, SwarmModeAgentLike, SwarmModeCommandDefinitionLike, SwarmModeCommandResultLike, SwarmModeEntry, SwarmModeFile, SwarmModeHostLike, SwarmModeInvocationLike, SwarmModeSnapshot, SwarmModeUpdate, SwarmPromptContextLike, SwarmPromptRegistryLike, SwarmPromptSectionLike, } from './mode.ts';
export { cleanRoleRoutes, normalizeModelCatalog, SETTINGS_FILE_NAME, SwarmModelCatalogUnavailableError, SwarmSettingsInvalidError, SwarmSettingsService, SwarmSettingsStore, } from './settings.ts';
export { API_PROTOCOL_VERSION, MAX_HISTORY_PAGE, MAX_SEARCH_QUERY, makeSwarmRoute, } from './routes.ts';
export { dataRootLabel, defaultDataDir, isSafeRelativePath, isScreenshotId, newScreenshotId, resolveDataDir, resolveDshHome, resolveProfileKey, resolveSwarmDir, sanitizeProfileKey, workspaceKeyFor, } from './paths.ts';
