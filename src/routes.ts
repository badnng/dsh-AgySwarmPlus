/**
 * Same-origin HTTP routes for the Swarm Web UI.
 *
 * One `prefix` route at `/api/dsh-swarm` (registered with `auth: 'required'`)
 * handles `/snapshot`, `/history`, `/search`, `/graph`, `/screenshot`, and the
 * role-model settings (`GET`/`PUT /settings`).
 * Authorization is layered:
 *   1. the webserver admits only an authenticated Peer (`auth: 'required'`);
 *   2. this handler accepts only a live `owner` principal (local single-user
 *      deployment; non-owner/remote Peers fail closed);
 *   3. the service resolves the requested session through the server-owned
 *      session index and member roster, so an arbitrary session id cannot read
 *      another swarm and unknown ids receive `forbidden` with no data.
 *
 * Read endpoints accept only GET. PUT /settings and POST /control
 * additionally require a same-origin check plus a custom
 * `x-dsh-swarm-action` header (a cross-origin page cannot send
 * it without a CORS preflight, which this server does not grant). Every
 * response is `Cache-Control: no-store`; errors use
 * `{ok:false,error:{code,message}}`; no absolute paths, cwd, or env values are
 * ever included.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import {
  HISTORY_PAGE_LIMIT,
  SEARCH_LIMIT,
  SWARM_API_PREFIX,
  SWARM_PROTOCOL_VERSION,
} from './shared/protocol.ts'
import { isScreenshotId } from './paths.ts'
import type { ReadyAccess, ServiceAccess, SwarmService } from './service.ts'
import type { SwarmModeSnapshot } from './mode.ts'
import {
  SwarmModelCatalogUnavailableError,
  SwarmSettingsInvalidError,
  type SwarmSettingsService,
} from './settings.ts'

/** Maximum history page size accepted by the API (hard cap; larger limits clamp). */
export const MAX_HISTORY_PAGE = 500

/** Maximum search query length in characters. */
export const MAX_SEARCH_QUERY = 200

/** Maximum request body accepted for PUT /settings. */
export const MAX_SETTINGS_BODY_BYTES = 128 * 1024

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
} as const

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}): void {
  if (res.headersSent) {
    try {
      res.end()
    } catch {
      // response already gone
    }
    return
  }
  res.writeHead(status, { ...JSON_HEADERS, ...extraHeaders })
  res.end(JSON.stringify(body))
}

function sendError(res: ServerResponse, status: number, code: string, message: string, extraHeaders: Record<string, string> = {}): void {
  sendJson(res, status, { ok: false, error: { code, message } }, extraHeaders)
}

/** Response for an authenticated non-owner peer, or an absent/aborted Peer. */
function sendOwnerForbidden(res: ServerResponse): void {
  sendJson(res, 403, { state: 'forbidden', sessionId: '', message: 'Host owner access is required' })
}

function sendAccessError(res: ServerResponse, access: Exclude<ServiceAccess, ReadyAccess>): void {
  if (access.state === 'no-swarm') {
    sendError(res, 404, 'no-swarm', 'No swarm is associated with this session')
    return
  }
  sendError(res, 403, 'forbidden', access.message)
}

/** Parse a decimal non-negative integer query parameter; absent means undefined. */
function parseIntegerParam(raw: string | null, field: string): { ok: true; value: number | undefined } | { ok: false; message: string } {
  if (raw === null) return { ok: true, value: undefined }
  const trimmed = raw.trim()
  if (!/^\d{1,12}$/.test(trimmed)) return { ok: false, message: `${field} 必须是非负整数` }
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value)) return { ok: false, message: `${field} 超出可用范围` }
  return { ok: true, value }
}

function readSessionParam(params: URLSearchParams): { ok: true; sessionId: string } | { ok: false; message: string } {
  const raw = params.get('sessionId')
  if (raw === null) return { ok: false, message: 'sessionId 是必填参数' }
  const sessionId = raw.trim()
  if (sessionId.length === 0) return { ok: false, message: 'sessionId 不能为空' }
  if (sessionId.length > 200) return { ok: false, message: 'sessionId 过长' }
  return { ok: true, sessionId }
}

function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (origin === undefined) return true
  const host = req.headers.host
  if (host === undefined) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

type JsonBodyResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly status: number; readonly code: string; readonly message: string }

/** Read a bounded JSON request body; oversized bodies are rejected, not buffered. */
function readJsonBody(req: IncomingMessage, limit: number): Promise<JsonBodyResult> {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length'] ?? '')
    if (Number.isFinite(declared) && declared > limit) {
      req.resume()
      resolve({ ok: false, status: 413, code: 'payload-too-large', message: `请求体超过 ${limit} 字节上限` })
      return
    }
    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    const finish = (result: JsonBodyResult): void => {
      if (settled) return
      settled = true
      resolve(result)
    }
    req.on('data', (chunk: Buffer | string) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) {
        req.resume()
        finish({ ok: false, status: 413, code: 'payload-too-large', message: `请求体超过 ${limit} 字节上限` })
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      if (settled) return
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim().length === 0) {
        finish({ ok: false, status: 400, code: 'invalid-body', message: '请求体不能为空' })
        return
      }
      try {
        finish({ ok: true, value: JSON.parse(text) as unknown })
      } catch {
        finish({ ok: false, status: 400, code: 'invalid-body', message: '请求体必须是合法 JSON' })
      }
    })
    req.on('aborted', () => {
      finish({ ok: false, status: 400, code: 'aborted', message: '请求被中断' })
    })
    req.on('error', () => {
      finish({ ok: false, status: 400, code: 'invalid-body', message: '读取请求体失败' })
    })
  })
}

/**
 * Build the single prefix route for the swarm API. The handler dispatches on
 * the pathname under {@link SWARM_API_PREFIX}; unknown subpaths answer 404.
 */
