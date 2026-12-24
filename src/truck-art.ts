/**
 * The paintings on Pakistan's trucks, drawn afresh for two of them, on one picture. They follow photographs of real
 * ones in how they are laid out, but copy none of them. Wherever the picture is clear, the truck's own paint shows.
 */
import * as THREE from 'three'
import type { Patch } from './shaping.ts'

type G = CanvasRenderingContext2D
/** Dark, middle and light, as every petal goes from one to the other. */
type Tones = [string, string, string]
interface Colours { ground: string; deep: string; bay: string; field: string; belt: string; roses: Tones[] }

const SIZE = 2048 // each truck has half of it, one above the other
/** Where each painting is, for the first truck: left, top, width and height. */
const PLACES = {
  crown: [0, 0, 1024, 300], brow: [0, 304, 1024, 236], belt: [0, 544, 1024, 120], rope: [0, 668, 1024, 30], frill: [0, 702, 1024, 54],
  recess: [0, 760, 640, 172], eyes: [644, 760, 380, 96], plate: [644, 860, 170, 120], mirror: [818, 860, 90, 130], rosette: [912, 860, 108, 108], tape: [0, 936, 640, 60],
  bay0: [1024, 0, 190, 448], bay1: [1216, 0, 190, 448], bay2: [1408, 0, 190, 448], door: [1600, 0, 210, 448], flap: [1814, 0, 232, 232],
  top0: [1024, 452, 190, 120], top1: [1216, 452, 190, 120], top2: [1408, 452, 190, 120],
  tail: [1024, 576, 512, 224], gate: [1024, 804, 512, 216], arch: [1540, 576, 506, 250], side: [1540, 830, 506, 190], blank: [1900, 320, 60, 60],
} as const
export type Painting = keyof typeof PLACES
export const TRUCKS = 2

const [GOLD, CREAM, BLUE, GREEN, RED, NIGHT] = ['#f5bf2b', '#fff3d2', '#1b4fae', '#138548', '#c8201d', '#141225']
const PINK: Tones = ['#a3174f', '#ee5c92', '#ffd3df']
const ORANGE: Tones = ['#b3340c', '#f58a1f', '#ffe08a']
const WHITE: Tones = ['#7f8fc0', '#e9ecf7', '#ffffff']
const YELLOW: Tones = ['#c46a08', '#f9c42a', '#fff4b0']
const SKY: Tones = ['#123e94', '#2f8fd8', '#c4ecff']
const LEAF: Tones = ['#0a4d2b', '#1b9a53', '#b5e36a']

const SCHEMES: Colours[] = [
  { ground: '#b8221b', deep: '#5e0f14', bay: '#e8951c', field: '#d96f16', belt: '#17539f', roses: [PINK, YELLOW, WHITE, SKY] },
  { ground: '#0f5f9c', deep: '#0c2550', bay: '#1a93a6', field: '#0f7488', belt: '#a81f2a', roses: [ORANGE, PINK, WHITE, YELLOW] },
]
const URDU = '"Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Urdu Typesetting", "Noto Naskh Arabic", "Geeza Pro", "Times New Roman", serif'

/** Part of a painting on a truck. `from` and `to` are how much of its width, from 0 to 1. */
export function patch(truck: number, name: Painting, from = 0, to = 1): Patch {
  const [x, y, w, h] = PLACES[name]
  const [left, top] = [x + 1, y + truck * (SIZE / 2) + 1]
  return [(left + (w - 2) * from) / SIZE, 1 - (top + h - 2) / SIZE, (left + (w - 2) * to) / SIZE, 1 - top / SIZE]
}

/** Somewhere clear. */
export const BLANK: [number, number] = [(PLACES.blank[0] + 30) / SIZE, 1 - (PLACES.blank[1] + 30) / SIZE]

export function paintTrucks(small: boolean): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = small ? SIZE / 2 : SIZE
  const g = canvas.getContext('2d')!
  if (small) g.scale(0.5, 0.5)
  SCHEMES.forEach((c, truck) => {
    const draw: Record<Painting, (w: number, h: number) => void> = {
      crown: (w, h) => crown(g, w, h, c), brow: (w, h) => brow(g, w, h, c), belt: (w, h) => belt(g, w, h, c), rope: (w, h) => rope(g, w, h), frill: (w, h) => frill(g, w, h, c),
      recess: (w, h) => recess(g, w, h, c), eyes: (w, h) => eyes(g, w, h), plate: (w, h) => plate(g, w, h, c), mirror: (w, h) => mirror(g, w, h, c),
      rosette: (w, h) => rosette(g, w / 2, h / 2, w * 0.48, c), tape: (w, h) => tape(g, w, h),
      bay0: (w, h) => bay(g, w, h, c, 0), bay1: (w, h) => bay(g, w, h, c, 1), bay2: (w, h) => bay(g, w, h, c, 2), door: (w, h) => door(g, w, h, c), flap: (w, h) => flap(g, w, h, c),
      top0: (w, h) => top(g, w, h, c, 0), top1: (w, h) => top(g, w, h, c, 1), top2: (w, h) => top(g, w, h, c, 2),
      tail: (w, h) => tail(g, w, h, c), gate: (w, h) => gate(g, w, h, c, truck), arch: (w, h) => arch(g, w, h, c), side: (w, h) => side(g, w, h, c), blank: () => {},
    }
    const half = (truck * SIZE) / 2
    for (const [name, [x, y, w, h]] of Object.entries(PLACES) as [Painting, readonly [number, number, number, number]][]) {
      g.save()
      g.beginPath()
      g.rect(x, y + (truck * SIZE) / 2, w, h)
      g.clip()
      g.translate(x, y + (truck * SIZE) / 2)
      draw[name](w, h)
      g.restore()
    }
    // Dust and sun, over what is painted and nothing else.
    g.save()
    g.beginPath()
    g.rect(0, half, SIZE, SIZE / 2)
    g.clip()
    g.globalCompositeOperation = 'source-atop'
    let seed = 7
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let k = 0; k < 900; k++) {
      const [x, y, r] = [chance() * SIZE, half + (chance() * SIZE) / 2, 6 + chance() * 46]
      const stain = g.createRadialGradient(x, y, 0, x, y, r)
      const tone = chance() < 0.55 ? '122,98,66' : '40,26,14'
      stain.addColorStop(0, `rgba(${tone},${0.05 + chance() * 0.13})`)
      stain.addColorStop(1, `rgba(${tone},0)`)
      g.fillStyle = stain
      g.fillRect(x - r, y - r * 1.6, r * 2, r * 3.2)
    }
    for (let k = 0; k < 500; k++) box(g, chance() * SIZE, half + (chance() * SIZE) / 2, 0.8 + chance() * 1.4, 4 + chance() * 26, `rgba(${chance() < 0.5 ? '60,38,20' : '225,212,185'},${0.12 + chance() * 0.22})`)
    g.restore()
  })
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.premultiplyAlpha = true
  map.anisotropy = 8
  map.channel = 1
  return map
}

