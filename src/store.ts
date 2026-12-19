/**
 * Durable per-swarm store for dsh-agyswarmplus.
 *
 * One swarm lives in `<dataDir>/<profileKey>/<workspaceKey>/<root>/<swarmId>/`
 * with `meta.json`, `members.json`, an append-only `board.jsonl`, an
 * append-only bounded `events.jsonl`, and copied `shots/`. A profile-level
 * `session-index.json` maps every accessible session id (root and member child
 * sessions) to its swarm directory, so the HTTP API can resolve both root
 * conversations and member child sessions without scanning the data tree.
 *
 * Every read-modify-write is serialized per swarm through an in-process
 * promise queue. Critical sections themselves are synchronous file work, so a
 * mutation cannot interleave with another one even across different swarms.
 * Board lines are never rewritten; a torn final line is tolerated on load and
 * a newline is inserted before the next append so existing bytes survive.
 */

import { randomUUID } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { SwarmResultItem } from './shared/protocol.ts'
import { join } from 'node:path'
import { matchesSearch } from './shared/feed.ts'
import { addressesMember } from './shared/mentions.ts'
import {
  COORDINATOR_NAME,
  DEFAULT_CHANNEL,
  SWARM_PROTOCOL_VERSION,
  isTerminalMemberStatus,
  isSwarmModelRoute,
  type SwarmModelRoute,
  isValidChannel,
  isValidWorkerName,
  type SwarmDebugEvent,
  type SwarmGraphMessage,
  type SwarmMember,
  type SwarmMemberStatus,
  type SwarmMessage,
  type SwarmMessageKind,
  type TeamOptions, type SwarmRoleRoutes, type SwarmUsage, POST_INTENTS,
  type SwarmPhase,
  type SwarmPlan,
  type SwarmRunStatus,
  type SwarmScreenshot,
  type SwarmThread,
} from './shared/protocol.ts'
import {
  BOARD_FILE_NAME,
  EVENTS_FILE_NAME,
  INDEX_FILE_NAME,
  MAX_SCREENSHOT_BYTES,
  MEMBERS_FILE_NAME,
  META_FILE_NAME,
  SHOTS_DIR_NAME,
  canonicalImageExtension,
  detectImageKind,
  imageContentType,
  isScreenshotId,
  isSwarmId,
  newSwarmId,
  profileRoot,
  resolveSwarmDir,
  sessionIndexPath,
  swarmRelativeDir,
  workspaceKeyFor,
  type ScreenshotExtension,
} from './paths.ts'
import type { ResolvedSwarmConfig } from './config.ts'

/** Logger subset the store needs; Cordis' `ctx.logger` satisfies it. */
export interface SwarmLoggerLike {
  info?(message: string, ...args: unknown[]): void
  warn?(message: string, ...args: unknown[]): void
  error?(message: string, ...args: unknown[]): void
}

/** Stable coordinates of one stored swarm (also the relative part of index rows). */
export interface SwarmLocation {
  readonly rootSessionId: string
  readonly swarmId: string
  /** POSIX-separated path relative to the profile root. */
  readonly dir: string
}

/** One session-index row. Root sessions carry `memberId: 'lead'`. */
export interface SessionIndexEntry extends SwarmLocation {
  readonly memberId: string
  readonly createdAt: number
}

interface SessionIndexFile {
  version: 1
  updatedAt: number
  sessions: Record<string, SessionIndexEntry>
}

/** Persisted member row; `unread` is derived from the board at read time. */
export type SwarmMemberRecord = Omit<SwarmMember, 'unread'>

/** Contents of `meta.json`. `rootCwd` stays on disk only; never sent to the browser. */
export type TeamConfig = Omit<TeamOptions, 'presets'> & { preset?: string; roles?: SwarmRoleRoutes }
export interface SwarmMetaFile {
  team?: TeamConfig
  finalReview?: string
  reviewRestartSeq?: number
  /** Board posts that were also the author's final answer, stored only once. */
  resultPostSeqs?: number[]
  delegation?: { avoidModel: string; replacement: SwarmModelRoute }
  version: 1
  protocol: number
  swarmId: string
  rootSessionId: string
  rootCwd?: string
  profileKey: string
  workspaceKey: string
  title: string
  status: SwarmRunStatus
  createdAt: number
  updatedAt: number
  revision: number
  head: number
  channels: string[]
  plan: SwarmPlan
  coordinator: SwarmMemberRecord
  screenshots: SwarmScreenshot[]
}

/** In-memory view of one swarm. */
export interface SwarmState {
  meta: SwarmMetaFile
  members: SwarmMemberRecord[]
  messages: SwarmMessage[]
  events: SwarmDebugEvent[]
}

/** Outcome of resolving a session id through the index. */
export type SwarmResolution =
  | { readonly kind: 'none' }
  | { readonly kind: 'missing'; readonly entry: SessionIndexEntry }
  | { readonly kind: 'ok'; readonly entry: SessionIndexEntry; readonly location: SessionIndexEntry; readonly state: SwarmState }

/** Input for {@link SwarmStore.createSwarm}. */
export interface CreateSwarmInput {
  readonly team?: TeamConfig
  readonly delegation?: SwarmMetaFile['delegation']
  readonly rootSessionId: string
  readonly rootCwd?: string | undefined
  readonly title: string
  readonly goal: string
  readonly workers: readonly { readonly name: string; readonly role: string; readonly task: string }[]
  readonly plan: SwarmPlan
  readonly channels: readonly string[]
}

/** Constructor options for {@link SwarmStore}. */
export interface SwarmStoreOptions {
  /** Injectable clock for deterministic tests; defaults to `Date.now`. */
  now?: () => number
  logger?: SwarmLoggerLike | undefined
  /** Upper bound on concurrently cached swarm states; defaults to 8. */
  maxCachedSwarms?: number
}

/** Patch accepted by {@link SwarmTx.updateMember}. */
export interface MemberPatch {
  usage?: SwarmUsage
  paused?: boolean
  notifyOnFinish?: boolean
  controlSeq?: number
  confirmedSeq?: number
  deliveredSeq?: number
  sessionId?: string
  model?: string
  role?: string
  task?: string
  /** Plan thread id; `null` clears it. */
  threadId?: string | null
  status?: SwarmMemberStatus
  /** `null` clears a previous error; `undefined` leaves it unchanged. */
  error?: string | null
  lastActiveAt?: number
  lastReadSeq?: number
}

/** Message input for {@link SwarmTx.appendMessage} (seq/time assigned by the store). */
export interface AppendMessageInput {
  intent?: SwarmMessage['intent']
  temp?: SwarmMessage['temp']
  truncated?: boolean
  agent: string
  to: readonly string[]
  broadcast: boolean
  channel: string
  text: string
  kind: SwarmMessageKind
}

