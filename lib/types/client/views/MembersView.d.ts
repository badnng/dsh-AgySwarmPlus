/**
 * Members view: the coordinator pinned first, workers grouped by lifecycle
 * (Working, Standing by, Done, and a collapsed Stopped / failed disclosure),
 * searchable by name/role/task/model, with explicit child-session actions.
 */
import { type ReactNode } from 'react';
import type { MembersViewProps } from '../view-types.ts';
/** Members and their lifecycle groups. */
export declare function MembersView({ members, control, viewer, t, locale, now, focusMember, onOpenMember, onOpenMemberAside, }: MembersViewProps): ReactNode;
