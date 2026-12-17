import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveConfig, type ResolvedSwarmConfig } from './config.ts'
import { buildPlan, type SwarmPlan } from './shared/protocol.ts'
import {
  SwarmActiveError,
  SwarmStore,
  withUnread,
  type CreateSwarmInput,
  type SwarmLocation,
} from './store.ts'
import { isScreenshotId, newScreenshotId } from './paths.ts'

const tempDirs: string[] = []

function makeTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agyswarmplus-store-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // best effort
    }
  }
})

function makeConfig(dataDir: string): ResolvedSwarmConfig {
  return resolveConfig({ dataDir }, { env: { DSH_PROFILE: 'test' }, cwd: dataDir, home: dataDir })
}

function makePlan(title: string, goal: string, workers: { name: string; task: string }[]): SwarmPlan {
  return buildPlan({ title, goal, workers })
}

function makeInput(rootSessionId: string, workers: { name: string; task: string }[], overrides: Partial<CreateSwarmInput> = {}): CreateSwarmInput {
  const title = overrides.title ?? 'Test Swarm'
  const goal = overrides.goal ?? 'Verify the store'
  return {
    rootSessionId,
    rootCwd: undefined,
    title,
    goal,
    workers: workers.map(worker => ({ name: worker.name, role: 'worker', task: worker.task })),
    plan: makePlan(title, goal, workers),
    channels: ['review'],
    ...overrides,
  }
}

async function create(store: SwarmStore, rootSessionId = 'root-session-1', workers = [{ name: 'worker-a', task: 'A task' }]) {
  return store.createSwarm(makeInput(rootSessionId, workers))
}

function readJson(file: string): any {
  return JSON.parse(readFileSync(file, 'utf8'))
}

