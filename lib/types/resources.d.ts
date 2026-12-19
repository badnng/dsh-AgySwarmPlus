import type { AgentRef, SwarmContextLike } from './service.ts';
export declare const RESOURCE_POLICY: string;
declare const ranks: {
    'read-only': number;
    'workspace-write': number;
    'danger-full-access': number;
};
type Mode = keyof typeof ranks;
export declare function modeOf(host: SwarmContextLike, agent?: AgentRef): Mode | undefined;
export declare function broader(child: Mode, parent: Mode): boolean;
/** Called only for an explicit root preset change, never from tool arguments. */
export declare function followFullAccess(host: SwarmContextLike, root: AgentRef, child: AgentRef, previous: Mode): boolean;
export type ResourceIssue = 'permission' | 'space' | 'copy' | 'scope';
export declare const issueText: Record<ResourceIssue, string>;
export declare function failureKind(text: string): ResourceIssue | undefined;
export declare function freeMiB(path: string): Promise<number | undefined>;
export declare function shellCommand(name: string, args: unknown): string | undefined;
export declare function preflight(command: string, cwd: string | undefined, reserve: number, blocked: boolean, available?: typeof freeMiB): Promise<ResourceIssue | undefined>;
/** Never act on a model-provided path. Match declarations only within the same member. */
export declare function tempReminder(messages: readonly {
    channel: string;
    agent: string;
    text: string;
    temp?: import('./shared/protocol.ts').TempEntry;
}[]): string;
export {};
