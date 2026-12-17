#!/usr/bin/env node
/**
 * Dev-only fixture seeder for visual verification. Writes a realistic swarm
 * into `.test-data` (ignored by git) under the configured test profile key.
 *
 * Usage: node scripts/seed-fixture.mjs [rootSessionId]
 *   rootSessionId defaults to a test session in the workspace; when opening
 *   the test web instance, open that session so the Swarm UI resolves.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import {
  newScreenshotId,
  resolveConfig,
  SwarmStore,
} from '../lib/index.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rootSessionId = process.argv[2] ?? 'session-swarm-demo'
const rootCwd = root
const dataDir = resolve(root, '.test-data', 'swarm-data')
const env = { ...process.env, DSH_PROFILE: 'swarmtest' }
const config = resolveConfig({
  dataDir,
  maxWorkers: 8,
  maxMessageChars: 8000,
  devMode: true,
  maxGraphMessages: 50000,
}, { cwd: rootCwd, env })

rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir, { recursive: true })

let clock = Date.now() - 26 * 60 * 60 * 1000
const store = new SwarmStore(config, { now: () => clock })
const at = (ms) => { clock = ms }
const minute = 60 * 1000
const base = Date.now() - 26 * 60 * 60 * 1000

// ---- minimal PNG encoder (no dependencies) ---------------------------------
function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const name = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([length, name, data, crc])
}
function makePng(width, height, draw) {
  const pixels = Buffer.alloc(width * height * 3)
  const set = (x, y, [r, g, b]) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const i = (y * width + x) * 3
    pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b
  }
  draw({ width, height, set })
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0
    pixels.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
const rect = (set, x, y, w, h, color) => {
  for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) set(xx, yy, color)
}
const circle = (set, cx, cy, r, color) => {
  for (let yy = Math.floor(cy - r); yy <= cy + r; yy += 1) {
    for (let xx = Math.floor(cx - r); xx <= cx + r; xx += 1) {
      if ((xx - cx) ** 2 + (yy - cy) ** 2 <= r * r) set(xx, yy, color)
    }
  }
}
const BG = [16, 19, 23]
const PANEL = [27, 32, 38]
const LINE = [48, 55, 63]
const GREEN = [99, 152, 79]
const AMBER = [201, 151, 46]
const BLUE = [74, 133, 196]
const TEXT = [224, 228, 232]
const MUTED = [130, 140, 150]

function testShot() {
  return makePng(800, 500, ({ set }) => {
    rect(set, 0, 0, 800, 500, BG)
    rect(set, 0, 0, 800, 44, PANEL)
    rect(set, 20, 15, 14, 14, GREEN)
    rect(set, 44, 17, 160, 9, TEXT)
    rect(set, 660, 15, 116, 14, [38, 46, 54])
    rect(set, 30, 64, 740, 400, PANEL)
    rect(set, 30, 64, 740, 1, LINE)
    rect(set, 56, 88, 150, 9, MUTED)
    const rows = [
      ['auth-retry.test.ts', '4 passed', GREEN],
      ['session-refresh.test.ts', '6 passed', GREEN],
      ['concurrent-refresh.test.ts', '3 passed', GREEN],
      ['old-token-cleanup.test.ts', '2 passed', GREEN],
      ['token-refresh.test.ts', '2 passed', GREEN],
    ]
    rows.forEach(([name, result, color], index) => {
      const y = 126 + index * 48
      rect(set, 56, y, 688, 34, [22, 26, 31])
      circle(set, 76, y + 17, 7, color)
      rect(set, 96, y + 12, 240, 9, TEXT)
      rect(set, 620, y + 13, 92, 8, color)
      rect(set, 56, y + 36, 688, 1, [36, 42, 49])
    })
    rect(set, 56, 392, 260, 8, MUTED)
    rect(set, 56, 410, 420, 6, [70, 78, 86])
    rect(set, 56, 430, 90, 16, GREEN)
    rect(set, 162, 430, 64, 16, [48, 55, 63])
  })
}

function diffShot() {
  return makePng(800, 500, ({ set }) => {
    rect(set, 0, 0, 800, 500, BG)
    rect(set, 0, 0, 800, 44, PANEL)
    rect(set, 20, 15, 14, 14, BLUE)
    rect(set, 44, 17, 140, 9, TEXT)
    rect(set, 30, 64, 740, 400, PANEL)
    const lines = [
      [MUTED, 120, 220],
      [GREEN, 260, 420],
      [GREEN, 210, 360],
      [MUTED, 90, 300],
      [[194, 80, 80], 140, 260],
      [GREEN, 240, 380],
      [GREEN, 180, 310],
      [MUTED, 100, 280],
      [[194, 80, 80], 120, 240],
      [GREEN, 220, 360],
      [MUTED, 90, 230],
      [MUTED, 150, 300],
    ]
    lines.forEach(([color, x, w], index) => {
      const y = 90 + index * 28
      rect(set, 56, y, 688, 18, index % 2 === 0 ? [22, 26, 31] : [26, 30, 36])
      rect(set, 68, y + 5, 16, 8, color)
      rect(set, x, y + 5, w, 8, color === MUTED ? [90, 98, 106] : color)
    })
    rect(set, 56, 442, 210, 8, MUTED)
    rect(set, 660, 438, 84, 16, BLUE)
  })
}

// ---- seed -------------------------------------------------------------------
const workers = [
  { name: 'investigator', role: '调查员', task: '复现 401 循环并定位失效的刷新条件', threadId: 'root-cause' },
  { name: 'fixer', role: '实现', task: '在 auth 刷新处加入单飞锁并设置重试上限', threadId: 'fix' },
  { name: 'verifier', role: '验证', task: '补并发刷新/失败恢复/旧 token 清理用例并跑回归', threadId: 'fix' },
  { name: 'reviewer', role: '评审', task: '审查 diff、错误分类与日志脱敏', threadId: 'review' },
  { name: 'scribe', role: '记录', task: '整理变更摘要与残余风险', threadId: 'review' },
]
const plan = {
  goal: {
    title: '修复登录重试',
    line: '定位并发刷新导致的 401 循环，并交付可验证的修复',
  },
  phase: { label: '验证与评审', index: 2, total: 3 },
  threads: [
    { id: 'root-cause', title: '定位失败原因', goal: '复现 401 循环并给出日志证据', tasks: ['investigator'] },
    { id: 'fix', title: '实现并验证修复', goal: '单飞刷新、失败保留、重试上限与回归用例', tasks: ['fixer', 'verifier'] },
    { id: 'review', title: '评审与记录', goal: '风险、错误分类与交付摘要', tasks: ['reviewer', 'scribe'] },
  ],
  tasks: Object.fromEntries(workers.map(worker => [worker.name, worker.task])),
}

at(base)
const { location } = await store.createSwarm({
  rootSessionId,
  rootCwd,
  title: '修复登录重试',
  goal: plan.goal.line,
  workers,
  plan,
  channels: ['review', 'tests'],
})
const loc = { rootSessionId: location.rootSessionId, swarmId: location.swarmId, dir: location.dir }

const post = async (offset, input) => {
  at(base + offset)
  await store.appendMessage(loc, input)
}
const msg = (agent, text, opts = {}) => ({
  agent,
  to: opts.to ?? [],
  broadcast: opts.broadcast ?? false,
  channel: opts.channel ?? 'main',
  text,
  kind: opts.kind ?? 'post',
})

await post(1 * minute, msg('system', 'Swarm 已启动：lead 启动了 5 名成员（investigator、fixer、verifier、reviewer、scribe）', { kind: 'system' }))
await post(2 * minute, msg('lead', '@all 目标：定位登录重试的 401 循环并交付可验证修复。各自按线程推进，结论先发板再回报。', { broadcast: true }))
await post(4 * minute, msg('lead', '@investigator 先复现 401 循环，重点看 token 刷新并发时的 Promise 复用；证据发 #main。', { to: ['investigator'] }))
await post(12 * minute, msg('investigator', '复现完成：\n- 并发 3 个请求同时触发刷新，`refreshPromise` 被清空两次\n- 第二个请求拿到已拒绝的 Promise，直接 401\n\n```\nrefresh#1 -> 401\nrefresh#2 -> reuse rejected promise\n```\n\n建议单飞刷新并保留失败结果直到本轮结束。', { to: ['lead'], kind: 'result' }))
await post(14 * minute, msg('investigator', '@fixer 失败路径在 `packages/auth/refresh.ts:42`：finally 清空早于新请求读取。', { to: ['fixer'] }))
await post(15 * minute, msg('investigator', '@fixer 另注意重试上限：同一请求最多重试 1 次，避免 401 死循环。', { to: ['fixer'] }))
await post(17 * minute, msg('fixer', '@investigator 收到。我先加单飞锁，并把失败 Promise 保留到 refresh 完成后的下一个 microtask；测试稍后交给 verifier。', { to: ['investigator'] }))
await post(19 * minute, msg('investigator', '@all 补充一个边界：刷新接口 5xx 时不要清空 token，否则用户会被登出。', { broadcast: true }))
await post(21 * minute, msg('fixer', '@all 修复已推到分支，改动集中在 auth/refresh.ts 与 auth/retry.ts；请 verifier 先跑用例。', { broadcast: true }))
await post(24 * minute, msg('reviewer', '@fixer 错误分类里 401 仍被当成可重试；刷新失败应返回不可重试并附带原因。', { to: ['fixer'], channel: 'review' }))
await post(28 * minute, msg('fixer', '@reviewer 已改为 `Retry-After`/`refresh_failed` 分类，401 重试上限 1；请复核 #11 对应改动。', { to: ['reviewer'], channel: 'review' }))
await post(30 * minute, msg('reviewer', '评审通过，保留一个风险：旧 token 在刷新失败后未主动清除；已记录在 review.md。', { to: ['lead'], channel: 'review', kind: 'result' }))
await post(32 * minute, msg('scribe', '@all 变更摘要已整理：单飞刷新、失败保留、401 重试上限、4 个新测试；残余风险见 #12。', { broadcast: true }))
await post(33 * minute, msg('scribe', '摘要完成：3 个文件改动，新增 4 个测试，残余风险 1 项（旧 token 清理）。', { to: ['lead'], kind: 'result' }))
await post(35 * minute, msg('lead', '@all 进入验证与评审阶段；修复合入前请确认 verifier 与 reviewer 都通过。', { broadcast: true }))
await post(36 * minute, msg('fixer', '@all 补充回复：旧 token 清理也一并处理，避免刷新失败后残留；需要再跑一遍回归。', { broadcast: true }))
await post(38 * minute, msg('verifier', '@fixer 重跑完成：旧 token 清理用例通过；total 12 passed。', { to: ['fixer'], channel: 'tests' }))
await post(39 * minute, msg('reviewer', '@lead 复核通过，可以合入。', { to: ['lead'], channel: 'review' }))
await post(40 * minute, msg('lead', '@all 感谢，准备收尾。', { broadcast: true }))
await post(98 * minute, msg('lead', '@verifier 请补 3 个用例：并发刷新、刷新失败后恢复、401 不循环；跑 auth 与 session 回归。', { to: ['verifier'], channel: 'tests' }))
await post(106 * minute, msg('verifier', '并发刷新用例通过（3 个请求只触发 1 次 refresh）；正在补刷新失败后恢复。', { channel: 'tests' }))
await post(120 * minute, msg('verifier', '测试结果：\n- auth-retry.test.ts 4 passed\n- session-refresh.test.ts 6 passed\n- 并发刷新只发 1 次 refresh\n- 401 最多重试 1 次\n\n无回归。', { to: ['lead'], channel: 'tests', kind: 'result' }))

// Statuses: 2 done, 2 working, 1 waiting; lead still working. Counts: active=3.
const now = Date.now()
const lastActive = now - 2 * minute
await store.updateMember(loc, 'lead', { status: 'working', model: 'opencode-go/deepseek-v4.1-flash', lastActiveAt: lastActive, lastReadSeq: 22 })
await store.updateMember(loc, 'investigator', { status: 'done', role: '调查员', model: 'opencode-go/deepseek-v4.1-flash', lastActiveAt: now - 50 * minute, lastReadSeq: 9 })
await store.updateMember(loc, 'fixer', { status: 'working', role: '实现', model: 'opencode-go/deepseek-v4.1-flash', lastActiveAt: now - 6 * minute, lastReadSeq: 20 })
await store.updateMember(loc, 'verifier', { status: 'working', role: '验证', model: 'opencode-go/deepseek-v4-flash', lastActiveAt: now - 4 * minute, lastReadSeq: 19 })
await store.updateMember(loc, 'reviewer', { status: 'waiting', role: '评审', model: 'opencode-go/deepseek-v4-pro', lastActiveAt: now - 15 * minute, lastReadSeq: 18 })
await store.updateMember(loc, 'scribe', { status: 'done', role: '记录', model: 'opencode-go/deepseek-v4-flash', lastActiveAt: now - 32 * minute, lastReadSeq: 16 })

// Screenshots: two illustrative frames copied into shots/ (so only ids go on the wire).
const shot1 = newScreenshotId(now - 20 * minute)
const shot2 = newScreenshotId(now - 10 * minute)
await store.transact(loc, (tx) => {
  tx.writeShot(shot1, 'png', testShot())
  tx.addScreenshot({ id: shot1, caption: '回归套件通过：12 passed', seq: tx.state.meta.head, time: now - 20 * minute })
  tx.writeShot(shot2, 'png', diffShot())
  tx.addScreenshot({ id: shot2, caption: '修复 diff：单飞刷新 + 失败保留 + 重试上限', seq: tx.state.meta.head, time: now - 10 * minute })
  tx.addEvent('info', 'fixture seeded for visual verification')
})
await store.addEvent(loc, 'info', 'fixture ready; 22 messages, 5 workers, 2 screenshots')

const state = await store.inspect(loc, snapshot => ({
  swarmId: snapshot.meta.swarmId,
  head: snapshot.meta.head,
  members: snapshot.members.length,
  messages: snapshot.messages.length,
  screenshots: snapshot.meta.screenshots.length,
}))
writeFileSync(resolve(dataDir, 'fixture-summary.json'), JSON.stringify({
  rootSessionId,
  rootCwd,
  dataDir,
  profileKey: config.profileKey,
  ...state,
}, null, 2))
console.log(JSON.stringify({ rootSessionId, rootCwd, dataDir, profileKey: config.profileKey, ...state }, null, 2))
