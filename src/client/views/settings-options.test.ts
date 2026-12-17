import { describe, expect, it } from 'vitest'
import type { SwarmModelCatalog, SwarmRoleRoutes } from '../../shared/protocol.ts'
import {
  EFFORT_DEFAULT_VALUE,
  INHERIT_VALUE,
  buildSelectGroups,
  catalogModelFor,
  catalogHasRoute,
  decodeRouteValue,
  describeChoice,
  encodeRouteValue,
  effortAvailable,
  effortsFromRoutes,
  formatUnavailableOption,
  invalidRoleKeys,
  isRoleRoutesDirty,
  modelDefaultEffort,
  modelEfforts,
  reconcileEffort,
  routesFromValues,
  valuesFromRoutes,
} from '../settings-options.ts'

const deepseekChat = { provider: 'deepseek', model: 'deepseek-chat' }
const deepseekReasoner = { provider: 'deepseek', model: 'deepseek-reasoner' }
const deepseekReasonerHigh = { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' }
const opencodeMuse = { provider: 'opencode-go', model: 'muse-ember-1.1-free' }

const catalog: SwarmModelCatalog = {
  default: { provider: 'deepseek', model: 'deepseek-chat' },
  groups: [
    {
      id: 'deepseek',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-chat', name: 'DeepSeek Chat' },
        {
          id: 'deepseek-reasoner',
          name: 'DeepSeek Reasoner',
          description: 'Long reasoning',
          reasoning: {
            efforts: [
              { id: 'low', name: 'Low' },
              { id: 'high', name: 'High' },
              { id: 'max', name: 'Max' },
            ],
            defaultEffort: 'high',
          },
        },
      ],
    },
    {
      id: 'opencode-go',
      name: 'OpenCode Go',
      models: [{ id: 'muse-ember-1.1-free', name: 'Muse Ember 1.1 Free' }],
    },
  ],
  failures: [{ id: 'broken-provider', name: 'Broken Provider', message: 'catalog failed' }],
}

describe('route value encoding', () => {
  it('round-trips provider/model through the NUL-separated select value', () => {
    const value = encodeRouteValue(opencodeMuse)
    expect(value).toBe('opencode-go\u0000muse-ember-1.1-free')
    expect(decodeRouteValue(value)).toEqual(opencodeMuse)
    expect(decodeRouteValue(encodeRouteValue(deepseekChat))).toEqual(deepseekChat)
  })

  it('maps the inherit sentinel to undefined', () => {
    expect(decodeRouteValue(INHERIT_VALUE)).toBeUndefined()
  })

  it('rejects malformed values', () => {
    expect(decodeRouteValue('no-separator')).toBeUndefined()
    expect(decodeRouteValue('\u0000model')).toBeUndefined()
    expect(decodeRouteValue('provider\u0000')).toBeUndefined()
    expect(decodeRouteValue('bad provider\u0000model')).toBeUndefined()
  })
})

describe('draft <-> payload conversion', () => {
  it('defaults every canonical role to inherit', () => {
    const values = valuesFromRoutes({})
    expect(Object.keys(values).sort()).toEqual(['general', 'implementer', 'researcher', 'reviewer', 'scribe', 'swarm-leader', 'verifier'])
    expect(Object.values(values).every(value => value === INHERIT_VALUE)).toBe(true)
  })

  it('encodes only the roles present in the saved routes', () => {
    const values = valuesFromRoutes({ researcher: opencodeMuse, reviewer: deepseekChat })
    expect(values.researcher).toBe(encodeRouteValue(opencodeMuse))
    expect(values.reviewer).toBe(encodeRouteValue(deepseekChat))
    expect(values.implementer).toBe(INHERIT_VALUE)
    expect(values.general).toBe(INHERIT_VALUE)
  })

  it('round-trips dirty drafts back to a roles payload', () => {
    const routes: SwarmRoleRoutes = { researcher: opencodeMuse, verifier: deepseekChat, general: deepseekReasonerHigh }
    const values = valuesFromRoutes(routes)
    const efforts = effortsFromRoutes(routes)
    expect(routesFromValues(values, efforts)).toEqual(routes)
  })

  it('omits inherit and malformed entries from the payload', () => {
    expect(routesFromValues({
      researcher: INHERIT_VALUE,
      reviewer: 'garbage',
      implementer: encodeRouteValue(deepseekChat),
    })).toEqual({ implementer: deepseekChat })
  })

  it('keeps only the requested role keys', () => {
    const values = valuesFromRoutes({ researcher: opencodeMuse, reviewer: deepseekChat })
    expect(routesFromValues(values, {}, ['researcher'])).toEqual({ researcher: opencodeMuse })
  })

  it('builds the effort draft from saved routes and defaults every role', () => {
    const efforts = effortsFromRoutes({})
    expect(Object.keys(efforts).sort()).toEqual(['general', 'implementer', 'researcher', 'reviewer', 'scribe', 'swarm-leader', 'verifier'])
    expect(Object.values(efforts).every(value => value === EFFORT_DEFAULT_VALUE)).toBe(true)
    expect(effortsFromRoutes({ researcher: deepseekReasonerHigh, reviewer: deepseekChat })).toMatchObject({
      researcher: 'high',
      reviewer: EFFORT_DEFAULT_VALUE,
      implementer: EFFORT_DEFAULT_VALUE,
    })
  })

  it('attaches only non-blank efforts and drops them when the effort draft resets to default', () => {
    const values = valuesFromRoutes({ researcher: deepseekReasoner, reviewer: deepseekReasoner })
    expect(routesFromValues(values, { researcher: 'max', reviewer: '  ' })).toEqual({
      researcher: { ...deepseekReasoner, reasoningEffort: 'max' },
      reviewer: deepseekReasoner,
    })
    expect(routesFromValues(values, { researcher: EFFORT_DEFAULT_VALUE, reviewer: 'high' })).toEqual({
      researcher: deepseekReasoner,
      reviewer: deepseekReasonerHigh,
    })
  })
})

