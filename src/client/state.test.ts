import { describe, expect, it, vi } from 'vitest'
import type { SwarmMember } from '../shared/protocol.ts'
import { memberParentSessionId, openMemberConversation, subagentChatAddress } from './state.ts'

const worker: SwarmMember = {
  id: 'worker', name: 'worker', role: 'general', task: '', sessionId: 'child',
  status: 'working', createdAt: 0, lastActiveAt: 0, lastReadSeq: 0, unread: 0,
}
const leader: SwarmMember = {
  ...worker, id: 'swarm-leader', name: 'swarm-leader', role: 'swarm-leader',
  sessionId: 'manager', status: 'done',
}
const core = { rootSessionId: 'root', members: [worker, leader] }

describe('Hive member navigation', () => {
  it('uses the dispatching leader in both views even after it finishes', () => {
    const parent = memberParentSessionId(core, worker)!
    const openSession = vi.fn()
    openMemberConversation({ get: () => ({ openSession }) } as never, parent, 'child')
    expect(openSession).toHaveBeenCalledWith({
      parentSessionId: 'manager', childSessionId: 'child', mode: 'continuable',
    })
    expect(new URL(subagentChatAddress(parent, 'child')).searchParams.get('parent')).toBe('manager')
  })

  it('opens the leader and legacy direct workers under the root', () => {
    expect(memberParentSessionId(core, leader)).toBe('root')
    expect(memberParentSessionId({ ...core, members: [worker] }, worker)).toBe('root')
  })

  it('does not guess a parent while the leader has no session', () => {
    const members = [worker, { ...leader, sessionId: undefined }]
    expect(memberParentSessionId({ ...core, members }, worker)).toBeUndefined()
  })
})
