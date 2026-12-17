/** Session-panel row that opens the Hive/Swarm sidebar tab from any session. */
import type { ReactNode } from 'react'
import { SwarmIslandIcon, IconChevronRight } from './icons.tsx'
import { formatClock } from './format.ts'
import type { SwarmT } from './locales.ts'
import { useSwarmSession } from './state.ts'
import type { SwarmLauncherProps } from './swarm-tab.ts'
import css from './SwarmLauncher.module.css'

/** Launcher row; always present so the Hive is discoverable before a swarm starts. */
export function SwarmLauncher({ sessionId, t, openSwarm, dismissOverlay }: SwarmLauncherProps): ReactNode {
  const { state } = useSwarmSession(sessionId, true)
  const translate = t as unknown as SwarmT
  const core = state.core
  const counts = core?.summary.counts
  const active = counts?.active ?? 0
  const latestAt = core === undefined ? 0 : core.summary.latestMessageAt ?? core.summary.latestAt ?? core.updatedAt
  const detail = core !== undefined
    ? state.offline
      ? translate('state.reconnecting')
      : translate('hive.counts', {
        working: (counts?.working ?? 0) + (counts?.starting ?? 0),
        waiting: counts?.waiting ?? 0,
        time: latestAt > 0 ? formatClock(latestAt) : '--:--',
      })
    : state.phase === 'forbidden'
      ? translate('hive.forbiddenTitle')
      : translate('hive.noSwarmHint')
  const open = (): void => {
    const hasOverview = core !== undefined && (
      core.plan.threads.length > 0 || core.plan.goal.line.trim() !== '' || core.plan.goal.title.trim() !== ''
    )
    const ok = openSwarm(core === undefined ? {} : { tab: hasOverview ? 'overview' : 'board' })
    if (ok) dismissOverlay()
  }
  const aria = translate('action.openHiveAria')
  return (
    <button
      type="button"
      className={css.row}
      data-session-panel-row=""
      data-swarm-launcher=""
      onClick={open}
      aria-label={`${translate('section.launcher')}: ${detail}`}
      title={aria}
    >
      <span className={css.icon} data-row-part="icon" aria-hidden="true">
        <SwarmIslandIcon size={16} />
        {(active > 0 || state.phase === 'ready') && (
          <span className={css.activeDot} data-active={active > 0 ? '' : undefined} />
        )}
      </span>
      <span className={css.content} data-row-part="content">
        <span className={css.title}>{translate('action.openHive')}</span>
        <span className={css.detail} data-row-part="detail">{detail}</span>
      </span>
      <span className={css.trailing} data-row-part="trailing">
        {active > 0 && <span className={css.badge}>{active}</span>}
        <IconChevronRight size={14} />
      </span>
    </button>
  )
}
