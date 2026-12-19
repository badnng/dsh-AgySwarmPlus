import type { PostIntent, TeamOptions, TeamPreset } from './shared/protocol.ts'

export function shouldNotify(intent: PostIntent | undefined, channel: string, policy: TeamOptions['communication'] = 'economy') {
  if (policy === 'realtime') return true
  if (intent === undefined) return channel !== 'swarm-temp' // legacy clients
  if (intent === 'milestone') return policy === 'balanced'
  return !['progress', 'ack', 'finding'].includes(intent)
}

/** Only match explicit user requests. Never scan worker tasks, tool results or quoted documents. */
export function namedPreset(text: string, presets: TeamPreset[]) {
  const task = text.trim().normalize('NFC').replace(/^\/swarm\s+/i, '')
  const explicit = /^(?:--preset\s+|(?:请)?(?:使用|采用|调用|用|切换到)?(?:团队)?模板[：:\s]+)(?:[「“"]([^」”"]+)[」”"]|([^\s，,。]+))/u.exec(task)
  if (explicit) return explicit[1] ?? explicit[2]
  const request = task.replace(/^(?:请)?(?:使用|采用|调用|用|切换到)\s*/u, '').replace(/^[「“"]/, '')
  const selected = [...presets].sort((a,b) => b.name.length - a.name.length).find(p =>
    request.toLowerCase().startsWith(p.name.toLowerCase()) &&
    /^(?:[」”"]|团队模板|模板|[\s，,。:：]|$)/u.test(request.slice(p.name.length)))?.name
  if (selected) return selected
  return /^(?:请)?(?:使用|采用|调用|用|切换到)\s*[「“"]?([\p{L}\p{N}_. -]{1,40}?)[」”"]?\s*(?:团队)?模板/u.exec(task)?.[1]?.trim()
}