describe('SwarmStore layout and persistence', () => {
  it('creates the documented layout and a root index row', async () => {
    const dataDir = makeTemp()
    const config = makeConfig(dataDir)
    const store = new SwarmStore(config, { now: () => 1_000 })
    const { location, state } = await create(store)

    expect(location.memberId).toBe('lead')
    expect(location.swarmId).toMatch(/^sw-/)
    const absDir = join(store.profileRoot, ...location.dir.split('/'))
    expect(existsSync(join(absDir, 'meta.json'))).toBe(true)
    expect(existsSync(join(absDir, 'members.json'))).toBe(true)
    expect(existsSync(join(absDir, 'board.jsonl'))).toBe(true)
    expect(existsSync(join(absDir, 'events.jsonl'))).toBe(true)
    expect(existsSync(join(absDir, 'shots'))).toBe(true)
    expect(existsSync(join(store.profileRoot, 'session-index.json'))).toBe(true)

    const meta = readJson(join(absDir, 'meta.json'))
    expect(meta).toMatchObject({ version: 1, swarmId: location.swarmId, rootSessionId: 'root-session-1', title: 'Test Swarm', status: 'active', revision: 1, head: 0 })
    expect(meta.channels).toEqual(['main', 'review'])
    expect(meta.plan.goal).toEqual({ title: 'Test Swarm', line: 'Verify the store' })
    const members = readJson(join(absDir, 'members.json')).members
    expect(members[0]).toMatchObject({ name: 'lead', isCoordinator: true, role: 'coordinator', sessionId: 'root-session-1', status: 'working' })
    expect(members[1]).toMatchObject({ name: 'worker-a', role: 'worker', status: 'starting', lastReadSeq: 0 })
    expect(members[1].unread).toBeUndefined()
    expect(state.meta.head).toBe(0)
  })

  it('reloads from disk through a fresh store instance and a fresh index', async () => {
    const dataDir = makeTemp()
    const config = makeConfig(dataDir)
    const store = new SwarmStore(config, { now: () => 2_000 })
    const { location } = await create(store, 'root-reload', [
      { name: 'worker-a', task: 'A task' },
      { name: 'worker-b', task: 'B task' },
    ])
    await store.transact(location, (tx) => {
      tx.appendMessage({ agent: 'lead', to: ['worker-a'], broadcast: false, channel: 'main', text: 'hello', kind: 'post' })
      tx.appendMessage({ agent: 'worker-a', to: ['lead'], broadcast: false, channel: 'review', text: 'done', kind: 'result' })
    })

    const fresh = new SwarmStore(config, { now: () => 2_100 })
    const resolved = await fresh.resolveBySession('root-reload')
    expect(resolved.kind).toBe('ok')
    if (resolved.kind !== 'ok') return
    expect(resolved.state.messages.map(message => [message.seq, message.agent, message.text])).toEqual([[1, 'lead', 'hello'], [2, 'worker-a', 'done']])
    expect(resolved.state.meta.head).toBe(2)
    expect(resolved.state.meta.revision).toBe(2)
    expect((await fresh.resolveRoot('root-reload'))?.location.swarmId).toBe(location.swarmId)
    expect(await fresh.resolveRoot('missing-root')).toBeUndefined()
  })

  it('assigns monotonic seq and bumps revision on every state change', async () => {
    const dataDir = makeTemp()
    let clock = 10_000
    const store = new SwarmStore(makeConfig(dataDir), { now: () => clock })
    const { location } = await create(store, 'root-seq')
    const first = await store.appendMessage(location, { agent: 'lead', to: ['worker-a'], broadcast: false, channel: 'main', text: 'one', kind: 'post' })
    expect(first.message.seq).toBe(1)
    expect(first.head).toBe(1)
    clock = 11_000
    const second = await store.appendMessage(location, { agent: 'worker-a', to: ['lead'], broadcast: false, channel: 'main', text: 'two', kind: 'post' })
    expect(second.message.seq).toBe(2)
    expect(second.message.time).toBe(11_000)
    const state = await store.inspect(location, snapshot => ({ head: snapshot.meta.head, revision: snapshot.meta.revision, updatedAt: snapshot.meta.updatedAt }))
    expect(state).toEqual({ head: 2, revision: 3, updatedAt: 11_000 })

    const board = readFileSync(join(store.profileRoot, ...location.dir.split('/'), 'board.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    expect(board.map((message: any) => message.seq)).toEqual([1, 2])
  })

  it('tolerates a truncated final board line and never loses existing lines', async () => {
    const dataDir = makeTemp()
    const config = makeConfig(dataDir)
    const store = new SwarmStore(config, { now: () => 3_000 })
    const { location } = await create(store, 'root-torn')
    await store.appendMessage(location, { agent: 'lead', to: [], broadcast: false, channel: 'main', text: 'first', kind: 'post' })
    const boardFile = join(store.profileRoot, ...location.dir.split('/'), 'board.jsonl')
    const goodLine = readFileSync(boardFile, 'utf8')
    // Simulate a crash mid-append: a torn second message with no trailing newline.
    appendFileSync(boardFile, '{"seq":2,"agent":"lead","to":[],"broadcast":false,"cha')

    const fresh = new SwarmStore(config, { now: () => 3_100 })
    const resolved = await fresh.resolveBySession('root-torn')
    expect(resolved.kind).toBe('ok')
    if (resolved.kind !== 'ok') return
    expect(resolved.state.messages.map(message => message.text)).toEqual(['first'])
    expect(resolved.state.meta.head).toBe(1)

    // The next append must start on a fresh line; the torn bytes remain intact.
    const next = await fresh.appendMessage(location, { agent: 'lead', to: [], broadcast: false, channel: 'main', text: 'second', kind: 'post' })
    expect(next.message.seq).toBe(2)
    const raw = readFileSync(boardFile, 'utf8')
    expect(raw.startsWith(goodLine)).toBe(true)
    expect(raw).toContain('{"seq":2,"agent":"lead","to":[],"broadcast":false,"cha\n{"seq":2,"agent":"lead"')
    expect(raw.endsWith('\n')).toBe(true)

    const again = new SwarmStore(config, { now: () => 3_200 })
    const reread = await again.resolveBySession('root-torn')
    expect(reread.kind).toBe('ok')
    if (reread.kind !== 'ok') return
    expect(reread.state.messages.map(message => [message.seq, message.text])).toEqual([[1, 'first'], [2, 'second']])
    expect(reread.state.meta.head).toBe(2)
  })

  it('reconciles a meta.head that lags the board and keeps the board authoritative', async () => {
    const dataDir = makeTemp()
    const config = makeConfig(dataDir)
    const store = new SwarmStore(config, { now: () => 4_000 })
    const { location } = await create(store, 'root-head')
    await store.appendMessage(location, { agent: 'lead', to: [], broadcast: false, channel: 'main', text: 'm1', kind: 'post' })
    const absDir = join(store.profileRoot, ...location.dir.split('/'))
    const meta = readJson(join(absDir, 'meta.json'))
    meta.head = 0
    writeFileSync(join(absDir, 'meta.json'), JSON.stringify(meta), 'utf8')

    const fresh = new SwarmStore(config, { now: () => 4_100 })
    const resolved = await fresh.resolveBySession('root-head')
    expect(resolved.kind).toBe('ok')
    if (resolved.kind !== 'ok') return
    expect(resolved.state.meta.head).toBe(1)
    expect(resolved.state.meta.revision).toBe(meta.revision + 1)
  })
})

describe('active swarm protection and archiving', () => {
  it('rejects a new swarm while the current one has active members', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 5_000 })
    const { location } = await create(store, 'root-archive', [{ name: 'worker-a', task: 'A' }, { name: 'worker-b', task: 'B' }])
    await expect(create(store, 'root-archive', [{ name: 'worker-c', task: 'C' }])).rejects.toBeInstanceOf(SwarmActiveError)
    try {
      await create(store, 'root-archive', [{ name: 'worker-c', task: 'C' }])
    } catch (error) {
      expect((error as SwarmActiveError).activeNames).toEqual(['worker-a', 'worker-b'])
    }
    // Still the original swarm.
    expect((await store.resolveRoot('root-archive'))?.location.swarmId).toBe(location.swarmId)
  })

  it('archives the old swarm as completed and points the index at the new one', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 6_000 })
    const first = await create(store, 'root-archive2', [{ name: 'worker-a', task: 'A' }])
    await store.transact(first.location, (tx) => {
      tx.updateMember('worker-a', { status: 'done' })
    })
    const second = await create(store, 'root-archive2', [{ name: 'worker-b', task: 'B' }])
    expect(second.location.swarmId).not.toBe(first.location.swarmId)
    expect((await store.resolveRoot('root-archive2'))?.location.swarmId).toBe(second.location.swarmId)

    const old = await store.inspect(first.location, snapshot => ({
      status: snapshot.meta.status,
      coordinator: snapshot.members.find(member => member.isCoordinator)?.status,
    }))
    expect(old).toEqual({ status: 'completed', coordinator: 'done' })
    // The old directory is left in place and still readable.
    const oldResolved = await store.resolveBySession('root-archive2')
    expect(oldResolved.kind).toBe('ok')

    // Binding a child session to the archived location is refused while the new
    // swarm is current.
    const bound = await store.bindMemberSession(first.location, 'worker-a', 'child-old')
    expect(bound).toBe(false)
    const boundNew = await store.bindMemberSession(second.location, 'worker-b', 'child-new')
    expect(boundNew).toBe(true)
  })

  it('allows a new swarm after the old one is stopped', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 7_000 })
    const first = await create(store, 'root-stop-archive', [{ name: 'worker-a', task: 'A' }])
    await store.transact(first.location, (tx) => {
      tx.setStatus('stopped')
      tx.updateMember('worker-a', { status: 'stopped' })
    })
    const second = await create(store, 'root-stop-archive', [{ name: 'worker-b', task: 'B' }])
    expect(second.location.swarmId).not.toBe(first.location.swarmId)
    const old = await store.inspect(first.location, snapshot => snapshot.meta.status)
    expect(old).toBe('stopped')
  })
})

