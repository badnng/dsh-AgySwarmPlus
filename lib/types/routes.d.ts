/**
 * Same-origin read-only HTTP routes for the Swarm Web UI.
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
 * Read endpoints accept only GET. Saving settings is the single write endpoint:
 * it additionally requires a same-origin check plus a custom
 * `x-dsh-swarm-action: save-settings` header (a cross-origin page cannot send
 * it without a CORS preflight, which this server does not grant). Every
 * response is `Cache-Control: no-store`; errors use
 * `{ok:false,error:{code,message}}`; no absolute paths, cwd, or env values are
 * ever included.
 */
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import type { SwarmService } from './service.ts';
import type { SwarmModeSnapshot } from './mode.ts';
import { type SwarmSettingsService } from './settings.ts';
/** Maximum history page size accepted by the API (hard cap; larger limits clamp). */
export declare const MAX_HISTORY_PAGE = 500;
/** Maximum search query length in characters. */
export declare const MAX_SEARCH_QUERY = 200;
/** Maximum request body accepted for PUT /settings. */
export declare const MAX_SETTINGS_BODY_BYTES: number;
/**
 * Build the single prefix route for the swarm API. The handler dispatches on
 * the pathname under {@link SWARM_API_PREFIX}; unknown subpaths answer 404.
 */
export declare function makeSwarmRoute(service: SwarmService, settings?: SwarmSettingsService, mode?: {
    read(sessionId: string): SwarmModeSnapshot;
}): WebRoute;
export declare const API_PROTOCOL_VERSION = 1;
