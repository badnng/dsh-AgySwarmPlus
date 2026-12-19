import { type ContextFormed } from '@deepseek-ai/dsh-llm';
import type { UserMessage } from '@deepseek-ai/dsh-llm/types';
import { type SwarmCounts, type SwarmSettingsFile, type SwarmGraphResponse, type SwarmHistoryResponse, type SwarmMemberStatus, type SwarmMessage, type SwarmModelRoute, type SwarmRoleRoutes, type SwarmRunStatus, type SwarmSearchResponse, type SwarmSnapshotReady, type SwarmSnapshotResponse, type SwarmSnapshotUnchanged, type SwarmViewer } from './shared/protocol.ts';
import type { ResolvedSwarmConfig } from './config.ts';
import { SwarmStore, type SwarmLocation, type SwarmLoggerLike, type SwarmState, type ScreenshotFileRead } from './store.ts';
/** Sender name used for local notices (`kind: 'system'`). */
export declare const SYSTEM_AGENT = "system";
/** Default/maximum rows for one `swarm_read` call. */
export declare const DEFAULT_READ_LIMIT = 50;
export declare const MAX_READ_LIMIT = 100;
/** Validation bounds for tool arguments. */
export declare const MAX_TITLE_CHARS = 160;
export declare const MAX_GOAL_CHARS = 600;
export declare const MAX_WORKER_TASK_CHARS = 4000;
export declare const MAX_ROLE_CHARS = 40;
export declare const MAX_THREAD_TITLE_CHARS = 120;
export declare const MAX_THREAD_GOAL_CHARS = 300;
export declare const MAX_STOP_REASON_CHARS = 200;
export declare const MAX_SCREENSHOTS_PER_UPDATE = 10;
export declare const MAX_CHANNELS = 32;
/** Whether a value looks like a session id we are willing to look up. */
export declare function isValidSessionId(value: unknown): value is string;
/** Model-facing error with a stable machine code (surfaced as a tool error). */
export declare class SwarmToolError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        'swarm-review': {
            kind: 'swarm-review';
            swarmId: string;
        } & ContextFormed;
    }
}
/** The subset of a live DSH Agent used by the service. */
export interface AgentRef {
    readonly steer?: (message: UserMessage) => void;
    readonly inbox?: {
        readonly nextStep?: readonly unknown[];
        readonly nextTurn?: readonly unknown[];
        remove?(id: string): boolean;
    };
    readonly id: string;
    readonly session?: {
        readonly id?: string;
        readonly header?: {
            readonly cwd?: string;
        };
    };
    readonly status?: 'idle' | 'running';
    readonly model?: {
        current?: () => {
            readonly provider?: string;
            readonly model?: string;
            readonly reasoningEffort?: string;
        } | undefined;
    };
    readonly options?: {
        readonly provider?: string;
        readonly model?: string;
    };
}
/** One text-ish content block from a final assistant message. */
export interface ContentTextBlockLike {
    readonly type?: string;
    readonly text?: string;
}
/** Structural view of `SubagentResult`. */
export interface SubagentResultLike {
    readonly output?: readonly ContentTextBlockLike[];
    readonly stopReason?: string;
    readonly diagnostic?: string;
}
/** Structural view of `SubagentActivation`. */
export interface ActivationLike {
    readonly childId: string;
    readonly name?: string;
    readonly result: Promise<SubagentResultLike>;
    readonly dispose?: () => Promise<void>;
}
/** Input accepted by `ctx.subagents.startActivation`. */
export interface ActivationSpecLike {
    provider: string;
    label: string;
    name?: string;
    prompt: readonly {
        type: 'text';
        text: string;
    }[];
    parent: unknown;
    signal: AbortSignal;
    delivery: 'parent' | 'caller';
    maxDepth?: number;
    /** Per-child DSH model route override; omitted inherits the parent's model. */
    agentOptions?: {
        provider?: string;
        model?: string;
        reasoningEffort?: string;
    };
}
/** Structural view of `ctx.subagents`. */
export interface SubagentsLike {
    sendMessage?(sender: AgentRef, targetId: string, content: {
        type: 'text';
        text: string;
    }[], options: {
        signal: AbortSignal;
    }): Promise<unknown>;
    startActivation(spec: ActivationSpecLike): Promise<ActivationLike>;
    rootOf(caller: unknown): AgentRef;
    namesOf(caller: unknown): {
        readonly self: string;
        readonly parent?: string;
    };
    capacityOf?(caller: unknown): {
        readonly running: number;
        readonly limit: number;
    };
    interrupt?(sessionId: string, authority: {
        readonly kind: 'ancestor';
        readonly agent: unknown;
    } | {
        readonly kind: 'user';
    }): void;
}
/** Structural view of `ctx.agents`. */
export interface AgentsRegistryLike {
    get(id: string): AgentRef | undefined;
    list(): AgentRef[];
}
/** Structural view of `ctx.sessions`. */
export interface SessionsLike {
    get(id: string): {
        readonly header?: {
            readonly cwd?: string;
        };
    } | undefined;
}
/** Structural view of `ctx.sessionPersistence` (stat only). */
export interface SessionPersistenceLike {
    stat?(id: string): Promise<{
        readonly header?: {
            readonly cwd?: string;
        };
    } | undefined>;
}
/** Host context subset the service needs. A Cordis `Context` satisfies it. */
export interface SwarmContextLike {
    readonly subagents: SubagentsLike;
    get(name: string): unknown;
    readonly logger?: SwarmLoggerLike;
}
/** Payload subset of `subagent/start` and `subagent/end`. */
export interface SubagentRunInfoLike {
    readonly id?: string;
    readonly parentSessionId?: string;
    readonly provider?: string;
    readonly local?: boolean;
    readonly runId?: string;
    readonly stopReason?: string;
    readonly lastAssistantMessage?: readonly ContentTextBlockLike[];
}
/** Event-bus subset used to attach lifecycle listeners. */
export interface SwarmEventHost {
    on(name: string, listener: (...args: any[]) => void): unknown;
    readonly logger?: SwarmLoggerLike;
}
/** Execution context handed to tool calls (`exec.agent` + `exec.signal`). */
export interface ToolExecLike {
    readonly agent?: AgentRef;
    readonly signal: AbortSignal;
}
export interface StartWorkerInput {
    notifyOnFinish?: boolean;
    name: string;
    task: string;
    role?: string;
    /** Optional explicit DSH provider/model/reasoning-effort override (wins over the role setting). */
    model?: {
        provider?: string;
        model?: string;
        reasoningEffort?: string;
    };
}
export interface StartThreadInput {
    id?: string;
    title: string;
    goal?: string;
    tasks: string[];
}
export interface PhaseInput {
    label: string;
    index: number;
    total: number;
}
export interface ControlInput {
    member: string;
    action: string;
    instructions?: string;
}
export interface StartSwarmInput {
    preset?: string;
    avoidModel?: string;
    replacement?: StartWorkerInput['model'];
    title: string;
    goal: string;
    instructions?: string;
    workers?: StartWorkerInput[];
    threads?: StartThreadInput[];
    phase?: PhaseInput;
    channels?: string[];
}
export interface PostSwarmInput {
    intent?: string;
    temp?: {
        id: string;
        action: string;
        path?: string;
    };
    confirms?: number;
    text: string;
    to?: string | string[];
    channel?: string;
}
export interface ReadSwarmInput {
    limit?: number;
}
export interface ScreenshotInput {
    path: string;
    caption?: string;
}
export interface UpdateSwarmInput {
    finalReview?: string;
    title?: string;
    goal?: string;
    phase?: PhaseInput;
    threads?: StartThreadInput[];
    screenshots?: ScreenshotInput[];
    status?: 'active' | 'completed';
}
export interface StopSwarmInput {
    reason?: string;
}
export interface SwarmWorkerOutcome {
    name: string;
    role: string;
    task: string;
    status: SwarmMemberStatus;
    sessionId?: string;
    model?: string;
    /** Effective DSH route when explicitly selected by lead or role settings. */
    modelRoute?: SwarmModelRoute;
    /** Where the worker's model came from. */
    modelSource?: 'explicit' | 'role' | 'inherited';
    error?: string;
}
export interface SwarmStartResult {
    preset?: string;
    stage?: 'delegated' | 'dispatched';
    ok: true;
    swarmId: string;
    rootSessionId: string;
    title: string;
    status: SwarmRunStatus;
    head: number;
    channels: string[];
    workers: SwarmWorkerOutcome[];
    started: number;
    failed: number;
    warning?: string;
}
export interface SwarmPostResult {
    ok: true;
    seq: number;
    head: number;
    to: string[];
    broadcast: boolean;
    channel: string;
}
export interface SwarmReadResult {
    team?: string[];
    ok: true;
    head: number;
    readThrough: number;
    messages: SwarmMessage[];
    counts: {
        total: number;
        returned: number;
        remaining: number;
    };
}
export interface SwarmUpdateResult {
    ok: true;
    swarmId: string;
    status: SwarmRunStatus;
    head: number;
    updated: string[];
    screenshots: string[];
    counts: SwarmCounts;
}
export interface SwarmStopResult {
    ok: true;
    swarmId: string;
    status: SwarmRunStatus;
    head: number;
    stopped: string[];
    alreadyStopped: boolean;
    interruptErrors: {
        name: string;
        message: string;
    }[];
    counts: SwarmCounts;
}
/** Access outcome for browser routes. `ready` carries the authorized location/viewer. */
export type ServiceAccess = {
    readonly state: 'forbidden';
    readonly message: string;
} | {
    readonly state: 'no-swarm';
} | {
    readonly state: 'ready';
    readonly sessionId: string;
    readonly location: SwarmLocation;
    readonly viewer: SwarmViewer;
};
/** Ready access narrowed for route helpers. */
export type ReadyAccess = Extract<ServiceAccess, {
    state: 'ready';
}>;
/** Flatten text content blocks into one final-answer string. */
export declare function flattenTextBlocks(blocks: readonly ContentTextBlockLike[] | undefined): string;
/** Map an activation stop reason to the member's terminal status. */
export declare function terminalStatusForStopReason(stopReason: string | undefined): SwarmMemberStatus;
/** Read the live child's model as `provider/model` when available. */
export declare function readAgentModel(agent: AgentRef | undefined): string | undefined;
/** Scrub machine paths and control characters from an error string. */
export declare function sanitizeErrorText(raw: string, config: Pick<ResolvedSwarmConfig, 'dataDir'>, max?: number): string;
/** Build the self-contained briefing each worker receives. */
export declare function buildWorkerBriefing(input: {
    readonly name: string;
    readonly role: string;
    readonly task: string;
    readonly title: string;
    readonly goal: string;
    readonly memberNames: readonly string[];
}): string;
interface FinalizeInput {
    readonly location: SwarmLocation;
    readonly memberName?: string;
    readonly sessionId?: string;
    readonly stopReason: string;
    readonly output?: readonly ContentTextBlockLike[];
    readonly diagnostic?: string;
}
export interface SwarmServiceDeps {
    host: SwarmContextLike;
    config: ResolvedSwarmConfig;
    store?: SwarmStore;
    now?: () => number;
    /** Per-profile role-model settings (read lazily at each `swarm_start`). */
    settings?: {
        teamSettings?(): Promise<SwarmSettingsFile>;
        roleRoutes(): Promise<SwarmRoleRoutes>;
        snapshot?(sessionId: string, rootSessionId: string): Promise<import('./shared/protocol.ts').SwarmSettingsResponse>;
    };
    /** Swarm mode state (from the `/swarm` command); mode only affects collaboration guidance. */
    mode?: {
        isActive(sessionId: string): boolean;
    };
}
/** The dsh-agyswarmplus Host service. One instance per plugin activation. */
export declare class SwarmService {
    readonly config: ResolvedSwarmConfig;
    readonly store: SwarmStore;
    private readonly host;
    private readonly logger;
    private readonly settings;
    private readonly mode;
    /** Child session id -> owning swarm + member name (fast path for events). */
    private readonly childSessions;
    private disposed;
    private readonly requestedPreset;
    observeRequest(id: string, text: string): void;
    recordUsage(id: string, data?: Record<string, unknown>, wake?: boolean, deliveredSeq?: number): void;
    private readonly inboxListeners;
    handleInboxInserted(id: string, message?: UserMessage, agent?: AgentRef): void;
    isLiveMember(id: string): boolean;
    /** Only the root's own preset event can request a live upgrade. DSH writes the
     * preset before its mode and approval knobs, so read them after the switch. */
    handlePreset(session: {
        id: string;
    }, preset: string): void;
    private checkMemberScope;
    private resourceAlert;
    observeToolResult(id: string, name: string, result: {
        isError?: boolean;
        content?: ContentTextBlockLike[];
    }): void;
    resourceGuard(agent: AgentRef, name: string, args: unknown, remote?: boolean): Promise<string | undefined>;
    private readonly shutdown;
    constructor(deps: SwarmServiceDeps);
    /** Stop accepting lifecycle writes; listeners are disposed by the plugin. */
    dispose(): void;
    /** Report a non-fatal host error through the plugin logger (never throws). */
    reportError(message: string, error?: unknown): void;
    private log;
    private getService;
    private getAgents;
    private getSessions;
    private getPersistence;
    /** Resolve the caller's root/lead identity; throws a clear model-facing error. */
    private resolveCaller;
    private requireLead;
    private requireSupervisor;
    private requireCurrentSwarm;
    /** `swarm_start`: create a swarm and launch real subagent workers in parallel. */
    models(exec: ToolExecLike): Promise<{
        source: string;
        preset: string | undefined;
        presets: string[] | undefined;
        roles: {
            [k: string]: string | SwarmModelRoute;
        };
        inherited: SwarmModelRoute | null;
        catalogAvailable: boolean;
        unavailableProviders: string[];
        candidates: {
            provider: string;
            models: {
                model: string;
                efforts: string[];
            }[];
        }[];
    }>;
    switchModel(input: {
        member: string;
        route: SwarmModelRoute;
        retry?: boolean;
        instructions?: string;
    }, exec: ToolExecLike, expectedId?: string): Promise<{
        ok: boolean;
        retryOf: string;
        previousSessionId: string | undefined;
        reference: string;
        worker: SwarmWorkerOutcome;
    }>;
    private readonly stopping;
    private stopForHandoff;
    private deliverReview;
    private notifyLead;
    private launchWorker;
    private checkDispatchScope;
    start(input: StartSwarmInput, exec: ToolExecLike): Promise<SwarmStartResult>;
    controlFromWeb(rootId: string, swarmId: string, input: ControlInput): Promise<SwarmPostResult | {
        ok: boolean;
        retryOf: string;
        previousSessionId: string | undefined;
        reference: string;
        worker: SwarmWorkerOutcome;
    } | {
        ok: boolean;
        member: string;
        action: string;
    }>;
    control(input: ControlInput, exec: ToolExecLike, expectedId?: string): Promise<SwarmPostResult | {
        ok: boolean;
        retryOf: string;
        previousSessionId: string | undefined;
        reference: string;
        worker: SwarmWorkerOutcome;
    } | {
        ok: boolean;
        member: string;
        action: string;
    }>;
    /** `swarm_post`: append one message to the board as the calling member. */
    post(input: PostSwarmInput, exec: ToolExecLike, restartSwarmId?: string): Promise<SwarmPostResult>;
    private readonly pendingNotices;
    private queueNotice;
    /** Restore the same continuable session, even after DSH released its Agent. */
    private wakeSupervisor;
    /** Park the lead tool call without polling the model or consuming inbox cursors. */
    wait(exec: ToolExecLike): Promise<{
        ok: true;
        reason: string;
        swarmId: string;
    }>;
    /** `swarm_read`: addressed inbox for the calling member, advancing its cursor. */
    read(input: ReadSwarmInput, exec: ToolExecLike): Promise<SwarmReadResult>;
    /** `swarm_update`: lead-only plan, screenshot, and status updates. */
    update(input: UpdateSwarmInput, exec: ToolExecLike): Promise<SwarmUpdateResult>;
    /** `swarm_stop`: lead-only stop of all active workers plus a system notice. */
    stop(input: StopSwarmInput, exec: ToolExecLike): Promise<SwarmStopResult>;
    private resolveChildTarget;
    /**
     * Fallback capture for one activation's result promise. `subagent/end` is the
     * primary path; both funnel into {@link finalizeMember}, which is idempotent.
     */
    private attachResultFallback;
    /**
     * Terminal transition + automatic result post. Idempotent: once a member is
     * terminal, later signals (subagent/end vs activation.result) do not append
     * a second result, though a missing diagnostic may be enriched.
     */
    finalizeMember(input: FinalizeInput): Promise<boolean>;
    /** `subagent/end`: terminal authority for one activation. */
    handleSubagentEnd(info: SubagentRunInfoLike | undefined): Promise<void>;
    /** `subagent/start`: a mapped member began (or resumed) an activation. */
    handleSubagentStart(info: SubagentRunInfoLike | undefined): Promise<void>;
    /** `agent/status`: running -> working, idle -> waiting (never terminal). */
    handleAgentStatus(agentId: string, status: 'idle' | 'running'): Promise<boolean>;
    /** `agent/created`: capture a newly created child (model + live status). */
    handleAgentCreated(agent: AgentRef | undefined): Promise<boolean>;
    private applyLiveAgent;
    /**
     * Reconcile stored member statuses against live agents after plugin load or
     * reload. Only members whose child agent is currently live are touched; no
     * status is fabricated for agents that are gone.
     */
    reconcileLiveAgents(): Promise<number>;
    resultReference(swarmId: string): Promise<string | undefined>;
    private isSessionReachable;
    /**
     * Authorize a browser request for `sessionId`: the id must be syntactically
     * valid, and it must either map to a stored swarm (root or member child) or
     * be a live/persisted session (which then has no swarm). Anything else is
     * forbidden and carries no swarm data.
     */
    access(sessionId: string): Promise<ServiceAccess>;
    /** Snapshot response for a session id (including forbidden/no-swarm/unchanged). */
    snapshot(sessionId: string, options?: {
        since?: number | undefined;
        etag?: string | undefined;
    }): Promise<SwarmSnapshotResponse>;
    /** Build a full or delta snapshot for an already-authorized access. */
    buildSnapshot(access: ReadyAccess, options?: {
        since?: number | undefined;
        etag?: string | undefined;
    }): Promise<SwarmSnapshotReady | SwarmSnapshotUnchanged>;
    /** History page (`before` exclusive, oldest first). */
    history(access: ReadyAccess, options?: {
        before?: number | undefined;
        limit?: number | undefined;
    }): Promise<SwarmHistoryResponse>;
    /** Whole-board search; newest matches returned oldest-first. */
    search(access: ReadyAccess, query: string, limit?: number): Promise<SwarmSearchResponse>;
    /** Complete (or oldest-truncated) graph metadata. */
    graph(access: ReadyAccess): Promise<SwarmGraphResponse>;
    /** Copied screenshot bytes for an authorized session; undefined when absent. */
    screenshot(access: ReadyAccess, id: string): Promise<ScreenshotFileRead | undefined>;
    /** Whether the stored swarm bound to a root is currently active. */
    currentHead(rootSessionId: string): Promise<number | undefined>;
}
/** Resolve the default viewer for a session (root or member child). */
export declare function computeViewer(state: Readonly<SwarmState>, sessionId: string): SwarmViewer | undefined;
/** Wire lifecycle listeners on the host's unscoped context. Returns a disposer. */
export declare function attachSwarmEvents(host: SwarmEventHost, service: SwarmService): () => void;
export {};
