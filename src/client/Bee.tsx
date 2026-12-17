/**
 * Pixel bee artwork, drawn independently for dsh-agyswarmplus from a 22×18 integer
 * grid. The palette is derived from a stable hash of the member name so the
 * same worker reads as the same bee in Board, Members, Overview, and Graph.
 *
 * Reduced motion stops on the first frame. Canvas pixels are painted directly
 * and rendered with `image-rendering: pixelated`, so scaling stays crisp.
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import css from './Bee.module.css'

/** Mutable state of one bee, mapped from a member status. */
export type BeeMood = 'working' | 'waiting' | 'done' | 'failed' | 'stopped' | 'coordinator'

const W = 22
const H = 18

function hashName(name: string): number {
  let hash = 7
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return hash
}

function shiftHue(hue: number, target: number, amount: number): number {
  const delta = ((target - hue + 540) % 360) - 180
  return hue + delta * amount
}

function hslHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360
  const s = saturation / 100
  const l = lightness / 100
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return `#${[f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`
}

const WORKER_HUES = [12, 150, 262, 330, 196, 228, 96, 28, 290, 175, 350, 60] as const

/** Stable hue for a member name; the coordinator is always warm gold. */
export function beeHue(name: string): number {
  if (name === 'lead') return 46
  return WORKER_HUES[hashName(name) % WORKER_HUES.length]!
}

/** Mid-tone display color for a member name. */
export function beeColor(name: string): string {
  return hslHex(beeHue(name), 78, 60)
}

function palette(name: string): Record<'spec' | 'hi' | 'mid' | 'sh' | 'ol' | 'skh' | 'sk' | 'skd', string> {
  const h = beeHue(name)
  return {
    spec: hslHex(shiftHue(h, 55, 0.28), 96, 90),
    hi: hslHex(shiftHue(h, 55, 0.18), 90, 74),
    mid: hslHex(h, 78, 60),
    sh: hslHex(shiftHue(h, 265, 0.22), 58, 44),
    ol: hslHex(shiftHue(h, 265, 0.35), 42, 19),
    skh: hslHex(shiftHue(h, 265, 0.15), 20, 30),
    sk: hslHex(shiftHue(h, 265, 0.3), 24, 18),
    skd: hslHex(shiftHue(h, 265, 0.45), 32, 10),
  }
}

type ArtState = 'working' | 'waiting' | 'landed'

function artStateOf(mood: BeeMood): ArtState {
  if (mood === 'working' || mood === 'coordinator') return 'working'
  if (mood === 'waiting') return 'waiting'
  return 'landed'
}

function paintBee(canvas: HTMLCanvasElement, name: string, mood: BeeMood, frame: 0 | 1): void {
  const c = canvas.getContext('2d')
  if (c === null) return
  canvas.width = W
  canvas.height = H
  c.imageSmoothingEnabled = false
  c.clearRect(0, 0, W, H)
  const paletteValue = palette(name)
  const queen = name === 'lead'
  const state = artStateOf(mood)
  const landed = state === 'landed'
  const draw = (x: number, y: number, color: string): void => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    c.fillStyle = color
    c.fillRect(x, y, 1, 1)
  }
  const cx = 11
  const cy = 10.5
  const rx = 7.3
  const ry = 4.8
  const inside = (x: number, y: number): boolean => {
    const nx = (x + 0.5 - cx) / rx
    const ny = (y + 0.5 - cy) / ry
    return nx * nx + ny * ny <= 1
  }
  const light = (() => {
    const raw = [-0.42, -0.62, 0.66]
    const length = Math.hypot(...raw)
    return raw.map(value => value / length)
  })()
  const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
  const rows = (spec: readonly (readonly [number, number, number])[]): number[][] => {
    const points: number[][] = []
    for (const [y, from, to] of spec) {
      for (let x = from; x <= to; x += 1) points.push([x, y])
    }
    return points
  }
  const drawWing = (points: number[][], glint: boolean): void => {
    const set = new Set(points.map(point => `${point[0]},${point[1]}`))
    for (const [x, y] of points) {
      const edge = neighbours.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`))
      draw(x, y, edge ? 'rgba(140,160,192,0.9)' : 'rgba(255,255,255,0.72)')
    }
    if (!glint) return
    const tips = points
      .filter(([x, y]) => !neighbours.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`)))
      .sort((a, b) => (a[1]! - b[1]!) || (a[0]! - b[0]!))
    const tip = tips[0]
    if (tip !== undefined) draw(tip[0]!, tip[1]!, '#FFFFFF')
  }

  let back: number[][] | null = null
  let front: number[][]
  if (landed) {
    front = rows([[5, 14, 17], [6, 13, 18]])
  } else if (frame === 0) {
    back = rows([[1, 16, 17], [2, 16, 18], [3, 15, 18], [4, 15, 17], [5, 15, 16]])
    front = rows([[0, 13, 14], [1, 12, 15], [2, 11, 15], [3, 11, 14], [4, 11, 13], [5, 11, 12]])
  } else {
    back = rows([[3, 16, 18], [4, 15, 19], [5, 16, 18]])
    front = rows([[3, 13, 16], [4, 12, 17], [5, 12, 17], [6, 13, 15]])
  }
  if (back !== null) drawWing(back, false)

  const stripe = (x: number, y: number): boolean => {
    const ny = (y + 0.5 - cy) / ry
    const u = x + 0.5 + 1.15 * ny * ny
    return (u > 10.6 && u < 12.5) || (u > 14.3 && u < 16.1) || u > 17.9
  }
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (!inside(x, y)) continue
      const nx = (x + 0.5 - cx) / rx
      const ny = (y + 0.5 - cy) / ry
      const rr = Math.min(1, nx * nx + ny * ny)
      const nz = Math.sqrt(1 - rr)
      const intensity = nx * light[0]! + ny * light[1]! + nz * light[2]!
      draw(x, y, stripe(x, y)
        ? (intensity > 0.80 ? paletteValue.skh : intensity > 0.30 ? paletteValue.sk : paletteValue.skd)
        : (intensity > 0.965 ? paletteValue.spec : intensity > 0.78 ? paletteValue.hi : intensity > 0.26 ? paletteValue.mid : paletteValue.sh))
    }
  }
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (inside(x, y)) continue
      const adjacent = neighbours.filter(([dx, dy]) => inside(x + dx, y + dy))
      if (adjacent.length === 0) continue
      const nx = (x + 0.5 - cx) / rx
      const ny = (y + 0.5 - cy) / ry
      const n = Math.hypot(nx, ny)
      const direction = (nx / n) * light[0]! + (ny / n) * light[1]!
      const nextToStripe = adjacent.some(([dx, dy]) => stripe(x + dx, y + dy))
      draw(x, y, (direction > 0.5 && !nextToStripe) ? paletteValue.sh : paletteValue.ol)
    }
  }
  draw(19, 10, paletteValue.ol)
  draw(20, 10, paletteValue.ol)
  // Face.
  draw(6, 9, '#FFFFFF')
  draw(7, 9, paletteValue.skd)
  draw(6, 10, paletteValue.skd)
  draw(7, 10, paletteValue.skd)
  draw(5, 11, 'rgba(255,128,150,0.55)')
  draw(4, 11, 'rgba(255,128,150,0.35)')
  if (queen) {
    const crown = '#F7CE5B'
    const bright = '#FFE9A6'
    const shade = '#C98A2B'
    for (let x = 5; x <= 9; x += 1) draw(x, 5, crown)
    for (const x of [5, 7, 9]) draw(x, 4, bright)
    draw(7, 3, bright)
    draw(5, 5, shade)
    draw(9, 5, shade)
    draw(7, 5, '#E4566A')
  } else {
    for (const [x, y] of [[7, 5], [6, 4], [5, 3]] as const) draw(x, y, paletteValue.ol)
    draw(4, 3, paletteValue.sk)
    for (const [x, y] of [[9, 5], [9, 4], [9, 3]] as const) draw(x, y, paletteValue.ol)
    draw(8, 2, paletteValue.sk)
  }
  drawWing(front, true)
}

