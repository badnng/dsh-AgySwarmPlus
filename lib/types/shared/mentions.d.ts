/**
 * Mention and recipient resolution shared by the Host (which stores the
 * structured recipient list) and the Client (which highlights mentions).
 *
 * Matching rules: `@name` / `@all` at a word start, case-insensitive, not
 * followed by more name characters. A name is the full word, so `@ui-2` is one
 * mention rather than `@ui` plus text.
 */
import type { SwarmMember, SwarmMessage } from './protocol.ts';
/** A parsed mention token span in source text. */
export interface MentionSpan {
    readonly start: number;
    readonly end: number;
    /** Lower-cased name after `@`, or `all`. */
    readonly name: string;
    readonly broadcast: boolean;
}
/** Parse all `@name` / `@all` occurrences with their UTF-16 offsets. */
export declare function parseMentionSpans(text: string): MentionSpan[];
/** Normalize an explicit `to` value (array or single string) into raw targets. */
export declare function normalizeToInput(to: string | readonly string[] | undefined): string[];
/** Result of resolving one post's recipients against the roster. */
export interface ResolvedRecipients {
    /** Direct names, deduplicated and excluding `all` / the sender. */
    readonly to: string[];
    /** Whether `@all` / `all` was targeted. */
    readonly broadcast: boolean;
    /** Explicit `to` names that are not on the roster (used to reject a bad tool call). */
    readonly unknown: string[];
}
/** Resolve explicit targets and `@` mentions to structured recipients. */
export declare function resolveRecipients(input: {
    readonly text: string;
    readonly to?: string | readonly string[];
    readonly members: readonly SwarmMember[];
    readonly self: string;
}): ResolvedRecipients;
/** Direct and broadcast targets of a stored message for graph construction. */
export interface MessageTargets {
    readonly direct: string[];
    readonly viaAll: string[];
}
/**
 * Targets for one stored message. `expandAll` adds every other member for
 * `@all`; direct targets are always included. Self and unknown names are ignored.
 */
export declare function messageTargets(message: Pick<SwarmMessage, 'agent' | 'to' | 'broadcast'>, members: readonly SwarmMember[], expandAll: boolean): MessageTargets;
/** Whether a message addresses a member (used by `swarm_read` and unread counts). */
export declare function addressesMember(message: Pick<SwarmMessage, 'agent' | 'to' | 'broadcast' | 'kind'>, memberName: string): boolean;
/** Tokenized text used by the Client to render mentions without HTML injection. */
export type TextToken = {
    readonly type: 'text';
    readonly text: string;
} | {
    readonly type: 'mention';
    readonly text: string;
    readonly name: string;
    readonly broadcast: boolean;
    readonly known: boolean;
};
/** Split message text into plain and mention tokens for safe React rendering. */
export declare function tokenizeMentions(text: string, memberNames: readonly string[]): TextToken[];