/** One serialized mutation view. All helpers mark the transaction dirty. */
export interface SwarmTx {
  readonly state: Readonly<SwarmState>
  readonly now: number
  appendMessage(input: AppendMessageInput): SwarmMessage
  updateMember(name: string, patch: MemberPatch): SwarmMemberRecord | undefined
  ensureChannel(channel: string): void
  setPlan(plan: SwarmPlan): void
  setStatus(status: SwarmRunStatus): void
  addScreenshot(record: SwarmScreenshot): void
  writeShot(id: string, extension: ScreenshotExtension, bytes: Buffer): void
  addEvent(kind: string, text: string): void
  touch(): void
}

/** Thrown when a new swarm is requested while the current one still has active members. */
export class SwarmActiveError extends Error {
  readonly activeNames: readonly string[]

  constructor(activeNames: readonly string[]) {
    super(`swarm still has active members: ${activeNames.join(', ')}`)
    this.name = 'SwarmActiveError'
    this.activeNames = activeNames
  }
}

/** Thrown when a stored swarm cannot be loaded (missing or corrupt files). */
export class SwarmUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SwarmUnavailableError'
  }
}

/** Read result for {@link SwarmStore.readHistory}. */
export interface HistoryRead {
  readonly messages: SwarmMessage[]
  readonly head: number
  readonly hasMore: boolean
  readonly earliestLoadedSeq: number
}

/** Read result for {@link SwarmStore.searchBoard}. */
export interface SearchRead {
  readonly messages: SwarmMessage[]
  readonly total: number
  readonly truncated: boolean
  readonly head: number
}

/** Read result for {@link SwarmStore.readGraph}. */
export interface GraphRead {
  readonly messages: SwarmGraphMessage[]
  readonly head: number
  readonly complete: boolean
  readonly fromSeq: number
  readonly toSeq: number
}

/** Read result for {@link SwarmStore.readAddressed}. */
export interface AddressedRead {
  readonly head: number
  readonly readThrough: number
  readonly messages: SwarmMessage[]
  readonly counts: {
    readonly total: number
    readonly returned: number
    readonly remaining: number
  }
}

/** Read result for {@link SwarmStore.readScreenshot}. */
export interface ScreenshotFileRead {
  readonly bytes: Buffer
  readonly contentType: string
  readonly extension: ScreenshotExtension
}

const INDEX_LOCK = 'index'
const MAX_EVENTS = 300
const EVENT_TEXT_MAX = 300
const MAX_EVENTS_TAIL_BYTES = 512 * 1024
const MAX_SCREENSHOTS_TOTAL = 100
const DEFAULT_MAX_CACHED_SWARMS = 8
const MAX_HISTORY_LIMIT = 500
const MAX_SEARCH_LIMIT = 100
const MAX_READ_LIMIT = 100

function swarmLockKey(location: SwarmLocation): string {
  return `swarm:${location.dir}`
}

/** Coerce an unknown thrown value to one line. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return 'unknown error'
  }
}

/** Keep an event line one line, bounded, and free of control characters. */
export function sanitizeEventText(text: string): string {
  return String(text)
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, EVENT_TEXT_MAX)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)
}

function isStatus(value: unknown): value is SwarmMemberStatus {
  return value === 'starting' || value === 'working' || value === 'waiting'
    || value === 'done' || value === 'failed' || value === 'stopped' || value === 'removed'
}

function isRunStatus(value: unknown): value is SwarmRunStatus {
  return value === 'active' || value === 'completed' || value === 'stopped'
}

function isMessageKind(value: unknown): value is SwarmMessageKind {
  return value === 'post' || value === 'result' || value === 'system'
}

function writeJsonAtomic(file: string, value: unknown): void {
  const temp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    renameSync(temp, file)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // best effort cleanup
    }
    throw error
  }
}

function fileEndsWithNewline(file: string): boolean {
  try {
    const size = statSync(file).size
    if (size <= 0) return true
    const fd = openSync(file, 'r')
    try {
      const byte = Buffer.alloc(1)
      readSync(fd, byte, 0, 1, size - 1)
      return byte[0] === 0x0a
    } finally {
      closeSync(fd)
    }
  } catch {
    return true
  }
}

/**
 * Append JSON lines without ever rewriting existing bytes. If the file ends in
 * a torn (newline-less) line, a newline is inserted first so that line stays
 * exactly as written and the new record starts on its own line.
 */
function appendJsonLines(file: string, values: readonly unknown[]): void {
  if (values.length === 0) return
  const prefix = fileEndsWithNewline(file) ? '' : '\n'
  appendFileSync(file, prefix + values.map(value => JSON.stringify(value)).join('\n') + '\n', 'utf8')
}

function readJsonLinesTolerant<T>(file: string, parse: (value: unknown) => T | undefined): T[] {
  if (!existsSync(file)) return []
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const rows: T[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      // Torn tail or corrupt middle line: skip it and keep every other line.
      continue
    }
    const row = parse(parsed)
    if (row !== undefined) rows.push(row)
  }
  return rows
}

function readEventsTail(file: string): SwarmDebugEvent[] {
  if (!existsSync(file)) return []
  let raw: string
  try {
    const size = statSync(file).size
    if (size <= MAX_EVENTS_TAIL_BYTES) {
      raw = readFileSync(file, 'utf8')
    } else {
      const fd = openSync(file, 'r')
      try {
        const buffer = Buffer.alloc(MAX_EVENTS_TAIL_BYTES)
        readSync(fd, buffer, 0, MAX_EVENTS_TAIL_BYTES, size - MAX_EVENTS_TAIL_BYTES)
        raw = buffer.toString('utf8')
      } finally {
        closeSync(fd)
      }
      const firstNewline = raw.indexOf('\n')
      if (firstNewline >= 0) raw = raw.slice(firstNewline + 1)
    }
  } catch {
    return []
  }
  const events: SwarmDebugEvent[] = []
  for (const line of raw.split('\n').slice(-MAX_EVENTS)) {
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!isRecord(parsed)) continue
    if (typeof parsed.kind !== 'string' || !isFiniteNumber(parsed.time)) continue
    events.push({
      time: parsed.time,
      kind: parsed.kind.slice(0, 64),
      text: sanitizeEventText(typeof parsed.text === 'string' ? parsed.text : ''),
    })
  }
  return events.slice(-MAX_EVENTS)
}