describe('session index', () => {
  it('resolves member child sessions to the same swarm', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 8_000 })
    const { location } = await create(store, 'root-child', [
      { name: 'worker-a', task: 'A' },
      { name: 'worker-b', task: 'B' },
    ])
    expect(await store.bindMemberSession(location, 'worker-a', 'child-a')).toBe(true)
    expect(await store.bindMemberSession(location, 'worker-b', 'child-b')).toBe(true)
    const resolved = await store.resolveBySession('child-a')
    expect(resolved.kind).toBe('ok')
    if (resolved.kind !== 'ok') return
    expect(resolved.location).toMatchObject({ rootSessionId: 'root-child', swarmId: location.swarmId, memberId: 'worker-a', dir: location.dir })
    const root = await store.resolveBySession('root-child')
    expect(root.kind).toBe('ok')
    if (root.kind !== 'ok') return
    expect(root.location.dir).toBe(resolved.location.dir)
    expect(await store.resolveBySession('unrelated')).toEqual({ kind: 'none' })
  })

  it('treats a missing swarm directory as missing instead of leaking', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 9_000 })
    const { location } = await create(store, 'root-missing')
    rmSync(join(store.profileRoot, ...location.dir.split('/')), { recursive: true, force: true })
    const fresh = new SwarmStore(makeConfig(dataDir), { now: () => 9_100 })
    const resolved = await fresh.resolveBySession('root-missing')
    expect(resolved.kind).toBe('missing')
    expect(await fresh.resolveRoot('root-missing')).toBeUndefined()
  })

  it('ignores traversal entries in a corrupted index', async () => {
    const dataDir = makeTemp()
    const config = makeConfig(dataDir)
    const store = new SwarmStore(config, { now: () => 10_000 })
    await create(store, 'root-good')
    const indexPath = join(store.profileRoot, 'session-index.json')
    const index = JSON.parse(readFileSync(indexPath, 'utf8'))
    index.sessions['root-evil'] = { rootSessionId: 'root-evil', swarmId: index.sessions['root-good'].swarmId, dir: '../../outside', memberId: 'lead', createdAt: 1 }
    writeFileSync(indexPath, JSON.stringify(index), 'utf8')
    const fresh = new SwarmStore(config, { now: () => 10_100 })
    expect(await fresh.resolveBySession('root-evil')).toEqual({ kind: 'none' })
  })
})

