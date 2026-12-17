/**
 * Graph view: who mentions whom.
 *
 * Pill nodes (ellipse up to 16 nodes, wrapped rows above that) are overlaid as
 * real HTML buttons on top of an SVG edge layer. Edge counts, @all badges,
 * unaddressed rings and replay prefixes come from the pure shared graph math;
 * this view only lays out, draws, and steps through that state. A loaded
 * message window can be widened to the complete graph via `fetchGraph`, and
 * late snapshot messages are appended onto a loaded full graph by sequence.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  buildGraphState,
  type SwarmGraphEdge,
  type SwarmGraphCurrent,
  type SwarmGraphNode,
} from '../../shared/graph.ts'
import { messageTargets } from '../../shared/mentions.ts'
import type {
  SwarmGraphMessage,
  SwarmGraphResponse,
} from '../../shared/protocol.ts'
import { Bee, beeColor, moodOf } from '../Bee.tsx'
import { formatClock, formatDuration } from '../format.ts'
import {
  IconPause,
  IconPlay,
  IconSkipStart,
  IconStepBack,
  IconStepForward,
} from '../icons.tsx'
import { RichText } from '../RichText.tsx'
import type { GraphViewProps } from '../view-types.ts'
import {
  REPLAY_DEFAULT_SPEED,
  REPLAY_FIRST_DELAY_MS,
  REPLAY_SPEEDS,
  delayForReplayStep,
  mergeGraphWindow,
  resolveGraphScope,
  type ReplayPacing,
} from './graph-data.ts'
import {
  GRAPH_DEFAULT_WIDTH,
  type EdgeGeometry,
  buildEdgeGeometry,
  edgeStrokeWidth,
  layoutGraphNodes,
  normalizeGraphWidth,
} from './layout.ts'
import { memberRoleLabel, memberStatusLabel } from './labels.ts'
import css from './GraphView.module.css'

interface EdgeView {
  readonly edge: SwarmGraphEdge
  readonly geometry: EdgeGeometry
  readonly key: string
  readonly strokeWidth: number
  readonly current: boolean
  readonly muted: boolean
  readonly broadcastOnly: boolean
}

function readGraphMessageText(message: SwarmGraphMessage): string | undefined {
  // The wire type carries metadata only; if a Host happens to include `text`
  // on graph records, use it for the replay caption rather than dropping it.
  const candidate = (message as SwarmGraphMessage & { readonly text?: unknown }).text
  return typeof candidate === 'string' ? candidate : undefined
}

/** Mention-weight graph with replay, full-history loading, and live updates. */
export function GraphView({
  members,
  messages,
  head,
  windowStart,
  sessionId,
  t,
  focusMember,
  onSelectMember,
  onJumpSeq,
  fetchGraph,
}: GraphViewProps): ReactNode {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const markerBase = `swarm-arrow-${uid}`
  const markerCurrent = `swarm-arrow-current-${uid}`

  const [fullGraph, setFullGraph] = useState<SwarmGraphResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [replayIdx, setReplayIdx] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(REPLAY_DEFAULT_SPEED)
  const [pacing, setPacing] = useState<ReplayPacing>('even')
  const [expandAll, setExpandAll] = useState(false)
  const [hideInactive, setHideInactive] = useState(false)
  const [width, setWidth] = useState(GRAPH_DEFAULT_WIDTH)

  // --- Derived replay / graph state -------------------------------------
  const merged = useMemo(() => mergeGraphWindow(fullGraph, messages), [fullGraph, messages])
  const graphMessages = merged.graphMessages
  const steps = merged.steps
  const total = steps.length
  const isReplaying = replayIdx !== null
  const currentSeq = isReplaying ? (replayIdx > 0 ? steps[replayIdx - 1] ?? 0 : 0) : undefined
  const uptoSeq = isReplaying ? currentSeq : undefined

  const graphState = useMemo(() => buildGraphState(graphMessages, members, {
    expandAll,
    hideInactive,
    uptoSeq,
    highlightCurrent: isReplaying,
  }), [graphMessages, members, expandAll, hideInactive, uptoSeq, isReplaying])

  const scope = useMemo(() => resolveGraphScope({ fullGraph, window: merged, windowStart, head }), [fullGraph, merged, windowStart, head])
  const gapKey = fullGraph !== null && merged.gap
    ? `${fullGraph.head}:${merged.baseLastSeq}:${merged.firstNewSeq ?? 0}`
    : null
  const hiddenCount = members.length - graphState.nodes.length
  const hasGraph = total > 0 && graphState.nodes.length > 0

  const currentTargets = useMemo(() => new Set(graphState.current?.targets ?? []), [graphState])
  const outgoingDirect = useMemo(() => {
    const map = new Map<string, number>()
    for (const edge of graphState.edges) map.set(edge.from, (map.get(edge.from) ?? 0) + edge.direct)
    return map
  }, [graphState])

  const layout = useMemo(() => layoutGraphNodes(graphState.nodes, width), [graphState.nodes, width])
  const positionById = useMemo(() => new Map(layout.positions.map(position => [position.id, position])), [layout])

  const edgeViews = useMemo<EdgeView[]>(() => {
    const views: EdgeView[] = []
    for (const edge of graphState.edges) {
      if (edge.from === edge.to) continue
      const from = positionById.get(edge.from)
      const to = positionById.get(edge.to)
      if (from === undefined || to === undefined) continue
      const geometry = buildEdgeGeometry(from, to)
      if (geometry === null) continue
      const current = edge.current === true
      views.push({
        edge,
        geometry,
        key: `${edge.from}>${edge.to}`,
        strokeWidth: edgeStrokeWidth(edge.total, graphState.maxWeight),
        current,
        muted: isReplaying && !current,
        broadcastOnly: edge.direct === 0 && edge.broadcast > 0,
      })
    }
    // Light edges underneath, current edges on top.
    views.sort((left, right) => {
      if (left.current !== right.current) return left.current ? 1 : -1
      return left.edge.total - right.edge.total
    })
    return views
  }, [graphState.edges, graphState.maxWeight, positionById, isReplaying])

  const messageBySeq = useMemo(() => new Map(graphMessages.map(message => [message.seq, message])), [graphMessages])
  const liveMessageBySeq = useMemo(() => new Map(messages.map(message => [message.seq, message])), [messages])
  const memberNames = useMemo(() => members.map(member => member.name), [members])

  const timeOfStep = (seq: number | undefined): number => (seq === undefined ? 0 : messageBySeq.get(seq)?.time ?? 0)
  const firstTime = timeOfStep(steps[0])
  const lastTime = timeOfStep(steps[total - 1])
  const currentMessage = currentSeq !== undefined && currentSeq > 0 ? messageBySeq.get(currentSeq) : undefined
  const currentTime = currentMessage?.time ?? 0
  const shownIndex = replayIdx === null ? total : replayIdx
  const canPrev = shownIndex > 0
  const canNext = replayIdx !== null && replayIdx < total
  const canPlay = total > 0
  const positionText = isReplaying
    ? t('graph.replayLabel', {
      index: replayIdx ?? 0,
      total,
      seq: currentSeq ?? 0,
      time: currentSeq !== undefined && currentSeq > 0 ? formatClock(currentTime) : '--:--',
    })
    : t('graph.postsOver', { n: total, duration: formatDuration(Math.max(0, lastTime - firstTime)) })

  // --- Refs, playback engine, full-graph loading -------------------------
  const idxRef = useRef<number | null>(null)
  const playingRef = useRef(false)
  const firstStepPendingRef = useRef(true)
  const stepsRef = useRef<readonly number[]>(steps)
  stepsRef.current = steps
  const timerRef = useRef<number | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fetchGraphRef = useRef(fetchGraph)
  fetchGraphRef.current = fetchGraph
  const tRef = useRef(t)
  tRef.current = t
  const sessionIdRef = useRef(sessionId)
  sessionIdRef.current = sessionId
  const previousSessionRef = useRef(sessionId)
  const requestIdRef = useRef(0)
  const gapKeyRef = useRef<string | null>(gapKey)
  gapKeyRef.current = gapKey
  const autoGapRef = useRef<string | null>(null)
  const mountedRef = useRef(true)

  const applyIdx = useCallback((next: number | null): void => {
    idxRef.current = next
    setReplayIdx(next)
  }, [])

  const pause = useCallback((): void => {
    playingRef.current = false
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setPlaying(false)
  }, [])

  const loadFullGraph = useCallback(async (): Promise<void> => {
    const session = sessionIdRef.current
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    if (gapKeyRef.current !== null) autoGapRef.current = gapKeyRef.current
    setLoading(true)
    setLoadError(null)
    try {
      const result = await fetchGraphRef.current()
      if (!mountedRef.current || requestId !== requestIdRef.current || sessionIdRef.current !== session) return
      if (result === undefined) {
        setLoadError(tRef.current('graph.graphFailed'))
        return
      }
      setFullGraph(result)
      pause()
      applyIdx(null)
    } catch {
      if (mountedRef.current && requestId === requestIdRef.current && sessionIdRef.current === session) {
        setLoadError(tRef.current('graph.graphFailed'))
      }
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) setLoading(false)
    }
  }, [applyIdx, pause])

  // --- Replay controls ---------------------------------------------------
  const startPlayback = (): void => {
    const totalNow = stepsRef.current.length
    if (totalNow === 0) return
    const current = idxRef.current
    const startIndex = current === null || current >= totalNow ? 0 : current
    firstStepPendingRef.current = true
    playingRef.current = true
    setPlaying(true)
    if (startIndex !== current) applyIdx(startIndex)
  }

  const togglePlay = (): void => {
    if (playingRef.current) {
      pause()
      return
    }
    startPlayback()
  }

  const stepPrev = (): void => {
    const totalNow = stepsRef.current.length
    if (totalNow === 0) return
    pause()
    const current = idxRef.current
    const shown = current === null ? totalNow : current
    applyIdx(Math.max(0, shown - 1))
  }

  const stepNext = (): void => {
    const totalNow = stepsRef.current.length
    if (totalNow === 0) return
    const current = idxRef.current
    if (current === null || current >= totalNow) return
    pause()
    applyIdx(current + 1)
  }

  const jumpStart = (): void => {
    if (stepsRef.current.length === 0) return
    pause()
    applyIdx(0)
  }

  const goLive = (): void => {
    pause()
    applyIdx(null)
  }

  const seek = (value: number): void => {
    const totalNow = stepsRef.current.length
    if (totalNow === 0) return
    pause()
    const next = Number.isFinite(value) ? Math.min(totalNow, Math.max(0, Math.round(value))) : 0
    applyIdx(next)
  }

  // --- Effects -----------------------------------------------------------
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Measure the graph stage; the layout is always computed for the real width.
  useEffect(() => {
    const element = stageRef.current
    if (element === null) return
    const apply = (next: number): void => {
      const normalized = normalizeGraphWidth(next)
      setWidth(previous => (previous === normalized ? previous : normalized))
    }
    const measure = (): void => { apply(element.getBoundingClientRect().width) }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      const entry = entries[0]
      if (entry !== undefined) apply(entry.contentRect.width)
    })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [hasGraph])

  // Switching sessions drops the previous swarm's graph and replay state.
  useEffect(() => {
    if (previousSessionRef.current === sessionId) return
    previousSessionRef.current = sessionId
    requestIdRef.current += 1
    autoGapRef.current = null
    setFullGraph(null)
    setLoadError(null)
    setLoading(false)
    pause()
    applyIdx(null)
  }, [sessionId, pause, applyIdx])

  // A loaded full graph that falls behind the live window by more than one
  // sequence is refetched once; if the gap persists the scope stays partial and
  // the stale error is shown.
  useEffect(() => {
    if (gapKey === null) {
      autoGapRef.current = null
      return
    }
    if (loading) return
    if (autoGapRef.current === gapKey) return
    autoGapRef.current = gapKey
    void loadFullGraph()
  }, [gapKey, loading, loadFullGraph])

  // Keep a replay cursor valid if the step list shrinks or empties.
  useEffect(() => {
    if (total === 0) {
      if (replayIdx !== null) {
        pause()
        applyIdx(null)
      }
      return
    }
    if (replayIdx !== null && replayIdx > total) applyIdx(total)
  }, [total, replayIdx, pause, applyIdx])

  // Playback tick: first step 300 ms after pressing play, then the pacing
  // delay for the step being entered. At the end, playback stops; new messages
  // arriving while paused leave the cursor untouched and extend the end.
  useEffect(() => {
    if (!playing) return
    if (total === 0 || replayIdx === null || replayIdx >= total) {
      playingRef.current = false
      setPlaying(false)
      return
    }
    const first = firstStepPendingRef.current
    const delay = first
      ? REPLAY_FIRST_DELAY_MS
      : delayForReplayStep(graphMessages, replayIdx + 1, pacing, speed)
    const timer = window.setTimeout(() => {
      if (!playingRef.current) return
      firstStepPendingRef.current = false
      const nextIndex = replayIdx + 1
      if (nextIndex > total) {
        playingRef.current = false
        setPlaying(false)
        return
      }
      applyIdx(nextIndex)
      if (nextIndex >= total) {
        playingRef.current = false
        setPlaying(false)
      }
    }, delay)
    timerRef.current = timer
    return () => {
      window.clearTimeout(timer)
      if (timerRef.current === timer) timerRef.current = null
    }
  }, [playing, replayIdx, total, graphMessages, pacing, speed, applyIdx])

  // Clear a stale load error once the graph covers the complete history.
  useEffect(() => {
    if (scope.complete && loadError !== null) setLoadError(null)
  }, [scope.complete, loadError])

  // Global replay shortcuts, ignored while focus is on a control, input, or tab.
  const keyboardRef = useRef<{ toggle: () => void; prev: () => void; next: () => void }>({
    toggle: () => {},
    prev: () => {},
    next: () => {},
  })
  keyboardRef.current = { toggle: togglePlay, prev: stepPrev, next: stepNext }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      if (stepsRef.current.length === 0) return
      const target = event.target
      if (typeof Element !== 'undefined' && target instanceof Element) {
        if (target.closest('input, select, textarea, button, [role="tab"], [contenteditable="true"], [contenteditable=""]') !== null) return
      }
      if (event.key === ' ' || event.code === 'Space' || event.key === 'Spacebar') {
        if (event.repeat) return
        event.preventDefault()
        keyboardRef.current.toggle()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        keyboardRef.current.prev()
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        keyboardRef.current.next()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [])

  // --- Caption -----------------------------------------------------------
  let caption: ReactNode = null
  if (hasGraph && isReplaying && currentSeq !== undefined && currentSeq > 0 && graphState.current !== null) {
    const currentState: SwarmGraphCurrent = graphState.current
    const graphMessage = messageBySeq.get(currentSeq)
    const fullMessage = liveMessageBySeq.get(currentSeq)
    const author = currentState.from
    const direct = graphMessage !== undefined
      ? messageTargets(graphMessage, members, false).direct
      : currentState.direct
    const broadcast = graphMessage?.broadcast ?? currentState.broadcast
    const names = [
      ...(broadcast ? [t('board.broadcast')] : []),
      ...direct.map(name => `@${name}`),
    ]
    const toText = names.length > 0
      ? t('board.recipientTo', { names: names.join(' ') })
      : t('graph.unaddressedBadge')
    const text = fullMessage?.text ?? (graphMessage !== undefined ? readGraphMessageText(graphMessage) : undefined)
    caption = (
      <section className={css.caption} data-graph-current={String(currentSeq)} aria-label={t('graph.currentPost')}>
        <div className={css.captionHead}>
          <span className={css.captionKicker}>{t('graph.currentPost')}</span>
          <span className={css.captionAuthor}>
            <span className={css.captionDot} style={{ backgroundColor: beeColor(author) }} aria-hidden="true" />
            @{author}
          </span>
          <span className={css.captionTo}>{toText}</span>
          <span className={css.captionMeta}>#{currentSeq} · {formatClock(currentTime)}</span>
        </div>
        {text !== undefined && text.trim() !== '' && (
          <div className={css.captionBody}>
            <RichText text={text} memberNames={memberNames} onJumpSeq={onJumpSeq} />
          </div>
        )}
      </section>
    )
  }

  const hiddenNoteVisible = graphState.hiddenInactive && hiddenCount > 0
  const gapStale = fullGraph !== null && merged.gap && !loading && gapKey !== null && autoGapRef.current === gapKey
  const showError = loadError !== null || gapStale

  const legend = (
    <ul className={css.legend} aria-label={t('graph.title')}>
      <li className={css.legendItem}>
        <span className={css.legendSample} aria-hidden="true" />
        <span>{t('graph.legendDirect')}</span>
      </li>
      <li className={css.legendItem}>
        <span className={`${css.legendSample} ${css.legendSampleDashed}`} aria-hidden="true" />
        <span>{t('graph.legendBroadcast')}</span>
      </li>
      <li className={css.legendItem}>
        <span className={css.legendRing} aria-hidden="true" />
        <span>{t('graph.legendUnaddressed')}</span>
      </li>
      <li className={css.legendItem}>
        <span className={css.legendBadge} aria-hidden="true">{t('graph.broadcastBadge', { n: 2 })}</span>
        <span>{t('graph.legendBadge')}</span>
      </li>
    </ul>
  )

  return (
    <section
      className={css.root}
      data-swarm-graph=""
      data-graph-full={scope.complete ? 'true' : undefined}
      data-graph-partial={scope.complete ? undefined : 'true'}
      data-graph-head={merged.lastGraphSeq}
      aria-label={t('graph.title')}
    >
      <h2 className={css.srOnly}>{t('graph.title')}</h2>

      <div className={css.scopeRow}>
        <p className={css.scopeNote} data-graph-scope={scope.complete ? 'full' : 'partial'}>
          {scope.complete
            ? t('graph.scopeAll', { n: total })
            : t('graph.scopePartial', { from: scope.from, to: scope.to })}
        </p>
        {!scope.complete && (
          <button
            type="button"
            className={css.loadButton}
            onClick={() => { void loadFullGraph() }}
            disabled={loading}
            data-load-full-graph=""
          >
            {loading ? t('graph.loadingGraph') : t('graph.loadFullGraph')}
          </button>
        )}
      </div>
      {showError && (
        <p className={css.loadError} role="alert" data-graph-error="">{t('graph.graphFailed')}</p>
      )}

      <div className={css.options}>
        <button
          type="button"
          className={`${css.toggle} ${hideInactive ? css.toggleOn : ''}`}
          aria-pressed={hideInactive}
          title={t('graph.hideInactiveHint')}
          onClick={() => { setHideInactive(value => !value) }}
          data-graph-toggle="hideInactive"
        >
          {t('graph.hideInactive')}
        </button>
        <button
          type="button"
          className={`${css.toggle} ${expandAll ? css.toggleOn : ''}`}
          aria-pressed={expandAll}
          title={t('graph.expandAllHint')}
          onClick={() => { setExpandAll(value => !value) }}
          data-graph-toggle="expandAll"
        >
          {t('graph.expandAll')}
        </button>
        {hiddenNoteVisible && (
          <span className={css.hiddenNote} data-hidden-inactive-note="">
            {t('graph.hiddenInactiveNote', { n: hiddenCount })}
          </span>
        )}
      </div>

      {hasGraph && (
        <div className={css.replayBar} role="group" aria-label={t('graph.tab')} data-replay-bar="">
          <div className={css.replayRow}>
            <div className={css.playButtons}>
              <button
                type="button"
                className={css.iconButton}
                onClick={jumpStart}
                disabled={!canPrev}
                aria-label={t('graph.replayStart')}
                title={t('graph.replayStart')}
                data-replay-start=""
              >
                <IconSkipStart size={14} />
              </button>
              <button
                type="button"
                className={css.iconButton}
                onClick={stepPrev}
                disabled={!canPrev}
                aria-label={t('graph.replayPrev')}
                title={t('graph.replayPrev')}
                data-replay-prev=""
              >
                <IconStepBack size={14} />
              </button>
              <button
                type="button"
                className={`${css.iconButton} ${css.playButton}`}
                onClick={togglePlay}
                disabled={!canPlay}
                aria-label={playing ? t('graph.replayPause') : t('graph.replayPlay')}
                title={playing ? t('graph.replayPause') : t('graph.replayPlay')}
                data-replay-play=""
              >
                {playing ? <IconPause size={15} /> : <IconPlay size={15} />}
              </button>
              <button
                type="button"
                className={css.iconButton}
                onClick={stepNext}
                disabled={!canNext}
                aria-label={t('graph.replayNext')}
                title={t('graph.replayNext')}
                data-replay-next=""
              >
                <IconStepForward size={14} />
              </button>
            </div>
            <input
              type="range"
              className={css.slider}
              min={0}
              max={total}
              step={1}
              value={shownIndex}
              onChange={event => { seek(Number(event.currentTarget.value)) }}
              aria-label={t('graph.replayPosition')}
              aria-valuetext={positionText}
              style={{ '--sw-replay-pct': `${total > 0 ? (shownIndex / total) * 100 : 0}%` } as CSSProperties}
              data-replay-slider=""
            />
            <button
              type="button"
              className={`${css.liveButton} ${replayIdx === null ? css.liveButtonOn : ''}`}
              onClick={goLive}
              aria-pressed={replayIdx === null}
              title={t('graph.replayLive')}
              data-replay-live=""
            >
              <span className={css.liveDot} aria-hidden="true" />
              {t('graph.replayLive')}
            </button>
          </div>
          <div className={css.replayMetaRow}>
            <span
              className={css.replayPosition}
              data-replay-position=""
              data-replay-state={isReplaying ? 'replay' : 'live'}
            >
              {positionText}
            </span>
            <div className={css.pacing}>
              <button
                type="button"
                className={`${css.segment} ${pacing === 'even' ? css.segmentOn : ''}`}
                aria-pressed={pacing === 'even'}
                onClick={() => { setPacing('even') }}
                data-pacing="even"
              >
                {t('graph.evenPacing')}
              </button>
              <button
                type="button"
                className={`${css.segment} ${pacing === 'real' ? css.segmentOn : ''}`}
                aria-pressed={pacing === 'real'}
                onClick={() => { setPacing('real') }}
                data-pacing="real"
              >
                {t('graph.realPacing')}
              </button>
            </div>
            <label className={css.speed}>
              <span className={css.speedLabel}>{t('graph.speed')}</span>
              <select
                className={css.speedSelect}
                value={speed}
                onChange={event => {
                  const next = Number(event.currentTarget.value)
                  if (Number.isFinite(next) && next > 0) setSpeed(next)
                }}
                aria-label={t('graph.speed')}
                data-replay-speed=""
              >
                {REPLAY_SPEEDS.map(value => (
                  <option key={value} value={value}>{`${value}×`}</option>
                ))}
              </select>
            </label>
          </div>
          <p className={css.replayHint}>{t('graph.streamingHint')}</p>
        </div>
      )}

      {hasGraph ? (
        <>
          <div className={css.graphStage} ref={stageRef}>
            <div
              className={css.graphCanvas}
              style={{ width: `${layout.width}px`, height: `${layout.height}px` }}
            >
              <svg
                className={css.svg}
                width={layout.width}
                height={layout.height}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="img"
                aria-label={t('graph.title')}
              >
                <defs>
                  <marker
                    id={markerBase}
                    viewBox="0 0 10 10"
                    markerWidth="8"
                    markerHeight="8"
                    refX="8.5"
                    refY="5"
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                  >
                    <path d="M1,1.2 L9,5 L1,8.8 Q2.6,5 1,1.2 z" fill="var(--sw-fg-2, #3d4348)" fillOpacity="0.62" />
                  </marker>
                  <marker
                    id={markerCurrent}
                    viewBox="0 0 10 10"
                    markerWidth="8"
                    markerHeight="8"
                    refX="8.5"
                    refY="5"
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                  >
                    <path d="M1,1.2 L9,5 L1,8.8 Q2.6,5 1,1.2 z" fill="var(--sw-primary, #007acc)" />
                  </marker>
                </defs>
                <g>
                  {edgeViews.map(view => {
                    const { edge, geometry } = view
                    const edgeTitle = t('graph.edgeTitle', {
                      from: edge.from,
                      to: edge.to,
                      direct: edge.direct,
                      broadcast: edge.broadcast,
                    })
                    const pathClass = [
                      css.edgePath,
                      view.broadcastOnly ? css.edgeBroadcast : '',
                      view.muted ? css.edgeMuted : '',
                      view.current ? css.edgeCurrent : '',
                    ].filter(Boolean).join(' ')
                    const countClass = [
                      css.edgeCount,
                      view.muted ? css.edgeCountMuted : '',
                      view.current ? css.edgeCountCurrent : '',
                    ].filter(Boolean).join(' ')
                    return (
                      <g
                        key={view.key}
                        className={css.edgeGroup}
                        data-edge-from={edge.from}
                        data-edge-to={edge.to}
                        data-edge-direct={edge.direct}
                        data-edge-broadcast={edge.broadcast}
                        data-edge-total={edge.total}
                        data-edge-current={view.current ? 'true' : undefined}
                        aria-label={edgeTitle}
                      >
                        <title>{edgeTitle}</title>
                        <path
                          className={pathClass}
                          d={geometry.d}
                          strokeWidth={view.strokeWidth}
                          markerEnd={`url(#${view.current ? markerCurrent : markerBase})`}
                        />
                        {edge.total > 1 && (
                          <text
                            className={countClass}
                            x={geometry.labelX}
                            y={geometry.labelY}
                            textAnchor="middle"
                            dominantBaseline="central"
                            aria-hidden="true"
                          >
                            {edge.direct}
                            {edge.broadcast > 0 && (
                              <tspan className={css.edgeCountBroadcast} dx="1" dy="-3">{`+${edge.broadcast}`}</tspan>
                            )}
                          </text>
                        )}
                      </g>
                    )
                  })}
                </g>
              </svg>
              <div className={css.nodeLayer}>
                {layout.positions.map(position => {
                  const node: SwarmGraphNode = position
                  const directOut = outgoingDirect.get(node.id) ?? 0
                  const broadcastPosts = graphState.broadcasts[node.id] ?? 0
                  const unaddressed = graphState.unaddressed[node.id] ?? 0
                  const isCurrent = node.current
                  const isTarget = currentTargets.has(node.id)
                  const isFocus = focusMember === node.id
                  const isInactive = isReplaying && !node.active
                  const nodeClass = [
                    css.node,
                    node.isCoordinator ? css.nodeCoordinator : '',
                    isCurrent || isTarget ? css.nodeCurrent : '',
                    isInactive ? css.nodeInactive : '',
                    isFocus ? css.nodeFocus : '',
                    unaddressed > 0 ? css.nodeUnaddressed : '',
                  ].filter(Boolean).join(' ')
                  const statusLabel = memberStatusLabel(node.status, t)
                  const titleParts = [
                    node.name,
                    memberRoleLabel(node, t, node.isCoordinator),
                    statusLabel,
                    `${t('graph.edgeDirect')} ${directOut}`,
                    `${t('graph.edgeBroadcast')} ${broadcastPosts}`,
                  ]
                  if (unaddressed > 0) titleParts.push(t('graph.unaddressed', { n: unaddressed }))
                  if (!expandAll && broadcastPosts > 0) titleParts.push(t('graph.broadcastBadge', { n: broadcastPosts }))
                  return (
                    <button
                      key={node.id}
                      type="button"
                      className={nodeClass}
                      style={{
                        left: `${position.x}px`,
                        top: `${position.y}px`,
                        width: `${position.width}px`,
                        height: `${position.height}px`,
                      }}
                      onClick={() => { onSelectMember?.(node.id) }}
                      aria-label={t('graph.nodeAria', {
                        name: node.name,
                        status: statusLabel,
                        direct: directOut,
                        broadcast: broadcastPosts,
                        unaddressed,
                      })}
                      title={titleParts.join(' · ')}
                      data-graph-node={node.id}
                      data-graph-status={node.status}
                      data-graph-sender={isCurrent ? 'true' : undefined}
                      data-graph-target={isTarget ? 'true' : undefined}
                      data-graph-focus={isFocus ? 'true' : undefined}
                      data-graph-active={node.active ? 'true' : 'false'}
                      data-graph-inactive={isInactive ? 'true' : undefined}
                    >
                      <Bee
                        name={node.name}
                        mood={moodOf(node.status, node.isCoordinator)}
                        width={22}
                        height={18}
                      />
                      <span className={css.nodeDot} data-status={node.status} aria-hidden="true" />
                      <span className={css.nodeName}>{node.name}</span>
                      {!expandAll && broadcastPosts > 0 && (
                        <span className={css.allBadge} aria-hidden="true">
                          {t('graph.broadcastBadge', { n: broadcastPosts })}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          {legend}
          {caption}
        </>
      ) : (
        <>
          <div className={css.emptyCard} data-graph-empty="">
            <h3 className={css.emptyTitle}>{t('graph.noMessages')}</h3>
            <p className={css.emptyBody}>{t('graph.noMessagesBody')}</p>
          </div>
          {legend}
        </>
      )}
    </section>
  )
}
