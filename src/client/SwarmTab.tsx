/** Right-Sidebar Swarm tab body: binds session params to the shared store. */
import { useEffect, type ReactNode } from 'react'
import type { SwarmOpenParams } from '../shared/protocol.ts'
import type { SwarmMember } from '../shared/protocol.ts'
import type { SwarmT } from './locales.ts'
import {
  debugFlagEnabled,
  memberParentSessionId,
  subagentChatAddress,
  useSwarmSession,
} from './state.ts'
import { SwarmPane } from './SwarmPane.tsx'
import type { SwarmTabProps } from './swarm-tab.ts'

/** Body rendered by the right Sidebar for the `dsh-agyswarmplus/swarm` tab. */
export function SwarmTab({
  sessionId, useTabInfo, t, openMain, getLocale,
}: SwarmTabProps): ReactNode {
  const { tab } = useTabInfo()
  const params = (tab.navigation.params ?? {}) as SwarmOpenParams
  const debugRequested = params.debug === true || debugFlagEnabled()
  const { state, store } = useSwarmSession(sessionId, tab.visible)

  useEffect(() => {
    const dispose = tab.actions.bindCommands({
      refresh: () => { void store.refresh() },
    })
    return dispose
  }, [tab.actions, store])

  const openMember = (member: SwarmMember, aside = false): void => {
    if (!state.core || !member.sessionId) return
    const parent = memberParentSessionId(state.core, member)
    if (!parent) return
    if (!aside && openMain(parent, member.sessionId)) return
    try {
      tab.actions.openResource(subagentChatAddress(parent, member.sessionId), { preferNewPane: true })
    } catch {
      // The subagentchat resource provider may be absent in a reduced profile.
    }
  }

  const translate = t as unknown as SwarmT
  return (
    <SwarmPane
      key={sessionId}
      sessionId={sessionId}
      state={state}
      store={store}
      t={translate}
      locale={getLocale()}
      navigationRevision={tab.navigation.revision ?? 0}
      initialTab={params.tab}
      initialFocusMember={params.focusMember}
      debugRequested={debugRequested}
      onOpenMember={openMember}
      onOpenMemberAside={member => openMember(member, true)}
    />
  )
}
