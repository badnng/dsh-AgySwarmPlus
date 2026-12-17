/** Composer chip that shows Swarm mode is active and exits through `/swarm off`. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the ui-conversation SlotMap merge (the input.left list seat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { IconClose, SwarmIslandIcon } from './icons.tsx'
import { NS, type SwarmT } from './locales.ts'
import { useSwarmSession } from './state.ts'
import type { SwarmCounts, SwarmRunStatus } from '../shared/protocol.ts'
import { fetchSwarmMode } from './mode-source.ts'
import css from './SwarmModeIndicator.module.css'

/** Polling cadence while the composer is mounted; command events refresh immediately. */
const POLL_MS = 1500

/** Injected business face of the composer Swarm-mode chip. */
export interface SwarmModeInjected {
  /**
   * Leave Swarm mode by executing `/swarm off`.
   * @returns null on admitted execution; a user-visible failure message otherwise.
   */
  exitSwarm: () => Promise<string | null>
  /** Subscribe to local command executions; returns the unsubscribe function. */
  subscribeCommandExecuted: (listener: () => void) => () => void
}

/** Full props of the composer Swarm-mode chip. */
export type SwarmModeIndicatorProps =
  PropsRuntime<'conversation.input.left'>
  & InjectFace<SwarmModeInjected>
  & PropsLocale<typeof NS>

interface ModeRun {
  readonly createdAt: number
  readonly status: SwarmRunStatus
  readonly summary: { readonly counts: SwarmCounts }
}

/** Only the run for this activation counts. Host counts exclude the coordinator. */
export function modeRunLabel(t: SwarmT, activatedAt?: number, run?: ModeRun): string {
  if (!run || activatedAt === undefined || run.createdAt < activatedAt) return t('mode.chip')
  const c = run.summary.counts
  const failure = c.failed > 0 ? t('mode.failure', { n: c.failed }) : ''
  if (c.working > 0) return t('mode.running', { n: c.working }) + failure
  if (c.starting > 0) return t('mode.starting', { n: c.starting }) + failure
  if (c.waiting > 0) return t('mode.waiting', { n: c.waiting }) + failure
  if (failure) return t('app.name') + failure
  if (run.status === 'stopped' || c.stopped || c.removed) return t('mode.stopped')
  return c.done > 0 ? t('mode.finished') : t('mode.chip')
}

/** Presentational chip props; separated so SSR/smoke tests can pin its markup. */
export interface SwarmModeChipProps {
  readonly t: SwarmT
  readonly label?: string
  readonly leaving?: boolean
  readonly error?: string | null
  readonly onExit?: () => void
}

/** Render the active Swarm-mode chip (bee glyph, label, hover close, inline error). */
export function SwarmModeChip({ t, label, leaving = false, error = null, onExit }: SwarmModeChipProps): ReactNode {
  return (
    <span className={css.wrap} data-swarm-mode="on">
      <button
        type="button"
        className={css.chip}
        aria-label={t('mode.exitAria')}
        title={t('mode.chipTitle')}
        disabled={leaving}
        onClick={onExit}
      >
        <span className={css.glyph} aria-hidden="true">
          <span className={css.restGlyph}><SwarmIslandIcon size={14} /></span>
          <span className={css.hoverGlyph}><IconClose size={14} /></span>
        </span>
        <span className={css.label} aria-live="polite">{label ?? t('mode.chip')}</span>
      </button>
      {error !== null && error !== '' && (
        <span className={css.error} role="status" title={error}>{t('mode.exitFailed')}</span>
      )}
    </span>
  )
}

/**
 * Render the composer's live status chip for root sessions while
 * Swarm mode is active. Child-session composers never show it; clicking the
 * chip executes `/swarm off` and refreshes from the host route.
 * @param props - slot props, projection hooks, injected verbs, and locale.
 * @returns the chip, an inline exit failure, or null while mode is inactive.
 */
export function SwarmModeIndicator({
  sessionId, useSession, useSessions, exitSwarm, subscribeCommandExecuted, t,
}: SwarmModeIndicatorProps): ReactNode {
  const addressedChild = useSession(snapshot => snapshot.subagent !== null)
  const listedChild = useSessions(state => state.byId[sessionId]?.origin === 'subagent')
  const isChild = addressedChild || listedChild
  const [mode, setMode] = useState<{ sessionId: string; updatedAt?: number }>()
  const generation = useRef(0)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aliveRef = useRef(true)
  const leavingRef = useRef(false)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  const refresh = useCallback(async (signal?: AbortSignal): Promise<void> => {
    const id = ++generation.current
    const next = await fetchSwarmMode(sessionId, signal)
    if (!aliveRef.current || id !== generation.current || signal?.aborted || !next) return
    setMode(prev => !next.active ? undefined : prev?.sessionId === sessionId && prev.updatedAt === next.updatedAt
      ? prev : { sessionId, updatedAt: next.updatedAt })
  }, [sessionId])

  useEffect(() => {
    if (isChild) {
      setMode(undefined)
      return undefined
    }
    const controller = new AbortController()
    void refresh(controller.signal)
    const timer = setInterval(() => {
      void refresh()
    }, POLL_MS)
    const unsubscribe = subscribeCommandExecuted(() => {
      void refresh()
    })
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      generation.current++
      controller.abort()
      clearInterval(timer)
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [isChild, refresh, subscribeCommandExecuted])

  const leave = useCallback((): void => {
    if (leavingRef.current) return
    leavingRef.current = true
    setLeaving(true)
    setError(null)
    void exitSwarm().then(async (failure) => {
      if (!aliveRef.current) return
      if (failure !== null) setError(failure)
      await refresh()
    }, (reason: unknown) => {
      if (aliveRef.current) setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => {
      leavingRef.current = false
      if (aliveRef.current) setLeaving(false)
    })
  }, [exitSwarm, refresh])

  if (isChild || mode?.sessionId !== sessionId) return null
  return <LiveSwarmChip key={sessionId} sessionId={sessionId} activatedAt={mode.updatedAt}
    t={t as unknown as SwarmT} leaving={leaving} error={error} onExit={leave} />
}

function LiveSwarmChip({ sessionId, activatedAt, ...props }: SwarmModeChipProps & {
  sessionId: string
  activatedAt?: number
}): ReactNode {
  const { state } = useSwarmSession(sessionId)
  const label = state.offline || state.phase === 'forbidden' || state.phase === 'offline'
    ? props.t('mode.offline')
    : state.phase === 'loading' ? props.t('mode.sync')
      : modeRunLabel(props.t, activatedAt, state.core)
  return <SwarmModeChip {...props} label={label} />
}