// --- strokes and flowers -----------------------------------------------------------------

const TURN = Math.PI * 2
function disc(g: G, x: number, y: number, r: number, colour: string | CanvasGradient) {
  g.fillStyle = colour
  g.beginPath()
  g.arc(x, y, r, 0, TURN)
  g.fill()
}

function box(g: G, x: number, y: number, w: number, h: number, colour: string | CanvasGradient, round = 0) {
  g.fillStyle = colour
  g.beginPath()
  g.roundRect(x, y, w, h, round)
  g.fill()
}

function shape(g: G, points: [number, number][], colour: string | CanvasGradient) {
  g.fillStyle = colour
  g.beginPath()
  for (const p of points) g.lineTo(...p)
  g.fill()
}

/** One stroke of a full brush, dark where it starts and light where it ends. */
function stroke(g: G, x: number, y: number, angle: number, long: number, wide: number, [dark, middle, light]: Tones) {
  g.save()
  g.translate(x, y)
  g.rotate(angle)
  const run = g.createLinearGradient(0, 0, long, 0)
  run.addColorStop(0, dark)
  run.addColorStop(0.55, middle)
  run.addColorStop(1, light)
  g.fillStyle = run
  g.beginPath()
  g.moveTo(0, 0)
  g.bezierCurveTo(long * 0.3, -wide * 1.1, long * 0.95, -wide * 1.2, long, 0)
  g.bezierCurveTo(long * 0.95, wide * 1.2, long * 0.3, wide * 1.1, 0, 0)
  g.fill()
  g.restore()
}

/** A rose seen from the front, petal over petal. */
function rose(g: G, x: number, y: number, r: number, tones: Tones, turn = 0) {
  for (let k = 0; k < 6; k++) stroke(g, x, y, turn + (k / 6) * TURN + 0.5, r * 1.32, r * 0.24, LEAF)
  for (let k = 0; k < 7; k++) stroke(g, x, y, turn + (k / 7) * TURN, r, r * 0.42, tones)
  for (let k = 0; k < 5; k++) stroke(g, x, y, turn + ((k + 0.5) / 5) * TURN, r * 0.66, r * 0.3, tones)
  disc(g, x, y, r * 0.26, tones[0])
  g.strokeStyle = tones[2]
  g.lineWidth = Math.max(r * 0.06, 0.8)
  for (const [size, from] of [[0.19, 0.4], [0.1, 2.6]]) {
    g.beginPath()
    g.arc(x, y, r * size, from, from + 4)
    g.stroke()
  }
}

/** A daisy, for where there is less room. */
function daisy(g: G, x: number, y: number, r: number, tones: Tones) {
  for (let k = 0; k < 8; k++) stroke(g, x, y, (k / 8) * TURN, r, r * 0.27, tones)
  disc(g, x, y, r * 0.27, NIGHT)
  disc(g, x, y, r * 0.17, GOLD)
}

/** A curling stem, with leaves and a rose at its end. */
function spray(g: G, x: number, y: number, angle: number, long: number, tones: Tones, curl = 0.6) {
  const at = (t: number): [number, number] => [x + Math.cos(angle + t * curl) * long * t, y + Math.sin(angle + t * curl) * long * t]
  g.strokeStyle = LEAF[1]
  g.lineWidth = Math.max(long * 0.03, 1)
  g.beginPath()
  for (let t = 0; t <= 1; t += 0.1) g.lineTo(...at(t))
  g.stroke()
  for (let t = 0.2; t < 0.8; t += 0.16) for (const way of [-0.95, 0.95]) stroke(g, ...at(t), angle + t * curl + way, long * 0.26, long * 0.06, LEAF)
  rose(g, ...at(1), long * 0.24, tones, angle)
}

function beads(g: G, from: [number, number], to: [number, number], step: number, r: number, colours: string[]) {
  const n = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / step))
  for (let k = 0; k <= n; k++) disc(g, from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n, r, colours[k % colours.length])
}

/** Nested frames with beads in between, and the inside filled. Gives how thick it is. */
function frame(g: G, x: number, y: number, w: number, h: number, thick: number, colours: [string, string, string], inside: string): number {
  const [outer, line, band] = colours
  box(g, x, y, w, h, outer)
  box(g, x + thick * 0.18, y + thick * 0.18, w - thick * 0.36, h - thick * 0.36, line)
  box(g, x + thick * 0.32, y + thick * 0.32, w - thick * 0.64, h - thick * 0.64, band)
  const mid = thick * 0.6
  for (const [a, b] of [[[x + mid, y + mid], [x + w - mid, y + mid]], [[x + mid, y + h - mid], [x + w - mid, y + h - mid]], [[x + mid, y + mid], [x + mid, y + h - mid]], [[x + w - mid, y + mid], [x + w - mid, y + h - mid]]] as [[number, number], [number, number]][]) {
    beads(g, a, b, thick * 0.56, thick * 0.16, [CREAM, GOLD, CREAM, '#5fd0e0'])
  }
  box(g, x + thick * 0.86, y + thick * 0.86, w - thick * 1.72, h - thick * 1.72, line)
  box(g, x + thick, y + thick, w - thick * 2, h - thick * 2, inside)
  return thick
}

/** Dots all over, as if flicked off a brush. */
function speckle(g: G, w: number, h: number, step: number, r: number, colours: string[]) {
  for (let j = 0; j * step < h + step; j++) for (let i = 0; i * step < w + step; i++) disc(g, (i + (j % 2) / 2) * step, j * step * 0.87, r, colours[(i + j * 2) % colours.length])
}