function parseMember(raw: unknown): SwarmMemberRecord | undefined {
  if (!isRecord(raw)) return undefined
  if (typeof raw.id !== 'string' || raw.id.length === 0) return undefined
  if (typeof raw.name !== 'string' || raw.name.length === 0) return undefined
  if (!isStatus(raw.status)) return undefined
  const member: {
    -readonly [K in keyof SwarmMemberRecord]: SwarmMemberRecord[K]
  } = {
    id: raw.id,
    name: raw.name,
    role: typeof raw.role === 'string' ? raw.role : 'worker',
    task: typeof raw.task === 'string' ? raw.task : '',
    status: raw.status,
    createdAt: isFiniteNumber(raw.createdAt) ? raw.createdAt : 0,
    lastActiveAt: isFiniteNumber(raw.lastActiveAt) ? raw.lastActiveAt : 0,
    lastReadSeq: isFiniteNumber(raw.lastReadSeq) ? raw.lastReadSeq : 0,
  }
  if (typeof raw.threadId === 'string' && raw.threadId.length > 0) member.threadId = raw.threadId
  if (typeof raw.sessionId === 'string' && raw.sessionId.length > 0) member.sessionId = raw.sessionId
  if (typeof raw.model === 'string' && raw.model.length > 0) member.model = raw.model
  if (raw.paused === true) member.paused = true
  if (raw.notifyOnFinish === true) member.notifyOnFinish = true
  if (isInteger(raw.controlSeq)) member.controlSeq = raw.controlSeq
  if (isInteger(raw.deliveredSeq)) member.deliveredSeq = raw.deliveredSeq
  if (isInteger(raw.confirmedSeq)) member.confirmedSeq = raw.confirmedSeq
  if (isRecord(raw.usage)) {
    const number = (value: unknown) => isFiniteNumber(value) && value >= 0 ? value : 0
    const u = raw.usage
    member.usage = { input: number(u.input), cached: number(u.cached), output: number(u.output),
      steps: number(u.steps), wakes: number(u.wakes), ...(isFiniteNumber(u.credits) ? { credits: u.credits } : {}) }
  }
  if (raw.isCoordinator === true) member.isCoordinator = true
  if (typeof raw.error === 'string' && raw.error.length > 0) member.error = raw.error.slice(0, 500)
  return member
}

function parseMessage(raw: unknown): SwarmMessage | undefined {
  if (!isRecord(raw)) return undefined
  if (!isInteger(raw.seq) || raw.seq <= 0) return undefined
  if (typeof raw.agent !== 'string' || raw.agent.length === 0) return undefined
  if (!Array.isArray(raw.to) || !raw.to.every(item => typeof item === 'string')) return undefined
  if (typeof raw.broadcast !== 'boolean') return undefined
  if (typeof raw.channel !== 'string' || raw.channel.length === 0) return undefined
  if (typeof raw.text !== 'string') return undefined
  if (!isFiniteNumber(raw.time)) return undefined
  if (!isMessageKind(raw.kind)) return undefined
  return {
    ...(typeof raw.intent === 'string' && POST_INTENTS.some(i => i === raw.intent) ? { intent: raw.intent as SwarmMessage['intent'] } : {}),
    ...(isRecord(raw.temp) && typeof raw.temp.id === 'string' && typeof raw.temp.action === 'string'
      ? { temp: { id: raw.temp.id, action: raw.temp.action as NonNullable<SwarmMessage['temp']>['action'], ...(typeof raw.temp.path === 'string' ? { path: raw.temp.path } : {}) } } : {}),
    ...(raw.truncated === true ? { truncated: true } : {}),
    seq: raw.seq,
    agent: raw.agent,
    to: [...raw.to] as string[],
    broadcast: raw.broadcast,
    channel: raw.channel,
    text: raw.text,
    time: raw.time,
    kind: raw.kind,
  }
}

function parseScreenshot(raw: unknown): SwarmScreenshot | undefined {
  if (!isRecord(raw)) return undefined
  if (typeof raw.id !== 'string' || !isScreenshotId(raw.id)) return undefined
  if (typeof raw.caption !== 'string') return undefined
  if (!isFiniteNumber(raw.seq) || raw.seq < 0) return undefined
  if (!isFiniteNumber(raw.time)) return undefined
  return { id: raw.id, caption: raw.caption.slice(0, 200), seq: raw.seq, time: raw.time }
}

function parseThread(raw: unknown): SwarmThread | undefined {
  if (!isRecord(raw)) return undefined
  if (typeof raw.id !== 'string' || typeof raw.title !== 'string') return undefined
  if (!Array.isArray(raw.tasks) || !raw.tasks.every(item => typeof item === 'string')) return undefined
  return {
    id: raw.id,
    title: raw.title,
    ...typeof raw.goal === 'string' ? { goal: raw.goal } : {},
    tasks: [...raw.tasks] as string[],
  }
}

function parsePhase(raw: unknown): SwarmPhase | undefined {
  if (!isRecord(raw)) return undefined
  if (typeof raw.label !== 'string' || !isInteger(raw.index) || !isInteger(raw.total)) return undefined
  return { label: raw.label, index: raw.index, total: raw.total }
}

function parsePlan(raw: unknown): SwarmPlan | undefined {
  if (!isRecord(raw)) return undefined
  if (!isRecord(raw.goal) || typeof raw.goal.title !== 'string' || typeof raw.goal.line !== 'string') return undefined
  if (!Array.isArray(raw.threads)) return undefined
  const threads: SwarmThread[] = []
  for (const item of raw.threads) {
    const thread = parseThread(item)
    if (thread === undefined) return undefined
    threads.push(thread)
  }
  if (!isRecord(raw.tasks)) return undefined
  const tasks: Record<string, string> = {}
  for (const [name, value] of Object.entries(raw.tasks)) {
    if (typeof value === 'string') tasks[name] = value
  }
  const phase = raw.phase === undefined ? undefined : parsePhase(raw.phase)
  if (raw.phase !== undefined && phase === undefined) return undefined
  return {
    goal: { title: raw.goal.title, line: raw.goal.line },
    ...phase === undefined ? {} : { phase },
    threads,
    tasks,
  }
}

function parseIndexEntry(sessionId: string, raw: unknown): SessionIndexEntry | undefined {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 256) return undefined
  if (!isRecord(raw)) return undefined
  if (typeof raw.rootSessionId !== 'string' || raw.rootSessionId.length === 0) return undefined
  if (typeof raw.swarmId !== 'string' || !isSwarmId(raw.swarmId)) return undefined
  if (typeof raw.dir !== 'string') return undefined
  if (typeof raw.memberId !== 'string' || raw.memberId.length === 0) return undefined
  if (!isFiniteNumber(raw.createdAt)) return undefined
  // The dir is validated lazily on resolve; keep the row only if it is relative.
  if (raw.dir.startsWith('/') || raw.dir.includes('..') || raw.dir.includes('\\') || raw.dir.length === 0) return undefined
  return {
    rootSessionId: raw.rootSessionId,
    swarmId: raw.swarmId,
    dir: raw.dir,
    memberId: raw.memberId,
    createdAt: raw.createdAt,
  }
}

