/**
 * Pure option/validation helpers for the per-role model settings view.
 *
 * The select value for a role is either the inherit sentinel (`''`) or
 * `provider\u0000model`; keeping this encoding in one place lets the view
 * round-trip saved routes that are no longer present in DSH's live catalog.
 */
import { type SwarmCatalogEffort, type SwarmCatalogModel, type SwarmModelCatalog, type SwarmModelRoute, type SwarmRoleKey, type SwarmRoleRoutes } from '../shared/protocol.ts';
/** Select value meaning "inherit the lead's current session model". */
export declare const INHERIT_VALUE = "";
/** Select value meaning "use the model's default reasoning effort" (no explicit effort). */
export declare const EFFORT_DEFAULT_VALUE = "";
/** Separator between provider and model in a select value (NUL is illegal in ids). */
export declare const ROUTE_SEPARATOR = "\0";
export interface SelectOption {
    readonly value: string;
    readonly label: string;
    readonly description?: string;
}
export interface SelectOptionGroup {
    readonly id: string;
    readonly name: string;
    readonly options: readonly SelectOption[];
}
export interface RoleChoice {
    /** Route encoded by the value, or undefined for the inherit sentinel / malformed values. */
    readonly route: SwarmModelRoute | undefined;
    /** True when a non-inherit route is chosen but absent from the loadable catalog. */
    readonly unavailable: boolean;
}
/** Encode one provider/model route as a native select value. */
export declare function encodeRouteValue(route: SwarmModelRoute): string;
/** Decode a select value back into a route; the inherit sentinel yields undefined. */
export declare function decodeRouteValue(value: string): SwarmModelRoute | undefined;
/** Build a complete draft map: every role defaults to inherit. */
export declare function valuesFromRoutes(routes: SwarmRoleRoutes, roleKeys?: readonly SwarmRoleKey[]): Record<SwarmRoleKey, string>;
/** Build the per-role reasoning-effort draft: every role defaults to the model default. */
export declare function effortsFromRoutes(routes: SwarmRoleRoutes, roleKeys?: readonly SwarmRoleKey[]): Record<SwarmRoleKey, string>;
/** Build the `roles` payload from select values; inherit / empty entries are omitted. */
export declare function routesFromValues(values: Readonly<Record<string, string>>, effortValues?: Readonly<Record<string, string>>, roleKeys?: readonly SwarmRoleKey[]): SwarmRoleRoutes;
/** Resolve the exact DSH catalog model for a route, or undefined when it is unavailable. */
export declare function catalogModelFor(catalog: SwarmModelCatalog | null, route: SwarmModelRoute): SwarmCatalogModel | undefined;
/** Whether one DSH catalog group/model currently exposes this exact route. */
export declare function catalogHasRoute(catalog: SwarmModelCatalog | null, route: SwarmModelRoute): boolean;
/** Reasoning efforts DSH reports for one route; empty when unavailable or not reasoning-capable. */
export declare function modelEfforts(catalog: SwarmModelCatalog | null, route: SwarmModelRoute | undefined): readonly SwarmCatalogEffort[];
/** The default effort id DSH reports for one route, when any. */
export declare function modelDefaultEffort(catalog: SwarmModelCatalog | null, route: SwarmModelRoute | undefined): string | undefined;
/** Whether a route offers an explicit effort value; the empty default value is always allowed. */
export declare function effortAvailable(catalog: SwarmModelCatalog | null, route: SwarmModelRoute | undefined, effort: string): boolean;
/** Keep a chosen effort when the newly selected route still offers it; otherwise use the model default. */
export declare function reconcileEffort(catalog: SwarmModelCatalog | null, route: SwarmModelRoute | undefined, effort: string): string;
/** Resolve a select value against the catalog: inherit, valid, or unavailable. */
export declare function describeChoice(value: string, catalog: SwarmModelCatalog | null): RoleChoice;
/** Provider-grouped options for the native select (empty when the catalog is unavailable). */
export declare function buildSelectGroups(catalog: SwarmModelCatalog | null): SelectOptionGroup[];
/** Flagged, disabled option text for a saved route missing from the catalog. */
export declare function formatUnavailableOption(route: SwarmModelRoute, unavailableLabel: string): string;
/** True when the draft differs from the persisted routes for any rendered role. */
export declare function isRoleRoutesDirty(draft: SwarmRoleRoutes, saved: SwarmRoleRoutes, roleKeys?: readonly SwarmRoleKey[]): boolean;
/**
 * Draft roles whose non-inherit route is absent from the catalog. With an
 * unavailable catalog the caller blocks saving anyway, so this returns [].
 */
export declare function invalidRoleKeys(routes: SwarmRoleRoutes, catalog: SwarmModelCatalog | null, roleKeys?: readonly SwarmRoleKey[]): SwarmRoleKey[];