function words(g: G, text: string, x: number, y: number, size: number, colour: string, edge: string, most: number) {
  g.direction = 'rtl'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `bold ${size}px ${URDU}`
  g.lineJoin = 'round'
  g.lineWidth = size * 0.15
  g.strokeStyle = edge
  g.strokeText(text, x, y, most)
  g.fillStyle = colour
  g.fillText(text, x, y, most)
}

// --- pictures ----------------------------------------------------------------------------

/** Spokes of many colours, like a paper windmill. */
function pinwheel(g: G, x: number, y: number, r: number) {
  const colours = [RED, CREAM, GREEN, GOLD, BLUE, CREAM]
  for (let k = 0; k < 12; k++) {
    g.fillStyle = colours[k % 6]
    g.beginPath()
    g.moveTo(x, y)
    g.arc(x, y, r, (k / 12) * TURN, ((k + 1) / 12) * TURN)
    g.fill()
  }
  g.strokeStyle = GOLD
  g.lineWidth = r * 0.1
  g.beginPath()
  g.arc(x, y, r, 0, TURN)
  g.stroke()
  disc(g, x, y, r * 0.16, NIGHT)
  disc(g, x, y, r * 0.09, GOLD)
}

function starAt(g: G, x: number, y: number, r: number, colours: [string, string], turn = -Math.PI / 2) {
  // Each point is folded down its middle, half in light and half in shade.
  for (let k = 0; k < 10; k++) {
    const [a, b] = [turn + (k / 10) * TURN, turn + ((k + 1) / 10) * TURN]
    const [ra, rb] = k % 2 ? [r * 0.42, r] : [r, r * 0.42]
    shape(g, [[x, y], [x + Math.cos(a) * ra, y + Math.sin(a) * ra], [x + Math.cos(b) * rb, y + Math.sin(b) * rb]], colours[k % 2])
  }
}

function crescent(g: G, x: number, y: number, r: number, colour: string) {
  g.fillStyle = colour
  g.beginPath()
  g.arc(x, y, r, 0.35, Math.PI - 0.35)
  g.arc(x, y - r * 0.32, r * 0.95, Math.PI - 0.6, 0.6, true)
  g.fill()
}

function flag(g: G, x: number, y: number, w: number) {
  const h = w * 0.66
  box(g, x, y, w, h, '#ffffff')
  box(g, x + w * 0.25, y, w * 0.75, h, '#0b5a34')
  disc(g, x + w * 0.62, y + h * 0.5, h * 0.27, '#ffffff')
  disc(g, x + w * 0.67, y + h * 0.44, h * 0.24, '#0b5a34')
  starAt(g, x + w * 0.72, y + h * 0.36, h * 0.12, ['#ffffff', '#ffffff'], -0.9)
}

/** Places people are proud of, in a half round: 0 is the Faisal Mosque under the Margalla Hills, 1 mountains and a lake, 2 a river and a bridge. */
function view(g: G, x: number, y: number, w: number, h: number, which: number) {
  g.save()
  g.beginPath()
  g.moveTo(x, y + h)
  g.lineTo(x, y + h * 0.5)
  g.ellipse(x + w / 2, y + h * 0.5, w / 2, h * 0.5, 0, Math.PI, TURN)
  g.lineTo(x + w, y + h)
  g.closePath()
  g.clip()
  const at = (a: number, b: number): [number, number] => [x + a * w, y + b * h]
  const sky = g.createLinearGradient(0, y, 0, y + h * 0.7)
  for (const [t, colour] of [[0, '#1670c9'], [0.55, '#8fd0f2'], [1, which === 1 ? '#ffc98a' : '#fff0c0']] as const) sky.addColorStop(t, colour)
  box(g, x, y, w, h, sky)
  const hills = (points: [number, number][], dark: string, light: string) => {
    const run = g.createLinearGradient(0, y + h * 0.2, 0, y + h * 0.8)
    run.addColorStop(0, light)
    run.addColorStop(1, dark)
    shape(g, points.map(([a, b]) => at(a, b)), run)
  }
  for (const [a, b, r] of [[0.2, 0.25, 0.05], [0.27, 0.22, 0.065], [0.34, 0.26, 0.045], [0.74, 0.32, 0.05], [0.8, 0.3, 0.04]]) disc(g, ...at(a, b), r * w, 'rgba(255,255,255,0.75)')
  if (which === 1) {
    disc(g, ...at(0.72, 0.36), w * 0.06, '#ffe75e')
    hills([[-0.1, 0.75], [0.2, 0.32], [0.32, 0.45], [0.5, 0.18], [0.72, 0.52], [0.84, 0.4], [1.1, 0.75]], '#34508f', '#9fb4de')
    for (const peak of [[[0.42, 0.29], [0.5, 0.18], [0.58, 0.3], [0.53, 0.27], [0.49, 0.33]], [[0.14, 0.4], [0.2, 0.32], [0.26, 0.39], [0.2, 0.38]]] as [number, number][][]) shape(g, peak.map(([a, b]) => at(a, b)), '#ffffff')
  } else hills([[-0.1, 0.7], [0.1, 0.42], [0.3, 0.52], [0.5, 0.36], [0.75, 0.5], [0.92, 0.4], [1.1, 0.7]], '#0e6b3a', '#6fbf6a')
  hills([[-0.1, 0.68], [0.3, 0.6], [0.7, 0.66], [1.1, 0.6], [1.1, 1.1], [-0.1, 1.1]], '#0d7a35', '#8fd24a')
  if (which === 0) {
    for (const [a, top] of [[0.24, 0.24], [0.76, 0.24], [0.33, 0.33], [0.67, 0.33]]) {
      shape(g, [at(a - 0.014, 0.74), at(a - 0.011, top + 0.06), at(a, top - 0.06), at(a + 0.011, top + 0.06), at(a + 0.014, 0.74)], '#f7f7f2')
    }
    // Its roof is a tent of concrete, in folds.
    const folds = [[0.25, 0.73], [0.36, 0.66], [0.43, 0.74], [0.5, 0.67], [0.57, 0.74], [0.64, 0.66], [0.75, 0.73]] as [number, number][]
    folds.slice(1).forEach((to, k) => shape(g, [at(0.5, 0.37), at(...folds[k]), at(...to)], ['#ffffff', '#b9c6d4', '#eef3f7', '#ffffff', '#a9b8c8', '#dfe7ee'][k]))
    box(g, ...at(0.22, 0.735), w * 0.56, h * 0.03, '#e9e4d6')
  } else {
    g.fillStyle = '#2a9ddb'
    g.beginPath()
    g.moveTo(...at(0.38, 0.66))
    g.bezierCurveTo(...at(0.7, 0.72), ...at(0.2, 0.84), ...at(0.1, 1))
    g.lineTo(...at(0.9, 1))
    g.bezierCurveTo(...at(0.75, 0.86), ...at(0.86, 0.74), ...at(0.5, 0.66))
    g.fill()
    g.strokeStyle = '#d6f3ff'
    g.lineWidth = Math.max(1, h * 0.012)
    for (const [a, b, long] of [[0.42, 0.82, 0.14], [0.55, 0.9, 0.18], [0.36, 0.93, 0.1]]) { g.beginPath(); g.moveTo(...at(a, b)); g.lineTo(...at(a + long, b)); g.stroke() }
    if (which === 1) {
      shape(g, [at(0.15, 0.62), at(0.23, 0.52), at(0.31, 0.62)], '#7b2517')
      box(g, ...at(0.17, 0.62), w * 0.12, h * 0.1, '#e9b36b')
    }
  }
  for (const [a, b, r] of [[0.06, 0.72, 0.07], [0.94, 0.72, 0.07], [0.12, 0.78, 0.05], [0.89, 0.8, 0.05]]) { disc(g, ...at(a, b), r * w, '#0b5c2c'); disc(g, ...at(a - 0.012, b - 0.03), r * w * 0.6, '#3fae49') }
  g.restore()
}