function parseMeta(raw: unknown, location: SwarmLocation): SwarmMetaFile | undefined {
  if (!isRecord(raw)) return undefined
  if (raw.swarmId !== location.swarmId || raw.rootSessionId !== location.rootSessionId) return undefined
  if (typeof raw.title !== 'string') return undefined
  if (!isRunStatus(raw.status)) return undefined
  if (!isFiniteNumber(raw.createdAt) || !isFiniteNumber(raw.updatedAt)) return undefined
  if (!isFiniteNumber(raw.revision) || !isFiniteNumber(raw.head)) return undefined
  const plan = parsePlan(raw.plan)
  if (plan === undefined) return undefined
  if (!Array.isArray(raw.channels)) return undefined
  const channelSet = new Set<string>([DEFAULT_CHANNEL])
  for (const channel of raw.channels) {
    if (typeof channel === 'string' && isValidChannel(channel)) channelSet.add(channel)
  }
  const screenshots: SwarmScreenshot[] = []
  if (Array.isArray(raw.screenshots)) {
    for (const item of raw.screenshots) {
      const shot = parseScreenshot(item)
      if (shot !== undefined) screenshots.push(shot)
    }
  }
  const coordinatorRaw = parseMember(raw.coordinator)
  if (coordinatorRaw === undefined) return undefined
  const coordinator: SwarmMemberRecord = {
    ...coordinatorRaw,
    isCoordinator: true,
    role: 'coordinator',
    name: COORDINATOR_NAME,
    id: COORDINATOR_NAME,
    sessionId: location.rootSessionId,
  }
  const meta: SwarmMetaFile = {
    ...(isInteger(raw.reviewRestartSeq) ? { reviewRestartSeq: raw.reviewRestartSeq } : {}),
    ...(typeof raw.finalReview === 'string' ? { finalReview: raw.finalReview } : {}),
    ...(Array.isArray(raw.resultPostSeqs) ? { resultPostSeqs: raw.resultPostSeqs.filter(Number.isSafeInteger) } : {}),
    version: 1,
    protocol: SWARM_PROTOCOL_VERSION,
    swarmId: location.swarmId,
    rootSessionId: location.rootSessionId,
    profileKey: typeof raw.profileKey === 'string' ? raw.profileKey : 'default',
    workspaceKey: typeof raw.workspaceKey === 'string' ? raw.workspaceKey : 'ws-unknown',
    title: raw.title,
    status: raw.status,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    revision: Math.max(1, Math.floor(raw.revision)),
    head: Math.max(0, Math.floor(raw.head)),
    channels: [...channelSet],
    plan,
    coordinator,
    screenshots,
  }
  if (isRecord(raw.team)) {
    if (raw.team.roles !== undefined && (!isRecord(raw.team.roles) || !Object.values(raw.team.roles).every(isSwarmModelRoute))) return
    meta.team = raw.team
  }
  if (isRecord(raw.delegation) && typeof raw.delegation.avoidModel === 'string' && isSwarmModelRoute(raw.delegation.replacement)) {
    meta.delegation = { avoidModel: raw.delegation.avoidModel, replacement: raw.delegation.replacement }
  }
  if (typeof raw.rootCwd === 'string' && raw.rootCwd.length > 0) meta.rootCwd = raw.rootCwd
  return meta
}

/** One mutation transaction; created and committed by the store. */
class Transaction implements SwarmTx {
  readonly state: SwarmState
  readonly now: number
  readonly boardLines: SwarmMessage[] = []
  readonly eventLines: SwarmDebugEvent[] = []
  readonly writtenShots: string[] = []
  dirty = false
  private closed = false

  constructor(private readonly absDir: string, state: SwarmState, now: number) {
    this.state = state
    this.now = now
  }

  appendMessage(input: AppendMessageInput): SwarmMessage {
    const seq = this.state.meta.head + 1
    const message: SwarmMessage = {
      seq,
      agent: input.agent,
      to: [...input.to],
      broadcast: input.broadcast === true,
      channel: input.channel,
      text: input.text,
      time: this.now,
      kind: input.kind,
      ...(input.intent ? { intent: input.intent } : {}),
      ...(input.temp ? { temp: input.temp } : {}),
      ...(input.truncated ? { truncated: true } : {}),
    }
    this.state.messages.push(message)
    this.state.meta.head = seq
    this.ensureChannel(input.channel)
    this.boardLines.push(message)
    this.dirty = true
    return message
  }

  updateMember(name: string, patch: MemberPatch): SwarmMemberRecord | undefined {
    const index = this.state.members.findIndex(member => member.name === name)
    if (index < 0) return undefined
    const current = this.state.members[index]!
    const next: { -readonly [K in keyof SwarmMemberRecord]: SwarmMemberRecord[K] } = { ...current }
    if (patch.paused !== undefined) next.paused = patch.paused
    if (patch.controlSeq !== undefined) next.controlSeq = patch.controlSeq
    if (patch.deliveredSeq !== undefined) next.deliveredSeq = patch.deliveredSeq
    if (patch.confirmedSeq !== undefined) next.confirmedSeq = patch.confirmedSeq
    if (patch.notifyOnFinish !== undefined) next.notifyOnFinish = patch.notifyOnFinish
    if (patch.usage !== undefined) next.usage = patch.usage
    if (patch.sessionId !== undefined) next.sessionId = patch.sessionId
    if (patch.model !== undefined) next.model = patch.model
    if (patch.role !== undefined) next.role = patch.role
    if (patch.task !== undefined) next.task = patch.task
    if (patch.threadId === null) delete next.threadId
    else if (patch.threadId !== undefined) next.threadId = patch.threadId
    if (patch.status !== undefined) next.status = patch.status
    if (patch.lastReadSeq !== undefined) next.lastReadSeq = patch.lastReadSeq
    if (patch.error === null) delete next.error
    else if (patch.error !== undefined) next.error = patch.error
    const statusChanged = patch.status !== undefined && patch.status !== current.status
    next.lastActiveAt = patch.lastActiveAt ?? (statusChanged ? this.now : current.lastActiveAt)
    const record: SwarmMemberRecord = next
    this.state.members[index] = record
    if (record.isCoordinator === true || record.name === COORDINATOR_NAME) {
      this.state.meta.coordinator = record
    }
    this.dirty = true
    return record
  }

  ensureChannel(channel: string): void {
    if (!this.state.meta.channels.includes(channel)) {
      this.state.meta.channels.push(channel)
      this.dirty = true
    }
  }

  setPlan(plan: SwarmPlan): void {
    this.state.meta.plan = plan
    this.state.meta.title = plan.goal.title
    this.dirty = true
  }

  setStatus(status: SwarmRunStatus): void {
    this.state.meta.status = status
    this.dirty = true
  }

  addScreenshot(record: SwarmScreenshot): void {
    if (this.state.meta.screenshots.length >= MAX_SCREENSHOTS_TOTAL) {
      throw new Error(`swarm 最多保留 ${MAX_SCREENSHOTS_TOTAL} 张截图`)
    }
    this.state.meta.screenshots.push(record)
    this.dirty = true
  }

