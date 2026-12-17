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
import { type SwarmLoggerLike } from './store.ts';
/** File name under `<dataDir>/<profileKey>/`. */
export declare const SWARM_MODE_FILE_NAME = "swarm-modes.json";
/** Prompt-section names owned by Swarm mode. */
export declare const SWARM_POLICY_SECTION = "swarm:policy";
export declare const SWARM_STATUS_SECTION = "swarm:status";
/** Maximum persisted session entries; oldest entries are pruned first. */
export declare const MAX_SWARM_MODE_ENTRIES = 512;
/** Swarm mode guidance retained in the prompt after the first activation. */
export declare const SWARM_MODE_POLICY: string;
/** Status line while Swarm mode is active. */
export declare const SWARM_MODE_STATUS_ACTIVE = "Swarm \u6A21\u5F0F\u5F53\u524D\u5DF2\u5F00\u542F\u3002\u8BF7\u9075\u5FAA\u4E0A\u9762\u7684 Swarm \u6A21\u5F0F\u8BF4\u660E\u3002";
/** Status line after Swarm mode has been turned off. */
export declare const SWARM_MODE_STATUS_INACTIVE = "Swarm \u6A21\u5F0F\u5F53\u524D\u5DF2\u5173\u95ED\uFF1B\u4E0A\u9762\u7684 Swarm \u6A21\u5F0F\u8BF4\u660E\u4E0D\u518D\u9002\u7528\uFF0C\u6309\u9ED8\u8BA4\u6A21\u5F0F\u5904\u7406\u4EFB\u52A1\u3002";
/** Command description shown in the composer command menu. */
export declare const SWARM_COMMAND_DESCRIPTION = "\u8FDB\u5165 Swarm \u6A21\u5F0F\uFF08\u53EF\u9644\u5E26\u4EFB\u52A1\uFF09\uFF1B/swarm off \u9000\u51FA";
/** Input hint shown after the claimed `/swarm` token. */
export declare const SWARM_COMMAND_HINT = "[off|\u4EFB\u52A1]";
/** One session's stored mode flags. */
export interface SwarmModeEntry {
    readonly active: boolean;
    /** True once Swarm mode has been activated at least once in this session. */
    readonly entered: boolean;
    readonly updatedAt: number;
}
/** Payload persisted in `swarm-modes.json`. */
export interface SwarmModeFile {
    readonly version: 1;
    readonly sessions: Readonly<Record<string, SwarmModeEntry>>;
}
/** Read-only mode snapshot for one session. */
export interface SwarmModeSnapshot {
    readonly active: boolean;
    readonly entered: boolean;
    readonly updatedAt?: number;
}
/** Result of one state change. */
export interface SwarmModeUpdate {
    readonly changed: boolean;
    readonly before: boolean;
    readonly state: SwarmModeSnapshot;
}
/** Structural Agent subset used by the mode controller. */
export interface SwarmModeAgentLike {
    readonly id?: string;
    readonly session?: {
        readonly id?: string;
    };
    steer?(message: unknown): void;
}
/** Structural command invocation subset (dsh-commands `CommandInvocation`). */
export interface SwarmModeInvocationLike {
    readonly agent: SwarmModeAgentLike;
    readonly rawInput: string;
    readonly signal?: AbortSignal;
}
/** Structural command result subset (dsh-commands `CommandResult`). */
export interface SwarmModeCommandResultLike {
    readonly kind: 'success' | 'error';
    readonly text?: string;
}
/** Structural command definition subset (dsh-commands `CommandDefinition`). */
export interface SwarmModeCommandDefinitionLike {
    readonly name: string;
    readonly description: string;
    readonly input?: {
        readonly hint: string;
        readonly attachments?: boolean;
    };
    readonly handler: (invocation: SwarmModeInvocationLike) => SwarmModeCommandResultLike | Promise<SwarmModeCommandResultLike>;
}
/** Structural `ctx.commands` subset. */
export interface SwarmCommandsLike {
    register(definition: SwarmModeCommandDefinitionLike): () => void;
}
/** Structural prompt assembly context (`AssembleContext`). */
export interface SwarmPromptContextLike {
    readonly agent?: SwarmModeAgentLike;
}
/** Structural prompt section registration subset (dsh-system-prompt `PromptSection`). */
export interface SwarmPromptSectionLike {
    readonly name: string;
    readonly order: number;
    readonly text: string | ((context: SwarmPromptContextLike) => string);
    readonly replacement?: string;
    readonly retirement?: string;
}
/** Structural `ctx.systemPrompt` subset. */
export interface SwarmPromptRegistryLike {
    section(section: SwarmPromptSectionLike): () => void;
    getSectionOrder(name: string): number;
}
/** Structural host subset used to resolve the root session of a command caller. */
export interface SwarmModeHostLike {
    readonly subagents?: {
        rootOf?(agent: unknown): SwarmModeAgentLike | undefined;
    };
    readonly logger?: SwarmLoggerLike;
}
/** Persisted per-session Swarm mode flags (profile-scoped, atomic writes). */
export declare class SwarmModeStore {
    private readonly config;
    readonly filePath: string;
    private readonly profileRootPath;
    private readonly nowFn;
    private readonly logger;
    private entries;
    constructor(config: {
        readonly dataDir: string;
        readonly profileKey: string;
    }, options?: {
        readonly now?: () => number;
        readonly logger?: SwarmLoggerLike;
    });
    private load;
    private preserveCorrupt;
    /** Read one session's mode flags; unknown sessions are inactive and never entered. */
    read(sessionId: string): SwarmModeSnapshot;
    /** Whether Swarm mode is currently active for one session. */
    isActive(sessionId: string): boolean;
    /** All persisted session entries (used by tests/diagnostics). */
    all(): Readonly<Record<string, SwarmModeEntry>>;
    /**
     * Set the mode flag for one session. Writes the profile file atomically; a
     * write failure is logged and leaves the in-memory flag active for this
     * process so the command still takes effect.
     */
    set(sessionId: string, active: boolean): SwarmModeUpdate;
    private prune;
    private persist;
}
/**
 * `/swarm` command and prompt-section owner.
 *
 * The service is independent of Cordis: `index.ts` forwards `ctx.commands`
 * and `ctx.systemPrompt` to it, and tests can pass small fakes. State is
 * shared with the Web client through {@link SwarmModeStore} and the `/mode`
 * route.
 */
