/**
 * Full Hive/Swarm pane rendered in the right Sidebar: header, accessible
 * underline tabs, structured Overview, Board, Members, Graph, dev Raw, and
 * per-role model Settings.
 */
import { type ReactNode } from 'react';
import type { SwarmMember, SwarmOpenParams } from '../shared/protocol.ts';
import type { SwarmClientState, SwarmSessionStore } from './data-source.ts';
import type { SwarmT } from './locales.ts';
export interface SwarmPaneProps {
    readonly sessionId: string;
    readonly state: SwarmClientState;
    readonly store: SwarmSessionStore;
    readonly t: SwarmT;
    readonly locale: string;
    readonly navigationRevision: number;
    readonly initialTab?: SwarmOpenParams['tab'];
    readonly initialFocusMember?: string;
    readonly debugRequested: boolean;
    readonly onOpenMember: (member: SwarmMember) => void;
    readonly onOpenMemberAside: (member: SwarmMember) => void;
}
/** Root Swarm pane. */
export declare function SwarmPane({ sessionId, state, store, t, locale, navigationRevision, initialTab, initialFocusMember, debugRequested, onOpenMember, onOpenMemberAside, }: SwarmPaneProps): ReactNode;
/** Format current date/time for a tooltip-safe title. */
export declare function formatSwarmTimestamp(epochMs: number, locale: string, now?: number): string;