describe('catalog option building', () => {
  it('groups options by provider and keeps DSH model names', () => {
    const groups = buildSelectGroups(catalog)
    expect(groups.map(group => group.name)).toEqual(['DeepSeek', 'OpenCode Go'])
    expect(groups[0]!.options.map(option => option.label)).toEqual(['DeepSeek Chat', 'DeepSeek Reasoner'])
    expect(groups[0]!.options[0]!.value).toBe(encodeRouteValue(deepseekChat))
    expect(groups[0]!.options[1]!.description).toBe('Long reasoning')
    expect(groups[1]!.options[0]!.value).toBe(encodeRouteValue(opencodeMuse))
  })

  it('returns no groups when the catalog is unavailable', () => {
    expect(buildSelectGroups(null)).toEqual([])
  })

  it('checks exact catalog membership', () => {
    expect(catalogHasRoute(catalog, opencodeMuse)).toBe(true)
    expect(catalogHasRoute(catalog, { provider: 'opencode-go', model: 'missing' })).toBe(false)
    expect(catalogHasRoute(catalog, { provider: 'missing', model: 'muse-ember-1.1-free' })).toBe(false)
    expect(catalogHasRoute(null, deepseekChat)).toBe(false)
  })

  it('describes inherit, valid and unavailable choices', () => {
    expect(describeChoice(INHERIT_VALUE, catalog)).toEqual({ route: undefined, unavailable: false })
    expect(describeChoice(encodeRouteValue(opencodeMuse), catalog)).toEqual({ route: opencodeMuse, unavailable: false })
    const stale = { provider: 'deepseek', model: 'retired-model' }
    expect(describeChoice(encodeRouteValue(stale), catalog)).toEqual({ route: stale, unavailable: true })
    expect(describeChoice(encodeRouteValue(stale), null)).toEqual({ route: stale, unavailable: true })
    expect(describeChoice(INHERIT_VALUE, null)).toEqual({ route: undefined, unavailable: false })
  })

  it('formats the flagged unavailable option', () => {
    const text = formatUnavailableOption(opencodeMuse, '当前不可用')
    expect(text).toContain('⚠')
    expect(text).toContain('opencode-go/muse-ember-1.1-free')
    expect(text).toContain('当前不可用')
    expect(formatUnavailableOption(deepseekReasonerHigh, '当前不可用')).toContain('deepseek/deepseek-reasoner · high')
  })
})

