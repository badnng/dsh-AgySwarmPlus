/**
 * Session panel activity adapter: exposes Swarm workers as rows like native
 * subagents and feeds the header island count. Polling starts only when the
 * panel holds the observation and shares the same store as the Hive tab.
 */
import type { SessionPanelActivityItem } from '@deepseek-ai/dsh-client-ui-session-panel/client';
import type { SwarmT } from './locales.ts';
import { type SwarmClientState } from './data-source.ts';
/** The hub's structural ObservableSnapshot shape. */
export interface SwarmActivityObservation {
    getSnapshot(): readonly SessionPanelActivityItem[];
    subscribe(listener: () => void): () => void;
}
/** Build activity rows from one client state. Workers only; the coordinator is the current agent. */
export declare function swarmActivityItems(state: SwarmClientState, t: SwarmT, openMember: (memberName: string) => void): readonly SessionPanelActivityItem[];
/** Build the observe() object for one session. */
export declare function createSwarmObservation(options: {
    readonly sessionId: string;
    readonly t: () => SwarmT;
    readonly localeRevision: () => number;
    readonly subscribeLocale: (listener: () => void) => () => void;
    readonly openMember: (memberName: string) => void;
}): SwarmActivityObservation;
