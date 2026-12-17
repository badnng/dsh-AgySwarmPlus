/** Session-panel row that opens the Hive/Swarm sidebar tab from any session. */
import type { ReactNode } from 'react';
import type { SwarmLauncherProps } from './swarm-tab.ts';
/** Launcher row; always present so the Hive is discoverable before a swarm starts. */
export declare function SwarmLauncher({ sessionId, t, openSwarm, dismissOverlay }: SwarmLauncherProps): ReactNode;
