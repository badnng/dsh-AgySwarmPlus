/**
 * Client-side Swarm data source.
 *
 * One store per (session) owns the polling loop, the merged message window,
 * history/search paging, and offline behavior. The Session panel activity,
 * launcher section, and right-Sidebar tab all share the same store, so they
 * stay consistent and don't multiply requests. Polling only runs while at
 * least one surface holds the store, drops to 60 s while the page is hidden,
 * and stops when the panel/tab unmounts.
 */
import type { SwarmCore, SwarmHistoryResponse, SwarmMessage, SwarmRoleRoutes, SwarmSearchResponse, SwarmSettingsResponse } from '../shared/protocol.ts';
/** Client-visible phase; `ready` may still be `offline` with the last snapshot retained. */
export type SwarmClientPhase = 'loading' | 'ready' | 'no-swarm' | 'forbidden' | 'offline';
/** Immutable state published to subscribers. */
export interface SwarmClientState {
    readonly phase: SwarmClientPhase;
    /** Latest swarm core (members, plan, summary, viewer, ...) without the message array. */
    readonly core?: SwarmCore;
    /** Merged message window, sorted ascending by seq. */
    readonly messages: SwarmMessage[];
    /** First sequence currently represented in `messages` (0 when empty). */
    readonly windowStart: number;
    /** Last sequence currently represented in `messages` (0 when empty). */
    readonly windowEnd: number;
    readonly head: number;
    readonly revision: number;
    readonly etag: string;
    readonly offline: boolean;
    readonly error?: string;
    readonly hasEarlier: boolean;
    readonly loadingEarlier: boolean;
    readonly lastUpdatedAt?: number;
}
/** Merge message arrays by seq, incoming entries winning, ascending order. */
export declare function mergeMessages(existing: readonly SwarmMessage[], incoming: readonly SwarmMessage[]): SwarmMessage[];
/** One polling store for one session's Swarm. */
export declare class SwarmSessionStore {
    readonly sessionId: string;
    private state;
    private readonly listeners;
    private refs;
    private timer;
    private abort;
    private inFlight;
    private needFull;
    private visibilityHandler;
    private disposed;
    constructor(sessionId: string);
    /** Subscribe to state changes. */
    subscribe: (listener: () => void) => (() => void);
    /** Current immutable state; stable between changes for useSyncExternalStore. */
    getSnapshot: () => SwarmClientState;
    /**
     * Hold this store live. The first holder starts polling and the last release
     * stops timers and cancels the in-flight request.
     */
    acquire(): () => void;
    /** Stop polling and prevent further updates. Called when the cache drops a store. */
    dispose(): void;
    /** Whether any surface currently holds this store. */
    get holderCount(): number;
    /** Force a fresh full snapshot on the next poll. */
    refresh(): Promise<void>;
    /** Load the page immediately before the current window. */
    loadEarlier(): Promise<SwarmHistoryResponse | undefined>;
    /**
     * Search the complete board on the Host and merge matched messages into the
     * local window. Matched older messages become addressable in the feed; the
     * Host computes them, so search is not limited to the loaded tail.
     */
    search(query: string, signal?: AbortSignal): Promise<SwarmSearchResponse | undefined>;
    /** Merge externally fetched messages (search hits, history around a citation). */
    mergeIncoming(messages: readonly SwarmMessage[]): void;
    /** Fetch a history page around a target seq and merge it. */
    ensureSeq(seq: number): Promise<boolean>;
    /** Fetch all graph metadata for replay over the complete board. */
    fetchGraph(): Promise<import('../shared/protocol.ts').SwarmGraphResponse | undefined>;
    /**
     * Load per-role model settings and DSH's own live model catalog for this
     * session. Rejects with the Host's `error.message` on a non-OK / `ok:false`
     * response; abort errors pass through unchanged.
     */
    loadSettings(signal?: AbortSignal): Promise<SwarmSettingsResponse>;
    /**
     * Persist the role -> DSH model mapping. The Host validates every route
     * against DSH's current catalog before writing; errors reject with the
     * Host's message.
     */
    control(swarmId: string, member: string, action: string, instructions?: string): Promise<void>;
    saveSettings(roles: SwarmRoleRoutes, options?: import('../shared/protocol.ts').TeamOptions): Promise<SwarmSettingsResponse>;
    private settingsRequest;
    private setState;
    private stop;
    private schedule;
    private nextDelay;
    private pollNow;
    private applySnapshot;
    private applyReady;
}
/** Cache of one store per session; stores are dropped when the last holder leaves. */
export declare class SwarmDataSource {
    private readonly stores;
    /** Get or create the store for a session. */
    store(sessionId: string): SwarmSessionStore;
    /** Acquire a session store and return its store plus release. */
    acquire(sessionId: string): {
        store: SwarmSessionStore;
        release: () => void;
    };
    /** Expose a session store for tests. */
    peek(sessionId: string): SwarmSessionStore | undefined;
}
/** Shared data source owned by the client plugin instance. */
export declare const swarmData: SwarmDataSource;
