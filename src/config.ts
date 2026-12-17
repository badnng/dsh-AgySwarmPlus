/**
 * Plugin configuration for dsh-agyswarmplus.
 *
 * `cordis.patch.yml` supplies raw values; the DSH loader validates them against
 * the exported `Config` schema before `apply()`. `resolveConfig` is the
 * host-side normalizer: it validates again (so direct `apply(ctx, {...})`
 * calls and tests behave the same) and resolves `dataDir`, the profile key,
 * and the symbolic data-root label once. No filesystem writes happen here.
 */

import z from '@deepseek-ai/schemastery'
import {
  DEFAULT_MAX_MESSAGE_CHARS,
  DEFAULT_MAX_WORKERS,
} from './shared/protocol.ts'
import {
  DATA_ROOT_SYMBOLIC_CONFIGURED,
  DATA_ROOT_SYMBOLIC_DEFAULT,
  resolveDataDir,
  resolveProfileKey,
  type PathResolutionOptions,
} from './paths.ts'

/** Default cap on graph metadata messages returned by `/graph`. */
export const DEFAULT_MAX_GRAPH_MESSAGES = 50_000

/** Bounds enforced by both the schema and `resolveConfig`. */
export const MIN_MAX_WORKERS = 1
export const MAX_MAX_WORKERS = 12
export const MIN_MAX_MESSAGE_CHARS = 200
export const MAX_MAX_MESSAGE_CHARS = 32_000
export const MIN_MAX_GRAPH_MESSAGES = 1
export const MAX_MAX_GRAPH_MESSAGES = 200_000

/** Raw plugin configuration (what `cordis.patch.yml` / the profile may set). */
export interface SwarmConfig {
  /** Follow an explicit root switch to full access for running Swarm members. */
  syncFullAccess?: boolean
  /** Free space reserve before local temporary builds and bulk copies, in MiB. */
  minFreeMiB?: number
  /** Writable data directory; empty means `$DSH_HOME/swarm` (fallback `~/.dsh/swarm`). */
  dataDir?: string
  /** Maximum workers one swarm may start (1..12). */
  maxWorkers?: number
  /** Per-post text cap in characters (200..32000). */
  maxMessageChars?: number
  /** Expose the sanitized Raw diagnostics tab and `dev` snapshot block. */
  devMode?: boolean
  /** Maximum graph metadata rows retained by the `/graph` route (default 50000). */
  maxGraphMessages?: number
}

/** Fully resolved host configuration. */
export interface ResolvedSwarmConfig {
  readonly syncFullAccess: boolean
  readonly minFreeMiB: number
  readonly dataDir: string
  /** Symbolic root label (`$DSH_HOME/swarm` or `configured dataDir`); safe to send to the browser. */
  readonly dataRootLabel: string
  readonly profileKey: string
  readonly maxWorkers: number
  readonly maxMessageChars: number
  readonly devMode: boolean
  readonly maxGraphMessages: number
}

/** Thrown when raw configuration is invalid; carries every issue found. */
export class SwarmConfigError extends Error {
  readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`dsh-agyswarmplus: invalid configuration: ${issues.join('; ')}`)
    this.name = 'SwarmConfigError'
    this.issues = issues
  }
}

/** Schemastery schema validated by the DSH loader. */
export const Config: z<SwarmConfig> = z.object({
  dataDir: z.string()
    .default('')
    .description('Writable data directory for swarm records; empty uses $DSH_HOME/swarm'),
  maxWorkers: z.natural()
    .min(MIN_MAX_WORKERS)
    .max(MAX_MAX_WORKERS)
    .default(DEFAULT_MAX_WORKERS)
    .description('Maximum workers one swarm may start (1-12)'),
  maxMessageChars: z.natural()
    .min(MIN_MAX_MESSAGE_CHARS)
    .max(MAX_MAX_MESSAGE_CHARS)
    .default(DEFAULT_MAX_MESSAGE_CHARS)
    .description('Maximum characters accepted for one board post (200-32000)'),
  syncFullAccess: z.boolean().default(false)
    .description('Propagate an explicit lead switch to full access to active Swarm children'),
  minFreeMiB: z.natural().min(0).max(1048576).default(2048)
    .description('Local build and temporary storage reserve in MiB (0 disables the check)'),
  devMode: z.boolean()
    .default(false)
    .description('Expose the sanitized Raw diagnostics tab and dev snapshot block'),
  maxGraphMessages: z.natural()
    .min(MIN_MAX_GRAPH_MESSAGES)
    .max(MAX_MAX_GRAPH_MESSAGES)
    .default(DEFAULT_MAX_GRAPH_MESSAGES)
    .description('Maximum graph metadata rows retained by the graph API'),
})