describe('history, search, graph', () => {
  async function seeded() {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 11_000 })
    const { location } = await create(store, 'root-pages', [
      { name: 'worker-a', task: 'A' },
      { name: 'worker-b', task: 'B' },
    ])
    for (let index = 1; index <= 12; index += 1) {
      const agent = index % 3 === 0 ? 'worker-a' : index % 3 === 1 ? 'lead' : 'worker-b'
      const to = index % 4 === 0 ? ['worker-a'] : index % 4 === 1 ? ['lead'] : []
      await store.appendMessage(location, {
        agent,
        to,
        broadcast: index % 5 === 0,
        channel: index % 2 === 0 ? 'review' : 'main',
        text: index === 7 ? 'Needle in the HAYSTACK' : `message number ${index}`,
        kind: index === 9 ? 'system' : 'post',
      })
    }
    return { store, location }
  }

  it('pages history with an exclusive before cursor', async () => {
    const { store, location } = await seeded()
    const all = await store.readHistory(location)
    expect(all.messages.map(message => message.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(all.hasMore).toBe(false)
    expect(all.earliestLoadedSeq).toBe(1)
    expect(all.head).toBe(12)

    const page = await store.readHistory(location, { before: 8, limit: 3 })
    expect(page.messages.map(message => message.seq)).toEqual([5, 6, 7])
    expect(page.hasMore).toBe(true)
    expect(page.earliestLoadedSeq).toBe(5)

    const first = await store.readHistory(location, { before: 4, limit: 10 })
    expect(first.messages.map(message => message.seq)).toEqual([1, 2, 3])
    expect(first.hasMore).toBe(false)
    expect(first.earliestLoadedSeq).toBe(1)

    expect((await store.readHistory(location, { before: 1, limit: 10 })).messages).toEqual([])
    expect((await store.readHistory(location, { before: 0, limit: 10 })).messages).toEqual([])
    // before beyond head+1 is clamped to head+1; a limit above the cap is clamped to 500.
    const clamped = await store.readHistory(location, { before: 9_999, limit: 5 })
    expect(clamped.messages.map(message => message.seq)).toEqual([8, 9, 10, 11, 12])
    expect(clamped.earliestLoadedSeq).toBe(8)
    expect(clamped.hasMore).toBe(true)
    const capped = await store.readHistory(location, { limit: 5_000 })
    expect(capped.messages).toHaveLength(12)
  })

  it('searches the whole board case-insensitively and returns newest matches oldest-first', async () => {
    const { store, location } = await seeded()
    const all = await store.searchBoard(location, 'haystack')
    expect(all.total).toBe(1)
    expect(all.truncated).toBe(false)
    expect(all.messages.map(message => message.seq)).toEqual([7])
    expect(all.head).toBe(12)

    // Sender, channel, and recipient fields participate in the match.
    const leadPosts = await store.searchBoard(location, 'lead')
    expect(leadPosts.total).toBeGreaterThan(0)
    for (const message of leadPosts.messages) {
      expect(JSON.stringify(message).toLowerCase()).toContain('lead')
    }
    const review = await store.searchBoard(location, 'review')
    expect(review.total).toBeGreaterThan(0)
    expect(review.messages.every(message => message.channel === 'review' || message.to.includes('review') || message.agent === 'review')).toBe(true)

    // Newest `limit` matches, returned in ascending seq order.
    const limited = await store.searchBoard(location, 'message', 3)
    expect(limited.messages.map(message => message.seq)).toEqual([10, 11, 12])
    expect(limited.total).toBe(11)
    expect(limited.truncated).toBe(true)
    const none = await store.searchBoard(location, 'definitely-absent-token')
    expect(none.total).toBe(0)
    expect(none.messages).toEqual([])
  })

  it('returns graph metadata with a cap and completeness flag', async () => {
    const { store, location } = await seeded()
    const full = await store.readGraph(location, 50)
    expect(full.complete).toBe(true)
    expect(full.messages.map(message => message.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(full.fromSeq).toBe(1)
    expect(full.toSeq).toBe(12)
    expect(full.messages[8]).toMatchObject({ seq: 9, kind: 'system' })

    const capped = await store.readGraph(location, 4)
    expect(capped.complete).toBe(false)
    expect(capped.messages.map(message => message.seq)).toEqual([9, 10, 11, 12])
    expect(capped.fromSeq).toBe(9)
    expect(capped.toSeq).toBe(12)
    expect(capped.head).toBe(12)
  })
})

describe('addressed inbox and unread', () => {
  it('delivers only addressed messages, advances the cursor, and computes unread', async () => {
    const dataDir = makeTemp()
    let clock = 20_000
    const store = new SwarmStore(makeConfig(dataDir), { now: () => clock })
    const { location } = await create(store, 'root-inbox', [
      { name: 'worker-a', task: 'A' },
      { name: 'worker-b', task: 'B' },
    ])
    await store.transact(location, (tx) => {
      tx.appendMessage({ agent: 'lead', to: ['worker-a'], broadcast: false, channel: 'main', text: 'for a only', kind: 'post' })
      tx.appendMessage({ agent: 'lead', to: [], broadcast: true, channel: 'main', text: 'broadcast to all', kind: 'post' })
      tx.appendMessage({ agent: 'worker-b', to: ['lead'], broadcast: false, channel: 'main', text: 'for lead only', kind: 'post' })
      tx.appendMessage({ agent: 'worker-b', to: [], broadcast: true, channel: 'main', text: 'b to all', kind: 'post' })
      tx.appendMessage({ agent: 'worker-a', to: [], broadcast: false, channel: 'main', text: 'a unaddressed', kind: 'post' })
      tx.appendMessage({ agent: 'system', to: [], broadcast: false, channel: 'main', text: 'system note', kind: 'system' })
    })
    const before = await store.inspect(location, state => withUnread(state.members, state.messages))
    // worker-a: lead direct + lead broadcast + worker-b broadcast.
    expect(before.find(member => member.name === 'worker-a')?.unread).toBe(3)
    // worker-b: lead broadcast only (own posts are never addressed to self).
    expect(before.find(member => member.name === 'worker-b')?.unread).toBe(1)
    // lead: worker-b direct + worker-b broadcast.
    expect(before.find(member => member.name === 'lead')?.unread).toBe(2)

    clock = 21_000
    const readByA = await store.readAddressed(location, 'worker-a', 10)
    expect(readByA?.messages.map(message => message.text)).toEqual(['for a only', 'broadcast to all', 'b to all'])
    expect(readByA?.readThrough).toBe(6)
    expect(readByA?.counts).toEqual({ total: 3, returned: 3, remaining: 0 })

    const again = await store.readAddressed(location, 'worker-a', 10)
    expect(again?.messages).toEqual([])
    expect(again?.readThrough).toBe(6)

    const after = await store.inspect(location, state => withUnread(state.members, state.messages))
    expect(after.find(member => member.name === 'worker-a')?.unread).toBe(0)
    expect(after.find(member => member.name === 'worker-a')?.lastReadSeq).toBe(6)
    expect(after.find(member => member.name === 'lead')?.unread).toBe(2)
    expect(await store.readAddressed(location, 'nobody', 10)).toBeUndefined()
  })

  it('pages addressed messages and only advances to the last returned seq when more remain', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 30_000 })
    const { location } = await create(store, 'root-inbox-page', [{ name: 'worker-a', task: 'A' }])
    await store.transact(location, (tx) => {
      for (let index = 0; index < 5; index += 1) {
        tx.appendMessage({ agent: 'lead', to: ['worker-a'], broadcast: false, channel: 'main', text: `msg ${index}`, kind: 'post' })
      }
    })
    const first = await store.readAddressed(location, 'worker-a', 2)
    expect(first?.messages.map(message => message.seq)).toEqual([1, 2])
    expect(first?.readThrough).toBe(2)
    expect(first?.counts).toEqual({ total: 5, returned: 2, remaining: 3 })
    const second = await store.readAddressed(location, 'worker-a', 2)
    expect(second?.messages.map(message => message.seq)).toEqual([3, 4])
    expect(second?.readThrough).toBe(4)
    const third = await store.readAddressed(location, 'worker-a', 2)
    expect(third?.messages.map(message => message.seq)).toEqual([5])
    expect(third?.readThrough).toBe(5) // head
    expect(third?.counts).toEqual({ total: 1, returned: 1, remaining: 0 })
  })
})

