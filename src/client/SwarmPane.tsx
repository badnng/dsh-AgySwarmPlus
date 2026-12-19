/**
 * Full Hive/Swarm pane rendered in the right Sidebar: header, accessible
 * underline tabs, structured Overview, Board, Members, Graph, dev Raw, and
 * per-role model Settings.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import type { SwarmMember, SwarmOpenParams, SwarmTabId } from '../shared/protocol.ts'
import { Bee } from './Bee.tsx'
import { BoardView } from './BoardView.tsx'
import type { SwarmClientState, SwarmSessionStore } from './data-source.ts'
import { formatClock, formatDateTime } from './format.ts'
import { IconRefresh, SwarmIslandIcon } from './icons.tsx'
import type { SwarmT } from './locales.ts'
import { OverviewView } from './OverviewView.tsx'
import { SettingsView } from './SettingsView.tsx'
import { MembersView } from './views/MembersView.tsx'
import { GraphView } from './views/GraphView.tsx'
import { RawView } from './views/RawView.tsx'
import css from './SwarmPane.module.css'

const TAB_ORDER: readonly SwarmTabId[] = ['overview', 'board', 'members', 'graph', 'raw', 'settings']

export interface SwarmPaneProps {
  readonly sessionId: string
  readonly state: SwarmClientState
  readonly store: SwarmSessionStore
  readonly t: SwarmT
  readonly locale: string
  readonly navigationRevision: number
  readonly initialTab?: SwarmOpenParams['tab']
  readonly initialFocusMember?: string
  readonly debugRequested: boolean
  readonly onOpenMember: (member: SwarmMember) => void
  readonly onOpenMemberAside: (member: SwarmMember) => void
}

function tabLabel(tab: SwarmTabId, t: SwarmT): string {
  switch (tab) {
    case 'overview': return t('overview.tab')
    case 'board': return t('board.tab')
    case 'members': return t('members.tab')
    case 'graph': return t('graph.tab')
    case 'raw': return t('raw.tab')
    case 'settings': return t('settings.tab')
  }
}

function TeamUsage({members, preset, locale}: { members: readonly SwarmMember[]; preset?: string; locale: string }) {
  const zh = locale.startsWith('zh')
  const active = members.flatMap(m => m.usage ? [m.usage] : [])
  const total = (key: 'input' | 'cached' | 'output' | 'steps' | 'wakes') => active.reduce((n,u) => n + u[key], 0)
  const input = total('input')
  const cached = total('cached')
  if (!active.length && !preset) return null
  return <div style={{ fontSize: 12, lineHeight: 1.7, marginBottom: 10, overflowWrap: 'anywhere' }}>
    {preset && <strong>{zh ? '团队模板' : 'Team preset'} · {preset}</strong>}
    {!!active.length && <details>
      <summary style={{cursor: 'pointer'}}>{zh ? '团队用量' : 'Team usage'} · {(input + cached + total('output')).toLocaleString()} tokens</summary>
      {zh ? '输入 / 缓存 / 输出' : 'Input / cache / output'} · {[input,cached,total('output')].map(n => n.toLocaleString()).join(' / ')}
      <br />{total('steps')}{zh ? ' 步' : ' steps'} · {total('wakes')}{zh ? ' 次通知' : ' notices'} · {zh ? '缓存占输入' : 'Cached share'} {((cached / (input + cached || 1)) * 100).toFixed(1)}%
      <br />{zh ? '仅统计组队期间宿主上报的用量，分项见成员页。' : 'Host-reported usage during this run. See Members for details.'}
    </details>}
  </div>
}

/** Root Swarm pane. */
export function SwarmPane({
  sessionId, state, store, t, locale, navigationRevision,
  initialTab, initialFocusMember, debugRequested, onOpenMember, onOpenMemberAside,
}: SwarmPaneProps): ReactNode {
  const core = state.core
  const [activeTab, setActiveTab] = useState<SwarmTabId>(initialTab ?? 'overview')
  const [focusMember, setFocusMember] = useState<string | undefined>(initialFocusMember)
  const [now, setNow] = useState(() => Date.now())
  const tabRefs = useRef<Partial<Record<SwarmTabId, HTMLButtonElement | null>>>({})
  const lastNav = useRef<number | undefined>(undefined)

  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()) }, 15_000)
    return () => { clearInterval(timer) }
  }, [])

  const workers = useMemo(() => core?.members.filter(member => member.isCoordinator !== true) ?? [], [core])
  const hasOverview = core !== undefined && (
    core.plan.threads.length > 0
    || core.plan.goal.line.trim() !== ''
    || core.plan.goal.title.trim() !== ''
    || workers.length > 0
    || core.screenshots.length > 0
  )
  const showRaw = core?.dev !== undefined || debugRequested
  const visibleTabs = useMemo(() => TAB_ORDER.filter(tab => {
    if (tab === 'overview') return hasOverview
    if (tab === 'raw') return showRaw
    return true
  }), [hasOverview, showRaw])

  // Apply navigation params only when the opener re-targets the tab. Restored
  // tabs have revision 0 and no params, so the pane works from sessionId alone.
  useEffect(() => {
    if (lastNav.current === navigationRevision) return
    lastNav.current = navigationRevision
    if (initialFocusMember !== undefined) setFocusMember(initialFocusMember)
    if (initialTab !== undefined) {
      // Before the first snapshot arrives, Overview is not in `visibleTabs`
      // yet; keep the requested tab so it becomes active when data loads.
      const allowed = core === undefined || visibleTabs.includes(initialTab)
      if (allowed) setActiveTab(initialTab)
      else setActiveTab(hasOverview ? 'overview' : 'board')
    }
  }, [navigationRevision, initialTab, initialFocusMember, visibleTabs, hasOverview, debugRequested, core])

  // Keep the selected tab valid as live data arrives (e.g. first snapshot).
  useEffect(() => {
    if (core === undefined) return
    if (!visibleTabs.includes(activeTab)) {
      setActiveTab(hasOverview ? 'overview' : 'board')
    }
  }, [core, visibleTabs, activeTab, hasOverview])

  const selectTab = (tab: SwarmTabId, focus = false): void => {
    if (!visibleTabs.includes(tab)) return
    setActiveTab(tab)
    if (focus) tabRefs.current[tab]?.focus()
  }

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % visibleTabs.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + visibleTabs.length) % visibleTabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = visibleTabs.length - 1
    else return
    event.preventDefault()
    const target = visibleTabs[next]
    if (target !== undefined) selectTab(target, true)
  }

  const handleSelectMember = (name: string): void => {
    setFocusMember(name)
    selectTab('members')
  }

  const refresh = (): void => { void store.refresh() }

  const counts = core?.summary.counts
  const latestAt = core === undefined
    ? 0
    : core.summary.latestMessageAt ?? core.summary.latestAt ?? core.updatedAt
  const liveKind = state.offline
    ? 'reconnecting'
    : core === undefined
      ? 'idle'
      : core.status === 'stopped'
        ? 'stopped'
        : core.status === 'completed'
          ? 'completed'
          : (counts?.active ?? 0) > 0
            ? 'live'
            : 'idle'
  const liveLabel = liveKind === 'live' ? t('state.live')
    : liveKind === 'reconnecting' ? t('state.reconnecting')
      : liveKind === 'stopped' ? t('state.stopped')
        : liveKind === 'completed' ? t('state.completed')
          : t('state.idle')

  const headerTitle = core?.title !== undefined && core.title.trim() !== '' ? core.title : t('app.name')

  // No swarm yet / loading / unavailable: render a full-height state.
  if (core === undefined) {
    let body: ReactNode
    if (state.phase === 'forbidden') {
      body = (
        <div className={css.stateCard} data-swarm-forbidden="">
          <div className={css.stateArt} aria-hidden="true"><Bee name="lead" mood="waiting" width={66} height={54} /></div>
          <h2 className={css.stateTitle}>{t('hive.forbiddenTitle')}</h2>
          <p className={css.stateBody}>{t('hive.forbiddenBody')}</p>
          <button type="button" className={css.primaryButton} onClick={refresh}>{t('hive.retry')}</button>
        </div>
      )
    } else if (state.phase === 'offline') {
      body = (
        <div className={css.stateCard} data-swarm-offline="">
          <div className={css.stateArt} aria-hidden="true"><Bee name="lead" mood="waiting" width={66} height={54} /></div>
          <h2 className={css.stateTitle}>{t('hive.offlineTitle')}</h2>
          <p className={css.stateBody}>{t('hive.offlineBody')}</p>
          <button type="button" className={css.primaryButton} onClick={refresh}>{t('hive.retry')}</button>
        </div>
      )
    } else if (state.phase === 'no-swarm' || state.phase === 'loading') {
      body = (
        <div className={css.stateCard} data-swarm-empty={state.phase === 'no-swarm' ? '' : undefined}>
          {state.phase === 'loading' ? (
            <>
              <div className={css.skeletonHead} aria-hidden="true" />
              <div className={css.stateTitle} role="status" aria-live="polite">{t('hive.loading')}</div>
              <div className={css.skeletonLines} aria-hidden="true">
                <span /><span /><span />
              </div>
            </>
          ) : (
            <>
              <div className={css.hiveArt} aria-hidden="true">
                <span className={css.hiveHex} /><span className={css.hiveHex} /><span className={css.hiveHex} />
                <Bee name="lead" mood="waiting" width={66} height={54} />
                <span className={css.hiveDot} />
              </div>
              <h2 className={css.stateTitle}>{t('hive.noSwarmTitle')}</h2>
              <p className={css.stateBody}>{t('hive.noSwarmBody')}</p>
              <div className={css.watching}><span className={css.watchingDot} aria-hidden="true" />{t('hive.noSwarmHint')}</div>
              <button type="button" className={css.secondaryButton} onClick={refresh}>{t('action.refresh')}</button>
            </>
          )}
        </div>
      )
    } else {
      body = (
        <div className={css.stateCard}>
          <h2 className={css.stateTitle}>{t('hive.empty')}</h2>
          <p className={css.stateBody}>{t('hive.emptyBody')}</p>
          <button type="button" className={css.primaryButton} onClick={refresh}>{t('action.retry')}</button>
        </div>
      )
    }
    const settingsOpen = activeTab === 'settings'
    return (
      <section
        className={css.root}
        data-swarm-pane=""
        data-swarm-phase={state.phase}
        data-swarm-tab={settingsOpen ? 'settings' : 'overview'}
      >
        <header className={css.header}>
          <div className={css.titleRow}>
            <span className={css.titleIcon} aria-hidden="true"><SwarmIslandIcon size={16} /></span>
            <h1 className={css.title}>{t('app.name')}</h1>
          </div>
          <div className={css.tabs} role="tablist" aria-label={t('app.name')}>
            <button
              type="button"
              role="tab"
              aria-selected={!settingsOpen}
              tabIndex={settingsOpen ? -1 : 0}
              className={`${css.tab} ${!settingsOpen ? css.tabActive : ''}`}
              onClick={() => { setActiveTab('overview') }}
              data-tab="overview"
            >
              {tabLabel('overview', t)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={settingsOpen}
              tabIndex={settingsOpen ? 0 : -1}
              className={`${css.tab} ${settingsOpen ? css.tabActive : ''}`}
              onClick={() => { setActiveTab('settings') }}
              data-tab="settings"
            >
              {tabLabel('settings', t)}
            </button>
          </div>
        </header>
        <div className={css.body}>
          {settingsOpen ? (
            <div className={css.viewScroll}>
              <div className={css.inner}>
                <SettingsView sessionId={sessionId} store={store} t={t} locale={locale} />
              </div>
            </div>
          ) : (
            <div className={css.viewScroll}><div className={css.stateWrap}>{body}</div></div>
          )}
        </div>
      </section>
    )
  }

  const currentTab = visibleTabs.includes(activeTab) ? activeTab : (hasOverview ? 'overview' : 'board')
  const tabCount = (tab: SwarmTabId): string | undefined => {
    if (tab === 'board') return core.head > 0 ? String(core.head) : undefined
    if (tab === 'members') return workers.length > 0 ? String(workers.length) : undefined
    return undefined
  }

  return (
    <section
      className={css.root}
      data-swarm-pane=""
      data-swarm-tab={currentTab}
      data-swarm-phase="ready"
      data-swarm-offline={state.offline ? '' : undefined}
    >
      <header className={css.header}>
        <div className={css.titleRow}>
          <span className={css.titleIcon} aria-hidden="true"><SwarmIslandIcon size={16} /></span>
          <h1 className={css.title} title={headerTitle}>{headerTitle}</h1>
          <span className={css.liveBadge} data-state={liveKind} role="status" aria-live="polite">
            <span className={css.liveDot} aria-hidden="true" />
            {liveLabel}
          </span>
          <button
            type="button"
            className={css.headerButton}
            onClick={refresh}
            aria-label={t('action.refresh')}
            title={t('action.refresh')}
          >
            <IconRefresh size={14} />
          </button>
        </div>
        <div className={css.meta}>
          {t('hive.counts', {
            working: (counts?.working ?? 0) + (counts?.starting ?? 0),
            waiting: counts?.waiting ?? 0,
            time: latestAt > 0 ? formatClock(latestAt) : '--:--',
          })}
        </div>
        <div className={css.tabs} role="tablist" aria-label={t('app.name')}>
          {visibleTabs.map((tab, index) => {
            const selected = tab === currentTab
            return (
              <button
                key={tab}
                ref={element => { tabRefs.current[tab] = element }}
                type="button"
                role="tab"
                id={`dsh-agyswarmplus-tab-${tab}`}
                aria-selected={selected}
                aria-controls={`dsh-agyswarmplus-panel-${tab}`}
                tabIndex={selected ? 0 : -1}
                className={`${css.tab} ${selected ? css.tabActive : ''}`}
                onClick={() => { selectTab(tab) }}
                onKeyDown={event => { onTabKeyDown(event, index) }}
                data-tab={tab}
              >
                {tabLabel(tab, t)}
                {tabCount(tab) !== undefined && <span className={css.tabCount}>{tabCount(tab)}</span>}
              </button>
            )
          })}
        </div>
      </header>

      <div className={css.body}>
        {state.offline && (
          <div className={css.offlineBanner} role="status">
            <span>{t('hive.offlineBody')}</span>
            <button type="button" onClick={refresh}>{t('hive.retry')}</button>
          </div>
        )}
        <div
          role="tabpanel"
          id={`dsh-agyswarmplus-panel-${currentTab}`}
          aria-labelledby={`dsh-agyswarmplus-tab-${currentTab}`}
          className={css.panel}
        >
          {currentTab === 'board' ? (
            <BoardView
              core={core}
              state={state}
              store={store}
              messages={state.messages}
              windowStart={state.windowStart}
              head={state.head}
              t={t}
              locale={locale}
              now={now}
              sessionId={sessionId}
              focusMember={focusMember}
              onOpenMember={onOpenMember}
              onOpenMemberAside={onOpenMemberAside}
              onSelectMember={handleSelectMember}
            />
          ) : (
            <div className={css.viewScroll}>
              <div className={css.inner}>
                {currentTab === 'overview' && (
                  <>
                    <TeamUsage members={core.members} preset={core.preset} locale={locale} />
                    {core.tempRecords && <details style={{fontSize: 12, marginBottom: 10}}>
                      <summary>{locale.startsWith('zh') ? '临时目录登记' : 'Temporary directories'} · {core.tempRecords.length}</summary>
                      {core.tempRecords.map(r => <div key={r.id} style={{overflowWrap: 'anywhere'}}>
                        {r.id} · {locale.startsWith('zh') ? {create:'待清理', clean:'已清理', retain:'保留', failed:'清理失败'}[r.action] : r.action} · {r.agent}
                      </div>)}
                    </details>}
                  </>
                )}
                {currentTab === 'overview' && (
                  <OverviewView
                    core={core}
                    t={t}
                    locale={locale}
                    now={now}
                    focusMember={focusMember}
                    onSelectMember={handleSelectMember}
                    onGoBoard={() => { selectTab('board') }}
                  />
                )}
                {currentTab === 'members' && (
                  <MembersView
                    control={core.viewer.kind === 'root' && core.status === 'active' && !core.members.some(m =>
                      m.name === 'swarm-leader' && ['done','failed','stopped'].includes(m.status))
                      ? (member, action, instructions) => store.control(core.swarmId, member, action, instructions) : undefined}
                    members={core.members}
                    viewer={core.viewer}
                    rootSessionId={core.rootSessionId}
                    t={t}
                    locale={locale}
                    now={now}
                    focusMember={focusMember}
                    onSelectMember={handleSelectMember}
                    onOpenMember={onOpenMember}
                    onOpenMemberAside={onOpenMemberAside}
                  />
                )}
                {currentTab === 'graph' && (
                  <GraphView
                    members={core.members}
                    messages={state.messages}
                    head={state.head}
                    windowStart={state.windowStart}
                    sessionId={sessionId}
                    t={t}
                    locale={locale}
                    now={now}
                    focusMember={focusMember}
                    onSelectMember={handleSelectMember}
                    fetchGraph={() => store.fetchGraph()}
                  />
                )}
                {currentTab === 'raw' && (
                  <RawView
                    t={t}
                    locale={locale}
                    snapshot={core}
                    messages={state.messages}
                    hostDevMode={core.dev !== undefined}
                  />
                )}
                {currentTab === 'settings' && (
                  <SettingsView
                    sessionId={sessionId}
                    store={store}
                    t={t}
                    locale={locale}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

/** Format current date/time for a tooltip-safe title. */
export function formatSwarmTimestamp(epochMs: number, locale: string, now = Date.now()): string {
  return formatDateTime(epochMs, locale, now)
}
