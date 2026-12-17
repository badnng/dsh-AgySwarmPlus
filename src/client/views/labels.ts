/** Localized member status/role labels shared by the Members and Graph views. */
import { COORDINATOR_NAME } from '../../shared/protocol.ts'
import type { SwarmMember, SwarmMemberStatus } from '../../shared/protocol.ts'
import type { SwarmKey, SwarmT } from '../locales.ts'

const STATUS_KEYS: Record<SwarmMemberStatus, SwarmKey> = {
  starting: 'status.starting',
  working: 'status.working',
  waiting: 'status.waiting',
  done: 'status.done',
  failed: 'status.failed',
  stopped: 'status.stopped',
  removed: 'status.removed',
}

/** Localized status label for one member status. */
export function memberStatusLabel(status: SwarmMemberStatus, t: SwarmT): string {
  return t(STATUS_KEYS[status])
}

const ROLE_KEYS: Partial<Record<string, SwarmKey>> = {
  coordinator: 'role.coordinator',
  worker: 'role.worker',
}

/** Localized role label; custom roles are shown as stored. */
export function memberRoleLabel(member: Pick<SwarmMember, 'role'>, t: SwarmT, isCoordinator: boolean): string {
  if (isCoordinator) return t('role.coordinator')
  const key = ROLE_KEYS[member.role.toLocaleLowerCase()]
  return key === undefined ? member.role : t(key)
}

/** Coordinator detection with a v1 fallback for rosters that omit the flag. */
export function isCoordinatorMember(member: Pick<SwarmMember, 'isCoordinator' | 'name'>): boolean {
  return member.isCoordinator === true || member.name === COORDINATOR_NAME
}
