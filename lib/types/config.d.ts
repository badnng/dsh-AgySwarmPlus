/**
 * Plugin configuration for dsh-agyswarmplus.
 *
 * `cordis.patch.yml` supplies raw values; the DSH loader validates them against
 * the exported `Config` schema before `apply()`. `resolveConfig` is the
 * host-side normalizer: it validates again (so direct `apply(ctx, {...})`
 * calls and tests behave the same) and resolves `dataDir`, the profile key,
 * and the symbolic data-root label once. No filesystem writes happen here.
 */
import z from '@deepseek-ai/schemastery';
import { type PathResolutionOptions } from './paths.ts';
/** Default cap on graph metadata messages returned by `/graph`. */
export declare const DEFAULT_MAX_GRAPH_MESSAGES = 50000;
/** Bounds enforced by both the schema and `resolveConfig`. */
export declare const MIN_MAX_WORKERS = 1;
export declare const MAX_MAX_WORKERS = 12;
export declare const MIN_MAX_MESSAGE_CHARS = 200;
export declare const MAX_MAX_MESSAGE_CHARS = 32000;
export declare const MIN_MAX_GRAPH_MESSAGES = 1;
export declare const MAX_MAX_GRAPH_MESSAGES = 200000;
/** Raw plugin configuration (what `cordis.patch.yml` / the profile may set). */
export interface SwarmConfig {
    /** Follow an explicit root switch to full access for running Swarm members. */
    syncFullAccess?: boolean;
    /** Free space reserve before local temporary builds and bulk copies, in MiB. */
    minFreeMiB?: number;
    /** Writable data directory; empty means `$DSH_HOME/swarm` (fallback `~/.dsh/swarm`). */
    dataDir?: string;
    /** Maximum workers one swarm may start (1..12). */
    maxWorkers?: number;
    /** Per-post text cap in characters (200..32000). */
    maxMessageChars?: number;
    /** Expose the sanitized Raw diagnostics tab and `dev` snapshot block. */
    devMode?: boolean;
    /** Maximum graph metadata rows retained by the `/graph` route (default 50000). */
    maxGraphMessages?: number;
}
/** Fully resolved host configuration. */
export interface ResolvedSwarmConfig {
    readonly syncFullAccess: boolean;
    readonly minFreeMiB: number;
    readonly dataDir: string;
    /** Symbolic root label (`$DSH_HOME/swarm` or `configured dataDir`); safe to send to the browser. */
    readonly dataRootLabel: string;
    readonly profileKey: string;
    readonly maxWorkers: number;
    readonly maxMessageChars: number;
    readonly devMode: boolean;
    readonly maxGraphMessages: number;
}
/** Thrown when raw configuration is invalid; carries every issue found. */
export declare class SwarmConfigError extends Error {
    readonly issues: readonly string[];
    constructor(issues: readonly string[]);
}
/** Schemastery schema validated by the DSH loader. */
export declare const Config: z<SwarmConfig>;
/**
 * Resolve and validate raw plugin configuration.
 *
 * `dataDir` values that are empty/whitespace fall back to `$DSH_HOME/swarm`;
 * `~` expands and relative paths resolve against cwd. Invalid values throw a
 * {@link SwarmConfigError} naming every problem rather than silently running
 * with surprising limits.
 */
export declare function resolveConfig(input: SwarmConfig | undefined | null, options?: PathResolutionOptions): ResolvedSwarmConfig;
/** Defaults materialized without reading the environment (handy for tests). */
export declare function defaultsFor(options?: PathResolutionOptions): ResolvedSwarmConfig;