describe('screenshots and diagnostics', () => {
  it('stores copied screenshot bytes and reads them back by id', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 40_000 })
    const { location } = await create(store, 'root-shots')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    const id = newScreenshotId(40_000)
    expect(isScreenshotId(id)).toBe(true)
    await store.transact(location, (tx) => {
      tx.writeShot(id, 'png', png)
      tx.addScreenshot({ id, caption: 'home', seq: tx.state.meta.head, time: tx.now })
    })
    const read = await store.readScreenshot(location, id)
    expect(read?.contentType).toBe('image/png')
    expect(read?.bytes.equals(png)).toBe(true)
    expect(await store.readScreenshot(location, newScreenshotId(1))).toBeUndefined()
    expect(await store.readScreenshot(location, '../meta.json')).toBeUndefined()
  })

  it('rolls back copied screenshot files when a transaction throws', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 41_000 })
    const { location } = await create(store, 'root-shot-rollback')
    const id = newScreenshotId(41_000)
    const absDir = join(store.profileRoot, ...location.dir.split('/'))
    await expect(store.transact(location, (tx) => {
      tx.writeShot(id, 'png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(existsSync(join(absDir, 'shots', `${id}.png`))).toBe(false)
    // In-memory state was discarded; the stored swarm is still usable.
    expect((await store.resolveBySession('root-shot-rollback')).kind).toBe('ok')
  })

  it('appends diagnostics events and keeps them bounded', async () => {
    const dataDir = makeTemp()
    const store = new SwarmStore(makeConfig(dataDir), { now: () => 42_000 })
    const { location } = await create(store, 'root-events')
    await store.addEvent(location, 'note', 'hello\u0000 world')
    await store.transact(location, (tx) => {
      tx.addEvent('start', 'started')
    })
    const events = await store.readEvents(location, 10)
    expect(events.map(event => [event.kind, event.text])).toEqual([['note', 'hello world'], ['start', 'started']])
  })
})
