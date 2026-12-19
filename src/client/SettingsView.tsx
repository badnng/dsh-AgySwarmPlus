/**
 * Per-role model settings.
 *
 * Each Swarm role either inherits the lead's current session model or names
 * one route from DSH's own live catalog (`modelController`). The plugin keeps
 * no provider/model list of its own: providers come from `catalog.groups` and
 * the `inherited` route in the Host response. Changes are validated by the
 * Host against the same catalog and only affect the next `swarm_start`.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  SWARM_ROLE_KEYS,
  modelRouteLabel,
  modelSelectionLabel,
  type TeamOptions,
  type SwarmRoleKey,
  type SwarmRoleRoutes,
  type SwarmSettingsResponse,
} from '../shared/protocol.ts'
import type { SwarmSessionStore } from './data-source.ts'
import { formatDateTime } from './format.ts'
import { IconRefresh } from './icons.tsx'
import type { SwarmKey, SwarmT } from './locales.ts'
import {
  EFFORT_DEFAULT_VALUE,
  INHERIT_VALUE,
  buildSelectGroups,
  catalogModelFor,
  decodeRouteValue,
  describeChoice,
  effortsFromRoutes,
  formatUnavailableOption,
  invalidRoleKeys,
  isRoleRoutesDirty,
  modelEfforts,
  reconcileEffort,
  routesFromValues,
  valuesFromRoutes,
} from './settings-options.ts'
import css from './SettingsView.module.css'

export interface SettingsViewProps {
  readonly sessionId: string
  readonly store: SwarmSessionStore
  readonly t: SwarmT
  readonly locale: string
}

type LoadPhase = 'loading' | 'ready' | 'error'
type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

const ROLE_TITLE_KEYS: Record<SwarmRoleKey, SwarmKey> = {
  'swarm-leader': 'settings.role.swarm-leader.title',
  researcher: 'settings.role.researcher.title',
  implementer: 'settings.role.implementer.title',
  verifier: 'settings.role.verifier.title',
  reviewer: 'settings.role.reviewer.title',
  scribe: 'settings.role.scribe.title',
  general: 'settings.role.general.title',
}

const ROLE_DESCRIPTION_KEYS: Record<SwarmRoleKey, SwarmKey> = {
  'swarm-leader': 'settings.role.swarm-leader.description',
  researcher: 'settings.role.researcher.description',
  implementer: 'settings.role.implementer.description',
  verifier: 'settings.role.verifier.description',
  reviewer: 'settings.role.reviewer.description',
  scribe: 'settings.role.scribe.description',
  general: 'settings.role.general.description',
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && (error as { name?: unknown }).name === 'AbortError'
}

function errorDetail(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'string' && error.trim() !== '') return error
  return 'unknown error'
}

/** Settings tab body: DSH catalog-backed per-role model selection. */
export function SettingsView({
  sessionId,
  store,
  t,
  locale,
}: SettingsViewProps): ReactNode {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const [phase, setPhase] = useState<LoadPhase>('loading')
  const [response, setResponse] = useState<SwarmSettingsResponse | null>(null)
  const [draft, setDraft] = useState<Record<SwarmRoleKey, string>>(() => valuesFromRoutes({}))
  const [draftEffort, setDraftEffort] = useState<Record<SwarmRoleKey, string>>(() => effortsFromRoutes({}))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [options, setOptions] = useState<TeamOptions>({})
  const [preset, setPreset] = useState('')
  const [name, setName] = useState('')
  const zh = locale.startsWith('zh')
  const patch = (changes: TeamOptions) => {
    setOptions(previous => ({ ...previous, ...changes }))
    setSaveState('idle')
    setSaveError(null)
  }
  const [reloadKey, setReloadKey] = useState(0)

  const mountedRef = useRef(true)
  const sessionIdRef = useRef(sessionId)
  sessionIdRef.current = sessionId
  const loadRequestRef = useRef(0)
  const saveRequestRef = useRef(0)

  // --- Load -------------------------------------------------------------
  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    const requestId = loadRequestRef.current + 1
    loadRequestRef.current = requestId
    saveRequestRef.current += 1
    setPhase('loading')
    setResponse(null)
    setLoadError(null)
    setSaveState('idle')
    setSaveError(null)
    setDraft(valuesFromRoutes({}))
    setDraftEffort(effortsFromRoutes({}))
    void (async () => {
      try {
        const next = await store.loadSettings(controller.signal)
        if (!mountedRef.current || requestId !== loadRequestRef.current || controller.signal.aborted) return
        const nextKeys = next.roleKeys.length > 0 ? next.roleKeys : SWARM_ROLE_KEYS
        setResponse(next)
        setOptions(next.settings)
        setPreset('')
        setName('')
        setDraft(valuesFromRoutes(next.settings.roles, nextKeys))
        setDraftEffort(effortsFromRoutes(next.settings.roles, nextKeys))
        setPhase('ready')
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) return
        if (!mountedRef.current || requestId !== loadRequestRef.current) return
        setLoadError(errorDetail(error))
        setPhase('error')
      }
    })()
    return () => {
      controller.abort()
    }
  }, [store, sessionId, reloadKey])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // --- Derived ----------------------------------------------------------
  const roleKeys = useMemo<readonly SwarmRoleKey[]>(() => {
    const keys = response?.roleKeys
    return keys !== undefined && keys.length > 0 ? keys : SWARM_ROLE_KEYS
  }, [response])
  const presets = options.presets ?? []
  const savedRoutes: SwarmRoleRoutes = presets.find(item => item.name === preset)?.roles ?? response?.settings.roles ?? {}
  const catalog = response?.catalog ?? null
  const catalogError = response?.catalogError
  const inherited = response?.inherited ?? null
  const inheritedLabel = inherited !== null ? modelRouteLabel(inherited) : t('common.unknown')
  const selectGroups = useMemo(() => buildSelectGroups(catalog), [catalog])
  const draftRoutes = useMemo(() => routesFromValues(draft, draftEffort, roleKeys), [draft, draftEffort, roleKeys])
  const roleDirty = isRoleRoutesDirty(draftRoutes, savedRoutes, roleKeys)
  const dirty = roleDirty || JSON.stringify(options) !== JSON.stringify(response?.settings ?? {})
  const choose = (key: string, routes: SwarmRoleRoutes) => {
    setPreset(key)
    setDraft(valuesFromRoutes(routes, roleKeys))
    setDraftEffort(effortsFromRoutes(routes, roleKeys))
    setSaveState('idle')
    setSaveError(null)
  }
  const newName = name.trim().normalize('NFC')
  const duplicate = presets.some(p => p.name.toLowerCase() === newName.toLowerCase())
  const createPreset = () => {
    patch({ presets: [...presets, { name: newName, roles: draftRoutes }] })
    choose(newName, draftRoutes)
    setName('')
  }
  const invalid = useMemo(() => invalidRoleKeys(draftRoutes, catalog, roleKeys), [draftRoutes, catalog, roleKeys])
  const allInherit = roleKeys.every(key => draft[key] === INHERIT_VALUE)
  const saving = saveState === 'saving'
  const catalogUsable = catalog !== null
  const canSave = phase === 'ready' && response !== null && catalogUsable && !saving && dirty && invalid.length === 0
  const canInheritAll = phase === 'ready' && catalogUsable && !saving && !allInherit
  const canReset = phase === 'ready' && !saving && dirty
  const updatedAt = response?.settings.updatedAt
  const statusValue: string = phase === 'loading' ? 'loading' : phase === 'error' ? 'failed' : saveState
  const statusText = saveState === 'saving'
    ? t('settings.saving')
    : saveState === 'saved'
      ? t('settings.saved')
      : saveState === 'failed'
        ? t('settings.saveFailed')
        : dirty
          ? t('settings.dirty')
          : ''

  const roleTitle = (key: SwarmRoleKey): string => t(ROLE_TITLE_KEYS[key])
  const roleDescription = (key: SwarmRoleKey): string => t(ROLE_DESCRIPTION_KEYS[key])
  const inheritedEffortName = inherited?.reasoningEffort === undefined
    ? undefined
    : catalogModelFor(catalog, inherited)?.reasoning?.efforts.find(effort => effort.id === inherited.reasoningEffort)?.name
      ?? inherited.reasoningEffort
  const inheritedSelection = inheritedEffortName === undefined
    ? inheritedLabel
    : `${inheritedLabel} · ${t('settings.effortEffective', { effort: inheritedEffortName })}`
  const inheritOption = inherited !== null
    ? t('settings.inheritOption', { route: inheritedSelection })
    : t('settings.inheritOptionNoRoute')
  const staleRoutes = invalid.map(key => {
    const route = draftRoutes[key]
    return route === undefined ? roleTitle(key) : `${roleTitle(key)} (${modelSelectionLabel(route)})`
  }).join(' · ')

  // --- Actions ----------------------------------------------------------
  const changeRole = (key: SwarmRoleKey, value: string): void => {
    setDraft(previous => ({ ...previous, [key]: value }))
    setDraftEffort(previous => ({
      ...previous,
      [key]: reconcileEffort(catalog, decodeRouteValue(value), previous[key] ?? EFFORT_DEFAULT_VALUE),
    }))
    if (saveState !== 'idle') setSaveState('idle')
    if (saveError !== null) setSaveError(null)
  }

  const changeEffort = (key: SwarmRoleKey, value: string): void => {
    setDraftEffort(previous => ({ ...previous, [key]: value }))
    if (saveState !== 'idle') setSaveState('idle')
    if (saveError !== null) setSaveError(null)
  }

  const inheritAll = (): void => {
    if (!canInheritAll) return
    setDraft(valuesFromRoutes({}, roleKeys))
    setDraftEffort(effortsFromRoutes({}, roleKeys))
    if (saveState !== 'idle') setSaveState('idle')
    if (saveError !== null) setSaveError(null)
  }

  const resetDraft = (): void => {
    if (response === null || saving) return
    setOptions(response.settings)
    setPreset('')
    setName('')
    setDraft(valuesFromRoutes(response.settings.roles, roleKeys))
    setDraftEffort(effortsFromRoutes(response.settings.roles, roleKeys))
    setSaveState('idle')
    setSaveError(null)
  }

  const save = async (): Promise<void> => {
    if (!canSave || response === null || catalog === null) return
    const sessionAtStart = sessionIdRef.current
    const requestId = saveRequestRef.current + 1
    saveRequestRef.current = requestId
    setSaveState('saving')
    setSaveError(null)
    try {
      const next = await store.saveSettings(preset ? response.settings.roles : draftRoutes, {
        ...options,
        presets: presets.map(item => item.name === preset ? { ...item, roles: draftRoutes } : item),
      })
      if (!mountedRef.current || requestId !== saveRequestRef.current || sessionIdRef.current !== sessionAtStart) return
      const nextKeys = next.roleKeys.length > 0 ? next.roleKeys : SWARM_ROLE_KEYS
      setResponse(next)
      setOptions(next.settings)
      const routes = next.settings.presets?.find(p => p.name === preset)?.roles ?? next.settings.roles
      setDraft(valuesFromRoutes(routes, nextKeys))
      setDraftEffort(effortsFromRoutes(routes, nextKeys))
      setSaveState('saved')
    } catch (error) {
      if (!mountedRef.current || requestId !== saveRequestRef.current || sessionIdRef.current !== sessionAtStart) return
      setSaveError(errorDetail(error))
      setSaveState('failed')
    }
  }

  const retry = (): void => {
    setReloadKey(value => value + 1)
  }

  return (
    <section
      className={css.root}
      data-settings-view=""
      data-settings-state={phase}
      data-settings-status={statusValue}
      data-settings-dirty={phase === 'ready' ? (dirty ? 'true' : 'false') : undefined}
    >
      <header className={css.header}>
        <h2 className={css.title}>{t('settings.title')}</h2>
        <p className={css.note}>{t('settings.note')}</p>
      </header>

      {phase === 'loading' && (
        <div className={css.stateCard} role="status" aria-live="polite" data-settings-loading="">
          <span className={css.loadingDot} aria-hidden="true" />
          <span>{t('settings.loading')}</span>
        </div>
      )}

      {phase === 'error' && (
        <div className={css.errorCard} role="alert" data-settings-error="">
          <p className={css.errorText}>
            {t('settings.loadError')}
            {loadError !== null && loadError !== '' ? `: ${loadError}` : ''}
          </p>
          <div className={css.errorActions}>
            <button
              type="button"
              className={css.secondaryButton}
              onClick={retry}
              data-settings-retry=""
            >
              <IconRefresh size={13} />
              <span>{t('settings.retry')}</span>
            </button>
          </div>
        </div>
      )}

      {phase === 'ready' && response !== null && (
        <>
          <fieldset className={css.presets} disabled={saving}>
            <legend>{zh ? '团队预设模板' : 'Team presets'}</legend>
            <div className={css.line}>
              <select className={css.select} aria-label={zh ? '编辑模板' : 'Edit preset'} value={preset}
                disabled={roleDirty} onChange={e => {
                  const key = e.target.value
                  choose(key, presets.find(p => p.name === key)?.roles ?? response.settings.roles)
                }}>
                <option value="">{zh ? '默认团队' : 'Default team'}</option>
                {presets.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
              {preset && <button type="button" className={css.secondaryButton} onClick={() => {
                patch({ presets: presets.filter(p => p.name !== preset) })
                choose('', response.settings.roles)
              }}>{zh ? '删除模板' : 'Delete preset'}</button>}
            </div>
            <div className={css.line}>
              <input className={css.select} value={name} maxLength={40} onChange={e => setName(e.target.value)}
                placeholder={zh ? '新模板名，例如 轻量组' : 'New preset name'} aria-label={zh ? '新模板名' : 'New preset name'} />
              <button type="button" className={css.secondaryButton} disabled={!newName || duplicate || presets.length >= 32}
                onClick={createPreset}>{zh ? '复制为新模板' : 'Duplicate as preset'}</button>
            </div>
            <p className={css.note}>{duplicate ? (zh ? '已有同名模板' : 'Name already in use') :
              preset ? (zh ? '下方只编辑此模板的模型。保存后可说“用' + preset + '模板检查文档”。' : 'Save and use /swarm --preset "' + preset + '" Review docs') :
              (zh ? '复制下方七个角色的配置，编辑后点保存。切换前请先保存或重置。' : 'Copy all seven roles. Save or reset changes before switching.')}</p>
          </fieldset>
          <details className={css.preferences}>
            <summary>{zh ? '通信与资源 · 所有团队' : 'Communication & resources · All teams'}</summary>
            <fieldset disabled={saving} className={css.presets}>
              <label>{zh ? '通信模式' : 'Communication'}
                <select className={css.select} value={options.communication ?? 'economy'} onChange={e => patch({ communication: e.target.value as TeamOptions['communication'] })}>
                  <option value="economy">{zh ? '节省 · 决策与异常' : 'Economy · Decisions and issues'}</option>
                  <option value="balanced">{zh ? '均衡 · 增加里程碑' : 'Balanced · Include milestones'}</option>
                  <option value="realtime">{zh ? '实时 · 所有定向通知' : 'Real time · All directed posts'}</option>
                </select>
              </label>
              <label>{zh ? '协调与里程碑合并秒数（0 关闭）' : 'Merge window in seconds (0 disables)'}
                <input type="number" min={0} max={120} className={css.select} value={options.mergeSeconds ?? 15} onChange={e => patch({ mergeSeconds: Number(e.target.value) })} />
              </label>
              <label>{zh ? '临时目录偏好' : 'Preferred temporary directory'}
                <input className={css.select} value={options.tempDir ?? ''} placeholder={zh ? '自动选择' : 'Automatic'} onChange={e => patch({ tempDir: e.target.value })} />
              </label>
              <label><input type="checkbox" checked={options.reuseMembers !== false} onChange={e => patch({ reuseMembers: e.target.checked })} /> {zh ? '返工优先复用原成员' : 'Prefer existing workers for revisions'}</label>
              <label><input type="checkbox" checked={options.trackUsage !== false} onChange={e => patch({ trackUsage: e.target.checked })} /> {zh ? '记录模型用量与通知次数' : 'Track usage and notifications'}</label>
            </fieldset>
          </details>
          <div className={css.leadCard}>
            <p
              className={css.leadModel}
              data-inherit-value={inherited !== null ? modelSelectionLabel(inherited) : ''}
            >
              {inherited !== null
                ? t('settings.leadModel', { route: inheritedSelection })
                : t('settings.leadModelUnknown')}
            </p>
            <p className={css.scopeNote}>{t('settings.scopeNote')}</p>
          </div>

          {catalog === null && (
            <div className={css.warning} data-settings-catalog-unavailable="">
              <p className={css.warningText}>{t('settings.catalogUnavailable')}</p>
              {catalogError !== undefined && catalogError !== '' && (
                <p className={css.warningDetail}>{t('settings.catalogError')}: {catalogError}</p>
              )}
              <div className={css.errorActions}>
                <button
                  type="button"
                  className={css.secondaryButton}
                  onClick={retry}
                  data-settings-retry=""
                >
                  <IconRefresh size={13} />
                  <span>{t('settings.retry')}</span>
                </button>
              </div>
            </div>
          )}
          {catalog !== null && catalogError !== undefined && catalogError !== '' && (
            <div className={css.warning} data-settings-catalog-error="">
              <p className={css.warningText}>{t('settings.catalogError')}: {catalogError}</p>
            </div>
          )}
          {catalog !== null && catalog.failures.length > 0 && (
            <div className={css.warning} data-settings-catalog-failures="">
              <p className={css.warningTitle}>{t('settings.catalogFailures')}</p>
              <ul className={css.failureList}>
                {catalog.failures.map((failure, index) => (
                  <li key={`${failure.id}-${index}`}>
                    {failure.name !== '' ? `${failure.name}: ` : ''}{failure.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {catalog !== null && invalid.length > 0 && (
            <div className={css.warning} role="alert" data-settings-stale="">
              <p className={css.warningText}>{t('settings.stale', { routes: staleRoutes })}</p>
            </div>
          )}

          <div className={css.roleList}>
            {roleKeys.map(key => {
              const title = roleTitle(key)
              const description = roleDescription(key)
              const value = draft[key] ?? INHERIT_VALUE
              const choice = describeChoice(value, catalog)
              const selectId = `${uid}-select-${key}`
              const effortId = `${uid}-effort-${key}`
              const descId = `${uid}-desc-${key}`
              const effectiveId = `${uid}-effective-${key}`
              const route = choice.route
              const model = route === undefined ? undefined : catalogModelFor(catalog, route)
              const efforts = modelEfforts(catalog, route)
              const selectedEffort = draftEffort[key] ?? EFFORT_DEFAULT_VALUE
              const effortValue = route === undefined ? EFFORT_DEFAULT_VALUE : selectedEffort
              const staleEffort = route !== undefined && selectedEffort !== EFFORT_DEFAULT_VALUE
                && !efforts.some(effort => effort.id === selectedEffort)
              const defaultEffortId = model?.reasoning?.defaultEffort
              const defaultEffortName = defaultEffortId === undefined
                ? undefined
                : efforts.find(effort => effort.id === defaultEffortId)?.name ?? defaultEffortId
              const effortOptions: { value: string; label: string; disabled?: boolean }[] = []
              if (route === undefined) {
                effortOptions.push({ value: EFFORT_DEFAULT_VALUE, label: t('settings.effortInherit') })
              } else {
                effortOptions.push({
                  value: EFFORT_DEFAULT_VALUE,
                  label: choice.unavailable || efforts.length === 0
                    ? t('settings.effortDefault')
                    : defaultEffortName === undefined
                      ? t('settings.effortDefault')
                      : t('settings.effortDefaultWith', { effort: defaultEffortName }),
                })
                for (const effort of efforts) {
                  effortOptions.push({ value: effort.id, label: effort.name })
                }
                if (staleEffort) {
                  effortOptions.push({
                    value: selectedEffort,
                    label: `⚠ ${selectedEffort} — ${t('settings.unavailable')}`,
                    disabled: true,
                  })
                }
              }
              const effortDisabled = catalog === null || saving || route === undefined
                || choice.unavailable || (efforts.length === 0 && !staleEffort)
              const selectedEffortName = selectedEffort === EFFORT_DEFAULT_VALUE
                ? undefined
                : efforts.find(effort => effort.id === selectedEffort)?.name ?? selectedEffort
              const effectiveRoute = route === undefined
                ? t('settings.effectiveInherit', { route: inheritedSelection })
                : t('settings.effective', { route: modelRouteLabel(route) })
              const effective = selectedEffortName === undefined
                ? effectiveRoute
                : `${effectiveRoute} · ${t('settings.effortEffective', { effort: selectedEffortName })}`
              const flaggedRoute = choice.unavailable ? choice.route : undefined
              return (
                <div className={css.roleCard} key={key} data-role-row={key}>
                  <div className={css.roleInfo}>
                    <label className={css.roleTitle} htmlFor={selectId}>{title}</label>
                    <p className={css.roleDesc} id={descId}>{description}</p>
                  </div>
                  <div
                    className={css.roleControl}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) minmax(124px, 150px)',
                      alignItems: 'center',
                      gap: 10,
                      minWidth: 0,
                    }}
                  >
                    <select
                      id={selectId}
                      className={css.select}
                      value={value}
                      onChange={event => { changeRole(key, event.currentTarget.value) }}
                      disabled={catalog === null || saving}
                      aria-describedby={`${descId} ${effectiveId}`}
                      data-role-select={key}
                    >
                      <option value={INHERIT_VALUE}>{inheritOption}</option>
                      {selectGroups.map(group => (
                        <optgroup key={group.id} label={group.name}>
                          {group.options.map(option => (
                            <option
                              key={option.value}
                              value={option.value}
                              title={option.description}
                            >
                              {option.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {flaggedRoute !== undefined && (
                        <option value={value} disabled>
                          {formatUnavailableOption(flaggedRoute, t('settings.unavailable'))}
                        </option>
                      )}
                    </select>
                    <select
                      id={effortId}
                      className={`${css.select} ${css.effortSelect}`}
                      value={effortValue}
                      onChange={event => { changeEffort(key, event.currentTarget.value) }}
                      disabled={effortDisabled}
                      aria-label={`${title} ${t('settings.effortLabel')}`}
                      aria-describedby={effectiveId}
                      title={t('settings.effortLabel')}
                      data-role-effort={key}
                    >
                      {effortOptions.map(option => (
                        <option
                          key={option.value}
                          value={option.value}
                          disabled={option.disabled}
                        >
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className={css.effective} id={effectiveId} data-role-effective={key}>
                    {effective}
                  </p>
                </div>
              )
            })}
          </div>

          <p className={css.roleNote}>{t('settings.roleNote')}</p>

          <div className={css.footer}>
            <div className={css.actions}>
              <button
                type="button"
                className={css.primaryButton}
                onClick={() => { void save() }}
                disabled={!canSave}
                data-save-settings=""
              >
                {saving ? t('settings.saving') : t('settings.save')}
              </button>
              <button
                type="button"
                className={css.secondaryButton}
                onClick={inheritAll}
                disabled={!canInheritAll}
                data-inherit-all=""
              >
                {t('settings.inheritAll')}
              </button>
              <button
                type="button"
                className={css.secondaryButton}
                onClick={resetDraft}
                disabled={!canReset}
                data-reset-settings=""
              >
                {t('settings.reset')}
              </button>
              <span
                className={css.status}
                data-settings-status={saveState}
                role="status"
                aria-live="polite"
              >
                {statusText}
              </span>
            </div>
            {saveState === 'failed' && saveError !== null && (
              <p className={css.saveError} role="alert" data-settings-error="">
                {t('settings.saveFailed')}
                {saveError !== '' ? `: ${saveError}` : ''}
              </p>
            )}
            {updatedAt !== undefined && updatedAt > 0 && (
              <p className={css.updatedAt} data-settings-updated-at={String(updatedAt)}>
                {t('settings.updatedAt', { time: formatDateTime(updatedAt, locale) })}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
