/**
 * Durable per-swarm store for dsh-agyswarmplus.
 *
 * One swarm lives in `<dataDir>/<profileKey>/<workspaceKey>/<root>/<swarmId>/`
 * with `meta.json`, `members.json`, an append-only `board.jsonl`, an
 * append-only bounded `events.jsonl`, and copied `shots/`. A profile-level
 * `session-index.json` maps every accessible session id (root and member child
 * sessions) to its swarm directory, so the HTTP API can resolve both root
 * conversations and member child sessions without scanning the data tree.
 *
 * Every read-modify-write is serialized per swarm through an in-process
 * promise queue. Critical sections themselves are synchronous file work, so a
 * mutation cannot interleave with another one even across different swarms.
 * Board lines are never rewritten; a torn final line is tolerated on load and
 * a newline is inserted before the next append so existing bytes survive.
 */
import type { SwarmResultItem } from './shared/protocol.ts';
import { type SwarmModelRoute, type SwarmDebugEvent, type SwarmGraphMessage, type SwarmMember, type SwarmMemberStatus, type SwarmMessage, type SwarmMessageKind, type TeamOptions, type SwarmRoleRoutes, type SwarmUsage, type SwarmPlan, type SwarmRunStatus, type SwarmScreenshot } from './shared/protocol.ts';
import { type ScreenshotExtension } from './paths.ts';
import type { ResolvedSwarmConfig } from './config.ts';
/** Logger subset the store needs; Cordis' `ctx.logger` satisfies it. */
export interface SwarmLoggerLike {
    info?(message: string, ...args: unknown[]): void;
    warn?(message: string, ...args: unknown[]): void;
    error?(message: string, ...args: unknown[]): void;
}
/** Stable coordinates of one stored swarm (also the relative part of index rows). */
export interface SwarmLocation {
    readonly rootSessionId: string;
    readonly swarmId: string;
    /** POSIX-separated path relative to the profile root. */
    readonly dir: string;
}
/** One session-index row. Root sessions carry `memberId: 'lead'`. */
export interface SessionIndexEntry extends SwarmLocation {
    readonly memberId: string;
    readonly createdAt: number;
}
/** Persisted member row; `unread` is derived from the board at read time. */
export type SwarmMemberRecord = Omit<SwarmMember, 'unread'>;
/** Contents of `meta.json`. `rootCwd` stays on disk only; never sent to the browser. */
export type TeamConfig = Omit<TeamOptions, 'presets'> & {
    preset?: string;
    roles?: SwarmRoleRoutes;
};
export interface SwarmMetaFile {
    team?: TeamConfig;
    finalReview?: string;
    reviewRestartSeq?: number;
    /** Board posts that were also the author's final answer, stored only once. */
    resultPostSeqs?: number[];
    delegation?: {
        avoidModel: string;
        replacement: SwarmModelRoute;
    };
    version: 1;
    protocol: number;
    swarmId: string;
    rootSessionId: string;
    rootCwd?: string;
    profileKey: string;
    workspaceKey: string;
    title: string;
    status: SwarmRunStatus;
    createdAt: number;
    updatedAt: number;
    revision: number;
    head: number;
    channels: string[];
    plan: SwarmPlan;
    coordinator: SwarmMemberRecord;
    screenshots: SwarmScreenshot[];
}
/** In-memory view of one swarm. */
export interface SwarmState {
    meta: SwarmMetaFile;
    members: SwarmMemberRecord[];
    messages: SwarmMessage[];
    events: SwarmDebugEvent[];
}
/** Outcome of resolving a session id through the index. */
export type SwarmResolution = {
    readonly kind: 'none';
} | {
    readonly kind: 'missing';
    readonly entry: SessionIndexEntry;
} | {
    readonly kind: 'ok';
    readonly entry: SessionIndexEntry;
    readonly location: SessionIndexEntry;
    readonly state: SwarmState;
};
/** Input for {@link SwarmStore.createSwarm}. */
export interface CreateSwarmInput {
    readonly team?: TeamConfig;
    readonly delegation?: SwarmMetaFile['delegation'];
    readonly rootSessionId: string;
    readonly rootCwd?: string | undefined;
    readonly title: string;
    readonly goal: string;
    readonly workers: readonly {
        readonly name: string;
        readonly role: string;
        readonly task: string;
    }[];
    readonly plan: SwarmPlan;
    readonly channels: readonly string[];
}
/** Constructor options for {@link SwarmStore}. */
export interface SwarmStoreOptions {
    /** Injectable clock for deterministic tests; defaults to `Date.now`. */
    now?: () => number;
    logger?: SwarmLoggerLike | undefined;
    /** Upper bound on concurrently cached swarm states; defaults to 8. */
    maxCachedSwarms?: number;
}
/** Patch accepted by {@link SwarmTx.updateMember}. */
export interface MemberPatch {
    usage?: SwarmUsage;
    paused?: boolean;
    notifyOnFinish?: boolean;
    controlSeq?: number;
    confirmedSeq?: number;
    deliveredSeq?: number;
    sessionId?: string;
    model?: string;
    role?: string;
    task?: string;
    /** Plan thread id; `null` clears it. */
    threadId?: string | null;
    status?: SwarmMemberStatus;
    /** `null` clears a previous error; `undefined` leaves it unchanged. */
    error?: string | null;
    lastActiveAt?: number;
    lastReadSeq?: number;
}
/** Message input for {@link SwarmTx.appendMessage} (seq/time assigned by the store). */
export interface AppendMessageInput {
    intent?: SwarmMessage['intent'];
    temp?: SwarmMessage['temp'];
    truncated?: boolean;
    agent: string;
    to: readonly string[];
    broadcast: boolean;
    channel: string;
    text: string;
    kind: SwarmMessageKind;
}
/** One serialized mutation view. All helpers mark the transaction dirty. */
export interface SwarmTx {
    readonly state: Readonly<SwarmState>;
    readonly now: number;
    appendMessage(input: AppendMessageInput): SwarmMessage;
    updateMember(name: string, patch: MemberPatch): SwarmMemberRecord | undefined;
    ensureChannel(channel: string): void;
    setPlan(plan: SwarmPlan): void;
    setStatus(status: SwarmRunStatus): void;
    addScreenshot(record: SwarmScreenshot): void;
    writeShot(id: string, extension: ScreenshotExtension, bytes: Buffer): void;
    addEvent(kind: string, text: string): void;
    touch(): void;
}
/** Thrown when a new swarm is requested while the current one still has active members. */
export declare class SwarmActiveError extends Error {
    readonly activeNames: readonly string[];
    constructor(activeNames: readonly string[]);
}
/** Thrown when a stored swarm cannot be loaded (missing or corrupt files). */
export declare class SwarmUnavailableError extends Error {
    constructor(message: string);
}
/** Read result for {@link SwarmStore.readHistory}. */
export interface HistoryRead {
    readonly messages: SwarmMessage[];
    readonly head: number;
    readonly hasMore: boolean;
    readonly earliestLoadedSeq: number;
}
/** Read result for {@link SwarmStore.searchBoard}. */
export interface SearchRead {
    readonly messages: SwarmMessage[];
    readonly total: number;
    readonly truncated: boolean;
    readonly head: number;
}
/** Read result for {@link SwarmStore.readGraph}. */
export interface GraphRead {
    readonly messages: SwarmGraphMessage[];
    readonly head: number;
    readonly complete: boolean;
    readonly fromSeq: number;
    readonly toSeq: number;
}
/** Read result for {@link SwarmStore.readAddressed}. */
export interface AddressedRead {
    readonly head: number;
    readonly readThrough: number;
    readonly messages: SwarmMessage[];
    readonly counts: {
        readonly total: number;
        readonly returned: number;
        readonly remaining: number;
    };
}
/** Read result for {@link SwarmStore.readScreenshot}. */
export interface ScreenshotFileRead {
    readonly bytes: Buffer;
    readonly contentType: string;
    readonly extension: ScreenshotExtension;
}
/** Coerce an unknown thrown value to one line. */
export declare function errorMessage(error: unknown): string;
/** Keep an event line one line, bounded, and free of control characters. */
export declare function sanitizeEventText(text: string): string;
/**
 * Per-swarm durable store. Public methods are safe to call concurrently: all
 * mutations and reads for one swarm are serialized through `serialize`, and
 * index updates are serialized separately.
 */
