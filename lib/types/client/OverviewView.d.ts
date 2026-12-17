/** Structured Overview: goal, live work, task/thread progress, team, and optional screenshots. */
import { type ReactNode } from 'react';
import type { SwarmCore } from '../shared/protocol.ts';
import type { SwarmT } from './locales.ts';
import type { SwarmViewActions } from './view-types.ts';
export interface OverviewViewProps extends SwarmViewActions {
    readonly core: SwarmCore;
    readonly t: SwarmT;
    readonly locale: string;
    readonly now: number;
    readonly focusMember?: string;
    readonly onGoBoard: () => void;
}
/** Structured Overview view. */
export declare function OverviewView({ core, t, locale, now, onSelectMember, onGoBoard, }: OverviewViewProps): ReactNode;
