/**
 * Wire contract shared by the Swarm Host routes and the Web Client.
 *
 * The Host owns swarm records on disk (per profile / workspace / root session /
 * swarm) and exposes them through same-origin read-only JSON routes. The
 * Client renders those records; it never fabricates member, message, task, or
 * screenshot state.
 *
 * Keep this module browser-safe: no Node imports, no runtime dependencies.
 */
/** Browser-facing route prefix. */
export declare const SWARM_API_PREFIX = "/api/dsh-swarm";
export interface SwarmResultItem {
    swarmId: string;
    title: string;
    goal: string;
    updatedAt: number;
}
/** Wire protocol version; bump when an incompatible field change ships. */
export declare const SWARM_PROTOCOL_VERSION = 1;
/** Default channel for posts that name none. */
export declare const DEFAULT_CHANNEL = "main";
/** Maximum workers one swarm may start (also bounded by subagent capacity). */
export declare const DEFAULT_MAX_WORKERS = 8;
/** Maximum characters accepted for one board post or automatic result summary. */
export declare const DEFAULT_MAX_MESSAGE_CHARS = 8000;
/** Number of recent messages carried by a full snapshot / initial history page. */
export declare const SNAPSHOT_TAIL = 200;
/** Maximum messages one history page returns. */
export declare const HISTORY_PAGE_LIMIT = 100;
/** Maximum messages one search returns. */
export declare const SEARCH_LIMIT = 100;
/** Raw message adjacency window for grouping consecutive posts by one sender. */
export declare const FEED_GROUP_WINDOW_MS: number;
/** Worker name rule (same shape the subagent runtime accepts; `lead` is reserved). */
export declare const WORKER_NAME_PATTERN: RegExp;
/** Participant role labels. The coordinator is always named `lead`. */
export declare const COORDINATOR_NAME = "lead";
/** Lifecycle of a swarm record. */
export type SwarmRunStatus = 'active' | 'completed' | 'stopped';
/** Lifecycle of one participant. */
export type SwarmMemberStatus = 'starting' | 'working' | 'waiting' | 'done' | 'failed' | 'stopped' | 'removed';
/** Message category. `system` rows are local notices and never count as graph edges. */
export type SwarmMessageKind = 'post' | 'result' | 'system';
/** One participant, including the coordinator (`isCoordinator: true`, name `lead`). */
export interface SwarmMember {
    readonly paused?: boolean;
    readonly notifyOnFinish?: boolean;
    readonly usage?: SwarmUsage;
    readonly controlSeq?: number;
    readonly confirmedSeq?: number;
    readonly deliveredSeq?: number;
    /** Stable member id; equal to `name` in protocol v1. */
    readonly id: string;
    /** Model-facing and display name. */
    readonly name: string;
    /** Human-readable role, e.g. `worker`, `reviewer`, `coordinator`. */
    readonly role: string;
    /** Short assignment summary. */
    readonly task: string;
    /** Plan thread this worker belongs to, when any. */
    readonly threadId?: string;
    /** Local DSH child session id after the subagent started. */
    readonly sessionId?: string;
    /** Model route captured from the live child, or the requested display label. */
    readonly model?: string;
    /** Lifecycle state. `waiting` never means `done`. */
    readonly status: SwarmMemberStatus;
    /** Whether this row is the coordinator pinned to the root conversation. */
    readonly isCoordinator?: boolean;
    /** Creation time, epoch ms. */
    readonly createdAt: number;
    /** Latest activity, epoch ms. */
    readonly lastActiveAt: number;
    /** Agent-owned read cursor (advanced only by `swarm_read`). */
    readonly lastReadSeq: number;
    /** Unread messages addressed to this member, computed from the full board. */
    readonly unread: number;
    /** Sanitized short failure reason, when status is `failed`. */
    readonly error?: string;
}
/** One append-only board message. */
export declare const POST_INTENTS: readonly ["progress", "ack", "finding", "milestone", "coordination", "blocker", "decision", "critical", "control"];
export type PostIntent = typeof POST_INTENTS[number];
export interface SwarmUsage {
    input: number;
    cached: number;
    output: number;
    steps: number;
    credits?: number;
    wakes: number;
}
export interface TempEntry {
    action: 'create' | 'clean' | 'retain' | 'failed';
    id: string;
    path?: string;
}
export interface SwarmMessage {
    readonly intent?: PostIntent;
    readonly temp?: TempEntry;
    readonly truncated?: boolean;
    /** Monotonic sequence within the swarm, starting at 1. */
    readonly seq: number;
    /** Sender name; `lead` for the coordinator. */
    readonly agent: string;
    /** Direct recipient names (deduplicated, excluding `all` and the sender). */
    readonly to: string[];
    /** True when the post explicitly targeted `@all` / `to: ["all"]`. */
    readonly broadcast: boolean;
    /** Channel slug, e.g. `main`, `review`, `tests`. */
    readonly channel: string;
    /** Message body, already capped and safe to render as text. */
    readonly text: string;
    /** Epoch ms. */
    readonly time: number;
    /** Post, automatic worker result, or local system notice. */
    readonly kind: SwarmMessageKind;
}
/** Lightweight graph message metadata. */
export interface SwarmGraphMessage {
    readonly seq: number;
    readonly agent: string;
    readonly to: string[];
    readonly broadcast: boolean;
    readonly channel: string;
    readonly time: number;
    readonly kind: SwarmMessageKind;
}
/** One outcome group in the plan (never grouped by agent). */
export interface SwarmThread {
    readonly id: string;
    readonly title: string;
    readonly goal?: string;
    /** Worker names belonging to this thread, in display order. */
    readonly tasks: string[];
}
/** Optional phase indicator for the Overview header. */
export interface SwarmPhase {
    readonly label: string;
    readonly index: number;
    readonly total: number;
}
/** Structured plan used by Overview and task grouping. */
export interface SwarmPlan {
    readonly goal: {
        /** Short title, 4–8 words is ideal. */
        readonly title: string;
        /** One-line goal, at most 12–20 words is ideal. */
        readonly line: string;
    };
    readonly phase?: SwarmPhase;
    readonly threads: SwarmThread[];
    /** Worker name -> short task description. */
    readonly tasks: Record<string, string>;
}
/** One screenshot copied into the swarm data directory and served by the Host. */
export interface SwarmScreenshot {
    readonly id: string;
    readonly caption: string;
    /** Board head when the screenshot was attached; used by the Overview timeline. */
    readonly seq: number;
    readonly time: number;
}
/** Default `sessionId` viewer resolved for a root session or one of its member sessions. */
export interface SwarmViewer {
    readonly kind: 'root' | 'member';
    /** `lead` for the root session, otherwise the member name. */
    readonly name: string;
    readonly memberId: string;
    readonly sessionId: string;
    readonly isCoordinator: boolean;
}
/** Counts derived from the member roster. The coordinator is excluded from worker totals. */
export interface SwarmCounts {
    readonly workers: number;
    readonly working: number;
    readonly waiting: number;
    readonly starting: number;
    readonly done: number;
    readonly failed: number;
    readonly stopped: number;
    readonly removed: number;
    /** Members currently able to do work: working + waiting + starting. */
    readonly active: number;
}
/** Per-swarm overview used by the session panel and the tab header. */
export interface SwarmSummary {
    readonly head: number;
    readonly counts: SwarmCounts;
    readonly latestAt: number;
    readonly latestMessageAt?: number;
    readonly phase?: SwarmPhase;
}
/** One line in the sanitized Raw diagnostics log. */
export interface SwarmDebugEvent {
    readonly time: number;
    readonly kind: string;
    readonly text: string;
}
/** Development-only additions; omitted unless `devMode` is enabled. */
export interface SwarmDebug {
    readonly protocol: number;
    readonly events: readonly SwarmDebugEvent[];
    /** Symbolic data root; absolute machine paths are never sent. */
    readonly dataRoot: string;
    readonly messageCount: number;
}
/** The current swarm's complete state, returned in full or delta mode. */
export interface SwarmSnapshotReady {
    readonly preset?: string;
    readonly tempRecords?: {
        id: string;
        action: TempEntry['action'];
        agent: string;
    }[];
    readonly state: 'ready';
    readonly protocol: number;
    /**
     * `full`: replace the client's local messages with `messages` (a tail window).
     * `delta`: append `messages` (seq > the client's `since`).
     */
    readonly mode: 'full' | 'delta';
    readonly sessionId: string;
    readonly swarmId: string;
    readonly rootSessionId: string;
    readonly title: string;
    readonly status: SwarmRunStatus;
    readonly createdAt: number;
    readonly updatedAt: number;
    readonly revision: number;
    readonly etag: string;
    readonly head: number;
    /** First sequence represented by this response's `messages` (0 when empty). */
    readonly fromSeq: number;
    /** Last sequence represented by this response's `messages` (0 when empty). */
    readonly toSeq: number;
    readonly messages: SwarmMessage[];
    readonly members: SwarmMember[];
    readonly plan: SwarmPlan;
    readonly channels: string[];
    readonly screenshots: SwarmScreenshot[];
    readonly summary: SwarmSummary;
    readonly viewer: SwarmViewer;
    readonly dev?: SwarmDebug;
}
/** The stable part of a ready snapshot (everything except the paged message window). */
export type SwarmCore = Omit<SwarmSnapshotReady, 'state' | 'protocol' | 'mode' | 'messages' | 'fromSeq' | 'toSeq'>;
/** Poll response when the client already holds the current revision and head. */
export interface SwarmSnapshotUnchanged {
    readonly state: 'unchanged';
    readonly sessionId: string;
    readonly revision: number;
    readonly etag: string;
    readonly head: number;
}
/** Valid, accessible session with no swarm bound to it. */
export interface SwarmSnapshotNoSwarm {
    readonly state: 'no-swarm';
    readonly sessionId: string;
    readonly protocol: number;
}
/** Invalid or inaccessible session; deliberately carries no swarm data. */
export interface SwarmSnapshotForbidden {
    readonly state: 'forbidden';
    readonly sessionId: string;
    readonly message: string;
}
export type SwarmSnapshotResponse = SwarmSnapshotReady | SwarmSnapshotUnchanged | SwarmSnapshotNoSwarm | SwarmSnapshotForbidden;
/** History page (`before` is exclusive; oldest first). */
export interface SwarmHistoryResponse {
    readonly state: 'ready';
    readonly sessionId: string;
    readonly swarmId: string;
    readonly messages: SwarmMessage[];
    readonly head: number;
    readonly hasMore: boolean;
    readonly earliestLoadedSeq: number;
}
/** Server-side search over the whole board, newest matches returned oldest-first. */
export interface SwarmSearchResponse {
    readonly state: 'ready';
    readonly sessionId: string;
    readonly swarmId: string;
    readonly query: string;
    readonly messages: SwarmMessage[];
    readonly total: number;
    readonly truncated: boolean;
    readonly head: number;
}
/** Full graph metadata used when the client wants replay over the complete board. */
export interface SwarmGraphResponse {
    readonly state: 'ready';
    readonly sessionId: string;
    readonly swarmId: string;
    readonly head: number;
    readonly messages: SwarmGraphMessage[];
    readonly complete: boolean;
    readonly fromSeq: number;
    readonly toSeq: number;
}
/** Generic API failure body. */
export interface SwarmApiError {
    readonly ok: false;
    readonly error: {
        readonly code: string;
        readonly message: string;
    };
}
/** Parameters used when opening (or re-targeting) the Swarm sidebar tab. */
export type SwarmTabId = 'overview' | 'board' | 'members' | 'graph' | 'raw' | 'settings';
export interface SwarmOpenParams {
    /** Target session (root or member child); defaults to the session holding the slot. */
    readonly sessionId?: string;
    /** Initial tab; defaults to Overview when plan data exists, else Board. */
    readonly tab?: SwarmTabId;
    /** Member to focus in the Members/Graph views. */
    readonly focusMember?: string;
    /** Reveal the Raw tab for this open when the Host allows it. */
    readonly debug?: boolean;
}
/**
 * Canonical role keys for per-role model settings. Worker `role` labels are
 * mapped onto these keys with {@link roleKeyFor}; unmatched labels use
 * `general`.
 */
