/**
 * Members view: the coordinator pinned first, workers grouped by lifecycle
 * (Working, Standing by, Done, and a collapsed Stopped / failed disclosure),
 * searchable by name/role/task/model, with explicit child-session actions.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { SwarmMember, SwarmMemberStatus } from '../../shared/protocol.ts'
import { BeeTile, moodOf } from '../Bee.tsx'
import { formatDateTime, formatRelative, shortModel } from '../format.ts'
import {
  IconChevronDown,
  IconChevronRight,
  IconExternal,
  IconSearch,
  IconSidebar,
} from '../icons.tsx'
import type { SwarmT } from '../locales.ts'
import type { MembersViewProps } from '../view-types.ts'
import { isCoordinatorMember, memberRoleLabel, memberStatusLabel } from './labels.ts'
import css from './MembersView.module.css'

type GroupId = 'working' | 'waiting' | 'done' | 'other'

const GROUP_STATUSES: Record<GroupId, readonly SwarmMemberStatus[]> = {
  working: ['working', 'starting'],
  waiting: ['waiting'],
  done: ['done'],
  other: ['failed', 'stopped', 'removed'],
}

const GROUP_TITLE_KEYS: Record<Exclude<GroupId, 'other'>, 'members.working' | 'members.waiting' | 'members.done'> = {
  working: 'members.working',
  waiting: 'members.waiting',
  done: 'members.done',
}

interface MemberRowProps {
  control?: MembersViewProps['control']
  readonly member: SwarmMember
  readonly isCoordinator: boolean
  readonly isYou: boolean
  readonly isFocused: boolean
  readonly t: SwarmT
  readonly locale: string
  readonly now: number
  readonly onOpenMember?: (member: SwarmMember) => void
  readonly onOpenMemberAside?: (member: SwarmMember) => void
}

/** One member row: bee tile, identity, status, task/model, unread, actions. */
function MemberRow({
  member, control,
  isCoordinator,
  isYou,
  isFocused,
  t,
  locale,
  now,
  onOpenMember,
  onOpenMemberAside,
}: MemberRowProps): ReactNode {
  const role = memberRoleLabel(member, t, isCoordinator)
  const zh = locale.startsWith('zh')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const status = member.paused ? (zh ? '已暂停' : 'Paused') : memberStatusLabel(member.status, t)
  const act = async (action: string) => {
    if (!control || busy) return
    if (action === 'stop' && !window.confirm((zh ? '停止执行成员 ' : 'Stop worker ') + member.name + '?')) return
    const instructions = ['continue','redirect','handoff'].includes(action)
      ? window.prompt(member.name === 'swarm-leader' ? t('members.reworkPrompt') : zh ? '填写本次任务要求和写入范围' : 'Enter task instructions and write scope')?.trim() : undefined
    if (['continue','redirect','handoff'].includes(action) && !instructions) return
    if (action === 'handoff' && !window.confirm(zh ? '将引用原会话，中断当前成员并启动同模型新会话接手。继续吗？' : 'Reference and interrupt this worker, then launch a replacement on the same model?')) return
    setBusy(true)
    setFailure('')
    try { await control(member.name, action, instructions) }
    catch (error) { setFailure(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const model = shortModel(member.model)
  const relative = formatRelative(member.lastActiveAt, now, locale)
  const lastActiveTitle = formatDateTime(member.lastActiveAt, locale, now)
  const hasSession = member.sessionId !== undefined && member.sessionId !== ''
  const rowClass = [
    css.memberRow,
    isCoordinator ? css.memberRowCoordinator : '',
    isFocused ? css.memberRowFocus : '',
  ].filter(Boolean).join(' ')

  return (
    <li
      className={rowClass}
      data-member-row={member.name}
      data-member-name={member.name}
      data-member-status={member.status}
      data-coordinator={isCoordinator ? 'true' : undefined}
      data-focus={isFocused ? 'true' : undefined}
    >
      <BeeTile
        name={member.name}
        mood={moodOf(member.status, isCoordinator)}
        size="md"
        showStatus
        status={member.status}
        title={member.name}
      />
      <div className={css.memberBody}>
        <div className={css.memberTop}>
          <span className={css.memberName}>{member.name}</span>
          <span className={css.roleChip}>{role}</span>
          {isYou && <span className={css.youChip}>{t('members.you')}</span>}
          {member.unread > 0 && (
            <span className={css.unreadBadge} data-unread-badge="">
              {t('members.unread', { n: member.unread })}
            </span>
          )}
        </div>
        <div className={css.statusLine}>
          <span className={css.statusDot} data-status={member.status} aria-hidden="true" />
          <span className={css.statusText}>{status}</span>
          <span className={css.lastActive} title={`${t('common.lastActive')}: ${lastActiveTitle}`}>
            <span className={css.srOnly}>{t('common.lastActive')} </span>
            {relative}
          </span>
        </div>
        {member.usage && <div className={css.task}>
          {zh ? '输入 / 缓存 / 输出' : 'Input / cache / output'} · {[member.usage.input, member.usage.cached, member.usage.output].map(n => n.toLocaleString()).join(' / ')}
          {' · '}{member.usage.steps}{zh ? ' 步' : ' steps'} · {member.usage.wakes}{zh ? ' 次通知' : ' notices'}
          {member.usage.credits !== undefined && ' · ' + member.usage.credits.toFixed(2) + ' credits'}
        </div>}
        {control && !isCoordinator && hasSession && (
          <div className={css.controls}>
            {(member.name === 'swarm-leader' ? [['continue', t('members.reopenReview')]] :
              member.status === 'done' ? [['continue', zh ? '继续任务' : 'Continue']] :
              ['working','waiting'].includes(member.status) ? [
                member.paused ? ['resume', zh ? '恢复' : 'Resume'] : ['pause', zh ? '暂停' : 'Pause'],
                ['redirect', zh ? '调整要求' : 'Redirect'],
                ...member.paused ? [] : [['handoff', zh ? '交接' : 'Hand off']],
                ['stop', zh ? '停止' : 'Stop'],
              ] : []).map(([action, label]) =>
              <button key={action} disabled={busy} type="button" onClick={() => void act(action!)}>{label}</button>)}
            {failure && <span role="alert" className={css.errorText}>{failure}</span>}
          </div>
        )}
        {member.task.trim() !== '' && (
          <p className={css.task} title={member.task}>{member.task}</p>
        )}
        {member.error !== undefined && member.error.trim() !== '' && (
          <p className={css.errorText}>{member.error}</p>
        )}
        {model !== undefined && (
          <div className={css.memberMeta}>
            <span
              className={css.modelChip}
              title={`${t('members.model')}: ${member.model ?? model}`}
            >
              <span className={css.srOnly}>{t('members.model')} </span>
              {model}
            </span>
          </div>
        )}
        {!isCoordinator && (
          hasSession ? (
            <div className={css.actions}>
              <button
                type="button"
                className={css.actionChip}
                onClick={() => { onOpenMember?.(member) }}
                disabled={onOpenMember === undefined}
                title={t('members.openConversation')}
                aria-label={t('action.openMemberAria', { name: member.name })}
                data-action="open-member"
              >
                <IconExternal size={13} />
                <span>{t('members.openConversation')}</span>
              </button>
              <button
                type="button"
                className={css.actionChip}
                onClick={() => { onOpenMemberAside?.(member) }}
                disabled={onOpenMemberAside === undefined}
                title={t('members.openAside')}
                aria-label={t('action.openAsideAria', { name: member.name })}
                data-action="open-aside"
              >
                <IconSidebar size={13} />
                <span>{t('members.openAside')}</span>
              </button>
            </div>
          ) : (
            <p className={css.noSession} data-no-session="">{t('members.noSession')}</p>
          )
        )}
      </div>
    </li>
  )
}

/** Members and their lifecycle groups. */
export function MembersView({
  members, control,
  viewer,
  t,
  locale,
  now,
  focusMember,
  onOpenMember,
  onOpenMemberAside,
}: MembersViewProps): ReactNode {
  const [query, setQuery] = useState('')
  const [showOther, setShowOther] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const preparedFocusRef = useRef<string | undefined>(undefined)
  const autoExpandedFocusRef = useRef<string | undefined>(undefined)
  const scrolledFocusRef = useRef<string | undefined>(undefined)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')

  const coordinator = useMemo(
    () => members.find(member => isCoordinatorMember(member)),
    [members],
  )
  const workers = useMemo(
    () => members.filter(member => member !== coordinator),
    [members, coordinator],
  )
  const hasWorkers = workers.length > 0
  const searchActive = hasWorkers && query.trim() !== ''
  const needle = query.trim().toLocaleLowerCase()

  const matches = (member: SwarmMember, isCoordinator: boolean): boolean => {
    if (!searchActive) return true
    const role = memberRoleLabel(member, t, isCoordinator)
    const haystack = [
      member.name,
      member.role,
      role,
      member.task,
      member.model ?? '',
    ].join('\n').toLocaleLowerCase()
    return haystack.includes(needle)
  }

  const coordinatorVisible = coordinator !== undefined && matches(coordinator, true)
  const filteredWorkers = workers.filter(member => matches(member, false))
  const groupMembers: Record<GroupId, SwarmMember[]> = {
    working: filteredWorkers.filter(member => GROUP_STATUSES.working.includes(member.status)),
    waiting: filteredWorkers.filter(member => GROUP_STATUSES.waiting.includes(member.status)),
    done: filteredWorkers.filter(member => GROUP_STATUSES.done.includes(member.status)),
    other: filteredWorkers.filter(member => GROUP_STATUSES.other.includes(member.status)),
  }
  const anyWorkerMatch = filteredWorkers.length > 0
  const anyMatch = coordinatorVisible || anyWorkerMatch

  const isYou = (member: SwarmMember, isCoordinator: boolean): boolean =>
    viewer.memberId === member.id || (isCoordinator && viewer.kind === 'root')

  // A new focus target clears any active search and opens the collapsed group
  // when the target lives there, so the row can actually be revealed.
  useEffect(() => {
    if (focusMember === undefined) {
      preparedFocusRef.current = undefined
      autoExpandedFocusRef.current = undefined
      scrolledFocusRef.current = undefined
      return
    }
    if (preparedFocusRef.current !== focusMember) {
      preparedFocusRef.current = focusMember
      setQuery('')
    }
    if (autoExpandedFocusRef.current === focusMember) return
    const target = members.find(member => member.name === focusMember)
    if (target === undefined) return
    autoExpandedFocusRef.current = focusMember
    if (target !== coordinator && GROUP_STATUSES.other.includes(target.status)) {
      setShowOther(true)
    }
  }, [focusMember, members, coordinator])

  useEffect(() => {
    if (focusMember === undefined) return
    if (scrolledFocusRef.current === focusMember) return
    const root = rootRef.current
    if (root === null) return
    const row = Array.from(root.querySelectorAll<HTMLElement>('[data-member-row]'))
      .find(element => element.getAttribute('data-member-row') === focusMember)
    if (row === undefined) return
    if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' })
    scrolledFocusRef.current = focusMember
  }, [focusMember, members, query, showOther])

  const supervisor = members.find(m => m.name === 'swarm-leader' && m.role === 'swarm-leader')
  const canManage = (member: SwarmMember) => {
    if (viewer.kind !== 'root' || member.isCoordinator) return false
    if (member === supervisor) return member.status === 'done' || member.status === 'failed'
    return !supervisor || ['working', 'waiting'].includes(supervisor.status)
  }

  const renderRow = (member: SwarmMember, isCoordinator: boolean): ReactNode => (
    <MemberRow
      key={member.id}
      member={member}
      control={canManage(member) ? control : undefined}
      isCoordinator={isCoordinator}
      isYou={isYou(member, isCoordinator)}
      isFocused={focusMember === member.name}
      t={t}
      locale={locale}
      now={now}
      onOpenMember={onOpenMember}
      onOpenMemberAside={onOpenMemberAside}
    />
  )

  const showResults = !searchActive || anyMatch

  return (
    <div className={css.root} ref={rootRef} data-members-view="">
      {hasWorkers && (
        <div className={css.search}>
          <span className={css.searchIcon} aria-hidden="true"><IconSearch size={14} /></span>
          <input
            type="search"
            className={css.searchInput}
            value={query}
            onChange={event => { setQuery(event.currentTarget.value) }}
            placeholder={t('members.search')}
            aria-label={t('members.searchAria')}
            autoComplete="off"
            spellCheck={false}
            data-members-search=""
          />
        </div>
      )}

      {showResults ? (
        <>
          {coordinator !== undefined && coordinatorVisible && (
            <section className={css.coordinatorSection} aria-labelledby={`${uid}-coordinator`} data-member-group="coordinator">
              <div className={css.coordinatorHead}>
                <h2 className={css.groupTitle} id={`${uid}-coordinator`}>{t('members.coordinator')}</h2>
              </div>
              <ul className={css.list}>
                {renderRow(coordinator, true)}
              </ul>
            </section>
          )}

          {(['working', 'waiting', 'done'] as const).map(groupId => {
            const list = groupMembers[groupId]
            if (list.length === 0) return null
            const headingId = `${uid}-${groupId}`
            return (
              <section
                key={groupId}
                className={css.group}
                data-member-group={groupId}
                aria-labelledby={headingId}
              >
                <div className={css.groupHead}>
                  <h2 className={css.groupTitle} id={headingId}>{t(GROUP_TITLE_KEYS[groupId])}</h2>
                  <span className={css.groupCount}>{list.length}</span>
                </div>
                <ul className={css.list}>
                  {list.map(member => renderRow(member, false))}
                </ul>
              </section>
            )
          })}

          {groupMembers.other.length > 0 && (
            <section className={css.group} data-member-group="other">
              <button
                type="button"
                className={css.otherToggle}
                aria-expanded={showOther}
                aria-controls={`${uid}-other`}
                onClick={() => { setShowOther(value => !value) }}
                data-other-toggle=""
              >
                {showOther ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                <span>{t('members.removedToggle', { n: groupMembers.other.length })}</span>
              </button>
              <div id={`${uid}-other`} hidden={!showOther}>
                {showOther && (
                  <ul className={css.list}>
                    {groupMembers.other.map(member => renderRow(member, false))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {!hasWorkers && (
            <div className={css.emptyCard} data-members-empty="roster">
              <h2 className={css.emptyTitle}>{t('members.noMembers')}</h2>
              <p className={css.emptyBody}>{t('members.noMembersBody')}</p>
            </div>
          )}
        </>
      ) : (
        <div className={css.emptyCard} data-members-empty="search">
          <h2 className={css.emptyTitle}>{t('members.empty')}</h2>
          <p className={css.emptyBody}>{t('members.emptyBody')}</p>
        </div>
      )}
    </div>
  )
}
