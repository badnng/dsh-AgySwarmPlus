/**
 * Pure option/validation helpers for the per-role model settings view.
 *
 * The select value for a role is either the inherit sentinel (`''`) or
 * `provider\u0000model`; keeping this encoding in one place lets the view
 * round-trip saved routes that are no longer present in DSH's live catalog.
 */
import {
  SWARM_ROLE_KEYS,
  isSwarmModelRoute,
  modelSelectionLabel,
  sameModelRoute,
  type SwarmCatalogEffort,
  type SwarmCatalogModel,
  type SwarmModelCatalog,
  type SwarmModelRoute,
  type SwarmRoleKey,
  type SwarmRoleRoutes,
} from '../shared/protocol.ts'

/** Select value meaning "inherit the lead's current session model". */
export const INHERIT_VALUE = ''
/** Select value meaning "use the model's default reasoning effort" (no explicit effort). */
export const EFFORT_DEFAULT_VALUE = ''
/** Separator between provider and model in a select value (NUL is illegal in ids). */
export const ROUTE_SEPARATOR = '\u0000'

export interface SelectOption {
  readonly value: string
  readonly label: string
  readonly description?: string
}

export interface SelectOptionGroup {
  readonly id: string
  readonly name: string
  readonly options: readonly SelectOption[]
}

export interface RoleChoice {
  /** Route encoded by the value, or undefined for the inherit sentinel / malformed values. */
  readonly route: SwarmModelRoute | undefined
  /** True when a non-inherit route is chosen but absent from the loadable catalog. */
  readonly unavailable: boolean
}

/** Encode one provider/model route as a native select value. */
export function encodeRouteValue(route: SwarmModelRoute): string {
  return `${route.provider}${ROUTE_SEPARATOR}${route.model}`
}

/** Decode a select value back into a route; the inherit sentinel yields undefined. */
export function decodeRouteValue(value: string): SwarmModelRoute | undefined {
  if (value === INHERIT_VALUE) return undefined
  const separator = value.indexOf(ROUTE_SEPARATOR)
  if (separator <= 0 || separator === value.length - 1) return undefined
  const route: SwarmModelRoute = {
    provider: value.slice(0, separator),
    model: value.slice(separator + 1),
  }
  return isSwarmModelRoute(route) ? route : undefined
}

/** Build a complete draft map: every role defaults to inherit. */
export function valuesFromRoutes(
  routes: SwarmRoleRoutes,
  roleKeys: readonly SwarmRoleKey[] = SWARM_ROLE_KEYS,
): Record<SwarmRoleKey, string> {
  const values = {} as Record<SwarmRoleKey, string>
  for (const key of SWARM_ROLE_KEYS) values[key] = INHERIT_VALUE
  for (const key of roleKeys) {
    const route = routes[key]
    if (route !== undefined) values[key] = encodeRouteValue(route)
  }
  return values
}

/** Build the per-role reasoning-effort draft: every role defaults to the model default. */
export function effortsFromRoutes(
  routes: SwarmRoleRoutes,
  roleKeys: readonly SwarmRoleKey[] = SWARM_ROLE_KEYS,
): Record<SwarmRoleKey, string> {
  const efforts = {} as Record<SwarmRoleKey, string>
  for (const key of SWARM_ROLE_KEYS) efforts[key] = EFFORT_DEFAULT_VALUE
  for (const key of roleKeys) {
    const route = routes[key]
    if (route !== undefined) efforts[key] = route.reasoningEffort ?? EFFORT_DEFAULT_VALUE
  }
  return efforts
}

/** Build the `roles` payload from select values; inherit / empty entries are omitted. */
export function routesFromValues(
  values: Readonly<Record<string, string>>,
  effortValues: Readonly<Record<string, string>> = {},
  roleKeys: readonly SwarmRoleKey[] = SWARM_ROLE_KEYS,
): SwarmRoleRoutes {
  const routes: SwarmRoleRoutes = {}
  for (const key of roleKeys) {
    const value = values[key]
    if (value === undefined || value === INHERIT_VALUE) continue
    const route = decodeRouteValue(value)
    if (route === undefined) continue
    const effort = effortValues[key]?.trim()
    routes[key] = effort !== undefined && effort.length > 0 ? { ...route, reasoningEffort: effort } : route
  }
  return routes
}