/** Validate one integer option, collecting a readable issue on failure. */
function integerOption(
  name: string,
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
  issues: string[],
): number {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    issues.push(`${name} must be an integer between ${min} and ${max}`)
    return fallback
  }
  if (raw < min || raw > max) {
    issues.push(`${name} must be between ${min} and ${max} (got ${raw})`)
    return fallback
  }
  return raw
}

/**
 * Resolve and validate raw plugin configuration.
 *
 * `dataDir` values that are empty/whitespace fall back to `$DSH_HOME/swarm`;
 * `~` expands and relative paths resolve against cwd. Invalid values throw a
 * {@link SwarmConfigError} naming every problem rather than silently running
 * with surprising limits.
 */
export function resolveConfig(
  input: SwarmConfig | undefined | null,
  options: PathResolutionOptions = {},
): ResolvedSwarmConfig {
  const raw: SwarmConfig = input === undefined || input === null ? {} : input
  const issues: string[] = []

  let rawDataDir = ''
  if (raw.dataDir !== undefined && raw.dataDir !== null) {
    if (typeof raw.dataDir !== 'string') issues.push('dataDir must be a string')
    else rawDataDir = raw.dataDir
  }

  const maxWorkers = integerOption('maxWorkers', raw.maxWorkers, DEFAULT_MAX_WORKERS, MIN_MAX_WORKERS, MAX_MAX_WORKERS, issues)
  const maxMessageChars = integerOption(
    'maxMessageChars', raw.maxMessageChars, DEFAULT_MAX_MESSAGE_CHARS,
    MIN_MAX_MESSAGE_CHARS, MAX_MAX_MESSAGE_CHARS, issues,
  )
  const maxGraphMessages = integerOption(
    'maxGraphMessages', raw.maxGraphMessages, DEFAULT_MAX_GRAPH_MESSAGES,
    MIN_MAX_GRAPH_MESSAGES, MAX_MAX_GRAPH_MESSAGES, issues,
  )

  let devMode = false
  const minFreeMiB = integerOption('minFreeMiB', raw.minFreeMiB, 2048, 0, 1048576, issues)
  if (raw.syncFullAccess !== undefined && typeof raw.syncFullAccess !== 'boolean') issues.push('syncFullAccess must be a boolean')
  if (raw.devMode !== undefined && raw.devMode !== null) {
    if (typeof raw.devMode !== 'boolean') issues.push('devMode must be a boolean')
    else devMode = raw.devMode
  }

  if (issues.length > 0) throw new SwarmConfigError(issues)

  const dataDir = resolveDataDir(rawDataDir, options)
  const profileKey = resolveProfileKey(options)
  const dataRootLabel = rawDataDir.trim().length === 0
    ? DATA_ROOT_SYMBOLIC_DEFAULT
    : DATA_ROOT_SYMBOLIC_CONFIGURED

  return {
    dataDir,
    dataRootLabel,
    profileKey,
    maxWorkers,
    maxMessageChars,
    devMode,
    maxGraphMessages,
    minFreeMiB,
    syncFullAccess: raw.syncFullAccess === true,
  }
}

/** Defaults materialized without reading the environment (handy for tests). */
export function defaultsFor(options: PathResolutionOptions = {}): ResolvedSwarmConfig {
  return resolveConfig({}, options)
}
