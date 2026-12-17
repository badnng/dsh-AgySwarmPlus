/**
 * Browser fetch helper for the session's durable Swarm mode state.
 *
 * The composer chip polls this read-only endpoint and refreshes immediately
 * after the `/swarm` command runs in this browser. A failed request keeps the
 * last known state and never invents an active mode.
 */
/** Client-visible Swarm mode flags. */
export interface SwarmModeClientState {
    readonly active: boolean;
    readonly entered: boolean;
    readonly updatedAt?: number;
}
/** Build the same-origin `/mode` route URL for one session. */
export declare function swarmModeUrl(sessionId: string): string;
/**
 * Read the current mode flags for one session.
 * @param sessionId - viewed session id.
 * @param signal - optional cancellation for unmount.
 * @returns the flags, or undefined when the host route is unavailable.
 */
export declare function fetchSwarmMode(sessionId: string, signal?: AbortSignal): Promise<SwarmModeClientState | undefined>;
