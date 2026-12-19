/**
 * Board view: filtered, grouped message stream with human-only read cursor,
 * follow/pause behavior, server-side search over older history, and
 * citation jumps. Agent read cursors are never touched from this component.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  buildFeed,
  feedMessages,
  firstUnreadSeq,
  matchesFeedFilter,
} from '../shared/feed.ts'
import type { SwarmCore, SwarmMember, SwarmMessage } from '../shared/protocol.ts'
import { Bee, beeColorStyle, moodOf } from './Bee.tsx'
import type { SwarmClientState, SwarmSessionStore } from './data-source.ts'
import {
  formatClock,
  formatDateTime,
  formatDay,
  formatSpan,
  dayKey,
} from './format.ts'
import { IconClose, IconSearch } from './icons.tsx'
import { RichText } from './RichText.tsx'
import type { SwarmT } from './locales.ts'
import type { SwarmViewActions } from './view-types.ts'
import {
  humanCursorKey,
  readStoredSeq,
  writeStoredSeq,
} from './state.ts'
import css from './BoardView.module.css'

export interface BoardViewProps extends SwarmViewActions {
  readonly core: SwarmCore
  readonly state: SwarmClientState
  readonly store: SwarmSessionStore
  readonly messages: readonly SwarmMessage[]
  readonly windowStart: number
  readonly head: number
  readonly t: SwarmT
  readonly locale: string
  readonly now: number
  readonly sessionId: string
  readonly focusMember?: string
}

/** Collapse complete numbered shard groups (`researcher-1..N`) for display. */
function collapseRecipients(names: readonly string[], members: readonly SwarmMember[]): string[] {
  if (names.length === 0) return []
  const set = new Set(names)
  const groups = new Map<string, string[]>()
  for (const member of members) {
    const match = /^(.+)-\d+$/u.exec(member.name)
    if (match === null) continue
    const prefix = match[1]!
    const list = groups.get(prefix) ?? []
    list.push(member.name)
    groups.set(prefix, list)
  }
  const collapsed = new Set<string>()
  const result: string[] = []
  for (const name of names) {
    const match = /^(.+)-\d+$/u.exec(name)
    const prefix = match?.[1]
    const group = prefix === undefined ? undefined : groups.get(prefix)
    if (group !== undefined && group.length >= 2 && group.every(item => set.has(item))) {
      if (!collapsed.has(prefix!)) {
        collapsed.add(prefix!)
        result.push(prefix!)
      }
    } else {
      result.push(name)
    }
  }
  return result
}

function statusOf(members: readonly SwarmMember[], name: string): string {
  return members.find(member => member.name === name)?.status ?? 'waiting'
}

