import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { SWARM_API_PREFIX } from '../shared/protocol.ts'
import { en, zh, type SwarmKey, type SwarmT } from './locales.ts'
import { fetchSwarmMode, swarmModeUrl } from './mode-source.ts'
import { SwarmModeChip, modeRunLabel } from './SwarmModeIndicator.tsx'

function translator(dict: Record<SwarmKey, string>): SwarmT {
  return (key, vars = {}) => {
    let text: string = dict[key]
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value))
    return text
  }
}

const zhT = translator(zh)
const enT = translator(en)
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

describe('SwarmModeChip', () => {
  it('renders the "Swarm 已开启 · 等待分工" composer status chip with accessible exit copy', () => {
    const html = renderToStaticMarkup(<SwarmModeChip t={zhT} />)
    expect(html).toContain('data-swarm-mode="on"')
    expect(html).toContain('Swarm 已开启 · 等待分工')
    expect(html).toContain('aria-label="退出 Swarm 模式"')
    expect(html).toContain('Swarm 模式已开启。并行任务按 Hive 角色设置分配模型。点击退出。')
    expect(html).toContain('<svg')
    expect(html).not.toContain('退出 Swarm 模式失败')
  })

  it('renders English copy, a disabled state while leaving, and an inline exit failure', () => {
    const active = renderToStaticMarkup(<SwarmModeChip t={enT} />)
    expect(active).toContain('Swarm on · Awaiting assignments')
    expect(active).toContain('aria-label="Leave Swarm mode"')

    const leaving = renderToStaticMarkup(<SwarmModeChip t={zhT} leaving />)
    expect(leaving).toContain('disabled=""')

    const failed = renderToStaticMarkup(<SwarmModeChip t={zhT} error="command failed" />)
    expect(failed).toContain('role="status"')
    expect(failed).toContain('title="command failed"')
    expect(failed).toContain('退出 Swarm 模式失败')
  })
})

describe('modeRunLabel', () => {
  const counts = { workers: 3, working: 0, waiting: 0, starting: 0, done: 0, failed: 0, stopped: 0, removed: 0, active: 0 }
  const run = (changes: Partial<typeof counts>) => ({
    createdAt: 10, status: 'active' as const, summary: { counts: { ...counts, ...changes } },
  })
  it('never presents historical members as active for a new activation', () => {
    expect(modeRunLabel(zhT, 11, run({ working: 3 }))).toContain('等待分工')
    expect(modeRunLabel(zhT, undefined, run({ done: 3 }))).toContain('等待分工')
  })
  it('reports only working members and distinguishes partial and terminal failures', () => {
    expect(modeRunLabel(zhT, 10, run({ working: 1, waiting: 1, failed: 1 }))).toBe('Swarm · 1 人运行中 · 1 人失败')
    expect(modeRunLabel(zhT, 10, run({ starting: 3 }))).toContain('3 人启动中')
    expect(modeRunLabel(zhT, 10, run({ waiting: 3 }))).toContain('3 人等待中')
    expect(modeRunLabel(zhT, 10, run({ failed: 3 }))).toBe('Swarm · 3 人失败')
    expect(modeRunLabel(zhT, 10, run({ stopped: 3 }))).toContain('已停止')
    expect(modeRunLabel(zhT, 10, run({ done: 3 }))).toContain('已完成')
  })
})

describe('fetchSwarmMode', () => {
  it('builds a same-origin mode URL with an encoded session id and maps active flags', async () => {
    expect(swarmModeUrl('root-1')).toBe(`${SWARM_API_PREFIX}/mode?sessionId=root-1`)
    expect(swarmModeUrl('a b&c')).toBe(`${SWARM_API_PREFIX}/mode?sessionId=a+b%26c`)

    let requested: string | undefined
    let init: RequestInit | undefined
    globalThis.fetch = (async (input: RequestInfo | URL, options?: RequestInit) => {
      requested = String(input)
      init = options
      return new Response(JSON.stringify({ ok: true, state: 'ready', active: true, entered: true, updatedAt: 12 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch

    const state = await fetchSwarmMode('root-1')
    expect(state).toEqual({ active: true, entered: true, updatedAt: 12 })
    expect(requested).toBe(`${SWARM_API_PREFIX}/mode?sessionId=root-1`)
    expect(init?.method).toBe('GET')
    expect(init?.credentials).toBe('same-origin')
  })

  it('returns undefined for unavailable, malformed, or failing responses instead of inventing active state', async () => {
    globalThis.fetch = (async () => new Response('no', { status: 403 })) as typeof fetch
    expect(await fetchSwarmMode('root-1')).toBeUndefined()

    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch
    expect(await fetchSwarmMode('root-1')).toEqual({ active: false, entered: false })

    globalThis.fetch = (async () => new Response('not json', { status: 200 })) as typeof fetch
    expect(await fetchSwarmMode('root-1')).toBeUndefined()

    globalThis.fetch = (async () => { throw new Error('network down') }) as typeof fetch
    expect(await fetchSwarmMode('root-1')).toBeUndefined()
  })
})
