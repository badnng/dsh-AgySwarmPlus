/**
 * Browser half of dsh-agyswarmplus.
 *
 * Registers (a) the Session panel Swarm activity + island glyph + launcher
 * row, and (b) the right-Sidebar Hive tab. Optional surfaces are mounted
 * through nested `ctx.inject` so the plugin still loads if a profile omits
 * the Session panel or right Sidebar; the host routes/tools work regardless.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { createSwarmObservation } from './activity.ts'
import { SwarmIslandIcon } from './icons.tsx'
import { en, NS, zh, type SwarmKey, type SwarmT } from './locales.ts'
import { openMemberConversation, openSwarmTab } from './state.ts'
import { resultSource, type ResultTriggers } from './results.ts'
import { SwarmLauncher } from './SwarmLauncher.tsx'
import { SwarmModeIndicator, type SwarmModeInjected } from './SwarmModeIndicator.tsx'
import { SWARM_TAB_ID, SWARM_TAB_KIND, type SwarmLauncherInjected, type SwarmTabInjected } from './swarm-tab.ts'
import { SwarmTab } from './SwarmTab.tsx'
import type { SwarmOpenParams } from '../shared/protocol.ts'

/** Only the slot registry and locale service are unconditional requirements. */
export const inject = ['slots', 'locale', 'remote', 'remote.commands']

/** Decorative 16 px glyph for the Session header island. */
function SwarmActivityIcon(): ReturnType<typeof SwarmIslandIcon> {
  return SwarmIslandIcon({ size: 16 })
}

/** Register the Swarm client surfaces. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-agyswarmplus: dictionaries')
  const t = ctx.locale.bind(NS) as unknown as SwarmT
  ctx.inject(['inputTriggers'], scope => {
    const triggers = scope.get('inputTriggers') as ResultTriggers
    scope.effect(() => triggers.registerSource(resultSource(t)), 'dsh-agyswarmplus: result references')
  })
  const openSwarm = (sessionId: string, params: SwarmOpenParams = {}): boolean => openSwarmTab(ctx, sessionId, params)

  // Composer Swarm-mode chip: reflects `/swarm` state from the host and exits
  // by executing `/swarm off` through the DSH command channel. Command
  // executions in this browser refresh the chip immediately; polling covers
  // other tabs and clients.
  const commandExecutedListeners = new Set<(sessionId: string, name: string) => void>()
  try {
    const events = ctx as unknown as {
      on?: (name: string, listener: (...args: unknown[]) => void) => (() => void) | undefined
    }
    const disposeCommandListener = events.on?.('command/executed', (sessionId, name) => {
      if (typeof sessionId !== 'string' || typeof name !== 'string') return
      for (const listener of [...commandExecutedListeners]) listener(sessionId, name)
    })
    ctx.effect(() => () => {
      commandExecutedListeners.clear()
      if (typeof disposeCommandListener === 'function') disposeCommandListener()
    }, 'dsh-agyswarmplus: mode command events')
  } catch {
    // The chip's polling in SwarmModeIndicator remains the fallback.
  }

  const exitSwarm = async (sessionId: string): Promise<string | null> => {
    interface RemoteExecuteResult {
      readonly ok: boolean
      readonly value?: { readonly result?: { readonly kind?: string; readonly text?: string } }
      readonly error?: { readonly message?: string; readonly code?: string }
    }
    const holder = ctx as unknown as {
      get(name: string): unknown
      remote?: unknown
    }
    const remote = (holder.remote ?? holder.get('remote')) as {
      commands?: { execute?: (sessionId: string, line: string, attachments: readonly unknown[]) => Promise<RemoteExecuteResult> }
    } | undefined
    const execute = remote?.commands?.execute
    if (typeof execute !== 'function') return 'DSH 命令服务不可用，请直接输入 /swarm off'
    try {
      const result = await execute(sessionId, '/swarm off', [])
      if (!result.ok) {
        const detail = result.error?.message ?? 'command failed'
        return result.error?.code === undefined ? detail : `${detail} (${result.error.code})`
      }
      if (result.value === undefined) return '未知命令：/swarm off'
      if (result.value.result?.kind === 'error') return result.value.result.text ?? '退出 Swarm 模式失败'
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: 'swarm-mode',
    order: 20,
    locale: NS,
    inject: (sessionId: SessionId): SwarmModeInjected => ({
      exitSwarm: () => exitSwarm(sessionId),
      subscribeCommandExecuted: (listener) => {
        const handler = (sid: string): void => {
          if (sid === sessionId) listener()
        }
        commandExecutedListeners.add(handler)
        return () => {
          commandExecutedListeners.delete(handler)
        }
      },
    }),
  }, SwarmModeIndicator))

  // Session panel: activity rows + island count, keyed island glyph, and the
  // always-present launcher row (distinct id from the activity).
  ctx.inject(['sessionPanelActivities', 'slots'], (scope) => {
    scope.effect(() => scope.sessionPanelActivities.register({
      id: 'swarm',
      order: 210,
      showOnIsland: true,
      title: () => t('section.activity'),
      observe: (sessionId: SessionId) => createSwarmObservation({
        sessionId,
        t: () => t,
        localeRevision: () => ctx.locale.getSnapshot().revision,
        subscribeLocale: listener => ctx.locale.subscribe(listener),
        openMember: (name) => { openSwarm(sessionId, { tab: 'members', focusMember: name }) },
      }),
    }), 'dsh-agyswarmplus: session panel activity')

    scope.effect(() => scope.slots.inject('conversation.session.panel.activity.icon', () => scope.slots.register({
      name: 'conversation.session.panel.activity.icon',
      key: 'swarm',
    }, SwarmActivityIcon)), 'dsh-agyswarmplus: session island icon')

    scope.effect(() => scope.slots.inject('conversation.session.panel.section', () => scope.slots.register({
      name: 'conversation.session.panel.section',
      id: 'swarm-hive',
      order: 205,
      label: () => t('section.launcher'),
      locale: NS,
      inject: (sessionId: SessionId): SwarmLauncherInjected => ({
        openSwarm: (params?: SwarmOpenParams) => openSwarm(sessionId, params),
        getLocale: () => ctx.locale.getSnapshot().active,
      }),
    }, SwarmLauncher)), 'dsh-agyswarmplus: launcher section')
  })

  // Right Sidebar: tab type and body keyed by the definition id.
  ctx.inject(['sidebarRight', 'sidebarRightTabs', 'slots'], (scope) => {
    scope.effect(() => scope.sidebarRightTabs.register({
      id: SWARM_TAB_ID,
      kind: SWARM_TAB_KIND,
      priority: 'builtin',
      keepMounted: true,
      title: () => t('tab.title'),
    }), 'dsh-agyswarmplus: sidebar tab type')

    scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
      name: 'sidebar.right.pane.tab',
      key: SWARM_TAB_ID,
      locale: NS,
      inject: (): SwarmTabInjected => ({
        openMain: (parentSessionId, childSessionId) => openMemberConversation(ctx, parentSessionId, childSessionId),
        getLocale: () => ctx.locale.getSnapshot().active,
      }),
    }, SwarmTab)), 'dsh-agyswarmplus: sidebar tab body')
  })
}