/** Message board with grouping, filters, search, follow, and unread divider. */
export function BoardView({
  core, state, store, messages, windowStart, head, t, locale, now, sessionId,
}: BoardViewProps): ReactNode {
  const { members, channels } = core
  const [kind, setKind] = useState('')
  const zh = locale.startsWith('zh')
  const cursorKey = humanCursorKey(core.swarmId, sessionId)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const pendingEarlier = useRef<number | null>(null)
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const [query, setQuery] = useState('')
  const [channel, setChannel] = useState('all')
  const [agent, setAgent] = useState('all')
  const [follow, setFollow] = useState(true)
  const [humanSeq, setHumanSeq] = useState<number>(() => readStoredSeq(cursorKey) ?? core.head)
  const [highlightSeq, setHighlightSeq] = useState<number | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchInfo, setSearchInfo] = useState<{ total: number; truncated: boolean } | undefined>(undefined)
  const [searchFailed, setSearchFailed] = useState(false)
  const [earlierFailed, setEarlierFailed] = useState(false)

  const workerMembers = useMemo(() => members.filter(member => member.isCoordinator !== true), [members])
  const memberNames = useMemo(() => members.map(member => member.name), [members])
  const allChannels = useMemo(() => {
    const set = new Set<string>(['main', ...channels])
    for (const message of messages) set.add(message.channel)
    return [...set]
  }, [channels, messages])
  const senderNames = useMemo(() => {
    const seen = new Set<string>()
    const list: string[] = []
    for (const message of messages) {
      if (!seen.has(message.agent)) {
        seen.add(message.agent)
        list.push(message.agent)
      }
    }
    if (channel !== 'all') {
      const filtered = messages.filter(message => message.channel === channel)
      const ordered = [core.members.find(member => member.isCoordinator)?.name ?? 'lead', ...workerMembers.map(member => member.name)]
      return ordered.filter(name => filtered.some(message => message.agent === name))
    }
    return [core.members.find(member => member.isCoordinator)?.name ?? 'lead', ...workerMembers.map(member => member.name)]
      .filter(name => seen.has(name) || list.includes(name))
  }, [messages, channel, core.members, workerMembers])

  // Reset the human cursor when the swarm or viewed session changes; this is
  // separate from the agent-owned cursor in the Host's member records.
  useEffect(() => {
    const stored = readStoredSeq(cursorKey)
    setHumanSeq(stored ?? core.head)
    setFollow(true)
    setQuery('')
    setKind('')
    setChannel('all')
    setAgent('all')
    setSearchInfo(undefined)
    setEarlierFailed(false)
  }, [cursorKey])

  // Mark visible messages read only while the reader is following live. The
  // Human cursor is persisted locally; it never advances a member's cursor.
  useEffect(() => {
    if (!follow) return
    if (core.head > humanSeq) {
      setHumanSeq(core.head)
      writeStoredSeq(cursorKey, core.head)
    }
  }, [follow, core.head, humanSeq, cursorKey])

  const filteredMessages = useMemo(() => {
    const options = {
      ...channel === 'all' ? {} : { channel },
      ...agent === 'all' ? {} : { agent },
      search: query,
    }
    return messages.filter(message => (!kind || (message.intent ?? message.kind) === kind) && matchesFeedFilter(message, options))
  }, [messages, channel, agent, query, kind])

  const entries = useMemo(() => buildFeed(filteredMessages, {
    ...channel === 'all' ? {} : { channel },
    ...agent === 'all' ? {} : { agent },
    search: query,
  }), [filteredMessages, channel, agent, query])
  const displayMessages = useMemo(() => feedMessages(entries), [entries])
  const firstUnread = useMemo(() => firstUnreadSeq(displayMessages, humanSeq), [displayMessages, humanSeq])
  const unreadCount = useMemo(() => messages.filter(message => message.seq > humanSeq).length, [messages, humanSeq])

  // Scrolling near the bottom re-enters follow mode; moving up pauses it. The
  // scroll handler ignores programmatic scrolls while adjusting older history.
  const onScroll = (): void => {
    const element = scrollerRef.current
    if (element === null) return
    if (pendingEarlier.current !== null) return
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 48
    setFollow(previous => previous === nearBottom ? previous : nearBottom)
  }

  useLayoutEffect(() => {
    const element = scrollerRef.current
    if (element !== null && pendingEarlier.current !== null) {
      element.scrollTop += element.scrollHeight - pendingEarlier.current
      pendingEarlier.current = null
    }
  }, [messages[0]?.seq])

  // Keep the view pinned to the newest message while following.
  useEffect(() => {
    if (!follow) return
    const element = scrollerRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [follow, messages.length, channel, agent, query])

  // Server-side search over the whole board; hits are merged into the window.
  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === '') {
      setSearching(false)
      setSearchInfo(undefined)
      setSearchFailed(false)
      return undefined
    }
    const controller = new AbortController()
    setSearching(true)
    setSearchFailed(false)
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await store.search(trimmed, controller.signal)
          if (controller.signal.aborted) return
          if (result === undefined) {
            setSearchInfo(undefined)
          } else {
            setSearchInfo({ total: result.total, truncated: result.truncated })
          }
        } catch (error) {
          if (!controller.signal.aborted) setSearchFailed(true)
        } finally {
          if (!controller.signal.aborted) setSearching(false)
        }
      })()
    }, 220)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, store])

  // Scroll a jumped/target message into view; clear its highlight afterwards.
  useEffect(() => {
    if (highlightSeq === null) return undefined
    const element = scrollerRef.current
    const target = element?.querySelector<HTMLElement>(`[data-message-seq="${highlightSeq}"]`)
    if (target !== null && target !== undefined) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
    if (highlightTimer.current !== undefined) clearTimeout(highlightTimer.current)
    highlightTimer.current = setTimeout(() => { setHighlightSeq(null) }, 1800)
    return () => {
      if (highlightTimer.current !== undefined) clearTimeout(highlightTimer.current)
    }
  }, [highlightSeq, displayMessages.length])

  useEffect(() => () => {
    if (highlightTimer.current !== undefined) clearTimeout(highlightTimer.current)
  }, [])

  const jumpToSeq = async (seq: number): Promise<void> => {
    if (!Number.isFinite(seq) || seq <= 0) return
    setQuery('')
    setKind('')
    setChannel('all')
    setAgent('all')
    setFollow(false)
    if (!messages.some(message => message.seq === seq)) {
      await store.ensureSeq(seq)
    }
    setHighlightSeq(seq)
  }

  const scrollToLatest = (): void => {
    setFollow(true)
    const element = scrollerRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
    const latest = Math.max(core.head, humanSeq)
    if (latest > humanSeq) {
      setHumanSeq(latest)
      writeStoredSeq(cursorKey, latest)
    }
  }

  const loadEarlier = async (): Promise<void> => {
    const element = scrollerRef.current
    if (element === null) return
    pendingEarlier.current = element.scrollHeight
    setEarlierFailed(false)
    const result = await store.loadEarlier()
    if (result === undefined) {
      pendingEarlier.current = null
      setEarlierFailed(true)
    }
  }

  const clearFilters = (): void => {
    setQuery('')
    setKind('')
    setChannel('all')
    setAgent('all')
  }

  const hasFilter = kind !== '' || query.trim() !== '' || channel !== 'all' || agent !== 'all'
  const showChannels = allChannels.length > 1

  let lastDay = ''
  const content: ReactNode[] = []
  entries.forEach((entry, entryIndex) => {
    const firstTime = entry.type === 'group' ? entry.group.firstTime : entry.message.time
    const day = dayKey(firstTime)
    if (day !== lastDay) {
      lastDay = day
      content.push(
        <div key={`day-${day}`} className={css.daySeparator} role="separator" aria-label={formatDay(firstTime, locale)}>
          <span>{formatDay(firstTime, locale)}</span>
        </div>,
      )
    }
    if (entry.type === 'system') {
      content.push(
        <div key={`sys-${entry.message.seq}`} className={css.systemRow} data-system-message={entry.message.seq}>
          <span className={css.systemLine} aria-hidden="true" />
          <span className={css.systemText}>
            <RichText
              text={entry.message.text}
              memberNames={memberNames}
              highlight={query}
              onJumpSeq={seq => { void jumpToSeq(seq) }}
            />
          </span>
          <span className={css.systemTime}>{formatClock(entry.message.time)}</span>
        </div>,
      )
      return
    }
    const group = entry.group
    const mood = moodOf(statusOf(members, group.agent), group.agent === 'lead')
    content.push(
      <article
        key={`group-${group.key}`}
        className={css.group}
        data-group-agent={group.agent}
        aria-label={`${group.agent}, ${group.messages.length} ${t('board.tab')}`}
      >
        <div className={css.avatarWrap}>
          <span className={css.avatarTile} style={beeColorStyle(group.agent)}>
            <Bee name={group.agent} mood={mood} width={22} height={18} />
          </span>
        </div>
        <div className={css.groupMain}>
          <div className={css.groupHead}>
            <span className={css.groupAgent}>{group.agent}</span>
            {group.agent === 'lead' && <span className={css.roleTag}>{t('role.coordinator')}</span>}
            <span className={css.groupTime} title={formatDateTime(group.firstTime, locale, now)}>
              {formatSpan(group.firstTime, group.lastTime)}
            </span>
          </div>
          <div className={css.groupMessages}>
            {group.messages.map((message, index) => (
              <MessageRow
                key={message.seq}
                message={message}
                index={index}
                t={t}
                locale={locale}
                members={members}
                memberNames={memberNames}
                firstUnread={firstUnread}
                highlightSeq={highlightSeq}
                query={query}
                onJumpSeq={seq => { void jumpToSeq(seq) }}
              />
            ))}
          </div>
        </div>
      </article>,
    )
    // Keep stable ordering; `entryIndex` is intentionally unused.
    void entryIndex
  })

  return (
    <section className={css.root} data-swarm-board="" data-follow={follow ? '' : undefined}>
      <div className={css.toolbar}>
        <div className={css.searchRow}>
          <label className={css.searchBox}>
            <IconSearch size={14} />
            <input
              type="search"
              value={query}
              onChange={event => { setQuery(event.target.value) }}
              placeholder={t('board.search')}
              aria-label={t('board.searchAria')}
              autoComplete="off"
              spellCheck={false}
            />
            {query !== '' && (
              <button type="button" className={css.clearSearch} onClick={() => { setQuery('') }} aria-label={t('board.clearFilters')}>
                <IconClose size={12} />
              </button>
            )}
          </label>
          <button
            type="button"
            className={`${css.followChip} ${follow ? css.followOn : ''}`}
            onClick={() => { if (follow) setFollow(false); else scrollToLatest() }}
            aria-pressed={follow}
            title={follow ? t('board.following') : t('board.paused')}
          >
            <span className={css.followDot} aria-hidden="true" />
            {follow ? t('board.following') : t('board.paused')}
          </button>
        </div>
        <div className={css.chipRow}>
          <select className={css.chip} aria-label={zh ? '消息类型' : 'Message type'} value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">{zh ? '全部类型' : 'All types'}</option>
            {Object.keys(intentLabels).map(value => <option key={value} value={value}>{zh ? intentLabels[value] : value}</option>)}
          </select>
        </div>
        {showChannels && (
          <div className={css.chipRow} role="group" aria-label={t('board.channels')}>
            <button
              type="button"
              className={`${css.chip} ${channel === 'all' ? css.chipActive : ''}`}
              aria-pressed={channel === 'all'}
              onClick={() => { setChannel('all') }}
            >
              {t('board.allChannels')}
            </button>
            {allChannels.map(name => (
              <button
                key={name}
                type="button"
                className={`${css.chip} ${channel === name ? css.chipActive : ''}`}
                aria-pressed={channel === name}
                onClick={() => { setChannel(name) }}
              >
                <span className={css.hash}>#</span>{name}
              </button>
            ))}
          </div>
        )}
        {senderNames.length > 1 && (
          <div className={css.chipRow} role="group" aria-label={t('board.senders')}>
            <button
              type="button"
              className={`${css.chip} ${agent === 'all' ? css.chipActive : ''}`}
              aria-pressed={agent === 'all'}
              onClick={() => { setAgent('all') }}
            >
              {t('board.allSenders')}
            </button>
            {senderNames.map(name => (
              <button
                key={name}
                type="button"
                className={`${css.chip} ${agent === name ? css.chipActive : ''}`}
                aria-pressed={agent === name}
                onClick={() => { setAgent(name) }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {(searching || searchInfo !== undefined || searchFailed) && (
          <div className={css.searchMeta} role="status">
            {searchFailed ? t('board.searchFailed')
              : searching && searchInfo === undefined ? t('board.searching')
                : searchInfo !== undefined ? t('board.searchResults', { n: searchInfo.truncated ? `${searchInfo.total}+` : searchInfo.total })
                  : t('board.searching')}
          </div>
        )}
      </div>

      <div
        ref={scrollerRef}
        className={css.scroller}
        onScroll={onScroll}
        data-swarm-board-scroller=""
      >
        <div className={css.feed} aria-live="polite" aria-relevant="additions">
          {windowStart > 1 && (
            <div className={css.earlier}>
              <button type="button" className={css.earlierButton} onClick={() => { void loadEarlier() }} disabled={state.loadingEarlier}>
                {state.loadingEarlier ? t('board.loadingEarlier') : t('board.loadEarlier')}
              </button>
              {earlierFailed && <span className={css.earlierError}>{t('board.noMatches')}</span>}
            </div>
          )}
          {entries.length === 0 && (
            <div className={css.empty}>
              {messages.length === 0 ? (
                <>
                  <div className={css.emptyTitle}>{t('board.noMessages')}</div>
                  <p className={css.emptyBody}>{t('board.noMessagesBody')}</p>
                </>
              ) : hasFilter ? (
                <>
                  <div className={css.emptyTitle}>{t('board.noMatches')}</div>
                  <p className={css.emptyBody}>{t('board.noMatchesBody')}</p>
                  <button type="button" className={css.earlierButton} onClick={clearFilters}>{t('board.clearFilters')}</button>
                </>
              ) : (
                <>
                  <div className={css.emptyTitle}>{t('board.noMessages')}</div>
                  <p className={css.emptyBody}>{t('board.noMessagesBody')}</p>
                </>
              )}
            </div>
          )}
          {content}
          {filteredMessages.length > 0 && (
            <div className={css.feedEnd} aria-hidden="true">
              <span />
            </div>
          )}
        </div>
      </div>

      {(!follow || unreadCount > 0) && (
        <button
          type="button"
          className={css.latestButton}
          onClick={scrollToLatest}
          data-latest-button=""
        >
          {unreadCount > 0 ? t('board.newMessages', { n: unreadCount }) : t('board.latest')}
          <span aria-hidden="true">↓</span>
        </button>
      )}
    </section>
  )
}

const intentLabels: Record<string,string> = {
  progress: '进度', ack: '回执', finding: '发现', milestone: '里程碑', coordination: '协调', blocker: '阻塞',
  decision: '决策', critical: '告警', control: '控制', post: '普通', result: '结果', system: '系统',
}
interface MessageRowProps {
  readonly message: SwarmMessage
  readonly index: number
  readonly t: SwarmT
  readonly locale: string
  readonly members: readonly SwarmMember[]
  readonly memberNames: readonly string[]
  readonly firstUnread: number | null
  readonly highlightSeq: number | null
  readonly query: string
  readonly onJumpSeq: (seq: number) => void
}

function deliveryState(message: SwarmMessage, member: SwarmMember | undefined, zh: boolean) {
  if (member?.confirmedSeq === message.seq) return zh ? '已确认' : 'Confirmed'
  if (member && member.lastReadSeq >= message.seq) return zh ? '已读' : 'Read'
  if (member?.deliveredSeq === message.seq) return zh ? '已送达' : 'Delivered'
  return zh ? '已入板' : 'Posted'
}

function MessageRow({
  message, index, t, locale, members, memberNames, firstUnread, highlightSeq, query, onJumpSeq,
}: MessageRowProps): ReactNode {
  const zh = locale.startsWith('zh')
  const names = collapseRecipients(message.to, members)
  const body = <RichText text={message.text} memberNames={memberNames} highlight={query} onJumpSeq={onJumpSeq} />
  const classes = [
    css.message,
    highlightSeq === message.seq ? css.messageTarget : '',
    message.seq >= (firstUnread ?? Number.POSITIVE_INFINITY) ? css.messageUnread : '',
  ].filter(Boolean).join(' ')
  return (
    <>
      {firstUnread !== null && message.seq === firstUnread && (
        <div className={css.unreadDivider} role="separator">
          <span>{t('board.unreadDivider')}</span>
        </div>
      )}
      <div
        className={classes}
        data-message-seq={message.seq}
        data-message-kind={message.kind}
      >
        <div className={css.messageMeta}>
          {message.intent && <span className={css.resultTag}>{zh ? intentLabels[message.intent] : message.intent}</span>}
          {message.temp && <span className={css.resultTag}>{message.temp.id} · {message.temp.action}</span>}
          {message.truncated && <span>{zh ? '已截断 · 完整结果见成员会话' : 'Truncated · See member session'}</span>}
          {message.kind === 'result' && <span className={css.resultTag}>{t('status.done')}</span>}
          {(names.length > 0 || message.broadcast) && (
            <span className={css.recipients}>
              <span aria-hidden="true">→</span>
              {names.map(name => (
                <span key={name} className={css.recipient}>@{name} {deliveryState(message, members.find(m => m.name === name), zh)}</span>
              ))}
              {message.broadcast && <span className={css.recipientBroadcast}>@all</span>}
            </span>
          )}
          {index === 0 && (
            <span className={css.messageFirst} aria-hidden="true" />
          )}
          <button
            type="button"
            className={css.seqButton}
            onClick={() => { onJumpSeq(message.seq) }}
            title={t('board.jumpToSeq', { seq: message.seq })}
            aria-label={t('board.jumpToSeq', { seq: message.seq })}
          >
            #{message.seq}
          </button>
          <span className={css.messageTime} title={formatDateTime(message.time, locale)}>
            {formatClock(message.time)}
          </span>
        </div>
        {message.intent === 'ack' && !query && highlightSeq !== message.seq
          ? <details><summary>{zh ? '查看回执' : 'Show acknowledgement'}</summary>{body}</details> : body}
      </div>
    </>
  )
}
