/** Composer chip that shows Swarm mode is active and exits through `/swarm off`. */
import { type ReactNode } from 'react';
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client';
import { NS, type SwarmT } from './locales.ts';
import type { SwarmCounts, SwarmRunStatus } from '../shared/protocol.ts';
/** Injected business face of the composer Swarm-mode chip. */
export interface SwarmModeInjected {
    /**
     * Leave Swarm mode by executing `/swarm off`.
     * @returns null on admitted execution; a user-visible failure message otherwise.
     */
    exitSwarm: () => Promise<string | null>;
    /** Subscribe to local command executions; returns the unsubscribe function. */
    subscribeCommandExecuted: (listener: () => void) => () => void;
}
/** Full props of the composer Swarm-mode chip. */
export type SwarmModeIndicatorProps = PropsRuntime<'conversation.input.left'> & InjectFace<SwarmModeInjected> & PropsLocale<typeof NS>;
interface ModeRun {
    readonly createdAt: number;
    readonly status: SwarmRunStatus;
    readonly summary: {
        readonly counts: SwarmCounts;
    };
}
/** Only the run for this activation counts. Host counts exclude the coordinator. */
export declare function modeRunLabel(t: SwarmT, activatedAt?: number, run?: ModeRun): string;
/** Presentational chip props; separated so SSR/smoke tests can pin its markup. */
export interface SwarmModeChipProps {
    readonly t: SwarmT;
    readonly label?: string;
    readonly leaving?: boolean;
    readonly error?: string | null;
    readonly onExit?: () => void;
}
/** Render the active Swarm-mode chip (bee glyph, label, hover close, inline error). */
export declare function SwarmModeChip({ t, label, leaving, error, onExit }: SwarmModeChipProps): ReactNode;
/**
 * Render the composer's live status chip for root sessions while
 * Swarm mode is active. Child-session composers never show it; clicking the
 * chip executes `/swarm off` and refreshes from the host route.
 * @param props - slot props, projection hooks, injected verbs, and locale.
 * @returns the chip, an inline exit failure, or null while mode is inactive.
 */
export declare function SwarmModeIndicator({ sessionId, useSession, useSessions, exitSwarm, subscribeCommandExecuted, t, }: SwarmModeIndicatorProps): ReactNode;
export {};
