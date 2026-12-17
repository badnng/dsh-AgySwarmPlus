/**
 * Message feed grouping and filtering.
 *
 * A group is built over the *raw* message sequence: same sender, adjacent raw
 * messages (`prev.seq + 1 === next.seq`), and at most ten minutes apart. The
 * filter runs while building, so hidden messages break adjacency instead of
 * causing two non-consecutive posts to merge.
 */
import type { SwarmMessage } from './protocol.ts';
/** One rendered sender group. */
export interface SwarmFeedGroup {
    readonly key: string;
    readonly agent: string;
    readonly firstSeq: number;
    readonly lastSeq: number;
    readonly firstTime: number;
    readonly lastTime: number;
    readonly messages: SwarmMessage[];
}
/** Feed entry: a grouped run of posts/results, or a standalone system notice. */
export type SwarmFeedEntry = {
    readonly type: 'group';
    readonly group: SwarmFeedGroup;
} | {
    readonly type: 'system';
    readonly message: SwarmMessage;
};
/** Filter and grouping options for the Board view. */
export interface FeedOptions {
    /** Channel slug; undefined/empty means every channel. */
    readonly channel?: string;
    /** Case-insensitive text search over body, sender, recipients, channel. */
    readonly search?: string;
    /** Optional sender filter. */
    readonly agent?: string;
}
/** Case-insensitive message search predicate. */
export declare function matchesSearch(message: SwarmMessage, rawQuery: string): boolean;
/** Whether one message survives the feed filter. */
export declare function matchesFeedFilter(message: SwarmMessage, options: FeedOptions): boolean;
/**
 * Build feed entries, optionally filtering.
 *
 * Filtered-out messages break adjacency. A group never spans a gap or a hidden
 * message, so filtering cannot make originally non-consecutive posts appear
 * merged.
 */
export declare function buildFeed(messages: readonly SwarmMessage[], options?: FeedOptions): SwarmFeedEntry[];
/** Flatten feed entries back into messages in display order. */
export declare function feedMessages(entries: readonly SwarmFeedEntry[]): SwarmMessage[];
/** The unread divider: first visible message with seq greater than the human cursor. */
export declare function firstUnreadSeq(messages: readonly SwarmMessage[], humanLastReadSeq: number): number | null;