export function makeSwarmRoute(
  service: SwarmService,
  settings?: SwarmSettingsService,
  mode?: { read(sessionId: string): SwarmModeSnapshot },
): WebRoute {
  async function handle(req: IncomingMessage, res: ServerResponse, peer: { readonly signal?: AbortSignal; readonly principal?: { readonly kind?: string } } | undefined): Promise<void> {
    // Authorization first: only a live owner Peer may touch any swarm endpoint.
    if (peer === undefined || peer.signal?.aborted === true || peer.principal?.kind !== 'owner') {
      sendOwnerForbidden(res)
      return
    }

    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      sendError(res, 400, 'invalid-parameter', '请求 URL 无法解析')
      return
    }
    const pathname = url.pathname
    const params = url.searchParams
    const isSettingsPath = pathname === `${SWARM_API_PREFIX}/settings`
    if (pathname === SWARM_API_PREFIX + '/control') {
      if (req.method !== 'POST') return sendError(res, 405, 'method-not-allowed', 'POST required')
      if (!isSameOrigin(req) || req.headers['x-dsh-swarm-action'] !== 'control' ||
        !String(req.headers['content-type']).toLowerCase().startsWith('application/json')) {
        return sendError(res, 403, 'forbidden', 'Same-origin control request required')
      }
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const access = await service.access(session.sessionId)
      if (access.state !== 'ready' || access.location.rootSessionId !== session.sessionId) {
        return sendError(res, 403, 'forbidden', 'Only the root session can manage workers')
      }
      const parsed = await readJsonBody(req, 20000)
      if (!parsed.ok) return sendError(res, parsed.status, parsed.code, parsed.message)
      const input = parsed.value as import('./service.ts').ControlInput & { swarmId: string }
      if (typeof input?.swarmId !== 'string' || typeof input.member !== 'string' || typeof input.action !== 'string') {
        return sendError(res, 400, 'invalid-parameter', 'Member, swarmId and action required')
      }
      try {
        return sendJson(res, 200, await service.controlFromWeb(session.sessionId, input.swarmId, input))
      } catch (error) {
        return sendError(res, 409, 'conflict', error instanceof Error ? error.message : 'Control failed')
      }
    }
    const isModePath = pathname === `${SWARM_API_PREFIX}/mode`
    if (req.method !== 'GET' && !(isSettingsPath && req.method === 'PUT')) {
      sendError(res, 405, 'method-not-allowed', isSettingsPath ? 'Only GET and PUT are supported' : 'Only GET is supported', {
        allow: isSettingsPath ? 'GET, PUT' : 'GET',
      })
      return
    }

    if (pathname === `${SWARM_API_PREFIX}/results`) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const access = await service.access(session.sessionId)
      if (access.state === 'forbidden') return sendError(res, 403, 'forbidden', access.message)
      const id = params.get('swarmId')
      if (id !== null) {
        const text = await service.resultReference(id)
        if (!text) return sendError(res, 404, 'not-found', 'Swarm 成果已不可用')
        return sendJson(res, 200, { text })
      }
      return sendJson(res, 200, { items: await service.store.listResults((params.get('q') ?? '').slice(0, 200)) })
    }

    if (isModePath) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      if (mode === undefined) {
        return sendError(res, 503, 'mode-unavailable', 'Host Swarm mode service is unavailable')
      }
      const access = await service.access(session.sessionId)
      if (access.state === 'forbidden') return sendError(res, 403, 'forbidden', access.message)
      const rootSessionId = access.state === 'ready' ? access.location.rootSessionId : session.sessionId
      const state = mode.read(rootSessionId)
      sendJson(res, 200, {
        ok: true,
        state: 'ready',
        sessionId: session.sessionId,
        rootSessionId,
        active: state.active,
        entered: state.entered,
        ...(state.updatedAt === undefined ? {} : { updatedAt: state.updatedAt }),
      })
      return
    }

    if (isSettingsPath) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const access = await service.access(session.sessionId)
      if (access.state === 'forbidden') return sendError(res, 403, 'forbidden', access.message)
      const rootSessionId = access.state === 'ready' ? access.location.rootSessionId : session.sessionId
      if (settings === undefined) {
        return sendError(res, 503, 'settings-unavailable', 'Host role-model settings service is unavailable')
      }
      if (req.method === 'GET') {
        const body = await settings.snapshot(session.sessionId, rootSessionId)
        sendJson(res, 200, body)
        return
      }
      // PUT: same-origin + explicit action header + JSON content type.
      if (!isSameOrigin(req) || req.headers['x-dsh-swarm-action'] !== 'save-settings') {
        return sendError(res, 403, 'forbidden', 'Settings changes require a same-origin request with the save-settings action header')
      }
      const contentType = String(req.headers['content-type'] ?? '').toLocaleLowerCase()
      if (!contentType.startsWith('application/json')) {
        return sendError(res, 415, 'unsupported-media-type', 'Content-Type must be application/json')
      }
      const parsed = await readJsonBody(req, MAX_SETTINGS_BODY_BYTES)
      if (!parsed.ok) return sendError(res, parsed.status, parsed.code, parsed.message)
      if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
        return sendError(res, 400, 'invalid-parameter', '请求体必须是 { roles: {...} } 对象')
      }
      const rawRoles = (parsed.value as { roles?: unknown }).roles
      if (rawRoles === undefined || rawRoles === null) {
        return sendError(res, 400, 'invalid-parameter', 'roles 是必填字段')
      }
      try {
        const body = await settings.save(session.sessionId, rootSessionId, rawRoles, parsed.value)
        sendJson(res, 200, body)
      } catch (error) {
        if (error instanceof SwarmSettingsInvalidError) {
          return sendError(res, 400, 'invalid-settings', error.issues.join('；'))
        }
        if (error instanceof SwarmModelCatalogUnavailableError) {
          return sendError(res, 503, 'catalog-unavailable', error.message)
        }
        throw error
      }
      return
    }

    if (pathname === `${SWARM_API_PREFIX}/snapshot`) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const sinceParam = parseIntegerParam(params.get('since'), 'since')
      if (!sinceParam.ok) return sendError(res, 400, 'invalid-parameter', sinceParam.message)
      let etag: string | undefined
      const etagRaw = params.get('etag')
      if (etagRaw !== null) {
        const candidate = etagRaw.trim()
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(candidate)) {
          return sendError(res, 400, 'invalid-parameter', 'etag 格式非法')
        }
        etag = candidate
      }
      const body = await service.snapshot(session.sessionId, { since: sinceParam.value, etag })
      // `forbidden` is a protocol state with its own body shape; all other
      // snapshot states are 200 JSON documents.
      sendJson(res, body.state === 'forbidden' ? 403 : 200, body)
      return
    }

    if (pathname === `${SWARM_API_PREFIX}/history`) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const beforeParam = parseIntegerParam(params.get('before'), 'before')
      if (!beforeParam.ok) return sendError(res, 400, 'invalid-parameter', beforeParam.message)
      const limitParam = parseIntegerParam(params.get('limit'), 'limit')
      if (!limitParam.ok) return sendError(res, 400, 'invalid-parameter', limitParam.message)
      if (limitParam.value !== undefined && limitParam.value < 1) {
        return sendError(res, 400, 'invalid-parameter', 'limit 必须是 1..500 的整数')
      }
      const limit = Math.min(MAX_HISTORY_PAGE, limitParam.value ?? HISTORY_PAGE_LIMIT)
      const access = await service.access(session.sessionId)
      if (access.state !== 'ready') return sendAccessError(res, access)
      const body = await service.history(access, { before: beforeParam.value, limit })
      sendJson(res, 200, body)
      return
    }

    if (pathname === `${SWARM_API_PREFIX}/search`) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const rawQuery = params.get('q')
      if (rawQuery === null) return sendError(res, 400, 'invalid-parameter', 'q 是必填参数')
      const query = rawQuery.trim()
      if (query.length === 0) return sendError(res, 400, 'invalid-parameter', 'q 不能为空')
      if (query.length > MAX_SEARCH_QUERY) {
        return sendError(res, 400, 'invalid-parameter', `q 不能超过 ${MAX_SEARCH_QUERY} 字符`)
      }
      const limitParam = parseIntegerParam(params.get('limit'), 'limit')
      if (!limitParam.ok) return sendError(res, 400, 'invalid-parameter', limitParam.message)
      if (limitParam.value !== undefined && limitParam.value < 1) {
        return sendError(res, 400, 'invalid-parameter', `limit 必须是 1..${SEARCH_LIMIT} 的整数`)
      }
      const limit = Math.min(SEARCH_LIMIT, limitParam.value ?? SEARCH_LIMIT)
      const access = await service.access(session.sessionId)
      if (access.state !== 'ready') return sendAccessError(res, access)
      const body = await service.search(access, query, limit)
      sendJson(res, 200, body)
      return
    }

    if (pathname === `${SWARM_API_PREFIX}/graph`) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const access = await service.access(session.sessionId)
      if (access.state !== 'ready') return sendAccessError(res, access)
      const body = await service.graph(access)
      sendJson(res, 200, body)
      return
    }

    if (pathname === `${SWARM_API_PREFIX}/screenshot`) {
      const session = readSessionParam(params)
      if (!session.ok) return sendError(res, 400, 'invalid-parameter', session.message)
      const rawId = params.get('id')
      if (rawId === null) return sendError(res, 400, 'invalid-parameter', 'id 是必填参数')
      const id = rawId.trim()
      if (!isScreenshotId(id)) return sendError(res, 400, 'invalid-parameter', 'id 格式非法')
      const access = await service.access(session.sessionId)
      if (access.state !== 'ready') return sendAccessError(res, access)
      const shot = await service.screenshot(access, id)
      if (shot === undefined) return sendError(res, 404, 'not-found', '截图不存在')
      if (res.headersSent) {
        res.end()
        return
      }
      res.writeHead(200, {
        'content-type': shot.contentType,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-length': String(shot.bytes.length),
      })
      res.end(shot.bytes)
      return
    }

    // Exact prefix root or unknown subpath: no endpoint. Never fall through.
    sendError(res, 404, 'not-found', 'Unknown dsh-agyswarmplus API endpoint')
  }

  return {
    kind: 'prefix',
    path: SWARM_API_PREFIX,
    auth: 'required',
    handler: (req, res, peer) => {
      void handle(req, res, peer).catch((error: unknown) => {
        service.reportError('dsh-agyswarmplus: API request failed', error)
        try {
          if (!res.headersSent) {
            sendError(res, 500, 'internal-error', '内部错误，请查看 Host 日志')
          } else {
            res.end()
          }
        } catch {
          // connection already closed
        }
      })
    },
  }
}

// Keep the protocol version referenced for documentation/tests without adding
// a runtime field to every error body.
export const API_PROTOCOL_VERSION = SWARM_PROTOCOL_VERSION