export declare class SwarmStore {
    private readonly observers;
    /** Synchronous post-commit observation. Listeners must not mutate the snapshot. */
    observe(location: SwarmLocation, listener: (state: SwarmState) => void): () => void;
    readonly dataDir: string;
    readonly profileKey: string;
    readonly profileRoot: string;
    readonly maxWorkers: number;
    readonly maxMessageChars: number;
    private readonly nowFn;
    private readonly logger;
    private readonly maxCached;
    private readonly cache;
    private readonly queues;
    private indexCache;
    constructor(config: ResolvedSwarmConfig, options?: SwarmStoreOptions);
    /** Current clock value; injectable for tests. */
    now(): number;
    /**
     * Serialize an operation behind earlier operations on the same key. The
     * queue tail never rejects, so one failed mutation cannot poison later work.
     */
    private serialize;
    private ensureIndexSync;
    private persistIndexSync;
    /** Look up one session's index row without loading its swarm. */
    lookupSession(sessionId: string): Promise<SessionIndexEntry | undefined>;
    private readonly resultRows;
    /** Child index rows retain older teams even after their root starts another task. */
    resultLocations(): Map<string, SwarmLocation>;
    isSwarmChild(id: string): boolean;
    /** Autocomplete needs only metadata, never the message logs. */
    listResults(query: string): Promise<SwarmResultItem[]>;
    private readResultRow;
    /** Record a child session id for a current swarm so the API can resolve it. */
    bindMemberSession(location: SwarmLocation, memberId: string, sessionId: string): Promise<boolean>;
    /** Look up a child session's location (index only; does not load the swarm). */
    locationForSession(sessionId: string): Promise<SessionIndexEntry | undefined>;
    private resolveDir;
    private loadStateSync;
    /**
     * Resolve a session id (root or member child) to its swarm through the
     * index. A mapping with unreadable data is reported as `missing` so callers
     * can distinguish "unknown session" from "known session with no data".
     */
    resolveBySession(sessionId: string): Promise<SwarmResolution>;
    /** Resolve the current swarm bound to a root session. */
    resolveRoot(rootSessionId: string): Promise<{
        location: SessionIndexEntry;
        state: SwarmState;
    } | undefined>;
    /** Inspect one loaded state under its swarm lock; the reader must stay synchronous. */
    inspect<T>(location: SwarmLocation, reader: (state: Readonly<SwarmState>) => T): Promise<T>;
    /**
     * Run one serialized mutation. The callback runs synchronously under the
     * swarm lock. Returned data is the callback's result; state changes commit
     * atomically when the callback returns (revision is bumped once).
     */
    transact<T>(location: SwarmLocation, mutate: (tx: SwarmTx) => T): Promise<T>;
    private transactionSync;
    private commitSync;
    /**
     * Create a new current swarm for a root session. The previous swarm is
     * archived (directory kept, status completed/stopped) and the index root
     * row now points at the new swarm. Rejects while the current swarm still has
     * an active member.
     */
    createSwarm(input: CreateSwarmInput): Promise<{
        location: SessionIndexEntry;
        state: SwarmState;
    }>;
    private createSwarmSync;
    private archiveStateSync;
    /** Append one board message with the next monotonic seq. */
    appendMessage(location: SwarmLocation, input: AppendMessageInput): Promise<{
        message: SwarmMessage;
        head: number;
    }>;
    /** Patch one member row. */
    updateMember(location: SwarmLocation, name: string, patch: MemberPatch): Promise<SwarmMemberRecord | undefined>;
    /** Replace the plan (title mirrors `plan.goal.title`). */
    updatePlan(location: SwarmLocation, plan: SwarmPlan): Promise<void>;
    /** Append one diagnostics event (no revision bump on its own). */
    addEvent(location: SwarmLocation, kind: string, text: string): Promise<void>;
    /** Last `limit` diagnostics events (bounded). */
    readEvents(location: SwarmLocation, limit?: number): Promise<SwarmDebugEvent[]>;
    /** Oldest-first page of messages with `seq < before`, returning the last `limit`. */
    readHistory(location: SwarmLocation, options?: {
        before?: number | undefined;
        limit?: number | undefined;
    }): Promise<HistoryRead>;
    /** Whole-board case-insensitive search; newest `limit` matches returned oldest-first. */
    searchBoard(location: SwarmLocation, query: string, limit?: number): Promise<SearchRead>;
    /** Graph metadata for the newest `maxMessages` messages (oldest dropped first). */
    readGraph(location: SwarmLocation, maxMessages: number): Promise<GraphRead>;
    /**
     * Atomically read messages addressed to one member after its cursor and
     * advance that cursor. When no addressed message remains the cursor jumps to
     * head; otherwise it stops at the last returned seq.
     */
    readAddressed(location: SwarmLocation, memberName: string, limit?: number): Promise<AddressedRead | undefined>;
    /** Read one screenshot copied into the swarm directory. */
    readScreenshot(location: SwarmLocation, id: string): Promise<ScreenshotFileRead | undefined>;
}
/** Derive `unread` for every member from the full board. */
export declare function withUnread(members: readonly SwarmMemberRecord[], messages: readonly SwarmMessage[]): SwarmMember[];