function peacock(g: G, x: number, y: number, r: number) {
  for (const [ring, count] of [[1.12, 17], [0.86, 14], [0.6, 11]]) {
    for (let k = 0; k < count; k++) {
      const a = Math.PI + (k / (count - 1)) * Math.PI
      stroke(g, x, y + 0.3 * r, a, r * (ring + 0.1), r * 0.085, ['#07502f', '#16a05b', '#8fe07a'])
      const [px, py] = [x + Math.cos(a) * r * ring, y + 0.3 * r + Math.sin(a) * r * ring]
      disc(g, px, py, r * 0.078, GOLD)
      disc(g, px, py, r * 0.055, '#1450a8')
      disc(g, px, py, r * 0.026, '#0a1a3a')
    }
  }
  const blue = g.createLinearGradient(x - r * 0.2, 0, x + r * 0.2, 0)
  blue.addColorStop(0, '#5aa2ff')
  blue.addColorStop(1, '#0d2f8c')
  g.strokeStyle = g.fillStyle = blue
  g.beginPath()
  g.ellipse(x, y + r * 0.45, r * 0.21, r * 0.36, 0, 0, TURN)
  g.fill()
  g.lineCap = 'round'
  g.lineWidth = r * 0.15
  g.beginPath()
  g.moveTo(x, y + r * 0.2)
  g.quadraticCurveTo(x + r * 0.14, y - r * 0.05, x + r * 0.02, y - r * 0.24)
  g.stroke()
  disc(g, x + r * 0.01, y - r * 0.27, r * 0.1, '#2c62cf')
  disc(g, x - r * 0.03, y - r * 0.29, r * 0.028, '#ffffff')
  disc(g, x - r * 0.035, y - r * 0.29, r * 0.014, '#000000')
  shape(g, [[x - r * 0.08, y - r * 0.3], [x - r * 0.21, y - r * 0.25], [x - r * 0.08, y - r * 0.22]], GOLD)
  for (const a of [-0.35, 0, 0.35]) disc(g, x + Math.sin(a) * r * 0.18, y - r * 0.48, r * 0.03, GOLD)
}

/** Rings of beads and petals round a picture. */
function medallion(g: G, x: number, y: number, r: number, c: Colours, which: number) {
  for (let k = 0; k < 24; k++) stroke(g, x, y, (k / 24) * TURN, r * 1.16, r * 0.12, k % 2 ? ORANGE : LEAF)
  for (const [size, colour] of [[1, NIGHT], [0.95, GOLD], [0.89, c.ground], [0.72, GOLD], [0.68, CREAM]] as const) disc(g, x, y, r * size, colour)
  for (let k = 0; k < 20; k++) disc(g, x + Math.cos((k / 20) * TURN) * r * 0.805, y + Math.sin((k / 20) * TURN) * r * 0.805, r * 0.05, k % 2 ? CREAM : '#5fd0e0')
  if (which === 0) peacock(g, x, y, r * 0.46)
  else if (which === 1) {
    for (let k = 0; k < 5; k++) rose(g, x + Math.cos((k / 5) * TURN - 1.57) * r * 0.36, y + Math.sin((k / 5) * TURN - 1.57) * r * 0.36, r * 0.2, c.roses[k % 4])
    rose(g, x, y, r * 0.24, c.roses[0])
  } else {
    disc(g, x, y, r * 0.66, '#0b5a34')
    crescent(g, x, y + r * 0.04, r * 0.44, CREAM)
    starAt(g, x, y - r * 0.12, r * 0.22, [GOLD, '#fff0a8'])
  }
}

// --- the paintings -----------------------------------------------------------------------

