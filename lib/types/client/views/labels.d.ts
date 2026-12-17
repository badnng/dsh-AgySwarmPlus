import type { SwarmMember, SwarmMemberStatus } from '../../shared/protocol.ts';
import type { SwarmT } from '../locales.ts';
/** Localized status label for one member status. */
export declare function memberStatusLabel(status: SwarmMemberStatus, t: SwarmT): string;
/** Localized role label; custom roles are shown as stored. */
export declare function memberRoleLabel(member: Pick<SwarmMember, 'role'>, t: SwarmT, isCoordinator: boolean): string;
/** Coordinator detection with a v1 fallback for rosters that omit the flag. */
export declare function isCoordinatorMember(member: Pick<SwarmMember, 'isCoordinator' | 'name'>): boolean;