export declare class SwarmModeService {
    private readonly options;
    constructor(options: {
        readonly store: SwarmModeStore;
        readonly promptRoles?: () => string;
        readonly host?: SwarmModeHostLike;
        readonly logger?: SwarmLoggerLike;
    });
    /** Current mode snapshot for one session (root session id). */
    snapshot(sessionId: string): SwarmModeSnapshot;
    /** Whether Swarm mode is currently active for one session. */
    isActive(sessionId: string): boolean;
    private log;
    /** Resolve the session id a command applies to and reject child-session callers. */
    private resolveTarget;
    private sendTask;
    /**
     * Execute one `/swarm [off|task]` invocation.
     *
     * - bare `/swarm` (or `on`): turn the mode on for this session.
     * - `/swarm <task>`: turn the mode on and steer the task as the next user message.
     * - `/swarm off`: turn the mode off without stopping a running swarm.
     */
    handleInvocation(invocation: SwarmModeInvocationLike): SwarmModeCommandResultLike;
    /** Register the `/swarm` command; returns the disposer. */
    registerCommands(commands: SwarmCommandsLike): () => void;
    /**
     * Register the conditional Swarm prompt sections. The policy is retained
     * once the session has entered Swarm mode so toggling only changes the short
     * status line (KV-cache friendly, mirroring `plan:policy` / `plan:status`).
     */
    registerPrompt(systemPrompt: SwarmPromptRegistryLike): () => void;
    private sessionIdOf;
}
