/** Props shared by the Swarm sidebar views. */
import type { SwarmCore, SwarmGraphResponse, SwarmMember, SwarmMessage, SwarmViewer } from '../shared/protocol.ts';
import type { SwarmT } from './locales.ts';
/** Stable action callbacks supplied by the pane shell. */
export interface SwarmViewActions {
    /** Open a member's child conversation in the main view. */
    readonly onOpenMember?: (member: SwarmMember) => void;
    /** Open a member's child conversation in a right-sidebar pane. */
    readonly onOpenMemberAside?: (member: SwarmMember) => void;
    /** Jump to a member row (used by Overview/Graph). */
    readonly onSelectMember?: (name: string) => void;
    /** Jump to a board message by seq. */
    readonly onJumpSeq?: (seq: number) => void;
}
/** Common read-only data and actions for views. */
export interface SwarmViewBase extends SwarmViewActions {
    readonly t: SwarmT;
    readonly locale: string;
    readonly now: number;
    readonly focusMember?: string;
}
export interface MembersViewProps extends SwarmViewBase {
    readonly control?: (member: string, action: string, instructions?: string) => Promise<void>;
    readonly members: readonly SwarmMember[];
    readonly viewer: SwarmViewer;
    readonly rootSessionId: string;
}
export interface GraphViewProps extends SwarmViewBase {
    readonly members: readonly SwarmMember[];
    /** Messages currently loaded in the client window (tail or full graph). */
    readonly messages: readonly SwarmMessage[];
    readonly head: number;
    readonly windowStart: number;
    readonly sessionId: string;
    /** Fetch the complete graph metadata from the Host. */
    readonly fetchGraph: () => Promise<SwarmGraphResponse | undefined>;
}
export interface RawViewProps {
    readonly t: SwarmT;
    readonly locale: string;
    readonly snapshot: SwarmCore;
    readonly messages: readonly SwarmMessage[];
    /** Whether the Host enabled devMode (vs only the local debug affordance). */
    readonly hostDevMode: boolean;
}
