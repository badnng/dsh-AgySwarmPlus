/** Structured Overview: goal, live work, task/thread progress, team, and optional screenshots. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SwarmCore, SwarmMember, SwarmScreenshot } from '../shared/protocol.ts'
import { SWARM_API_PREFIX } from '../shared/protocol.ts'
import { BeeTile, moodOf } from './Bee.tsx'
import { formatDateTime, shortModel } from './format.ts'
import { IconClose, IconStepBack, IconStepForward } from './icons.tsx'
import type { SwarmT } from './locales.ts'
import type { SwarmViewActions } from './view-types.ts'
import css from './OverviewView.module.css'

export interface OverviewViewProps extends SwarmViewActions {
  readonly core: SwarmCore
  readonly t: SwarmT
  readonly locale: string
  readonly now: number
  readonly focusMember?: string
  readonly onGoBoard: () => void
}

type ThreadState = 'done' | 'working' | 'waiting' | 'failed' | 'queued'

function threadState(members: readonly SwarmMember[]): ThreadState {
  if (members.length === 0) return 'queued'
  if (members.some(member => member.status === 'working' || member.status === 'starting')) return 'working'
  if (members.some(member => member.status === 'waiting')) return 'waiting'
  if (members.some(member => member.status === 'failed')) return 'failed'
  if (members.every(member => member.status === 'done' || member.status === 'removed')) return 'done'
  return 'queued'
}

function threadLabel(state: ThreadState, t: SwarmT): string {
  switch (state) {
    case 'done': return t('overview.threadDone')
    case 'working': return t('overview.threadWorking')
    case 'waiting': return t('overview.threadWaiting')
    case 'failed': return t('overview.threadFailed')
    default: return t('overview.threadQueued')
  }
}

function statusLabel(status: SwarmMember['status'], t: SwarmT, isCoordinator = false): string {
  if (isCoordinator) return t('status.coordinator')
  switch (status) {
    case 'working': return t('status.working')
    case 'waiting': return t('status.waiting')
    case 'starting': return t('status.starting')
    case 'done': return t('status.done')
    case 'failed': return t('status.failed')
    case 'stopped': return t('status.stopped')
    case 'removed': return t('status.removed')
  }
}

/** Structured Overview view. */
export function OverviewView({
  core, t, locale, now, onSelectMember, onGoBoard,
}: OverviewViewProps): ReactNode {
  const { plan, members, screenshots, viewer } = core
  const [selectedWorker, setSelectedWorker] = useState<string>('all')
  const [shotIndex, setShotIndex] = useState(0)
  const [lightbox, setLightbox] = useState(false)

  const coordinator = members.find(member => member.isCoordinator === true)
  const workers = useMemo(() => members.filter(member => member.isCoordinator !== true), [members])
  const workerByName = useMemo(() => new Map(workers.map(member => [member.name, member])), [workers])
  const hasOverview = plan.threads.length > 0 || plan.goal.line.trim() !== '' || workers.length > 0 || screenshots.length > 0

  useEffect(() => {
    if (selectedWorker !== 'all' && !workerByName.has(selectedWorker)) setSelectedWorker('all')
  }, [selectedWorker, workerByName])
  useEffect(() => {
    if (screenshots.length === 0) setShotIndex(0)
    else if (shotIndex >= screenshots.length) setShotIndex(screenshots.length - 1)
  }, [screenshots.length, shotIndex])

  if (!hasOverview) {
    return (
      <section className={css.empty} data-overview-empty="">
        <div className={css.emptyIcon} aria-hidden="true">
          <span className={css.emptyHex} />
          <span className={css.emptyHex} />
          <span className={css.emptyHex} />
        </div>
        <h2 className={css.emptyTitle}>{t('overview.noOverview')}</h2>
        <p className={css.emptyBody}>{t('overview.noOverviewBody')}</p>
        <button type="button" className={css.primaryButton} onClick={onGoBoard}>{t('overview.goBoard')}</button>
      </section>
    )
  }

  const visibleWorkers = selectedWorker === 'all' ? workers : workers.filter(member => member.name === selectedWorker)
  const doneCount = workers.filter(member => member.status === 'done').length
  const failedCount = workers.filter(member => member.status === 'failed').length
  const runningWorkers = workers.filter(member => member.status === 'working' || member.status === 'starting')
  const waitingWorkers = workers.filter(member => member.status === 'waiting')
  const activeWorkers = [...runningWorkers, ...waitingWorkers]
  const total = workers.length
  const progress = total === 0 ? 0 : Math.round((doneCount / total) * 100)

  const threads = plan.threads
    .map(thread => {
      const threadMembers = thread.tasks
        .map(name => workerByName.get(name))
        .filter((member): member is SwarmMember => member !== undefined)
        .filter(member => selectedWorker === 'all' || member.name === selectedWorker)
      return { thread, members: threadMembers }
    })
    .filter(entry => entry.members.length > 0 || (selectedWorker === 'all' && entry.thread.tasks.length === 0))

  const shots = screenshots
  const currentShot = shots.length > 0 ? shots[Math.min(shotIndex, shots.length - 1)] : undefined
  const shotUrl = (shot: SwarmScreenshot): string => (
    `${SWARM_API_PREFIX}/screenshot?sessionId=${encodeURIComponent(viewer.sessionId)}&id=${encodeURIComponent(shot.id)}`
  )

  const closeLightbox = (): void => { setLightbox(false) }
  const stepShot = (delta: number): void => {
    if (shots.length === 0) return
    setShotIndex(index => (index + delta + shots.length) % shots.length)
  }
  useEffect(() => {
    if (!lightbox) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setLightbox(false)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stepShot(-1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        stepShot(1)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey) }
  }, [lightbox, shots.length])

  return (
    <section className={css.root} data-overview="">
      <div className={css.card}>
        <div className={css.cardKicker}>
          <span>{t('overview.goal')}</span>
          {plan.phase !== undefined && (
            <span className={css.phase} data-phase="">
              {t('overview.phase', { label: plan.phase.label, index: plan.phase.index, total: plan.phase.total })}
            </span>
          )}
        </div>
        <h2 className={css.goalTitle}>{plan.goal.title}</h2>
        {plan.goal.line.trim() !== '' && <p className={css.goalLine}>{plan.goal.line}</p>}
      </div>

      <div className={css.card}>
        <div className={css.cardHeader}>
          <div>
            <div className={css.cardKicker}>{t('overview.running')}</div>
            <div className={css.runningSummary}>
              {activeWorkers.length > 0
                ? t('overview.runningCount', { n: activeWorkers.length })
                : t('overview.noRunning')}
            </div>
          </div>
          <div className={css.phaseChips} aria-hidden="true">
            <span className={css.pulseDot} data-live={runningWorkers.length > 0 ? '' : undefined} />
          </div>
        </div>
        {activeWorkers.length > 0 ? (
          <div className={css.runningList}>
            {activeWorkers.map(member => (
              <div key={member.name} className={css.runningRow} data-running-member={member.name}>
                <BeeTile name={member.name} mood={moodOf(member.status)} size="sm" />
                <div className={css.runningText}>
                  <div className={css.runningName}>
                    <span>{member.name}</span>
                    <span className={css.roleTag}>{member.role}</span>
                    <span className={css.statusText} data-status={member.status}>{statusLabel(member.status, t)}</span>
                  </div>
                  <div className={css.runningTask}>{plan.tasks[member.name] ?? member.task}</div>
                </div>
                {onSelectMember !== undefined && (
                  <button
                    type="button"
                    className={css.ghostButton}
                    onClick={() => { onSelectMember(member.name) }}
                    aria-label={`${t('overview.viewMember')}: ${member.name}`}
                  >
                    {t('overview.viewMember')}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className={css.runningEmpty}>
            <div className={css.runningEmptyTitle}>{t('overview.noRunning')}</div>
            <p>{t('overview.noRunningBody')}</p>
          </div>
        )}
      </div>

      <div className={css.card}>
        <div className={css.progressHead}>
          <div>
            <div className={css.cardKicker}>{t('overview.progress')}</div>
            <div className={css.progressTitle}>{t('overview.tasksDone', { done: doneCount, total })}</div>
          </div>
          <div className={css.progressNumbers}>
            <strong>{progress}%</strong>
            {failedCount > 0 && <span className={css.failedText}>{failedCount} {t('status.failed')}</span>}
          </div>
        </div>
        <div
          className={css.progressTrack}
          role="progressbar"
          aria-label={t('overview.progress')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <span className={css.progressFill} style={{ width: `${progress}%` }} />
        </div>
      </div>

      <div className={css.card}>
        <div className={css.cardKicker}>{t('overview.threads')}</div>
        {threads.length === 0 ? (
          <p className={css.muted}>{t('overview.threadEmpty')}</p>
        ) : (
          <div className={css.threads}>
            {threads.map(({ thread, members: threadMembers }) => {
              const state = threadState(threadMembers)
              const doneInThread = threadMembers.filter(member => member.status === 'done').length
              const totalInThread = threadMembers.length
              const pct = totalInThread === 0 ? 0 : Math.round((doneInThread / totalInThread) * 100)
              return (
                <div key={thread.id} className={css.thread} data-thread={thread.id}>
                  <div className={css.threadHead}>
                    <div className={css.threadTitleWrap}>
                      <span className={css.threadDot} data-state={state} aria-hidden="true" />
                      <span className={css.threadTitle}>{thread.title}</span>
                      <span className={css.threadState}>{threadLabel(state, t)}</span>
                    </div>
                    <span className={css.threadCount}>{doneInThread}/{totalInThread}</span>
                  </div>
                  {thread.goal !== undefined && thread.goal.trim() !== '' && (
                    <p className={css.threadGoal}>{thread.goal}</p>
                  )}
                  <div className={css.threadBar} aria-hidden="true">
                    <span style={{ width: `${pct}%` }} data-state={state} />
                  </div>
                  <div className={css.taskList}>
                    {threadMembers.length === 0 && <p className={css.muted}>{t('overview.threadEmpty')}</p>}
                    {threadMembers.map(member => (
                      <button
                        key={member.name}
                        type="button"
                        className={css.taskRow}
                        data-task-member={member.name}
                        onClick={() => { onSelectMember?.(member.name) }}
                        aria-label={`${member.name} · ${statusLabel(member.status, t)}`}
                      >
                        <BeeTile name={member.name} mood={moodOf(member.status)} size="sm" />
                        <span className={css.taskText}>
                          <span className={css.taskName}>
                            {member.name}
                            {member.model !== undefined && member.model !== '' && (
                              <span className={css.modelTag}>{shortModel(member.model)}</span>
                            )}
                          </span>
                          <span className={css.taskBody}>{plan.tasks[member.name] ?? member.task}</span>
                        </span>
                        <span className={css.taskStatus} data-status={member.status}>{statusLabel(member.status, t)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className={css.card}>
        <div className={css.cardKicker}>{t('overview.team')}</div>
        <div className={css.teamRow}>
          {coordinator !== undefined && (
            <div className={css.coordinator}>
              <BeeTile name={coordinator.name} mood="coordinator" size="lg" showStatus status={coordinator.status} />
              <div>
                <div className={css.crewName}>{coordinator.name}</div>
                <div className={css.crewRole}>{t('overview.coordinator')}</div>
              </div>
            </div>
          )}
          <div className={css.crew} role="group" aria-label={t('overview.pickWorker')}>
            <button
              type="button"
              className={`${css.crewChip} ${selectedWorker === 'all' ? css.crewChipActive : ''}`}
              aria-pressed={selectedWorker === 'all'}
              onClick={() => { setSelectedWorker('all') }}
            >
              {t('overview.allWorkers')}
            </button>
            {workers.map(member => (
              <button
                key={member.name}
                type="button"
                className={`${css.crewChip} ${css.crewMember} ${selectedWorker === member.name ? css.crewChipActive : ''}`}
                aria-pressed={selectedWorker === member.name}
                onClick={() => { setSelectedWorker(previous => previous === member.name ? 'all' : member.name) }}
                title={`${member.name} · ${member.role}`}
              >
                <BeeTile name={member.name} mood={moodOf(member.status)} size="sm" />
                <span>{member.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {shots.length > 0 && currentShot !== undefined && (
        <div className={css.card} data-screenshot-reel="">
          <div className={css.reelHead}>
            <div className={css.cardKicker}>{t('overview.screenshots')}</div>
            <div className={css.reelMeta}>{t('overview.screenshotOf', { index: shotIndex + 1, total: shots.length })}</div>
          </div>
          <button
            type="button"
            className={css.reelStage}
            onClick={() => { setLightbox(true) }}
            aria-label={t('overview.screenshotAlt', { index: shotIndex + 1 })}
          >
            <img src={shotUrl(currentShot)} alt={t('overview.screenshotAlt', { index: shotIndex + 1 })} />
          </button>
          <div className={css.reelControls}>
            <button type="button" className={css.iconButton} onClick={() => { stepShot(-1) }} aria-label={t('graph.replayPrev')}>
              <IconStepBack size={14} />
            </button>
            <input
              className={css.reelRange}
              type="range"
              min={0}
              max={Math.max(0, shots.length - 1)}
              value={Math.min(shotIndex, shots.length - 1)}
              onChange={event => { setShotIndex(Number(event.target.value)) }}
              aria-label={t('overview.screenshots')}
            />
            <button type="button" className={css.iconButton} onClick={() => { stepShot(1) }} aria-label={t('graph.replayNext')}>
              <IconStepForward size={14} />
            </button>
          </div>
          {currentShot.caption.trim() !== '' && <div className={css.reelCaption}>{currentShot.caption}</div>}
          <div className={css.reelTime}>{formatDateTime(currentShot.time, locale, now)}</div>
        </div>
      )}

      {lightbox && currentShot !== undefined && typeof document !== 'undefined' && createPortal(
        <div
          className={css.lightbox}
          role="dialog"
          aria-modal="true"
          aria-label={t('overview.screenshots')}
          onMouseDown={event => { if (event.target === event.currentTarget) closeLightbox() }}
        >
          <div className={css.lightboxHeader}>
            <div>
              <div className={css.lightboxTitle}>{t('overview.screenshots')}</div>
              <div className={css.lightboxMeta}>
                {t('overview.screenshotOf', { index: shotIndex + 1, total: shots.length })}
                {' · '}
                {formatDateTime(currentShot.time, locale, now)}
              </div>
            </div>
            <button type="button" className={css.lightboxClose} onClick={closeLightbox} aria-label={t('action.close')} autoFocus>
              <IconClose size={16} />
            </button>
          </div>
          <div className={css.lightboxStage}>
            <img src={shotUrl(currentShot)} alt={t('overview.screenshotAlt', { index: shotIndex + 1 })} />
          </div>
          <div className={css.lightboxFooter}>
            <button type="button" className={css.lightboxButton} onClick={() => { stepShot(-1) }} aria-label={t('graph.replayPrev')}>
              <IconStepBack size={15} />
            </button>
            <span className={css.lightboxCaption}>{currentShot.caption}</span>
            <button type="button" className={css.lightboxButton} onClick={() => { stepShot(1) }} aria-label={t('graph.replayNext')}>
              <IconStepForward size={15} />
            </button>
          </div>
        </div>,
        document.body,
      )}
    </section>
  )
}
