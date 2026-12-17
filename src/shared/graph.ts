/**
 * Pure mention-graph construction and replay accumulation.
 *
 * Replay correctness is a property of this module: `uptoSeq` only ever reads
 * messages whose `seq <= uptoSeq`, so an edge count at step N never depends on
 * later messages. `@all` contributes a separate broadcast count; edges are added
 * only when `expandAll` is enabled, and direct mentions are never double-counted
 * when a post also targets `@all`.
 */

import type { SwarmGraphMessage, SwarmMember } from './protocol.ts'
import { messageTargets } from './mentions.ts'

/** One node in the graph view. */
export interface SwarmGraphNode {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly status: SwarmMember['status']
  readonly isCoordinator: boolean
  /** Participated in (or was targeted by) a message within the replay prefix. */
  readonly active: boolean
  /** Sender of the current replay message. */
  readonly current: boolean
}

/** One directed, weighted edge. `direct` and `broadcast` are kept separate. */
export interface SwarmGraphEdge {
  readonly from: string
  readonly to: string
  readonly direct: number
  readonly broadcast: number
  readonly total: number
  /** Edge touches the current replay message's sender/targets. */
  readonly current: boolean
  /** Target is the immediate recipient of the current message (direct or expanded broadcast). */
  readonly currentTarget: boolean
}

/** Current replay message context. */
export interface SwarmGraphCurrent {
  readonly seq: number
  readonly from: string
  readonly targets: string[]
  readonly direct: string[]
  readonly broadcast: boolean
}

/** Complete graph state for one prefix. */
export interface SwarmGraphState {
  readonly nodes: SwarmGraphNode[]
  readonly edges: SwarmGraphEdge[]
  /** All members who participated up to this prefix (including coordinator). */
  readonly active: ReadonlySet<string>
  readonly broadcasts: Readonly<Record<string, number>>
  readonly unaddressed: Readonly<Record<string, number>>
  readonly current: SwarmGraphCurrent | null
  readonly uptoSeq: number
  /** Number of graph-eligible messages (post/result, cheap) in the prefix. */
  readonly messageCount: number
  readonly maxWeight: number
  /** True when any node/edge was hidden by the hideInactive option. */
  readonly hiddenInactive: boolean
}

export interface GraphOptions {
  /** Expand `@all` into broadcast edges. Default false. */
  readonly expandAll?: boolean
  /** Show only participating nodes (coordinator is always shown). Default false. */
  readonly hideInactive?: boolean
  /** Prefix boundary; defaults to the highest seq in `messages`. */
  readonly uptoSeq?: number | null
  /** Whether a current (replay) message should be highlighted. */
  readonly highlightCurrent?: boolean
}

function isGraphMessage(message: SwarmGraphMessage): boolean {
  return message.kind !== 'system'
}

/** Highest seq among graph-eligible messages. */
export function graphHead(messages: readonly SwarmGraphMessage[]): number {
  let head = 0
  for (const message of messages) {
    if (isGraphMessage(message) && message.seq > head) head = message.seq
  }
  return head
}

/**
 * Build the graph for the prefix ending at `uptoSeq`.
 *
 * Nodes are all roster members by default; with `hideInactive`, nodes that did
 * not participate up to the prefix are removed (the coordinator always stays).
 * Replay highlights only messages in the prefix, and new messages after the
 * prefix do not affect nodes, counts, or edges.
 */