export interface BeeProps {
  readonly name: string
  readonly mood?: BeeMood
  /** Rendered CSS width in px; the drawing is a 22×18 pixel grid. */
  readonly width?: number
  /** Rendered CSS height in px. */
  readonly height?: number
  readonly label?: string
  readonly className?: string
}

/** Two-frame pixel bee avatar. */
export function Bee({ name, mood = 'working', width = 22, height = 18, label, className }: BeeProps): ReactNode {
  const first = useRef<HTMLCanvasElement>(null)
  const second = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (first.current !== null) paintBee(first.current, name, mood, 0)
    if (second.current !== null) paintBee(second.current, name, mood, 1)
  }, [name, mood])
  const state = artStateOf(mood)
  const style: CSSProperties = { width, height }
  const classes = [css.bee, state === 'landed' ? css.landed : state === 'waiting' ? css.waiting : css.working, className]
    .filter(Boolean).join(' ')
  return (
    <span
      className={classes}
      style={style}
      data-bee={name}
      data-mood={mood}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
    >
      <canvas ref={first} className={css.canvas} />
      {state !== 'landed' && <canvas ref={second} className={`${css.canvas} ${css.frameOne}`} aria-hidden="true" />}
    </span>
  )
}

/** Bee mood derived from a member status. */
export function moodOf(status: string, isCoordinator = false): BeeMood {
  if (isCoordinator) return 'coordinator'
  switch (status) {
    case 'working': return 'working'
    case 'waiting':
    case 'starting': return 'waiting'
    case 'done': return 'done'
    case 'failed': return 'failed'
    case 'stopped':
    case 'removed': return 'stopped'
    default: return 'waiting'
  }
}

const TILE_SIZES = {
  sm: { tile: 44, width: 32, height: 26 },
  md: { tile: 50, width: 44, height: 36 },
  lg: { tile: 72, width: 66, height: 54 },
} as const

export interface BeeTileProps {
  readonly name: string
  readonly mood?: BeeMood
  readonly size?: keyof typeof TILE_SIZES
  readonly showStatus?: boolean
  readonly status?: string
  readonly className?: string
  readonly title?: string
}

/** Tinted square tile behind one bee. */
export function BeeTile({ name, mood = 'working', size = 'md', showStatus = false, status, className, title }: BeeTileProps): ReactNode {
  const dimensions = TILE_SIZES[size]
  const queen = name === 'lead'
  const style = {
    '--bee-color': beeColor(name),
    width: dimensions.tile,
    height: dimensions.tile,
  } as CSSProperties
  const classes = [css.tile, queen ? css.queenTile : '', className].filter(Boolean).join(' ')
  return (
    <span className={classes} style={style} title={title}>
      <Bee name={name} mood={mood} width={dimensions.width} height={dimensions.height} />
      {showStatus && (
        <i
          className={css.statusDot}
          data-status={status ?? 'working'}
          aria-hidden="true"
        />
      )}
    </span>
  )
}

/** Inline style helper for name-colored accents (e.g. member chips or graph dots). */
export function beeColorStyle(name: string): CSSProperties {
  return { '--bee-color': beeColor(name) } as CSSProperties
}
