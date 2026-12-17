import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { SessionId } from '@deepseek-ai/dsh-session/types';
import type { SwarmCore, SwarmMember, SwarmOpenParams } from '../shared/protocol.ts';
import { type SwarmClientState, type SwarmSessionStore } from './data-source.ts';
/** Hold one session's shared store while a surface is active. */
export declare function useSwarmSession(sessionId: string, active?: boolean): {
    state: SwarmClientState;
    store: SwarmSessionStore;
};
/** Open (or reveal) the Swarm tab for a session. Returns false when the Sidebar is unavailable. */
export declare function openSwarmTab(ctx: ClientContext, sessionId: string, params?: SwarmOpenParams): boolean;
/** DSH checks the immediate parent. Older teams launched workers directly from the root. */
export declare function memberParentSessionId(core: Pick<SwarmCore, 'members' | 'rootSessionId'>, member: SwarmMember): string | undefined;
/** Open a member's child conversation in the main view when uiWorkspace is available. */
export declare function openMemberConversation(ctx: ClientContext, parentSessionId: string, childSessionId: string): boolean;
/** Canonical resource address for opening a child conversation in the right Sidebar. */
export declare function subagentChatAddress(parentSessionId: string, childSessionId: string): string;
/** Session-scoped storage keys. */
export declare function humanCursorKey(swarmId: string, sessionId: string): string;
export declare const DEBUG_STORAGE_KEY = "dsh-swarm.debug";
/** Read a non-negative integer from localStorage safely. */
export declare function readStoredSeq(key: string): number | undefined;
/** Write a non-negative integer to localStorage safely. */
export declare function writeStoredSeq(key: string, value: number): void;
/** Whether the local debug affordance (Raw tab) is on. */
export declare function debugFlagEnabled(): boolean;
export type { SessionId };