/** The top of the crown, in wedges that spread from the middle, with the star and crescent. */
function crown(g: G, w: number, h: number, c: Colours) {
  const foot = (t: number) => w * (0.5 + (t - 0.5) * 0.72)
  box(g, 0, 0, w, h, NIGHT)
  speckle(g, w, h, 15, 2, ['#e85b9a', '#5fd0e0', GOLD])
  const cuts = [0, 0.1, 0.24, 0.385, 0.615, 0.76, 0.9, 1]
  const grounds = [NIGHT, '#1b4fae', '#cf2a22', '#12713f', '#cf2a22', '#1b4fae', NIGHT]
  grounds.forEach((ground, k) => {
    g.save()
    g.beginPath()
    for (const p of [[cuts[k] * w, 0], [cuts[k + 1] * w, 0], [foot(cuts[k + 1]), h], [foot(cuts[k]), h]]) g.lineTo(p[0], p[1])
    g.clip()
    box(g, 0, 0, w, h, ground)
    if (ground === NIGHT) speckle(g, w, h, 15, 2, ['#e85b9a', '#5fd0e0', GOLD])
    else speckle(g, w, h, 13, 3.4, ground === '#cf2a22' ? ['#ffb3a0', GOLD, '#ff7a5c'] : ground === '#12713f' ? ['#7fe08a', '#d4f09a', '#45b86a'] : ['#8fd0ff', CREAM, '#4f9cf0'])
    g.restore()
  })
  for (const way of [-1, 1]) {
    pinwheel(g, w * (0.5 + way * 0.215), h * 0.66, h * 0.22)
    pinwheel(g, w * (0.5 + way * 0.335), h * 0.3, h * 0.19)
    pinwheel(g, w * (0.5 + way * 0.29), h * 1.02, h * 0.17)
    flag(g, w * (0.5 + way * 0.175) - 34, h * 0.09, 68)
    rose(g, w * (0.5 + way * 0.372), h * 0.76, h * 0.12, c.roses[0])
    daisy(g, w * (0.5 + way * 0.455), h * 0.28, h * 0.11, c.roses[1])
    daisy(g, w * (0.5 + way * 0.425), h * 0.55, h * 0.09, c.roses[3])
  }
  for (const cut of cuts.slice(1, -1)) {
    for (const [wide, colour] of [[13, NIGHT], [8, GOLD]] as const) {
      g.strokeStyle = colour
      g.lineWidth = wide
      g.beginPath()
      g.moveTo(cut * w, 0)
      g.lineTo(foot(cut), h)
      g.stroke()
    }
  }
  const [x, y] = [w / 2, h * 0.52]
  for (const [r, colour] of [[0.43, NIGHT], [0.41, GOLD], [0.37, RED]] as const) disc(g, x, y, h * r, colour)
  crescent(g, x, y, h * 0.36, '#ffd23c')
  for (let k = 0; k < 5; k++) stroke(g, x, y - h * 0.03, -Math.PI / 2 + ((k + 0.5) / 5) * TURN, h * 0.2, h * 0.035, LEAF)
  starAt(g, x, y - h * 0.03, h * 0.27, ['#f0641e', '#ffd9a0'])
  starAt(g, x, y - h * 0.03, h * 0.12, [BLUE, '#7cc4ff'])
  box(g, 0, h * 0.95, w, h * 0.05, GOLD)
}

/** Below it, a verse in a carved frame between two views. */
function brow(g: G, w: number, h: number, c: Colours) {
  frame(g, 0, 0, w, h, 26, [NIGHT, GOLD, c.belt], c.field)
  for (const way of [-1, 1]) {
    const x = w * (0.5 + way * 0.32)
    // A lotus that holds a view.
    for (let k = 0; k < 9; k++) stroke(g, x, h * 0.72, Math.PI + ((k + 0.5) / 9) * Math.PI, h * 0.52, h * 0.09, k % 2 ? SKY : PINK)
    for (const [r, colour] of [[0.29, NIGHT], [0.275, GOLD], [0.25, CREAM]] as const) disc(g, x, h * 0.48, h * r, colour)
    g.save()
    g.beginPath()
    g.arc(x, h * 0.48, h * 0.235, 0, TURN)
    g.clip()
    view(g, x - h * 0.27, h * 0.2, h * 0.54, h * 0.54, way < 0 ? 0 : 1)
    g.restore()
    for (let k = 0; k < 7; k++) stroke(g, x, h * 0.88, Math.PI + ((k + 0.5) / 7) * Math.PI, h * 0.2, h * 0.05, LEAF)
    for (const [dx, dy, n] of [[-0.085, 0.3, 0], [0.085, 0.3, 1], [-0.09, 0.68, 2], [0.09, 0.68, 3]]) rose(g, x + dx * w, h * dy, h * 0.085, c.roses[n])
  }
  // The frame, with a crest above.
  const [x0, y0, fw, fh] = [w * 0.295, h * 0.2, w * 0.41, h * 0.6]
  for (let k = 0; k < 11; k++) stroke(g, w / 2, h * 0.27, Math.PI + (k / 10) * Math.PI, w * 0.07, h * 0.035, YELLOW)
  for (const [inset, colour] of [[0, '#3b1c0c'], [4, '#b8762a'], [9, '#f0c46a'], [13, '#7a4316'], [20, '#e6ad48'], [24, '#4b0d12']] as const) box(g, x0 + inset, y0 + inset, fw - inset * 2, fh - inset * 2, colour, 16 - inset * 0.4)
  for (const [px, py] of [[x0, y0], [x0 + fw, y0], [x0, y0 + fh], [x0 + fw, y0 + fh]]) { disc(g, px, py, 19, '#3b1c0c'); disc(g, px, py, 16, '#d99a3a'); disc(g, px, py, 9, '#7a4316'); disc(g, px, py, 5, '#ffe39a') }
  words(g, 'ماشاء اللہ', w / 2, y0 + fh * 0.5, fh * 0.46, '#ffffff', '#1d0407', fw * 0.8)
}

/** Three carved panels, light on the upper edges and dark on the lower. */
function recess(g: G, w: number, h: number, c: Colours) {
  box(g, 0, 0, w, h, '#241108')
  ;[[0.01, 0.36], [0.385, 0.23], [0.63, 0.36]].forEach(([from, wide], k) => {
    const [x, y, pw, ph] = [w * from, h * 0.07, w * wide, h * 0.86]
    const tones = k === 1 ? ['#3a0d10', '#8f2a22', '#d8763c'] : ['#0b3b26', '#1f7a4c', '#7fbf6a']
    for (const [inset, colour] of [[0, '#f0c46a'], [4, '#7a4316'], [8, '#d99a3a'], [13, tones[0]], [17, tones[1]]] as const) box(g, x + inset, y + inset, pw - inset * 2, ph - inset * 2, colour, 6)
    const [cx, cy] = [x + pw / 2, y + ph / 2]
    for (const [size, colour] of [[1, tones[0]], [0.9, tones[2]], [0.78, '#5a2c0e'], [0.7, '#e0a94a'], [0.56, '#4b0d12']] as const) {
      g.fillStyle = colour
      g.beginPath()
      for (let t = 0; t < 48; t++) {
        const [a, out] = [(t / 48) * TURN, size * (1 + 0.1 * Math.cos((t / 48) * TURN * 8))]
        g.lineTo(cx + Math.cos(a) * pw * 0.33 * out, cy + Math.sin(a) * ph * 0.3 * out)
      }
      g.fill()
    }
    rose(g, cx, cy, ph * 0.15, c.roses[k])
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (const bend of [-0.45, 0, 0.45]) stroke(g, cx + dx * pw * 0.42, cy + dy * ph * 0.36, Math.atan2(-dy, -dx) + bend, ph * 0.2, ph * 0.035, YELLOW)
  })
}