export declare const SWARM_ROLE_KEYS: readonly ["swarm-leader", "researcher", "implementer", "verifier", "reviewer", "scribe", "general"];
/** One canonical role key. */
export type SwarmRoleKey = (typeof SWARM_ROLE_KEYS)[number];
/** One DSH provider + model route, exactly as DSH's model catalog identifies it. */
export interface SwarmModelRoute {
    readonly provider: string;
    readonly model: string;
    /** Adapter-owned reasoning effort id chosen for this route; absent uses the model default. */
    readonly reasoningEffort?: string;
}
/** Role key -> selected DSH model route; absent means inherit the lead's model. */
export type SwarmRoleRoutes = Partial<Record<SwarmRoleKey, SwarmModelRoute>>;
/** Persisted per-profile role-model settings (`<dataDir>/<profile>/swarm-settings.json`). */
export interface TeamPreset {
    name: string;
    roles: SwarmRoleRoutes;
}
export interface TeamOptions {
    presets?: TeamPreset[];
    communication?: 'economy' | 'balanced' | 'realtime';
    mergeSeconds?: number;
    tempDir?: string;
    trackUsage?: boolean;
    reuseMembers?: boolean;
}
export interface SwarmSettingsFile extends TeamOptions {
    readonly version: 1;
    readonly roles: SwarmRoleRoutes;
    readonly updatedAt?: number;
}
/** One model exposed by DSH's own model catalog, trimmed to selection metadata. */
export interface SwarmCatalogModel {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    /** Selectable reasoning efforts DSH reports for this exact model route. */
    readonly reasoning?: SwarmCatalogReasoning;
}
/** One adapter-owned reasoning effort offered by a model. */
export interface SwarmCatalogEffort {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
}
/** Reasoning metadata DSH reports for one model route. */
export interface SwarmCatalogReasoning {
    readonly efforts: readonly SwarmCatalogEffort[];
    readonly defaultEffort?: string;
}
/** One provider group from DSH's own model catalog. */
export interface SwarmCatalogGroup {
    readonly id: string;
    readonly name: string;
    readonly models: readonly SwarmCatalogModel[];
}
/** One provider that DSH's catalog could not enumerate. */
export interface SwarmCatalogFailure {
    readonly id: string;
    readonly name: string;
    readonly message: string;
}
/** Browser-safe projection of DSH's live model/provider catalog. */
export interface SwarmModelCatalog {
    readonly default: SwarmModelRoute | null;
    readonly groups: readonly SwarmCatalogGroup[];
    readonly failures: readonly SwarmCatalogFailure[];
}
/** Response of GET/PUT `/api/dsh-swarm/settings`. */
export interface SwarmSettingsResponse {
    readonly ok: true;
    readonly state: 'ready';
    readonly sessionId: string;
    readonly settings: TeamOptions & {
        readonly roles: SwarmRoleRoutes;
        readonly updatedAt?: number;
    };
    /** DSH's live catalog; null when DSH's model controller is unavailable. */
    readonly catalog: SwarmModelCatalog | null;
    readonly catalogError?: string;
    /** Current lead model (or DSH default) used when a role inherits. */
    readonly inherited: SwarmModelRoute | null;
    readonly roleKeys: readonly SwarmRoleKey[];
}
/** Request body of PUT `/api/dsh-swarm/settings`. */
export interface SwarmSettingsSaveRequest extends TeamOptions {
    readonly roles: SwarmRoleRoutes;
}
/** Response of GET `/api/dsh-swarm/mode`: the session's current Swarm mode flags. */
export interface SwarmModeResponse {
    readonly ok: true;
    readonly state: 'ready';
    /** Requested session id (root or member child). */
    readonly sessionId: string;
    /** Root session id under which the mode is stored. */
    readonly rootSessionId: string;
    /** Whether Swarm mode is active for this root session. */
    readonly active: boolean;
    /** Whether Swarm mode has ever been activated in this session (its prompt policy is retained). */
    readonly entered: boolean;
    readonly updatedAt?: number;
}
/** Whether a value is a plausible provider/model route (catalog membership is checked separately). */
export declare function isSwarmModelRoute(value: unknown): value is SwarmModelRoute;
/** Human-readable route label (`provider/model`). */
export declare function modelRouteLabel(route: SwarmModelRoute): string;
/** Human-readable selection label: `provider/model`, with the chosen effort when one is set. */
export declare function modelSelectionLabel(route: SwarmModelRoute): string;
/** Exact provider/model/effort equality (DSH catalog ids are case-sensitive). */
export declare function sameModelRoute(left: SwarmModelRoute | undefined, right: SwarmModelRoute | undefined): boolean;
/**
 * Map a free-form worker role label onto a canonical role-model key.
 * Exact canonical keys and exact aliases win; otherwise a conservative
 * substring match runs in reviewer -> verifier -> scribe -> researcher ->
 * implementer order so e.g. "code reviewer" resolves to reviewer.
 */
export declare function roleKeyFor(role: string | undefined | null): SwarmRoleKey;
/** A stable etag for a snapshot revision/head pair. */
export declare function snapshotEtag(sessionId: string, revision: number, head: number): string;
/** Validate a worker/member name; `lead` is reserved. */
export declare function isValidWorkerName(name: string): boolean;
/** Validate a channel slug. */
export declare function isValidChannel(channel: string): boolean;
/** Build counts from a roster that includes the coordinator. */
export declare function countMembers(members: readonly SwarmMember[]): SwarmCounts;
/** Whether a member is still able to act (used for stop/complete logic). */
export declare function isActiveMember(member: SwarmMember): boolean;
/** Whether a non-coordinator member is in a terminal state. */
export declare function isTerminalMemberStatus(status: SwarmMemberStatus): boolean;
/** Default plan derived from a start request's workers when no threads are given. */
export declare function buildPlan(input: {
    readonly title: string;
    readonly goal: string;
    readonly threads?: readonly {
        readonly id?: string;
        readonly title: string;
        readonly goal?: string;
        readonly tasks: readonly string[];
    }[];
    readonly phase?: SwarmPhase;
    readonly workers: readonly {
        readonly name: string;
        readonly task: string;
    }[];
}): SwarmPlan;
