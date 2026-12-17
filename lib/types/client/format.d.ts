/** Small locale-aware display formatters for the Swarm UI. */
/** HH:mm in local time. */
export declare function formatClock(epochMs: number): string;
/** Local calendar day key (YYYY-MM-DD) used for cross-day separators. */
export declare function dayKey(epochMs: number): string;
/** Human day heading, e.g. `12月16日` / `Dec 16`. */
export declare function formatDay(epochMs: number, locale: string): string;
/** Compact duration: 0s, 42s, 3m 05s, 1h 02m. */
export declare function formatDuration(ms: number): string;
/** Compact relative time: 刚刚 / 12s / 3m / 2h / 1d. */
export declare function formatRelative(epochMs: number, now: number, locale: string): string;
/** Time span shown in a grouped message header. */
export declare function formatSpan(firstMs: number, lastMs: number): string;
/** Short time for a group timestamp in the header: today clock, otherwise day + clock. */
export declare function formatDateTime(epochMs: number, locale: string, now?: number): string;
/** Abbreviate an unknown/long model route for compact chips. */
export declare function shortModel(model: string | undefined): string | undefined;
