/**
 * Board view: filtered, grouped message stream with human-only read cursor,
 * follow/pause behavior, server-side search over older history, and
 * citation jumps. Agent read cursors are never touched from this component.
 */
import { type ReactNode } from 'react';
import type { SwarmCore, SwarmMessage } from '../shared/protocol.ts';
import type { SwarmClientState, SwarmSessionStore } from './data-source.ts';
import type { SwarmT } from './locales.ts';
import type { SwarmViewActions } from './view-types.ts';
export interface BoardViewProps extends SwarmViewActions {
    readonly core: SwarmCore;
    readonly state: SwarmClientState;
    readonly store: SwarmSessionStore;
    readonly messages: readonly SwarmMessage[];
    readonly windowStart: number;
    readonly head: number;
    readonly t: SwarmT;
    readonly locale: string;
    readonly now: number;
    readonly sessionId: string;
    readonly focusMember?: string;
}
/** Message board with grouping, filters, search, follow, and unread divider. */
export declare function BoardView({ core, state, store, messages, windowStart, head, t, locale, now, sessionId, }: BoardViewProps): ReactNode;
