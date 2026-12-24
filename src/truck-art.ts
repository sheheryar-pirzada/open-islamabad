/** The paintings on Pakistan's trucks, drawn afresh for two of them, on one picture. */
import * as THREE from 'three'
import type { Patch } from './shaping.ts'

type G = CanvasRenderingContext2D
interface Colours { ground: string; deep: string; flower: string[]; line: string; leaf: string; light: string }

const SIZE = 2048 // each truck has half of it, one above the other
/** Where each painting is, for the first truck: left, top, width and height. */
const PLACES = {
  crown: [0, 0, 1024, 384], tail: [0, 384, 620, 512], door: [640, 384, 256, 320], tape: [0, 912, 1024, 96],
  vase: [1024, 0, 256, 256], peacock: [1280, 0, 256, 256], lake: [1536, 0, 256, 256], star: [1792, 0, 256, 256],
  border: [1024, 272, 1024, 64], skirt: [1024, 352, 1024, 128], verse: [1024, 496, 1024, 96], wing: [1024, 608, 768, 320], blank: [1960, 940, 60, 60],
} as const
export type Painting = keyof typeof PLACES
export const TRUCKS = 2

const SCHEMES: Colours[] = [
  { ground: '#b01c1f', deep: '#6d0f18', flower: ['#f7c51e', '#ef6fa0', '#ffffff', '#f08a1d'], line: '#f9d23c', leaf: '#12934f', light: '#fff3cf' },
  { ground: '#0c6f86', deep: '#0a3558', flower: ['#ee3f7c', '#ffd43a', '#ffffff', '#f2662b'], line: '#ffd84d', leaf: '#3fae49', light: '#f3fbff' },
]
const URDU = '"Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Urdu Typesetting", "Noto Naskh Arabic", "Geeza Pro", "Times New Roman", serif'

/** Part of a painting on a truck. `from` and `to` are how much of its width, from 0 to 1. */
export function patch(truck: number, name: Painting, from = 0, to = 1): Patch {
  const [x, y, w, h] = PLACES[name]
  const [left, top] = [x + 1, y + truck * (SIZE / 2) + 1]
  return [(left + (w - 2) * from) / SIZE, 1 - (top + h - 2) / SIZE, (left + (w - 2) * to) / SIZE, 1 - top / SIZE]
}

/** Somewhere plain. */
export const BLANK: [number, number] = [(PLACES.blank[0] + 30) / SIZE, 1 - (PLACES.blank[1] + 30) / SIZE]

export function paintTrucks(small: boolean): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = small ? SIZE / 2 : SIZE
  const g = canvas.getContext('2d')!
  if (small) g.scale(0.5, 0.5)
  const draw: Record<Painting, (g: G, w: number, h: number, c: Colours, truck: number) => void> = {
    crown, tail, door, tape, vase, peacock: (g, w, h, c) => { card(g, w, h, c, c.light); peacock(g, w * 0.5, h * 0.55, w * 0.29, c) },
    lake, star, border, skirt, verse, wing, blank: (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h) },
  }
  SCHEMES.forEach((c, truck) => {
    for (const name of Object.keys(PLACES) as Painting[]) {
      const [x, y, w, h] = PLACES[name]
      g.save()
      g.beginPath()
      g.rect(x, y + (truck * SIZE) / 2, w, h)
      g.clip()
      g.translate(x, y + (truck * SIZE) / 2)
      draw[name](g, w, h, c, truck)
      g.restore()
    }
  })
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  map.channel = 1
  return map
}

function disc(g: G, x: number, y: number, r: number, colour: string) {
  g.fillStyle = colour
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
}