function rope(g: G, w: number, h: number) {
  const colours = [RED, CREAM, BLUE, GOLD, GREEN, CREAM]
  box(g, 0, 0, w, h, NIGHT)
  for (let k = -2; k < 70; k++) shape(g, [[k * 16, h], [k * 16 + 14, h], [k * 16 + 26, 0], [k * 16 + 12, 0]], colours[(k + 12) % 6])
  box(g, 0, 0, w, h * 0.12, GOLD)
  box(g, 0, h * 0.88, w, h * 0.12, GOLD)
}

/** Leaves that overlap in a row, each of three strokes, edged with dots. */
function frill(g: G, w: number, h: number, c: Colours) {
  box(g, 0, 0, w, h, c.deep)
  const step = w / 16
  for (let k = 0; k <= 16; k++) {
    const x = k * step
    const tones = [ORANGE, LEAF, SKY, PINK][k % 4]
    for (const [r, colour] of [[0.5, NIGHT], [0.47, tones[1]], [0.35, tones[2]], [0.22, tones[0]]] as const) {
      g.fillStyle = colour
      g.beginPath()
      g.ellipse(x, 0, step * r * 1.12, h * r * 1.9, 0, 0, Math.PI)
      g.fill()
    }
    for (let t = 0; t <= 6; t++) disc(g, x + Math.cos((t / 6) * Math.PI) * step * 0.44, Math.sin((t / 6) * Math.PI) * h * 0.72, 1.9, CREAM)
  }
  box(g, 0, 0, w, h * 0.1, GOLD)
}

/** Along the bottom of the sides. */
function belt(g: G, w: number, h: number, c: Colours) {
  box(g, 0, 0, w, h, c.belt)
  const step = w / 8
  for (let k = 0; k < 8; k++) {
    const x = (k + 0.5) * step
    if (k % 2) {
      for (const [r, colour] of [[0.5, GOLD], [0.45, NIGHT], [0.41, [RED, GREEN][(k >> 1) % 2]]] as const) shape(g, [[x - step * r, h / 2], [x, h * (0.5 - r * 0.82)], [x + step * r, h / 2], [x, h * (0.5 + r * 0.82)]], colour)
      rose(g, x, h / 2, h * 0.19, c.roses[(k >> 1) % 4])
    } else {
      for (const way of [-1, 1]) {
        spray(g, x + way * step * 0.02, h * 0.62, way > 0 ? -0.75 : Math.PI + 0.75, step * 0.32, c.roses[(k / 2 + 1) % 4], way * 0.6)
        stroke(g, x, h * 0.62, way > 0 ? 0.35 : Math.PI - 0.35, step * 0.36, h * 0.07, LEAF)
      }
      daisy(g, x, h * 0.42, h * 0.15, c.roses[(k / 2 + 2) % 4])
    }
    for (const y of [0.24, 0.76]) pinwheel(g, k * step, h * y, h * 0.085)
  }
  for (const [y, tall, colour] of [[0, 0.1, NIGHT], [0.03, 0.05, GOLD], [0.9, 0.1, NIGHT], [0.92, 0.05, GOLD]] as const) box(g, 0, h * y, w, h * tall, colour)
}

/** One of the tall arches along the sides. */
function bay(g: G, w: number, h: number, c: Colours, which: number) {
  box(g, 0, 0, w, h, c.deep)
  const field = g.createLinearGradient(0, h * 0.1, 0, h)
  field.addColorStop(0, c.bay)
  field.addColorStop(1, c.field)
  // A scalloped arch.
  const path = (inset: number) => {
    const [half, top, spring] = [w * 0.44 - inset, h * 0.05 + inset, h * 0.23]
    g.beginPath()
    g.moveTo(w / 2 - half, h - inset - 5)
    g.lineTo(w / 2 - half, spring)
    const n = 7
    for (let k = 0; k < n; k++) {
      const at = (t: number): [number, number] => [w / 2 - Math.cos(t * Math.PI) * half, spring - Math.sin(t * Math.PI) ** 0.85 * (spring - top)]
      const [mid, to] = [at((k + 0.5) / n), at((k + 1) / n)]
      const out = 1.17
      g.quadraticCurveTo(w / 2 + (mid[0] - w / 2) * out, spring + (mid[1] - spring) * out, ...to)
    }
    g.lineTo(w / 2 + half, h - inset - 5)
    g.closePath()
  }
  for (const way of [-1, 1]) daisy(g, w * (0.5 + way * 0.42), h * 0.055, w * 0.1, c.roses[1])
  for (const [inset, colour] of [[-3, GOLD], [2, NIGHT], [5, CREAM], [8, field]] as const) {
    path(inset)
    g.fillStyle = colour
    g.fill()
  }
  g.save()
  path(9)
  g.clip()
  speckle(g, w, h, 22, 1.4, ['rgba(255,240,190,0.5)'])
  const middle = h * 0.36
  medallion(g, w / 2, middle, w * 0.3, c, which)
  for (const way of [-1, 1]) {
    stroke(g, w / 2 + way * w * 0.12, h * 0.56, way > 0 ? 0.3 : Math.PI - 0.3, w * 0.28, w * 0.05, LEAF)
    stroke(g, w / 2 + way * w * 0.1, h * 0.565, way > 0 ? 0.8 : Math.PI - 0.8, w * 0.2, w * 0.04, LEAF)
  }
  rose(g, w / 2, h * 0.57, w * 0.13, c.roses[which])
  box(g, 0, h * 0.655, w, h * 0.012, NIGHT)
  box(g, 0, h * 0.667, w, h * 0.012, GOLD)
  view(g, w * 0.12, h * 0.7, w * 0.76, h * 0.215, which)
  g.restore()
  for (const x of [0.105, 0.895]) beads(g, [w * x, h * 0.7], [w * x, h * 0.96], 11, 2.6, [CREAM, GOLD, RED])
  frillAt(g, w * 0.07, h * 0.935, w * 0.86, h * 0.05)
}

