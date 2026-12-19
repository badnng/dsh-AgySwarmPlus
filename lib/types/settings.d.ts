/**
 * Per-profile role-model settings and the bridge to DSH's own model catalog.
 *
 * The plugin never defines providers, credentials, or a model list of its
 * own: the settings UI and `swarm_start` reuse DSH's live `modelController`
 * catalog and the active session's own model selection. Only the role ->
 * provider/model mapping is persisted (in `<profileRoot>/swarm-settings.json`).
 */
import { type TeamOptions, type SwarmModelCatalog, type SwarmRoleRoutes, type SwarmSettingsFile, type SwarmSettingsResponse } from './shared/protocol.ts';
import { type SwarmLoggerLike } from './store.ts';
/** File name under `<dataDir>/<profileKey>/`. */
export declare const SETTINGS_FILE_NAME = "swarm-settings.json";
/** Settings payload validation failed. */
export declare class SwarmSettingsInvalidError extends Error {
    readonly issues: readonly string[];
    constructor(issues: readonly string[]);
}
/** DSH's model catalog is unavailable, so routes cannot be validated/listed. */
export declare class SwarmModelCatalogUnavailableError extends Error {
    constructor(message: string);
}
/** Validate and normalize the raw `roles` payload without touching disk. */
export declare function cleanRoleRoutes(raw: unknown): SwarmRoleRoutes;
export declare function cleanTeamOptions(input: unknown): TeamOptions;
/** Persisted role-model settings (profile-scoped, atomic writes, cache-free reads). */
export declare class SwarmSettingsStore {
    private readonly config;
    readonly filePath: string;
    private writeChain;
    private readonly profileRootPath;
    private readonly nowFn;
    private readonly logger;
    constructor(config: {
        readonly dataDir: string;
        readonly profileKey: string;
    }, options?: {
        readonly now?: () => number;
        readonly logger?: SwarmLoggerLike;
    });
    private readSync;
    private preserveCorrupt;
    /** Read the current mapping; a missing file means every role inherits the lead. */
    read(): Promise<SwarmSettingsFile>;
    readStrict(): SwarmSettingsFile;
    /** Persist a validated mapping atomically. */
    save(rawRoles: unknown, options?: unknown): Promise<SwarmSettingsFile>;
    /** Only public route IDs, never provider configuration or credentials. */
    promptRoles(): string;
    /** Current role mapping for Host-side model resolution. */
    roleRoutes(): Promise<SwarmRoleRoutes>;
}
interface DshHostLike {
    get(name: string): unknown;
}
/** Normalize DSH's `ModelCatalog` into the browser-safe projection. */
export declare function normalizeModelCatalog(raw: unknown): SwarmModelCatalog;
/**
 * Role-model settings + DSH catalog/inherited-model resolution. Used by the
 * settings routes and by `SwarmService` to resolve each worker's model.
 */
export declare class SwarmSettingsService {
    private readonly options;
    readonly store: SwarmSettingsStore;
    constructor(options: {
        readonly host: DshHostLike;
        readonly config: {
            readonly dataDir: string;
            readonly profileKey: string;
        };
        readonly logger?: SwarmLoggerLike;
        readonly now?: () => number;
    });
    /** Current role mapping (for `SwarmService`). */
    roleRoutes(): Promise<SwarmRoleRoutes>;
    teamSettings(): Promise<SwarmSettingsFile>;
    private readCatalog;
    private resolveInherited;
    /** Build the full settings payload for one accessible session/root. */
    snapshot(sessionId: string, rootSessionId: string): Promise<SwarmSettingsResponse>;
    /**
     * Validate routes against DSH's live catalog, persist, and return the
     * refreshed payload. Unknown providers/models are rejected before writing.
     */
    save(sessionId: string, rootSessionId: string, rawRoles: unknown, options?: unknown): Promise<SwarmSettingsResponse>;
}
/** Structural subset used by `SwarmService` to resolve a worker's role model. */
export interface RoleModelResolver {
    roleRoutes(): Promise<SwarmRoleRoutes>;
}
export {};