function petal(g: G, x: number, y: number, angle: number, long: number, wide: number, colour: string) {
  g.save()
  g.translate(x, y)
  g.rotate(angle)
  g.fillStyle = colour
  g.beginPath()
  g.ellipse(long * 0.55, 0, long * 0.5, wide, 0, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

function flower(g: G, x: number, y: number, r: number, c: Colours, nth = 0) {
  const [outer, inner] = [c.flower[nth % 4], c.flower[(nth + 2) % 4]]
  for (let k = 0; k < 6; k++) petal(g, x, y, (k / 6) * Math.PI * 2 + 0.5, r * 1.35, r * 0.2, c.leaf)
  for (let k = 0; k < 9; k++) petal(g, x, y, (k / 9) * Math.PI * 2, r, r * 0.27, outer)
  for (let k = 0; k < 9; k++) petal(g, x, y, ((k + 0.5) / 9) * Math.PI * 2, r * 0.66, r * 0.15, inner)
  disc(g, x, y, r * 0.24, c.deep)
  disc(g, x, y, r * 0.14, c.line)
}

/** A stem with leaves on both sides and a flower at the end. */
function spray(g: G, x: number, y: number, angle: number, long: number, c: Colours, nth: number) {
  const at = (t: number): [number, number] => [x + Math.cos(angle + t * 0.5) * long * t, y + Math.sin(angle + t * 0.5) * long * t]
  g.strokeStyle = c.leaf
  g.lineWidth = long * 0.035
  g.beginPath()
  g.moveTo(x, y)
  for (let t = 0.1; t <= 1; t += 0.1) g.lineTo(...at(t))
  g.stroke()
  for (let t = 0.25; t < 0.8; t += 0.18) for (const side of [-0.9, 0.9]) petal(g, ...at(t), angle + side, long * 0.24, long * 0.05, c.leaf)
  flower(g, ...at(1), long * 0.22, c, nth)
}

/** A panel with a fancy edge. */
function card(g: G, w: number, h: number, c: Colours, ground = c.ground) {
  g.fillStyle = c.deep
  g.fillRect(0, 0, w, h)
  const edge = Math.min(w, h) * 0.055
  g.fillStyle = c.line
  g.fillRect(edge * 0.5, edge * 0.5, w - edge, h - edge)
  g.fillStyle = c.ground
  g.fillRect(edge, edge, w - edge * 2, h - edge * 2)
  const step = edge * 1.6
  for (let x = edge * 2; x < w - edge; x += step) for (const y of [edge * 1.6, h - edge * 1.6]) disc(g, x, y, edge * 0.35, c.light)
  for (let y = edge * 2; y < h - edge; y += step) for (const x of [edge * 1.6, w - edge * 1.6]) disc(g, x, y, edge * 0.35, c.light)
  g.fillStyle = ground
  g.beginPath()
  g.roundRect(edge * 2.3, edge * 2.3, w - edge * 4.6, h - edge * 4.6, edge * 2.4)
  g.fill()
  g.strokeStyle = c.line
  g.lineWidth = edge * 0.35
  g.stroke()
}

function peacock(g: G, x: number, y: number, r: number, c: Colours) {
  for (const [ring, count] of [[1.12, 17], [0.86, 14], [0.6, 11]]) {
    for (let k = 0; k < count; k++) {
      const a = Math.PI + (k / (count - 1)) * Math.PI
      const [px, py] = [x + Math.cos(a) * r * ring, y + 0.2 * r + Math.sin(a) * r * ring]
      g.strokeStyle = '#0f7a47'
      g.lineWidth = r * 0.03
      g.beginPath()
      g.moveTo(x, y + r * 0.3)
      g.lineTo(px, py)
      g.stroke()
      petal(g, x + Math.cos(a) * r * (ring - 0.2), y + 0.2 * r + Math.sin(a) * r * (ring - 0.2), a, r * 0.34, r * 0.095, '#17a05c')
      disc(g, px, py, r * 0.075, c.line)
      disc(g, px, py, r * 0.052, '#1450a8')
      disc(g, px, py, r * 0.025, '#0a1a3a')
    }
  }
  g.fillStyle = '#1747b5'
  g.beginPath()
  g.ellipse(x, y + r * 0.42, r * 0.2, r * 0.36, 0, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = '#1747b5'
  g.lineCap = 'round'
  g.lineWidth = r * 0.15
  g.beginPath()
  g.moveTo(x, y + r * 0.2)
  g.quadraticCurveTo(x + r * 0.14, y - r * 0.05, x + r * 0.02, y - r * 0.24)
  g.stroke()
  disc(g, x + r * 0.01, y - r * 0.27, r * 0.1, '#1747b5')
  disc(g, x - r * 0.03, y - r * 0.29, r * 0.026, '#ffffff')
  disc(g, x - r * 0.035, y - r * 0.29, r * 0.013, '#000000')
  g.fillStyle = c.line
  g.beginPath()
  g.moveTo(x - r * 0.08, y - r * 0.3)
  g.lineTo(x - r * 0.21, y - r * 0.25)
  g.lineTo(x - r * 0.08, y - r * 0.22)
  g.fill()
  for (const a of [-0.35, 0, 0.35]) {
    g.lineWidth = r * 0.014
    g.beginPath()
    g.moveTo(x, y - r * 0.35)
    g.lineTo(x + Math.sin(a) * r * 0.18, y - r * 0.5)
    g.stroke()
    disc(g, x + Math.sin(a) * r * 0.18, y - r * 0.51, r * 0.024, c.line)
  }
}

function vase(g: G, w: number, h: number, c: Colours) {
  card(g, w, h, c, c.light)
  const x = w / 2
  for (const [a, long, nth] of [[-2.6, 0.34, 1], [-1.5, 0.34, 3], [-2.25, 0.42, 0], [-1.85, 0.42, 0]] as const) spray(g, x, h * 0.68, a, h * long, c, nth)
  flower(g, x, h * 0.45, h * 0.13, c, 1)
  g.fillStyle = c.ground
  g.beginPath()
  g.moveTo(x - w * 0.09, h * 0.62)
  g.quadraticCurveTo(x - w * 0.2, h * 0.78, x - w * 0.07, h * 0.85)
  g.lineTo(x + w * 0.07, h * 0.85)
  g.quadraticCurveTo(x + w * 0.2, h * 0.78, x + w * 0.09, h * 0.62)
  g.fill()
  g.fillStyle = c.line
  g.fillRect(x - w * 0.11, h * 0.6, w * 0.22, h * 0.03)
  g.fillRect(x - w * 0.13, h * 0.72, w * 0.26, h * 0.025)
}

function lake(g: G, w: number, h: number, c: Colours) {
  card(g, w, h, c, '#ffffff')
  g.beginPath()
  g.roundRect(w * 0.135, h * 0.135, w * 0.73, h * 0.73, w * 0.12)
  g.clip()
  const sky = g.createLinearGradient(0, h * 0.13, 0, h * 0.6)
  sky.addColorStop(0, '#2f7fd6')
  sky.addColorStop(1, '#ffc27a')
  g.fillStyle = sky
  g.fillRect(0, 0, w, h)
  disc(g, w * 0.68, h * 0.36, w * 0.07, '#ffe45e')
  const hill = (points: [number, number][], colour: string) => {
    g.fillStyle = colour
    g.beginPath()
    for (const [x, y] of points) g.lineTo(x * w, y * h)
    g.fill()
  }
  hill([[0, 0.62], [0.28, 0.24], [0.5, 0.52], [0.7, 0.34], [1, 0.62]], '#5a6f9e')
  hill([[0.2, 0.35], [0.28, 0.24], [0.37, 0.355], [0.31, 0.33], [0.27, 0.37]], '#ffffff')
  hill([[0.64, 0.4], [0.7, 0.34], [0.78, 0.42], [0.71, 0.4]], '#ffffff')
  hill([[0, 0.66], [0.2, 0.52], [0.45, 0.62], [0.75, 0.52], [1, 0.66], [1, 1], [0, 1]], '#1e8a48')
  g.fillStyle = '#2f9bd8'
  g.beginPath()
  g.ellipse(w * 0.55, h * 0.78, w * 0.32, h * 0.1, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#ffffff'
  for (const [x, y] of [[0.45, 0.76], [0.62, 0.8]]) {
    g.beginPath()
    g.ellipse(w * x, h * y, w * 0.035, h * 0.015, 0, 0, Math.PI * 2)
    g.fill()
    disc(g, w * (x + 0.03), h * (y - 0.025), w * 0.011, '#ffffff')
  }
  g.fillStyle = '#c9542c'
  g.fillRect(w * 0.19, h * 0.58, w * 0.13, h * 0.09)
  hill([[0.17, 0.585], [0.255, 0.5], [0.34, 0.585]], '#7a2a18')
  hill([[0.8, 0.7], [0.85, 0.44], [0.9, 0.7]], '#0d5a2c')
}

function star(g: G, w: number, h: number, c: Colours) {
  card(g, w, h, c, c.deep)
  const [x, y] = [w / 2, h / 2]
  for (const [r, colour] of [[0.34, c.line], [0.31, c.ground], [0.22, c.light], [0.2, c.leaf]] as const) {
    g.fillStyle = colour
    g.beginPath()
    for (let k = 0; k < 32; k++) {
      const [a, out] = [(k / 32) * Math.PI * 2, w * r * (k % 2 ? 0.82 : 1)]
      g.lineTo(x + Math.cos(a) * out, y + Math.sin(a) * out)
    }
    g.fill()
  }
  for (let k = 0; k < 16; k++) disc(g, x + Math.cos((k / 16) * Math.PI * 2) * w * 0.25, y + Math.sin((k / 16) * Math.PI * 2) * w * 0.25, w * 0.016, c.line)
  flower(g, x, y, w * 0.14, c, 0)
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) flower(g, x + dx * w * 0.285, y + dy * w * 0.285, w * 0.045, c, 1)
}

function border(g: G, w: number, h: number, c: Colours) {
  g.fillStyle = c.deep
  g.fillRect(0, 0, w, h)
  const step = h
  for (let k = 0; k * step < w; k++) {
    const x = (k + 0.5) * step
    g.fillStyle = c.flower[k % 4]
    g.beginPath()
    for (const [dx, dy] of [[0, -0.36], [0.4, 0], [0, 0.36], [-0.4, 0]]) g.lineTo(x + dx * h, h / 2 + dy * h)
    g.fill()
    disc(g, x, h / 2, h * 0.13, k % 2 ? c.ground : c.leaf)
    disc(g, x + step / 2, h * 0.22, h * 0.07, c.light)
    disc(g, x + step / 2, h * 0.78, h * 0.07, c.light)
  }
  g.fillStyle = c.line
  g.fillRect(0, 0, w, h * 0.07)
  g.fillRect(0, h * 0.93, w, h * 0.07)
}

/** Scallops along the bottom edge. */
function skirt(g: G, w: number, h: number, c: Colours) {
  g.fillStyle = c.deep
  g.fillRect(0, 0, w, h)
  for (let k = 0; k < 12; k++) {
    const x = ((k + 0.5) / 12) * w
    disc(g, x, h * 0.4, w / 25, c.line)
    disc(g, x, h * 0.4, w / 28, c.ground)
    flower(g, x, h * 0.42, w / 48, c, k)
  }
  g.fillStyle = c.line
  g.fillRect(0, 0, w, h * 0.1)
}

/** Reflecting tape, in slanted bands. */
function tape(g: G, w: number, h: number, c: Colours) {
  g.fillStyle = '#f6f3e6'
  g.fillRect(0, 0, w, h)
  for (let k = 0; k < 24; k++) {
    g.fillStyle = k % 2 ? '#d21f26' : c.line
    const x = (k / 24) * w
    const way = k < 12 ? h * 0.5 : -h * 0.5
    g.beginPath()
    for (const [px, py] of [[x, 0], [x + w / 40, 0], [x + w / 40 + way, h], [x + way, h]]) g.lineTo(px, py)
    g.fill()
  }
}

function words(g: G, text: string, x: number, y: number, size: number, colour: string, edge: string, most: number) {
  g.direction = 'rtl'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `bold ${size}px ${URDU}`
  g.lineJoin = 'round'
  g.lineWidth = size * 0.16
  g.strokeStyle = edge
  g.strokeText(text, x, y, most)
  g.fillStyle = colour
  g.fillText(text, x, y, most)
}

function verse(g: G, w: number, h: number, c: Colours, truck: number) {
  g.fillStyle = c.ground
  g.fillRect(0, 0, w, h)
  g.fillStyle = c.line
  g.fillRect(0, 0, w, h * 0.06)
  g.fillRect(0, h * 0.94, w, h * 0.06)
  for (const x of [0.05, 0.5, 0.95]) flower(g, w * x, h / 2, h * 0.28, c, 2)
  // "Look, but with love", and "Pakistan zindabad".
  const said = truck ? ['پاکستان زندہ باد', 'دیکھ مگر پیار سے'] : ['دیکھ مگر پیار سے', 'پاکستان زندہ باد']
  said.forEach((text, i) => words(g, text, w * (0.275 + i * 0.45), h * 0.5, h * 0.52, c.light, c.deep, w * 0.34))
}

function crown(g: G, w: number, h: number, c: Colours) {
  g.fillStyle = c.ground
  g.fillRect(0, 0, w, h)
  // Rays from the middle, then a medallion between two peacocks.
  for (let k = 0; k < 28; k++) {
    g.fillStyle = k % 2 ? c.ground : c.deep
    g.beginPath()
    g.moveTo(w / 2, h * 0.55)
    for (const t of [k, k + 1]) g.lineTo(w / 2 + Math.cos((t / 28) * Math.PI * 2) * w, h * 0.55 + Math.sin((t / 28) * Math.PI * 2) * w)
    g.fill()
  }
  for (const side of [-1, 1]) {
    disc(g, w / 2 + side * w * 0.3, h * 0.55, h * 0.36, c.line)
    disc(g, w / 2 + side * w * 0.3, h * 0.55, h * 0.335, c.light)
    peacock(g, w / 2 + side * w * 0.3, h * 0.56, h * 0.27, c)
    flower(g, w / 2 + side * w * 0.455, h * 0.3, h * 0.12, c, 0)
    flower(g, w / 2 + side * w * 0.455, h * 0.78, h * 0.12, c, 1)
    flower(g, w / 2 + side * w * 0.155, h * 0.2, h * 0.09, c, 3)
    flower(g, w / 2 + side * w * 0.155, h * 0.88, h * 0.08, c, 0)
  }
  for (const [r, colour] of [[0.42, c.line], [0.39, c.leaf], [0.31, c.line], [0.29, '#ffffff']] as const) disc(g, w / 2, h * 0.52, h * r, colour)
  for (let k = 0; k < 20; k++) disc(g, w / 2 + Math.cos((k / 20) * Math.PI * 2) * h * 0.35, h * 0.52 + Math.sin((k / 20) * Math.PI * 2) * h * 0.35, h * 0.018, c.light)
  words(g, 'ماشاء اللہ', w / 2, h * 0.52, h * 0.15, '#0b6b3a', '#ffffff', h * 0.5)
}

function wing(g: G, w: number, h: number, c: Colours) {
  card(g, w, h, c, c.deep)
  for (const [x, y, r, nth] of [[0.2, 0.5, 0.2, 0], [0.5, 0.5, 0.26, 1], [0.8, 0.5, 0.2, 0], [0.35, 0.26, 0.08, 2], [0.65, 0.26, 0.08, 2], [0.35, 0.75, 0.08, 3], [0.65, 0.75, 0.08, 3]]) flower(g, w * x, h * y, h * r, c, nth)
}

function door(g: G, w: number, h: number, c: Colours) {
  card(g, w, h, c, c.light)
  spray(g, w * 0.5, h * 0.8, -2.07, h * 0.42, c, 0)
  spray(g, w * 0.5, h * 0.8, -2.65, h * 0.3, c, 1)
  spray(g, w * 0.5, h * 0.8, -1.5, h * 0.3, c, 3)
}

function tail(g: G, w: number, h: number, c: Colours) {
  card(g, w, h, c, c.light)
  g.save()
  g.beginPath()
  g.roundRect(w * 0.11, h * 0.24, w * 0.78, h * 0.52, h * 0.06)
  g.clip()
  const sky = g.createLinearGradient(0, h * 0.24, 0, h * 0.76)
  sky.addColorStop(0, '#3b8fe0')
  sky.addColorStop(1, '#ffe2a6')
  g.fillStyle = sky
  g.fillRect(0, 0, w, h)
  peacock(g, w / 2, h * 0.56, h * 0.25, c)
  for (const side of [-1, 1]) spray(g, w / 2 + side * w * 0.3, h * 0.78, side < 0 ? -1.9 : -1.75, h * 0.32, c, side < 0 ? 0 : 1)
  g.restore()
  // "Sound your horn to get by", as so many say.
  g.fillStyle = c.ground
  g.fillRect(w * 0.12, h * 0.115, w * 0.76, h * 0.115)
  words(g, 'ہارن دو راستہ لو', w / 2, h * 0.172, h * 0.075, c.line, c.deep, w * 0.7)
  g.fillStyle = '#111111'
  g.fillRect(w * 0.33, h * 0.785, w * 0.34, h * 0.1)
  g.direction = 'ltr'
  g.font = `bold ${h * 0.075}px sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = c.line
  g.fillText('TKR 1947', w / 2, h * 0.838)
}