function frillAt(g: G, x: number, y: number, w: number, h: number) {
  for (let k = 0; k < 7; k++) {
    const [cx, tones] = [x + ((k + 0.5) / 7) * w, [ORANGE, LEAF, SKY, PINK][k % 4]]
    for (const [r, colour] of [[0.5, tones[1]], [0.34, tones[2]]] as const) { g.fillStyle = colour; g.beginPath(); g.ellipse(cx, y, (w / 7) * r, h * r * 2, 0, 0, Math.PI); g.fill() }
  }
}

/** The small panels over the arches. */
function top(g: G, w: number, h: number, c: Colours, which: number) {
  frame(g, 0, 0, w, h, 13, [NIGHT, GOLD, c.ground], [CREAM, c.belt, '#f4d9a0'][which])
  if (which === 1) {
    for (const way of [-1, 1]) for (const n of [0, 1]) stroke(g, w / 2, h / 2, (way > 0 ? 0 : Math.PI) + (n ? 0.35 : -0.35), w * 0.34, h * 0.09, LEAF)
    for (const [x, r, n] of [[0.24, 0.17, 0], [0.76, 0.17, 1], [0.5, 0.26, 2]]) rose(g, w * x, h / 2, h * r, c.roses[n])
  } else {
    view(g, w * 0.16, h * 0.17, w * 0.68, h * 0.66, which ? 2 : 1)
    for (const x of [0.12, 0.88]) daisy(g, w * x, h * 0.26, h * 0.1, c.roses[0])
  }
}

/** The wooden door, with a frame for the little window that src/truck.ts puts in it. */
function door(g: G, w: number, h: number, c: Colours) {
  frame(g, 0, 0, w, h, 17, [NIGHT, GOLD, c.belt], c.ground)
  // As in src/truck.ts: the window is from 0.55 to 0.78 of the way up.
  const [x, y, ww, wh] = [w * 0.2, h * 0.2, w * 0.6, h * 0.27]
  for (const [inset, colour] of [[0, NIGHT], [2, '#f0c46a'], [7, '#7a4316'], [10, '#d99a3a']] as const) box(g, x + inset, y + inset, ww - inset * 2, wh - inset * 2, colour, 9)
  for (const way of [-1, 1]) rose(g, w * (0.5 + way * 0.22), h * 0.105, w * 0.09, c.roses[way > 0 ? 0 : 1])
  medallion(g, w / 2, h * 0.115, w * 0.1, c, 2)
  frame(g, w * 0.13, h * 0.5, w * 0.74, h * 0.25, 10, [NIGHT, GOLD, RED], CREAM)
  view(g, w * 0.2, h * 0.53, w * 0.6, h * 0.19, 0)
  frame(g, w * 0.13, h * 0.765, w * 0.74, h * 0.185, 10, [NIGHT, GOLD, GREEN], c.deep)
  for (const [px, r, n] of [[0.3, 0.075, 1], [0.7, 0.075, 3], [0.5, 0.12, 0]]) rose(g, w * px, h * 0.858, w * r, c.roses[n])
}

/** The wedge from the crown back to the body. */
function side(g: G, w: number, h: number, c: Colours) {
  frame(g, 0, 0, w, h, 16, [NIGHT, GOLD, RED], c.belt)
  for (let k = 0; k < 4; k++) {
    const x = w * (0.14 + k * 0.24)
    if (k % 2) medallion(g, x, h / 2, h * 0.27, c, 2)
    else {
      for (const a of [-2.3, -0.8, 0.8, 2.3]) stroke(g, x, h / 2, a, h * 0.38, h * 0.07, LEAF)
      rose(g, x, h / 2, h * 0.23, c.roses[k / 2])
    }
    if (k < 3) for (const y of [0.24, 0.5, 0.76]) daisy(g, x + w * 0.12, h * y, h * 0.075, c.roses[(k + 2) % 4])
  }
}

function eyes(g: G, w: number, h: number) {
  frame(g, 0, 0, w, h, 9, [NIGHT, CREAM, RED], '#f7c62f')
  for (const way of [-1, 1]) {
    const x = w * (0.5 + way * 0.375)
    const almond = (r: number, colour: string) => {
      g.fillStyle = colour
      g.beginPath()
      g.moveTo(x - r, h * 0.52)
      g.quadraticCurveTo(x, h * 0.52 - r * 0.95, x + r, h * 0.52)
      g.quadraticCurveTo(x, h * 0.52 + r * 0.75, x - r, h * 0.52)
      g.fill()
    }
    almond(37, '#111111')
    almond(31, '#ffffff')
    disc(g, x, h * 0.5, 11, '#4a2a12')
    disc(g, x, h * 0.5, 6, '#000000')
    disc(g, x + 3, h * 0.46, 2.4, '#ffffff')
    g.strokeStyle = '#111111'
    g.lineWidth = 4
    g.beginPath()
    g.arc(x, h * 0.72, 44, Math.PI * 1.22, Math.PI * 1.78)
    g.stroke()
  }
  box(g, w * 0.255, h * 0.2, w * 0.49, h * 0.6, '#ffffff', 26)
  box(g, w * 0.265, h * 0.23, w * 0.47, h * 0.54, BLUE, 24)
  words(g, 'دیکھ مگر پیار سے', w / 2, h * 0.5, h * 0.32, '#ffffff', '#0b2150', w * 0.4)
}

function plate(g: G, w: number, h: number, c: Colours) {
  box(g, 0, 0, w, h, c.deep)
  for (let k = 0; k < 13; k++) stroke(g, w / 2, h * 0.34, Math.PI + (k / 12) * Math.PI, w * 0.27, h * 0.05, k % 2 ? PINK : SKY)
  for (const [inset, colour] of [[2, NIGHT], [4, '#e9c98a'], [9, c.ground], [15, GOLD]] as const) box(g, inset, h * 0.2 + inset, w - inset * 2, h * 0.8 - inset * 2, colour, 10)
  for (const [x, y] of [[0.07, 0.3], [0.93, 0.3], [0.07, 0.9], [0.93, 0.9]]) daisy(g, w * x, h * y, 9, WHITE)
  box(g, 19, h * 0.2 + 19, w - 38, h * 0.8 - 38, '#fbfaf2')
  g.direction = 'ltr'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#111111'
  g.font = 'bold 34px Arial, sans-serif'
  g.fillText('TKR 1947', w / 2, h * 0.605, w - 46)
}

