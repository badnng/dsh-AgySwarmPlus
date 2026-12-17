import { SWARM_API_PREFIX, type SwarmResultItem } from '../shared/protocol.ts'
import type { SwarmT } from './locales.ts'

const name = 'swarm-results'
type Request = { query: string; quoted?: boolean; signal: AbortSignal }
type Selection = { sessionId: string; swarmId: string; title: string }

async function load(params: Record<string, string>, signal: AbortSignal) {
  const response = await fetch(`${SWARM_API_PREFIX}/results?${new URLSearchParams(params)}`, {
    signal, credentials: 'same-origin', headers: { accept: 'application/json' },
  })
  if (!response.ok) return undefined
  return await response.json() as { items?: SwarmResultItem[]; text?: string }
}

/** The draft holds a stable team identifier. Only send-time serialization reads the report. */
export function resultSource(t: SwarmT) {
  const label = (ref: string) => `${t('results.title')} · ${(JSON.parse(ref) as Selection).title}`
  return {
    trigger: '@', name, order: -1, showGroupTitle: false,
    async candidates({ sessionId }: { sessionId: string }, { query, signal, quoted }: Request) {
      if (quoted) return []
      const q = query.replace(/^(?:swarm(?:\s*(?:成果|results))?|成果)[:：]?\s*/i, '')
      const data = await load({ sessionId, q }, signal)
      // Leave ordinary conversations and files within reach on a bare @.
      return (data?.items ?? []).slice(0, query ? 20 : 3).map(({ swarmId, title, goal, updatedAt }) => ({
        name: title, icon: 'session', section: t('results.title'), description: goal,
        hint: new Date(updatedAt).toLocaleString(),
        value: JSON.stringify({ sessionId, swarmId, title }),
      }))
    },
    onPick({ candidate }: { candidate: { value?: string } }) {
      const ref = candidate.value
      if (!ref) return
      return { insert: { source: name, ref, label: label(ref), appearance: 'session', clipboardText: label(ref) } }
    },
    codec: {
      clipboardText: label,
      async serialize(ref: string, signal: AbortSignal) {
        const { sessionId, swarmId } = JSON.parse(ref) as Selection
        const data = await load({ sessionId, swarmId }, signal)
        if (!data?.text) throw new Error(t('results.missing'))
        return data.text
      },
    },
  }
}

export interface ResultTriggers {
  registerSource(source: ReturnType<typeof resultSource>): () => void
}
