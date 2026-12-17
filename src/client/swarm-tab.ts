/** Sidebar tab identity, typed navigation parameters, and injected faces. */
import type { PropsRuntime, PropsLocale, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { SwarmOpenParams } from '../shared/protocol.ts'
import type { NS } from './locales.ts'

/** Implementation identity; also the key of `sidebar.right.pane.tab`. */
export const SWARM_TAB_ID = 'dsh-agyswarmplus/swarm'

/** Kind used by `openTab('swarm', ...)`. */
export const SWARM_TAB_KIND = 'swarm'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    /** Initial selection delivered by the opener; absent after a reload/restore. */
    swarm: SwarmOpenParams
  }
}

/** Injected callbacks for the right-Sidebar Hive body. */
export interface SwarmTabInjected {
  /** Open a member child session in the main view; returns false when unavailable. */
  readonly openMain: (parentSessionId: string, childSessionId: string) => boolean
  /** Read the active locale id at render time without subscribing. */
  readonly getLocale: () => string
}

export type SwarmTabProps = PropsRuntime<'sidebar.right.pane.tab'>
  & InjectFace<SwarmTabInjected>
  & PropsLocale<typeof NS>

/** Injected callbacks for the Session-panel launcher row. */
export interface SwarmLauncherInjected {
  readonly openSwarm: (params?: SwarmOpenParams) => boolean
  readonly getLocale: () => string
}

export type SwarmLauncherProps = PropsRuntime<'conversation.session.panel.section'>
  & InjectFace<SwarmLauncherInjected>
  & PropsLocale<typeof NS>