  writeShot(id: string, extension: ScreenshotExtension, bytes: Buffer): void {
    if (!isScreenshotId(id)) throw new Error('invalid screenshot id')
    if (extension !== 'png' && extension !== 'jpg' && extension !== 'webp') throw new Error('invalid screenshot extension')
    const dir = join(this.absDir, SHOTS_DIR_NAME)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${id}.${extension}`)
    writeFileSync(file, bytes, { flag: 'wx' })
    this.writtenShots.push(file)
  }

  addEvent(kind: string, text: string): void {
    const event: SwarmDebugEvent = {
      time: this.now,
      kind: kind.slice(0, 64),
      text: sanitizeEventText(text),
    }
    this.state.events.push(event)
    while (this.state.events.length > MAX_EVENTS) this.state.events.shift()
    this.eventLines.push(event)
  }

  touch(): void {
    this.dirty = true
  }

  /** Best-effort cleanup of files written by a transaction that never committed. */
  rollbackFiles(): void {
    if (this.closed) return
    this.closed = true
    for (const file of this.writtenShots.splice(0)) {
      try {
        unlinkSync(file)
      } catch {
        // already gone
      }
    }
  }

  markClosed(): void {
    this.closed = true
  }
}

/**
 * Per-swarm durable store. Public methods are safe to call concurrently: all
 * mutations and reads for one swarm are serialized through `serialize`, and
 * index updates are serialized separately.
 */
export class SwarmStore {
  private readonly observers = new Map<string, Set<(state: SwarmState) => void>>()

  /** Synchronous post-commit observation. Listeners must not mutate the snapshot. */
  observe(location: SwarmLocation, listener: (state: SwarmState) => void): () => void {
    const key = swarmLockKey(location)
    const group = this.observers.get(key) ?? new Set<(state: SwarmState) => void>()
    this.observers.set(key, group)
    group.add(listener)
    return () => {
      group.delete(listener)
      if (!group.size && this.observers.get(key) === group) this.observers.delete(key)
    }
  }

  readonly dataDir: string
  readonly profileKey: string
  readonly profileRoot: string
  readonly maxWorkers: number
  readonly maxMessageChars: number
  private readonly nowFn: () => number
  private readonly logger: SwarmLoggerLike | undefined
  private readonly maxCached: number
  private readonly cache = new Map<string, SwarmState>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private indexCache: SessionIndexFile | undefined

  constructor(config: ResolvedSwarmConfig, options: SwarmStoreOptions = {}) {
    this.dataDir = config.dataDir
    this.profileKey = config.profileKey
    this.profileRoot = profileRoot(config.dataDir, config.profileKey)
    this.maxWorkers = config.maxWorkers
    this.maxMessageChars = config.maxMessageChars
    this.nowFn = options.now ?? (() => Date.now())
    this.logger = options.logger
    this.maxCached = Math.max(1, options.maxCachedSwarms ?? DEFAULT_MAX_CACHED_SWARMS)
  }

  /** Current clock value; injectable for tests. */
  now(): number {
    return this.nowFn()
  }

  /**
   * Serialize an operation behind earlier operations on the same key. The
   * queue tail never rejects, so one failed mutation cannot poison later work.
   */
  private serialize<T>(key: string, operation: () => T | Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.then(() => gate, () => gate)
    this.queues.set(key, tail)
    return previous.then(
      async () => {
        try {
          return await operation()
        } finally {
          release()
          if (this.queues.get(key) === tail) this.queues.delete(key)
        }
      },
      async () => {
        // Unreachable: the queue tail never rejects. Kept for exhaustiveness.
        release()
        return operation()
      },
    )
  }

  // -------------------------------------------------------------------------
  // Index
  // -------------------------------------------------------------------------

  private ensureIndexSync(): SessionIndexFile {
    if (this.indexCache !== undefined) return this.indexCache
    const file = sessionIndexPath(this.dataDir, this.profileKey)
    let parsed: unknown
    let corrupt = false
    if (existsSync(file)) {
      try {
        parsed = JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        corrupt = true
      }
    }
    const sessions: Record<string, SessionIndexEntry> = {}
    if (isRecord(parsed) && isRecord(parsed.sessions)) {
      for (const [sessionId, raw] of Object.entries(parsed.sessions)) {
        const entry = parseIndexEntry(sessionId, raw)
        if (entry !== undefined) sessions[sessionId] = entry
      }
    } else if (parsed !== undefined) {
      corrupt = true
    }
    if (corrupt) {
      // Preserve the unreadable index instead of overwriting evidence.
      try {
        copyFileSync(file, join(this.profileRoot, `session-index.corrupt-${this.now()}.json`))
      } catch {
        // best effort
      }
      this.logger?.warn?.('dsh-agyswarmplus: session index was unreadable; kept a backup copy and started a fresh index')
    }
    this.indexCache = { version: 1, updatedAt: this.now(), sessions }
    return this.indexCache
  }

  private persistIndexSync(): void {
    const index = this.ensureIndexSync()
    index.updatedAt = this.now()
    try {
      mkdirSync(this.profileRoot, { recursive: true })
      writeJsonAtomic(join(this.profileRoot, INDEX_FILE_NAME), index)
    } catch (error) {
      this.logger?.warn?.(`dsh-agyswarmplus: failed to persist session index: ${errorMessage(error)}`)
      throw error
    }
  }

  /** Look up one session's index row without loading its swarm. */
  async lookupSession(sessionId: string): Promise<SessionIndexEntry | undefined> {
    return this.serialize(INDEX_LOCK, () => {
      const index = this.ensureIndexSync()
      return index.sessions[sessionId]
    })
  }

  private readonly resultRows = new Map<string, Promise<SwarmResultItem | undefined>>()

  /** Child index rows retain older teams even after their root starts another task. */
  resultLocations(): Map<string, SwarmLocation> {
    const locations = new Map<string, SwarmLocation>()
    for (const row of Object.values(this.ensureIndexSync().sessions)) locations.set(row.swarmId, row)
    return locations
  }

  isSwarmChild(id: string): boolean {
    const row = this.ensureIndexSync().sessions[id]
    return !!row && row.memberId !== COORDINATOR_NAME && row.rootSessionId !== id
  }

  /** Autocomplete needs only metadata, never the message logs. */
  async listResults(query: string): Promise<SwarmResultItem[]> {
    const rows = await Promise.all([...this.resultLocations().values()].map(location => {
      const cached = this.resultRows.get(location.dir)
      if (cached) return cached
      const row = this.readResultRow(location)
      this.resultRows.set(location.dir, row)
      return row
    }))
    const key = query.trim().toLowerCase()
    return rows.filter((row): row is SwarmResultItem => !!row &&
      [row.title, row.goal, row.swarmId].some(s => s.toLowerCase().includes(key)))
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20)
  }

  private async readResultRow(location: SwarmLocation): Promise<SwarmResultItem | undefined> {
    try {
      const dir = this.resolveDir(location)
      const meta = this.cache.get(dir)?.meta ?? parseMeta(JSON.parse(await readFile(join(dir, META_FILE_NAME), 'utf8')), location)
      if (meta?.status !== 'completed') return
      return { swarmId: meta.swarmId, title: meta.title, goal: meta.plan.goal.line, updatedAt: meta.updatedAt }
    } catch {
      return undefined
    }
  }

  /** Record a child session id for a current swarm so the API can resolve it. */
  async bindMemberSession(location: SwarmLocation, memberId: string, sessionId: string): Promise<boolean> {
    return this.serialize(INDEX_LOCK, () => {
      const index = this.ensureIndexSync()
      const rootEntry = index.sessions[location.rootSessionId]
      // A late start must not rebind the index after a newer swarm became current.
      if (rootEntry === undefined || rootEntry.swarmId !== location.swarmId || rootEntry.dir !== location.dir) {
        return false
      }
      if (sessionId === location.rootSessionId) return false
      index.sessions[sessionId] = {
        rootSessionId: location.rootSessionId,
        swarmId: location.swarmId,
        dir: location.dir,
        memberId,
        createdAt: this.now(),
      }
      this.persistIndexSync()
      return true
    })
  }

  /** Look up a child session's location (index only; does not load the swarm). */
  async locationForSession(sessionId: string): Promise<SessionIndexEntry | undefined> {
    return this.lookupSession(sessionId)
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  private resolveDir(location: SwarmLocation): string {
    const abs = resolveSwarmDir(this.profileRoot, location.dir)
    if (abs === undefined) throw new SwarmUnavailableError('swarm directory escapes the data root')
    return abs
  }

  private loadStateSync(location: SwarmLocation): SwarmState {
    const absDir = this.resolveDir(location)
    const cached = this.cache.get(absDir)
    if (cached !== undefined) {
      // Refresh LRU position.
      this.cache.delete(absDir)
      this.cache.set(absDir, cached)
      return cached
    }
    const state = readStateFromDisk(absDir, location)
    this.cache.set(absDir, state)
    while (this.cache.size > this.maxCached) {
      const oldest = this.cache.keys().next().value
      if (oldest === undefined) break
      this.cache.delete(oldest)
    }
    return state
  }

  /**
   * Resolve a session id (root or member child) to its swarm through the
   * index. A mapping with unreadable data is reported as `missing` so callers
   * can distinguish "unknown session" from "known session with no data".
   */
  async resolveBySession(sessionId: string): Promise<SwarmResolution> {
    const entry = await this.serialize(INDEX_LOCK, () => this.ensureIndexSync().sessions[sessionId])
    if (entry === undefined) return { kind: 'none' }
    try {
      const state = await this.serialize(swarmLockKey(entry), () => this.loadStateSync(entry))
      return { kind: 'ok', entry, location: entry, state }
    } catch (error) {
      this.logger?.warn?.(`dsh-agyswarmplus: swarm record for session ${sessionId} is unavailable: ${errorMessage(error)}`)
      return { kind: 'missing', entry }
    }
  }

  /** Resolve the current swarm bound to a root session. */
  async resolveRoot(rootSessionId: string): Promise<{ location: SessionIndexEntry; state: SwarmState } | undefined> {
    const entry = await this.serialize(INDEX_LOCK, () => {
      const index = this.ensureIndexSync()
      const row = index.sessions[rootSessionId]
      if (row === undefined || row.memberId !== COORDINATOR_NAME || row.rootSessionId !== rootSessionId) return undefined
      return row
    })
    if (entry === undefined) return undefined
    try {
      const state = await this.serialize(swarmLockKey(entry), () => this.loadStateSync(entry))
      return { location: entry, state }
    } catch (error) {
      this.logger?.warn?.(`dsh-agyswarmplus: current swarm for root session ${rootSessionId} is unavailable: ${errorMessage(error)}`)
      return undefined
    }
  }

  /** Inspect one loaded state under its swarm lock; the reader must stay synchronous. */
  async inspect<T>(location: SwarmLocation, reader: (state: Readonly<SwarmState>) => T): Promise<T> {
    return this.serialize(swarmLockKey(location), () => reader(this.loadStateSync(location)))
  }

  /**
   * Run one serialized mutation. The callback runs synchronously under the
   * swarm lock. Returned data is the callback's result; state changes commit
   * atomically when the callback returns (revision is bumped once).
   */
  async transact<T>(location: SwarmLocation, mutate: (tx: SwarmTx) => T): Promise<T> {
    return this.serialize(swarmLockKey(location), () => this.transactionSync(location, mutate))
  }

  private transactionSync<T>(location: SwarmLocation, mutate: (tx: SwarmTx) => T): T {
    const absDir = this.resolveDir(location)
    const state = this.loadStateSync(location)
    const tx = new Transaction(absDir, state, this.now())
    let result: T
    try {
      result = mutate(tx)
    } catch (error) {
      tx.rollbackFiles()
      // Drop the in-memory copy: the callback may have mutated it before throwing.
      this.cache.delete(absDir)
      throw error
    }
    try {
      this.commitSync(absDir, state, tx)
    } catch (error) {
      tx.rollbackFiles()
      this.cache.delete(absDir)
      throw error
    }
    tx.markClosed()
    if (tx.dirty) {
      for (const listener of this.observers.get(swarmLockKey(location)) ?? []) {
        try { listener(state) } catch { /* An observer cannot roll back a successful commit. */ }
      }
    }
    return result
  }

  private commitSync(absDir: string, state: SwarmState, tx: Transaction): void {
    if (tx.dirty) {
      state.meta.revision += 1
      state.meta.updatedAt = tx.now
      mkdirSync(absDir, { recursive: true })
      if (tx.boardLines.length > 0) appendJsonLines(join(absDir, BOARD_FILE_NAME), tx.boardLines)
      writeJsonAtomic(join(absDir, MEMBERS_FILE_NAME), { version: 1, members: state.members })
      writeJsonAtomic(join(absDir, META_FILE_NAME), state.meta)
      this.resultRows.delete(swarmRelativeDir(state.meta.workspaceKey, state.meta.rootSessionId, state.meta.swarmId))
    }
    if (tx.eventLines.length > 0) {
      try {
        appendJsonLines(join(absDir, EVENTS_FILE_NAME), tx.eventLines)
      } catch (error) {
        // Diagnostics must never fail a committed mutation.
        this.logger?.warn?.(`dsh-agyswarmplus: failed to append diagnostics: ${errorMessage(error)}`)
      }
    }
  }

  // -------------------------------------------------------------------------
  // Create / archive
  // -------------------------------------------------------------------------

  /**
   * Create a new current swarm for a root session. The previous swarm is
   * archived (directory kept, status completed/stopped) and the index root
   * row now points at the new swarm. Rejects while the current swarm still has
   * an active member.
   */
  async createSwarm(input: CreateSwarmInput): Promise<{ location: SessionIndexEntry; state: SwarmState }> {
    return this.serialize(INDEX_LOCK, () => this.createSwarmSync(input))
  }

  private createSwarmSync(input: CreateSwarmInput): { location: SessionIndexEntry; state: SwarmState } {
    const now = this.now()
    const index = this.ensureIndexSync()
    const previous = index.sessions[input.rootSessionId]
    if (previous !== undefined) {
      let oldState: SwarmState | undefined
      try {
        oldState = this.loadStateSync(previous)
      } catch (error) {
        this.logger?.warn?.(`dsh-agyswarmplus: previous swarm for root ${input.rootSessionId} is unreadable; starting a new one: ${errorMessage(error)}`)
      }
      if (oldState !== undefined) {
        const active = oldState.members
          .filter(member => !member.isCoordinator
            && (member.status === 'working' || member.status === 'waiting' || member.status === 'starting'))
          .map(member => member.name)
        if (active.length > 0) throw new SwarmActiveError(active)
        this.archiveStateSync(previous)
      }
    }

    const workspaceKey = workspaceKeyFor(input.rootCwd)
    let swarmId = newSwarmId(now)
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidateDir = this.resolveDir({ rootSessionId: input.rootSessionId, swarmId, dir: swarmRelativeDir(workspaceKey, input.rootSessionId, swarmId) })
      if (!existsSync(candidateDir)) break
      swarmId = newSwarmId(now + attempt + 1)
    }
    const dir = swarmRelativeDir(workspaceKey, input.rootSessionId, swarmId)
    const location: SessionIndexEntry = {
      rootSessionId: input.rootSessionId,
      swarmId,
      dir,
      memberId: COORDINATOR_NAME,
      createdAt: now,
    }
    const absDir = this.resolveDir(location)
    if (existsSync(absDir)) throw new Error('generated swarm directory already exists')

    const seenNames = new Set<string>()
    const threadIdFor = (name: string): string | undefined => input.plan.threads.find(thread => thread.tasks.includes(name))?.id
    const coordinator: SwarmMemberRecord = {
      id: COORDINATOR_NAME,
      name: COORDINATOR_NAME,
      role: 'coordinator',
      task: input.goal,
      sessionId: input.rootSessionId,
      status: 'working',
      isCoordinator: true,
      createdAt: now,
      lastActiveAt: now,
      lastReadSeq: 0,
    }
    const members: SwarmMemberRecord[] = [coordinator]
    for (const worker of input.workers) {
      if (!isValidWorkerName(worker.name) || seenNames.has(worker.name)) throw new Error('invalid or duplicate worker name')
      seenNames.add(worker.name)
      const threadId = threadIdFor(worker.name)
      members.push({
        id: worker.name,
        name: worker.name,
        role: worker.role,
        task: worker.task,
        ...threadId === undefined ? {} : { threadId },
        status: 'starting',
        createdAt: now,
        lastActiveAt: now,
        lastReadSeq: 0,
      })
    }
    const channels = [DEFAULT_CHANNEL]
    for (const channel of input.channels) {
      if (isValidChannel(channel) && !channels.includes(channel)) channels.push(channel)
    }
    const meta: SwarmMetaFile = {
      version: 1,
      protocol: SWARM_PROTOCOL_VERSION,
      swarmId,
      rootSessionId: input.rootSessionId,
      profileKey: this.profileKey,
      workspaceKey,
      title: input.title,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      revision: 1,
      head: 0,
      channels,
      plan: input.plan,
      team: input.team,
      delegation: input.delegation,
      coordinator,
      screenshots: [],
    }
    if (typeof input.rootCwd === 'string' && input.rootCwd.length > 0) meta.rootCwd = input.rootCwd

    try {
      mkdirSync(join(absDir, SHOTS_DIR_NAME), { recursive: true })
      writeFileSync(join(absDir, BOARD_FILE_NAME), '', 'utf8')
      writeFileSync(join(absDir, EVENTS_FILE_NAME), '', 'utf8')
      writeJsonAtomic(join(absDir, MEMBERS_FILE_NAME), { version: 1, members })
      writeJsonAtomic(join(absDir, META_FILE_NAME), meta)
    } catch (error) {
      throw error
    }

    index.sessions[input.rootSessionId] = location
    this.persistIndexSync()
    const state: SwarmState = { meta, members, messages: [], events: [] }
    this.cache.set(absDir, state)
    while (this.cache.size > this.maxCached) {
      const oldest = this.cache.keys().next().value
      if (oldest === undefined || oldest === absDir) break
      this.cache.delete(oldest)
    }
    return { location, state }
  }

  private archiveStateSync(previous: SessionIndexEntry): void {
    // Runs inside the index lock with a synchronous transaction: no other
    // mutation can interleave, so the old swarm's own queue is not needed.
    this.transactionSync(previous, (tx) => {
      const meta = tx.state.meta
      const coordinator = tx.state.members.find(member => member.isCoordinator)
      let changed = false
      if (meta.status === 'active') {
        tx.setStatus('completed')
        changed = true
      }
      const targetStatus: SwarmMemberStatus = meta.status === 'stopped' ? 'stopped' : 'done'
      if (coordinator !== undefined && !isTerminalMemberStatus(coordinator.status)) {
        tx.updateMember(coordinator.name, { status: targetStatus })
        changed = true
      }
      if (changed) tx.addEvent('archive', `archived ${meta.swarmId} (${meta.status}) when a new swarm started`)
    })
  }

  // -------------------------------------------------------------------------
  // Convenience mutations (thin wrappers over transact)
  // -------------------------------------------------------------------------

  /** Append one board message with the next monotonic seq. */
  async appendMessage(location: SwarmLocation, input: AppendMessageInput): Promise<{ message: SwarmMessage; head: number }> {
    return this.transact(location, (tx) => {
      const message = tx.appendMessage(input)
      return { message, head: tx.state.meta.head }
    })
  }

  /** Patch one member row. */
  async updateMember(location: SwarmLocation, name: string, patch: MemberPatch): Promise<SwarmMemberRecord | undefined> {
    return this.transact(location, (tx) => tx.updateMember(name, patch))
  }

  /** Replace the plan (title mirrors `plan.goal.title`). */
  async updatePlan(location: SwarmLocation, plan: SwarmPlan): Promise<void> {
    await this.transact(location, (tx) => {
      tx.setPlan(plan)
    })
  }

  /** Append one diagnostics event (no revision bump on its own). */
  async addEvent(location: SwarmLocation, kind: string, text: string): Promise<void> {
    await this.transact(location, (tx) => {
      tx.addEvent(kind, text)
    })
  }

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  /** Last `limit` diagnostics events (bounded). */
  async readEvents(location: SwarmLocation, limit = 100): Promise<SwarmDebugEvent[]> {
    const capped = Math.min(MAX_EVENTS, Math.max(1, Math.trunc(limit)))
    return this.inspect(location, state => state.events.slice(-capped))
  }

  /** Oldest-first page of messages with `seq < before`, returning the last `limit`. */
  async readHistory(location: SwarmLocation, options: { before?: number | undefined; limit?: number | undefined } = {}): Promise<HistoryRead> {
    const limit = Math.min(MAX_HISTORY_LIMIT, Math.max(1, Math.trunc(options.limit ?? 100)))
    return this.inspect(location, (state) => {
      const head = state.meta.head
      const before = options.before === undefined ? head + 1 : Math.min(Math.max(0, Math.trunc(options.before)), head + 1)
      const eligible = before <= 1 ? [] : state.messages.filter(message => message.seq < before)
      const messages = eligible.slice(-limit)
      const earliestLoadedSeq = messages.length > 0 ? messages[0]!.seq : 0
      return {
        messages,
        head,
        hasMore: eligible.length > messages.length,
        earliestLoadedSeq,
      }
    })
  }

  /** Whole-board case-insensitive search; newest `limit` matches returned oldest-first. */
  async searchBoard(location: SwarmLocation, query: string, limit = 100): Promise<SearchRead> {
    const capped = Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.trunc(limit)))
    return this.inspect(location, (state) => {
      const matches = state.messages.filter(message => matchesSearch(message, query))
      const selected = matches.slice(-capped)
      return {
        messages: selected,
        total: matches.length,
        truncated: matches.length > selected.length,
        head: state.meta.head,
      }
    })
  }

  /** Graph metadata for the newest `maxMessages` messages (oldest dropped first). */
  async readGraph(location: SwarmLocation, maxMessages: number): Promise<GraphRead> {
    const cap = Math.max(1, Math.trunc(maxMessages))
    return this.inspect(location, (state) => {
      const all: SwarmGraphMessage[] = state.messages.map(message => ({
        seq: message.seq,
        agent: message.agent,
        to: message.to,
        broadcast: message.broadcast,
        channel: message.channel,
        time: message.time,
        kind: message.kind,
      }))
      const messages = all.length > cap ? all.slice(-cap) : all
      const fromSeq = messages.length > 0 ? messages[0]!.seq : 0
      const toSeq = messages.length > 0 ? messages[messages.length - 1]!.seq : 0
      return {
        messages,
        head: state.meta.head,
        complete: all.length <= cap,
        fromSeq,
        toSeq,
      }
    })
  }

  /**
   * Atomically read messages addressed to one member after its cursor and
   * advance that cursor. When no addressed message remains the cursor jumps to
   * head; otherwise it stops at the last returned seq.
   */
  async readAddressed(location: SwarmLocation, memberName: string, limit = 50): Promise<AddressedRead | undefined> {
    const capped = Math.min(MAX_READ_LIMIT, Math.max(1, Math.trunc(limit)))
    return this.transact(location, (tx) => {
      const member = tx.state.members.find(item => item.name === memberName)
      if (member === undefined) return undefined
      const head = tx.state.meta.head
      const addressed = tx.state.messages.filter(message => message.seq > member.lastReadSeq && addressesMember(message, member.name))
      const messages = addressed.slice(0, capped)
      const remaining = addressed.length - messages.length
      const cursor = remaining === 0 ? Math.max(head, member.lastReadSeq) : messages[messages.length - 1]!.seq
      if (cursor !== member.lastReadSeq) {
        tx.updateMember(member.name, { lastReadSeq: cursor, lastActiveAt: member.lastActiveAt })
      }
      return {
        head,
        readThrough: cursor,
        messages,
        counts: { total: addressed.length, returned: messages.length, remaining },
      }
    })
  }

  /** Read one screenshot copied into the swarm directory. */
  async readScreenshot(location: SwarmLocation, id: string): Promise<ScreenshotFileRead | undefined> {
    if (!isScreenshotId(id)) return undefined
    const listed = await this.inspect(location, state => state.meta.screenshots.some(shot => shot.id === id))
    if (!listed) return undefined
    const absDir = this.resolveDir(location)
    for (const extension of ['png', 'jpg', 'jpeg', 'webp'] as const) {
      const file = join(absDir, SHOTS_DIR_NAME, `${id}.${extension}`)
      if (!existsSync(file)) continue
      let bytes: Buffer
      try {
        const stat = statSync(file)
        if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_SCREENSHOT_BYTES) continue
        bytes = readFileSync(file)
      } catch {
        continue
      }
      const kind = detectImageKind(bytes)
      if (kind === undefined) continue
      // Prefer the stored extension's canonical name when both are present.
      const canonical = canonicalImageExtension(kind)
      return {
        bytes,
        contentType: imageContentType(kind),
        extension: canonical,
      }
    }
    return undefined
  }

}

/**
 * Parse a swarm state from disk. Board lines are the source of truth for
 * message seq/head; a torn final line or a stale `meta.head` is reconciled
 * here without rewriting existing bytes.
 */
function readStateFromDisk(absDir: string, location: SwarmLocation): SwarmState {
  let metaRaw: unknown
  try {
    metaRaw = JSON.parse(readFileSync(join(absDir, META_FILE_NAME), 'utf8'))
  } catch {
    throw new SwarmUnavailableError('swarm metadata is missing or unreadable')
  }
  const meta = parseMeta(metaRaw, location)
  if (meta === undefined) throw new SwarmUnavailableError('swarm metadata is invalid')

  let membersRaw: unknown
  try {
    membersRaw = JSON.parse(readFileSync(join(absDir, MEMBERS_FILE_NAME), 'utf8'))
  } catch {
    throw new SwarmUnavailableError('swarm roster is missing or unreadable')
  }
  if (!isRecord(membersRaw) || !Array.isArray(membersRaw.members)) {
    throw new SwarmUnavailableError('swarm roster is invalid')
  }
  const parsedMembers: SwarmMemberRecord[] = []
  for (const raw of membersRaw.members) {
    const member = parseMember(raw)
    if (member === undefined) continue
    parsedMembers.push(member)
  }
  // The coordinator is always pinned first, even if members.json was edited.
  const coordinatorIndex = parsedMembers.findIndex(member => member.isCoordinator || member.name === COORDINATOR_NAME)
  let coordinator: SwarmMemberRecord
  if (coordinatorIndex >= 0) {
    coordinator = {
      ...parsedMembers[coordinatorIndex]!,
      id: COORDINATOR_NAME,
      name: COORDINATOR_NAME,
      role: 'coordinator',
      isCoordinator: true,
      sessionId: location.rootSessionId,
    }
    parsedMembers.splice(coordinatorIndex, 1)
  } else {
    coordinator = meta.coordinator
  }
  const members: SwarmMemberRecord[] = [coordinator, ...parsedMembers.filter(member => member.name !== COORDINATOR_NAME)]

  const messages = readJsonLinesTolerant(join(absDir, BOARD_FILE_NAME), parseMessage)
    .sort((left, right) => left.seq - right.seq)
  // Drop duplicate / non-monotonic seq values defensively.
  const ordered: SwarmMessage[] = []
  let lastSeq = 0
  for (const message of messages) {
    if (message.seq <= lastSeq) continue
    ordered.push(message)
    lastSeq = message.seq
  }
  const head = ordered.length > 0 ? ordered[ordered.length - 1]!.seq : 0
  if (meta.head !== head) {
    // Board is authoritative (a torn final line or a crash between writes).
    meta.head = head
    meta.revision += 1
  }
  const events = readEventsTail(join(absDir, EVENTS_FILE_NAME))
  return { meta, members, messages: ordered, events }
}

/** Derive `unread` for every member from the full board. */
export function withUnread(members: readonly SwarmMemberRecord[], messages: readonly SwarmMessage[]): SwarmMember[] {
  return members.map((member) => {
    let unread = 0
    for (const message of messages) {
      if (message.seq <= member.lastReadSeq) continue
      if (addressesMember(message, member.name)) unread += 1
    }
    return { ...member, unread }
  })
}