function mirror(g: G, w: number, h: number, c: Colours) {
  frame(g, 0, 0, w, h, 9, [NIGHT, GOLD, BLUE], RED)
  for (const y of [0.24, 0.76]) for (const a of [0, 1, 2, 3, 4]) stroke(g, w / 2, h * y, (y < 0.5 ? Math.PI : 0) + (a / 4) * Math.PI, w * 0.3, w * 0.06, YELLOW)
  rose(g, w / 2, h / 2, w * 0.24, c.roses[2])
}

/** A pressed tin flower, which has nothing round it. */
function rosette(g: G, x: number, y: number, r: number, c: Colours) {
  for (let k = 0; k < 12; k++) disc(g, x + Math.cos((k / 12) * TURN) * r * 0.76, y + Math.sin((k / 12) * TURN) * r * 0.76, r * 0.23, '#3a3f45')
  for (let k = 0; k < 12; k++) disc(g, x + Math.cos((k / 12) * TURN) * r * 0.75, y + Math.sin((k / 12) * TURN) * r * 0.75, r * 0.19, '#eef2f4')
  for (const [size, colour] of [[0.72, '#9aa3aa'], [0.66, '#ffffff'], [0.55, c.ground], [0.4, GOLD]] as const) disc(g, x, y, r * size, colour)
  const shine = g.createRadialGradient(x - r * 0.1, y - r * 0.12, 0, x, y, r * 0.35)
  shine.addColorStop(0, '#fffbe0')
  shine.addColorStop(1, '#e08a12')
  disc(g, x, y, r * 0.33, shine)
}

/** Reflecting tape, in slanted bands that meet in the middle. */
function tape(g: G, w: number, h: number) {
  box(g, 0, 0, w, h, '#f6d21e')
  for (let k = 0; k < 20; k++) {
    const [x, way] = [(k / 20) * w, k < 10 ? h * 0.7 : -h * 0.7]
    shape(g, [[x, 0], [x + w / 40, 0], [x + w / 40 + way, h], [x + way, h]], '#cf1b22')
  }
  box(g, 0, 0, w, h * 0.08, NIGHT)
  box(g, 0, h * 0.92, w, h * 0.08, NIGHT)
}

function flap(g: G, w: number, h: number, c: Colours) {
  frame(g, 0, 0, w, h, 18, [NIGHT, GOLD, c.ground], '#101018')
  medallion(g, w / 2, h / 2, w * 0.28, c, 0)
  for (const [x, y] of [[0.17, 0.17], [0.83, 0.17], [0.17, 0.83], [0.83, 0.83]]) daisy(g, w * x, h * y, w * 0.07, c.roses[0])
}

/** The tailboard: writing between two folded corners. */
function tail(g: G, w: number, h: number, c: Colours) {
  frame(g, 0, 0, w, h, 16, [NIGHT, CREAM, RED], '#f2c528')
  for (const way of [-1, 1]) {
    const at = (t: number) => w * (0.5 + way * t)
    shape(g, [[at(0.462), h * 0.08], [at(0.462), h * 0.92], [at(0.24), h * 0.92]], '#c92a20')
    shape(g, [[at(0.462), h * 0.2], [at(0.462), h * 0.92], [at(0.27), h * 0.92]], '#138548')
    shape(g, [[at(0.462), h * 0.34], [at(0.462), h * 0.92], [at(0.305), h * 0.92]], '#f59a1f')
    rose(g, at(0.415), h * 0.73, h * 0.125, c.roses[way > 0 ? 0 : 2])
    daisy(g, at(0.37), h * 0.22, h * 0.09, SKY)
  }
  // "Sound your horn to get by", as so many say, and "long live Pakistan".
  words(g, 'ہارن دو راستہ لو', w / 2, h * 0.32, h * 0.23, '#b3141a', '#fff6cf', w * 0.56)
  words(g, 'پاکستان زندہ باد', w / 2, h * 0.7, h * 0.23, '#0d6b3a', '#fff6cf', w * 0.5)
}

/** What is above it, if it is shut. */
function gate(g: G, w: number, h: number, c: Colours, truck: number) {
  frame(g, 0, 0, w, h, 16, [NIGHT, GOLD, c.ground], c.deep)
  speckle(g, w, h, 19, 1.5, ['rgba(255,220,130,0.6)'])
  for (const way of [-1, 1]) {
    view(g, w * (0.5 + way * 0.31) - w * 0.125, h * 0.2, w * 0.25, h * 0.6, way < 0 ? truck : 1 + truck)
    for (const y of [0.18, 0.82]) rose(g, w * (0.5 + way * 0.165), h * y, h * 0.09, c.roses[y < 0.5 ? 0 : 3])
  }
  for (const [r, colour] of [[0.42, GOLD], [0.39, NIGHT], [0.375, CREAM]] as const) disc(g, w / 2, h / 2, h * r, colour)
  peacock(g, w / 2, h * 0.52, h * 0.27)
}

/** The half round over the back. */
function arch(g: G, w: number, h: number, c: Colours) {
  box(g, 0, 0, w, h, c.ground)
  const n = 13
  for (let k = 0; k < n; k++) {
    const [a, b] = [Math.PI + (k / n) * Math.PI, Math.PI + ((k + 1) / n) * Math.PI]
    shape(g, [[w / 2, h], [w / 2 + Math.cos(a) * w, h + Math.sin(a) * w], [w / 2 + Math.cos(b) * w, h + Math.sin(b) * w]], [c.belt, GOLD, GREEN, CREAM][k % 4])
  }
  for (const [r, colour] of [[0.66, NIGHT], [0.63, GOLD], [0.59, RED]] as const) { g.fillStyle = colour; g.beginPath(); g.ellipse(w / 2, h, w * r * 0.62, h * r * 1.25, 0, Math.PI, TURN); g.fill() }
  view(g, w * 0.22, h * 0.36, w * 0.56, h * 0.64, 0)
  for (let k = 0; k < n; k++) {
    const a = Math.PI + ((k + 0.5) / n) * Math.PI
    daisy(g, w / 2 + Math.cos(a) * w * 0.445, h + Math.sin(a) * h * 0.89, 13, c.roses[k % 4])
  }
}
