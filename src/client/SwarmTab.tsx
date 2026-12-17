/** Right-Sidebar Swarm tab body: binds session params to the shared store. */
import { useEffect, type ReactNode } from 'react'
import type { SwarmOpenParams } from '../shared/protocol.ts'
import type { SwarmMember } from '../shared/protocol.ts'
import type { SwarmT } from './locales.ts'
import {
  debugFlagEnabled,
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

  const openAside = (member: SwarmMember): void => {
    if (member.sessionId === undefined) return
    const root = state.core?.rootSessionId
    if (root === undefined) return
    try {
      tab.actions.openResource(subagentChatAddress(root, member.sessionId), { preferNewPane: true })
    } catch {
      // The subagentchat resource provider may be absent in a reduced profile.
    }
  }

  const openMember = (member: SwarmMember): void => {
    if (member.sessionId === undefined) return
    const root = state.core?.rootSessionId
    if (root === undefined) return
    if (openMain(root, member.sessionId)) return
    openAside(member)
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
      onOpenMemberAside={openAside}
    />
  )
}
