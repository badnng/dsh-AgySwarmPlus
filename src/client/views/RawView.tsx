/**
 * Raw dev diagnostics: only the plugin's sanitized snapshot metadata, the
 * sanitized event stream, and a copyable JSON view. No credentials, env vars,
 * absolute paths, or other sessions are ever present here; the Host strips
 * them before the snapshot reaches the browser.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { SWARM_PROTOCOL_VERSION } from '../../shared/protocol.ts'
import { formatClock, formatDateTime } from '../format.ts'
import { IconCheck, IconClose, IconCopy } from '../icons.tsx'
import type { RawViewProps } from '../view-types.ts'
import css from './RawView.module.css'

type CopyState = 'idle' | 'copied' | 'failed'

const COPY_FEEDBACK_MS = 1500
const SNAPSHOT_MESSAGE_LIMIT = 20

/** Raw diagnostics for the current swarm (dev-gated by the Host). */
export function RawView({
  t,
  locale,
  snapshot,
  messages,
  hostDevMode,
}: RawViewProps): ReactNode {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const copyTimerRef = useRef<number | null>(null)

  const dev = snapshot.dev
  const disabled = !hostDevMode && dev === undefined
  const events = dev?.events ?? []

  const orderedEvents = useMemo(() => events.slice().reverse(), [events])
  const lastMessages = useMemo(() => messages.slice(-SNAPSHOT_MESSAGE_LIMIT), [messages])

  // Sanitized snapshot payload: the swarm core plus the last 20 messages for
  // context. `dev.events` is rendered separately in the event stream instead
  // of being duplicated here. dataRoot is the symbolic root the Host sent.
  const snapshotPayload = useMemo(() => {
    if (disabled) return ''
    const payload: Record<string, unknown> = {
      swarmId: snapshot.swarmId,
      rootSessionId: snapshot.rootSessionId,
      title: snapshot.title,
      status: snapshot.status,
      createdAt: snapshot.createdAt,
      updatedAt: snapshot.updatedAt,
      revision: snapshot.revision,
      head: snapshot.head,
      etag: snapshot.etag,
      viewer: snapshot.viewer,
      members: snapshot.members,
      plan: snapshot.plan,
      channels: snapshot.channels,
      screenshots: snapshot.screenshots,
      summary: snapshot.summary,
      messages: lastMessages,
    }
    if (dev !== undefined) {
      payload.dev = {
        protocol: dev.protocol,
        dataRoot: dev.dataRoot,
        messageCount: dev.messageCount,
      }
    }
    return JSON.stringify(payload, null, 2)
  }, [disabled, snapshot, dev, lastMessages])

  useEffect(() => () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
  }, [])

  const copySnapshot = async (): Promise<void> => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    let next: CopyState
    try {
      const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
      if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
        throw new Error('clipboard-unavailable')
      }
      await clipboard.writeText(snapshotPayload)
      next = 'copied'
    } catch {
      next = 'failed'
    }
    setCopyState(next)
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null
      setCopyState('idle')
    }, COPY_FEEDBACK_MS)
  }

  if (disabled) {
    return (
      <section className={css.root} data-raw-view="" data-raw-disabled="true">
        <header className={css.header}>
          <h2 className={css.title}>{t('raw.title')}</h2>
        </header>
        <div className={css.disabledCard} data-raw-disabled-card="">
          <p className={css.disabledText}>{t('raw.devDisabled')}</p>
        </div>
      </section>
    )
  }

  const dataRoot = dev?.dataRoot !== undefined && dev.dataRoot !== '' ? dev.dataRoot : t('common.unknown')
  const messageCount = dev?.messageCount ?? messages.length
  const protocol = dev?.protocol ?? SWARM_PROTOCOL_VERSION
  const copyLabel = copyState === 'copied'
    ? t('action.copied')
    : copyState === 'failed'
      ? t('action.copyFailed')
      : t('action.copy')
  const truncatedMessages = messages.length > SNAPSHOT_MESSAGE_LIMIT
  // Event rows are shown newest first; say so with a locale-aware micro-label
  // (there is no dedicated locale key for stream order).
  const orderHint = locale.startsWith('zh') ? '最新在前' : 'newest first'

  return (
    <section className={css.root} data-raw-view="">
      <header className={css.header}>
        <h2 className={css.title}>{t('raw.title')}</h2>
      </header>
      <p className={css.note}>{t('raw.note')}</p>

      <dl className={css.metaGrid}>
        <div className={css.metaItem} data-meta="dataRoot">
          <dt className={css.metaLabel}>{t('raw.dataRoot')}</dt>
          <dd className={`${css.metaValue} ${css.mono}`}>{dataRoot}</dd>
        </div>
        <div className={css.metaItem} data-meta="messages">
          <dt className={css.metaLabel}>{t('raw.messageCount')}</dt>
          <dd className={`${css.metaValue} ${css.tabular}`}>{messageCount}</dd>
        </div>
        <div className={css.metaItem} data-meta="protocol">
          <dt className={css.metaLabel}>{t('raw.protocol')}</dt>
          <dd className={`${css.metaValue} ${css.tabular}`}>v{protocol}</dd>
        </div>
        <div className={css.metaItem} data-meta="head">
          <dt className={css.metaLabel}>head / rev</dt>
          <dd className={`${css.metaValue} ${css.tabular}`}>#{snapshot.head} · rev {snapshot.revision}</dd>
        </div>
      </dl>

      <section className={css.section} data-raw-events="" aria-labelledby={`${uid}-events`}>
        <div className={css.sectionHead}>
          <h3 className={css.sectionTitle} id={`${uid}-events`}>{t('raw.events')}</h3>
          <span className={css.sectionMeta}>
            {events.length}{events.length > 0 ? ` · ${orderHint}` : ''}
          </span>
        </div>
        {orderedEvents.length === 0 ? (
          <p className={css.empty}>{t('raw.empty')}</p>
        ) : (
          <ol className={css.events} data-order="newest-first">
            {orderedEvents.map((event, index) => (
              <li
                key={`${event.time}-${events.length - 1 - index}`}
                className={css.eventRow}
                data-event-kind={event.kind}
              >
                <time
                  className={css.eventTime}
                  title={formatDateTime(event.time, locale)}
                >
                  {formatClock(event.time)}
                </time>
                <span className={css.eventKind} title={event.kind}>{event.kind}</span>
                <span className={css.eventText}>{event.text}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className={css.section} data-raw-snapshot="" aria-labelledby={`${uid}-snapshot`}>
        <div className={css.sectionHead}>
          <h3 className={css.sectionTitle} id={`${uid}-snapshot`}>{t('raw.snapshot')}</h3>
          <div className={css.snapshotTools}>
            {truncatedMessages && (
              <span className={css.last20} data-snapshot-note="">
                (last {SNAPSHOT_MESSAGE_LIMIT})
              </span>
            )}
            <button
              type="button"
              className={`${css.copyButton} ${copyState === 'copied' ? css.copyButtonDone : copyState === 'failed' ? css.copyButtonFailed : ''}`}
              onClick={() => { void copySnapshot() }}
              data-copy-state={copyState}
              data-copy-snapshot=""
            >
              {copyState === 'copied'
                ? <IconCheck size={13} />
                : copyState === 'failed'
                  ? <IconClose size={13} />
                  : <IconCopy size={13} />}
              <span>{copyLabel}</span>
            </button>
            <span className={css.srOnly} role="status" aria-live="polite">
              {copyState === 'idle' ? '' : copyLabel}
            </span>
          </div>
        </div>
        <pre
          className={css.pre}
          tabIndex={0}
          aria-label={`${t('raw.snapshot')} JSON`}
          data-raw-json=""
        >
          {snapshotPayload}
        </pre>
      </section>
    </section>
  )
}