export function buildGraphState(
  messages: readonly SwarmGraphMessage[],
  members: readonly SwarmMember[],
  options: GraphOptions = {},
): SwarmGraphState {
  const expandAll = options.expandAll === true
  const hideInactive = options.hideInactive === true
  const highlightCurrent = options.highlightCurrent === true
  const eligible = messages
    .filter(isGraphMessage)
    .filter(message => message.seq <= (options.uptoSeq ?? Number.POSITIVE_INFINITY))
    .slice()
    .sort((left, right) => left.seq - right.seq)
  const uptoSeq = options.uptoSeq ?? (eligible.length === 0 ? 0 : eligible[eligible.length - 1]!.seq)
  const rosterNames = new Set(members.map(member => member.name))
  const active = new Set<string>()
  const coordinator = members.find(member => member.isCoordinator)?.name ?? 'lead'
  active.add(coordinator)

  const edgeMap = new Map<string, { direct: number; broadcast: number }>()
  const broadcasts: Record<string, number> = {}
  const unaddressed: Record<string, number> = {}
  const bump = (from: string, to: string, field: 'direct' | 'broadcast'): void => {
    const key = `${from}>${to}`
    const entry = edgeMap.get(key) ?? { direct: 0, broadcast: 0 }
    entry[field] += 1
    edgeMap.set(key, entry)
  }

  let last: SwarmGraphMessage | null = null
  for (const message of eligible) {
    if (!rosterNames.has(message.agent)) continue
    last = message
    active.add(message.agent)
    const { direct, viaAll } = messageTargets(message, members, expandAll)
    for (const target of direct) {
      active.add(target)
      bump(message.agent, target, 'direct')
    }
    for (const target of viaAll) {
      active.add(target)
      bump(message.agent, target, 'broadcast')
    }
    if (message.broadcast) broadcasts[message.agent] = (broadcasts[message.agent] ?? 0) + 1
    else if (direct.length === 0) unaddressed[message.agent] = (unaddressed[message.agent] ?? 0) + 1
  }

  const currentMessage = highlightCurrent ? last : null
  const currentTargets = currentMessage === null
    ? { direct: [] as string[], viaAll: [] as string[] }
    : messageTargets(currentMessage, members, expandAll)
  const currentTargetSet = new Set([...currentTargets.direct, ...currentTargets.viaAll])
  const current: SwarmGraphCurrent | null = currentMessage === null
    ? null
    : {
      seq: currentMessage.seq,
      from: currentMessage.agent,
      targets: [...currentTargetSet],
      direct: currentTargets.direct,
      broadcast: currentMessage.broadcast,
    }

  const visibleMembers = hideInactive
    ? members.filter(member => member.isCoordinator === true || active.has(member.name))
    : members
  const visible = new Set(visibleMembers.map(member => member.name))
  const nodes: SwarmGraphNode[] = visibleMembers.map(member => ({
    id: member.name,
    name: member.name,
    role: member.role,
    status: member.status,
    isCoordinator: member.isCoordinator === true,
    active: active.has(member.name),
    current: currentMessage?.agent === member.name,
  }))

  const edges: SwarmGraphEdge[] = []
  let maxWeight = 0
  for (const [key, counts] of [...edgeMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const separator = key.indexOf('>')
    const from = key.slice(0, separator)
    const to = key.slice(separator + 1)
    if (!visible.has(from) || !visible.has(to)) continue
    const total = counts.direct + counts.broadcast
    if (total > maxWeight) maxWeight = total
    edges.push({
      from,
      to,
      direct: counts.direct,
      broadcast: counts.broadcast,
      total,
      current: current !== null && current.from === from && currentTargetSet.has(to),
      currentTarget: current !== null && currentTargetSet.has(to),
    })
  }

  return {
    nodes,
    edges,
    active,
    broadcasts,
    unaddressed,
    current,
    uptoSeq,
    messageCount: eligible.length,
    maxWeight,
    hiddenInactive: hideInactive && visibleMembers.length !== members.length,
  }
}

/** Edge key helper for tests and UI state. */
export function edgeKey(from: string, to: string): string {
  return `${from}>${to}`
}

/** Look up one edge in a graph state. */
export function findEdge(state: SwarmGraphState, from: string, to: string): SwarmGraphEdge | undefined {
  return state.edges.find(edge => edge.from === from && edge.to === to)
}

/** Compute the replay step list: every message seq that can be stepped to. */
export function replaySeqs(messages: readonly SwarmGraphMessage[]): number[] {
  return messages
    .filter(isGraphMessage)
    .map(message => message.seq)
    .sort((left, right) => left - right)
}