describe('reasoning effort helpers', () => {
  it('resolves the exact catalog model and its preset efforts', () => {
    expect(catalogModelFor(catalog, deepseekReasoner)?.id).toBe('deepseek-reasoner')
    expect(catalogModelFor(catalog, { provider: 'deepseek', model: 'missing' })).toBeUndefined()
    expect(catalogModelFor(null, deepseekReasoner)).toBeUndefined()
    expect(modelEfforts(catalog, deepseekReasoner).map(effort => effort.id)).toEqual(['low', 'high', 'max'])
    expect(modelEfforts(catalog, deepseekChat)).toEqual([])
    expect(modelEfforts(catalog, undefined)).toEqual([])
    expect(modelDefaultEffort(catalog, deepseekReasoner)).toBe('high')
    expect(modelDefaultEffort(catalog, opencodeMuse)).toBeUndefined()
  })

  it('accepts only efforts offered by the chosen model, with the blank default always valid', () => {
    expect(effortAvailable(catalog, deepseekReasoner, EFFORT_DEFAULT_VALUE)).toBe(true)
    expect(effortAvailable(catalog, deepseekReasoner, 'high')).toBe(true)
    expect(effortAvailable(catalog, deepseekReasoner, 'max')).toBe(true)
    expect(effortAvailable(catalog, deepseekReasoner, 'xhigh')).toBe(false)
    expect(effortAvailable(catalog, deepseekChat, 'high')).toBe(false)
    expect(effortAvailable(catalog, undefined, 'high')).toBe(false)
  })

  it('keeps an effort across model changes only while the new model offers it', () => {
    expect(reconcileEffort(catalog, deepseekReasoner, 'max')).toBe('max')
    expect(reconcileEffort(catalog, opencodeMuse, 'max')).toBe(EFFORT_DEFAULT_VALUE)
    expect(reconcileEffort(catalog, deepseekChat, 'max')).toBe(EFFORT_DEFAULT_VALUE)
    expect(reconcileEffort(catalog, undefined, 'max')).toBe(EFFORT_DEFAULT_VALUE)
    expect(reconcileEffort(catalog, deepseekReasoner, EFFORT_DEFAULT_VALUE)).toBe(EFFORT_DEFAULT_VALUE)
  })
})

describe('dirty detection and stale saved routes', () => {
  const saved: SwarmRoleRoutes = { researcher: opencodeMuse, reviewer: deepseekChat }

  it('is not dirty when the draft matches the saved routes', () => {
    expect(isRoleRoutesDirty({ ...saved }, saved)).toBe(false)
    expect(isRoleRoutesDirty({}, {})).toBe(false)
    expect(isRoleRoutesDirty({ researcher: opencodeMuse }, {})).toBe(true)
  })

  it('is dirty on changed, added, or removed routes', () => {
    expect(isRoleRoutesDirty({ researcher: deepseekChat, reviewer: deepseekChat }, saved)).toBe(true)
    expect(isRoleRoutesDirty({ ...saved, implementer: deepseekChat }, saved)).toBe(true)
    expect(isRoleRoutesDirty({ reviewer: deepseekChat }, saved)).toBe(true)
  })

  it('is dirty when only the reasoning effort changes', () => {
    const withEffort: SwarmRoleRoutes = { researcher: deepseekReasonerHigh, reviewer: deepseekChat }
    expect(isRoleRoutesDirty(withEffort, { researcher: deepseekReasoner, reviewer: deepseekChat })).toBe(true)
    expect(isRoleRoutesDirty({ ...withEffort }, withEffort)).toBe(false)
    expect(isRoleRoutesDirty({ researcher: { ...deepseekReasoner }, reviewer: deepseekChat }, withEffort)).toBe(true)
  })

  it('reports saved routes missing from the live catalog and ignores inherit', () => {
    const stale = { provider: 'deepseek', model: 'retired-model' }
    expect(invalidRoleKeys({ researcher: opencodeMuse, reviewer: stale }, catalog)).toEqual(['reviewer'])
    expect(invalidRoleKeys({ researcher: opencodeMuse }, catalog)).toEqual([])
    // An unavailable catalog blocks saving separately, so nothing is flagged stale.
    expect(invalidRoleKeys({ researcher: stale }, null)).toEqual([])
  })

  it('blocks save for a stale route only until it is changed or inherited', () => {
    const staleRoutes: SwarmRoleRoutes = { reviewer: { provider: 'deepseek', model: 'retired-model' } }
    const values = valuesFromRoutes(staleRoutes)
    // Untouched stale route: not dirty, still invalid.
    expect(isRoleRoutesDirty(routesFromValues(values), staleRoutes)).toBe(false)
    expect(invalidRoleKeys(routesFromValues(values), catalog)).toEqual(['reviewer'])
    // Inherit-all clears the invalid route and makes the draft dirty.
    const inherited = valuesFromRoutes({})
    expect(invalidRoleKeys(routesFromValues(inherited), catalog)).toEqual([])
    expect(isRoleRoutesDirty(routesFromValues(inherited), staleRoutes)).toBe(true)
  })

  it('flags saved or drafted efforts the chosen model does not offer', () => {
    expect(invalidRoleKeys({ researcher: deepseekReasonerHigh }, catalog)).toEqual([])
    expect(invalidRoleKeys({ researcher: { ...deepseekReasoner, reasoningEffort: 'xhigh' } }, catalog)).toEqual(['researcher'])
    expect(invalidRoleKeys({ researcher: { ...deepseekChat, reasoningEffort: 'high' } }, catalog)).toEqual(['researcher'])
    // An unavailable catalog blocks saving separately, so nothing is flagged stale.
    expect(invalidRoleKeys({ researcher: { ...deepseekReasoner, reasoningEffort: 'xhigh' } }, null)).toEqual([])
  })
})
