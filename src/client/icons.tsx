/** Original line icons used by the Swarm UI (16 px grid, currentColor). */
import type { ReactNode } from 'react'

function IconBase(props: { size?: number; children: ReactNode; className?: string }): ReactNode {
  const size = props.size ?? 16
  return (
    <svg
      className={props.className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {props.children}
    </svg>
  )
}

export function IconSearch({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><circle cx="7" cy="7" r="4.2" /><path d="m10.2 10.2 3.1 3.1" /></IconBase>
}

export function IconChevronDown({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="m4 6 4 4 4-4" /></IconBase>
}

export function IconChevronRight({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="m6 4 4 4-4 4" /></IconBase>
}

export function IconArrowRight({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M3 8h9.4M9.2 4.8 12.4 8l-3.2 3.2" /></IconBase>
}

export function IconPlay({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M5 3.7v8.6l8-4.3z" fill="currentColor" stroke="none" /></IconBase>
}

export function IconPause({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><rect x="4" y="3.5" width="2.6" height="9" rx=".8" fill="currentColor" stroke="none" /><rect x="9.4" y="3.5" width="2.6" height="9" rx=".8" fill="currentColor" stroke="none" /></IconBase>
}

export function IconStepBack({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M6 4v8M12 4 7 8l5 4z" /></IconBase>
}

export function IconStepForward({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M10 4v8M4 4l5 4-5 4z" /></IconBase>
}

export function IconSkipStart({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M4 4v8M12 4 6 8l6 4z" /></IconBase>
}

export function IconCopy({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><rect x="5.2" y="5.2" width="7" height="7" rx="1.3" /><path d="M10.8 5.2V4.4a1 1 0 0 0-1-1H4.4a1 1 0 0 0-1 1v5.4a1 1 0 0 0 1 1h.8" /></IconBase>
}

export function IconCheck({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="m3.5 8.4 3 3 6-6.2" /></IconBase>
}

export function IconClose({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="m4 4 8 8M12 4l-8 8" /></IconBase>
}

export function IconRefresh({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M13 8a5 5 0 1 1-1.5-3.5M13 3v2.7h-2.7" /></IconBase>
}

export function IconExternal({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><path d="M7 3.5H4.3a1 1 0 0 0-1 1v7.2a1 1 0 0 0 1 1h7.2a1 1 0 0 0 1-1V9" /><path d="M9.6 3.5h2.9v2.9M12.5 3.5 7.3 8.7" /></IconBase>
}

export function IconSidebar({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><rect x="2.5" y="2.5" width="11" height="11" rx="1.8" /><path d="M9.6 2.7v10.6" /></IconBase>
}

export function IconPanel({ size = 16 }: { size?: number }): ReactNode {
  return <IconBase size={size}><rect x="2.5" y="2.5" width="11" height="11" rx="1.8" /><path d="M6.4 2.7v10.6" /></IconBase>
}

/** 16 px Hive/Island glyph: a tiny bee-hex mark for the Session island. */
export function SwarmIslandIcon({ size = 16 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path d="M8 1.4 13.4 4.5v7L8 14.6 2.6 11.5v-7z" stroke="currentColor" strokeWidth="1.15" opacity=".55" />
      <ellipse cx="8" cy="8.1" rx="3.35" ry="2.25" fill="currentColor" opacity=".9" />
      <path d="M6.4 6.5v3.2M8 6.2v3.8M9.6 6.5v3.2" stroke="var(--dsw-alias-bg-base, #fff)" strokeWidth=".9" opacity=".7" />
      <path d="M6.2 4.9c.5-1 1.2-1 1.7-.2M9.8 4.9c-.5-1-1.2-1-1.7-.2" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  )
}
