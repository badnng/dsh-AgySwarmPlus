/** Small locale-aware display formatters for the Swarm UI. */

const pad = (value: number): string => String(value).padStart(2, '0')

/** HH:mm in local time. */
export function formatClock(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '--:--'
  const date = new Date(epochMs)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Local calendar day key (YYYY-MM-DD) used for cross-day separators. */
export function dayKey(epochMs: number): string {
  const date = new Date(epochMs)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Human day heading, e.g. `12月16日` / `Dec 16`. */
export function formatDay(epochMs: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale.startsWith('zh') ? 'zh-CN' : 'en-US', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(epochMs))
  } catch {
    const date = new Date(epochMs)
    return `${date.getMonth() + 1}/${date.getDate()}`
  }
}

/** Compact duration: 0s, 42s, 3m 05s, 1h 02m. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  if (total < 3600) {
    const minutes = Math.floor(total / 60)
    const seconds = total % 60
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${pad(seconds)}s`
  }
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  return minutes === 0 ? `${hours}h` : `${hours}h ${pad(minutes)}m`
}

/** Compact relative time: 刚刚 / 12s / 3m / 2h / 1d. */
export function formatRelative(epochMs: number, now: number, locale: string): string {
  const delta = Math.max(0, now - epochMs)
  if (delta < 5_000) return locale.startsWith('zh') ? '刚刚' : 'just now'
  if (delta < 60_000) return `${Math.round(delta / 1000)}s`
  if (delta < 3_600_000) {
    const minutes = Math.floor(delta / 60_000)
    return locale.startsWith('zh') ? `${minutes} 分钟前` : `${minutes}m ago`
  }
  if (delta < 86_400_000) {
    const hours = Math.floor(delta / 3_600_000)
    return locale.startsWith('zh') ? `${hours} 小时前` : `${hours}h ago`
  }
  const days = Math.floor(delta / 86_400_000)
  return locale.startsWith('zh') ? `${days} 天前` : `${days}d ago`
}

/** Time span shown in a grouped message header. */
export function formatSpan(firstMs: number, lastMs: number): string {
  if (lastMs - firstMs < 60_000) return formatClock(firstMs)
  return `${formatClock(firstMs)}–${formatClock(lastMs)}`
}

/** Short time for a group timestamp in the header: today clock, otherwise day + clock. */
export function formatDateTime(epochMs: number, locale: string, now = Date.now()): string {
  if (dayKey(epochMs) === dayKey(now)) return formatClock(epochMs)
  return `${formatDay(epochMs, locale)} ${formatClock(epochMs)}`
}

/** Abbreviate an unknown/long model route for compact chips. */
export function shortModel(model: string | undefined): string | undefined {
  if (model === undefined || model === '') return undefined
  return model.replace(/^([^/]+)\//, '').replace(/-dropdown$/u, '')
}