/** Resolve the exact DSH catalog model for a route, or undefined when it is unavailable. */
export function catalogModelFor(catalog: SwarmModelCatalog | null, route: SwarmModelRoute): SwarmCatalogModel | undefined {
  if (catalog === null) return undefined
  return catalog.groups.find(group => group.id === route.provider)?.models.find(model => model.id === route.model)
}

/** Whether one DSH catalog group/model currently exposes this exact route. */
export function catalogHasRoute(catalog: SwarmModelCatalog | null, route: SwarmModelRoute): boolean {
  return catalogModelFor(catalog, route) !== undefined
}

/** Reasoning efforts DSH reports for one route; empty when unavailable or not reasoning-capable. */
export function modelEfforts(
  catalog: SwarmModelCatalog | null,
  route: SwarmModelRoute | undefined,
): readonly SwarmCatalogEffort[] {
  if (route === undefined) return []
  return catalogModelFor(catalog, route)?.reasoning?.efforts ?? []
}

/** The default effort id DSH reports for one route, when any. */
export function modelDefaultEffort(
  catalog: SwarmModelCatalog | null,
  route: SwarmModelRoute | undefined,
): string | undefined {
  if (route === undefined) return undefined
  return catalogModelFor(catalog, route)?.reasoning?.defaultEffort
}

/** Whether a route offers an explicit effort value; the empty default value is always allowed. */
export function effortAvailable(
  catalog: SwarmModelCatalog | null,
  route: SwarmModelRoute | undefined,
  effort: string,
): boolean {
  if (effort === EFFORT_DEFAULT_VALUE) return true
  return modelEfforts(catalog, route).some(option => option.id === effort)
}

/** Keep a chosen effort when the newly selected route still offers it; otherwise use the model default. */
export function reconcileEffort(
  catalog: SwarmModelCatalog | null,
  route: SwarmModelRoute | undefined,
  effort: string,
): string {
  if (route === undefined || effort === EFFORT_DEFAULT_VALUE) return EFFORT_DEFAULT_VALUE
  return effortAvailable(catalog, route, effort) ? effort : EFFORT_DEFAULT_VALUE
}

/** Resolve a select value against the catalog: inherit, valid, or unavailable. */
export function describeChoice(value: string, catalog: SwarmModelCatalog | null): RoleChoice {
  const route = decodeRouteValue(value)
  if (route === undefined) return { route: undefined, unavailable: false }
  return { route, unavailable: !catalogHasRoute(catalog, route) }
}

/** Provider-grouped options for the native select (empty when the catalog is unavailable). */
export function buildSelectGroups(catalog: SwarmModelCatalog | null): SelectOptionGroup[] {
  if (catalog === null) return []
  return catalog.groups.map(group => ({
    id: group.id,
    name: group.name,
    options: group.models.map(model => ({
      value: encodeRouteValue({ provider: group.id, model: model.id }),
      label: model.name,
      ...(model.description === undefined ? {} : { description: model.description }),
    })),
  }))
}

/** Flagged, disabled option text for a saved route missing from the catalog. */
export function formatUnavailableOption(route: SwarmModelRoute, unavailableLabel: string): string {
  return `⚠ ${modelSelectionLabel(route)} — ${unavailableLabel}`
}

/** True when the draft differs from the persisted routes for any rendered role. */
export function isRoleRoutesDirty(
  draft: SwarmRoleRoutes,
  saved: SwarmRoleRoutes,
  roleKeys: readonly SwarmRoleKey[] = SWARM_ROLE_KEYS,
): boolean {
  return roleKeys.some(key => {
    const left = draft[key]
    const right = saved[key]
    if (left === undefined || right === undefined) return left !== right
    return !sameModelRoute(left, right)
  })
}

/**
 * Draft roles whose non-inherit route is absent from the catalog. With an
 * unavailable catalog the caller blocks saving anyway, so this returns [].
 */
export function invalidRoleKeys(
  routes: SwarmRoleRoutes,
  catalog: SwarmModelCatalog | null,
  roleKeys: readonly SwarmRoleKey[] = SWARM_ROLE_KEYS,
): SwarmRoleKey[] {
  if (catalog === null) return []
  return roleKeys.filter(key => {
    const route = routes[key]
    if (route === undefined) return false
    if (!catalogHasRoute(catalog, route)) return true
    return route.reasoningEffort !== undefined && !effortAvailable(catalog, route, route.reasoningEffort)
  })
}
