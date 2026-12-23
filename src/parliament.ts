/**
 * Parliament House, which looks down Jinnah Avenue from beyond Constitution Avenue: white floors that step back as they
 * rise, and a blank white block in the middle with the Kalima across it. Built from pictures of the front by day and
 * night and of both sides from a distance. The back is taken to match.
 */
import * as THREE from 'three'
import { PARLIAMENT } from './keepout.ts'
import { floodlight, Landmark } from './landmark.ts'
import { drawFlag, drawn, plain, Surface, type Range } from './masonry.ts'
import type { Planted } from './planted.ts'

const FLOOR = 575.8 // metres above sea level: the ground along the front. It rises behind, over the lowest floor.
const DOWN = -5 // metres from there to below the lowest ground
const BACK = -54
const FENCE = 79 // metres out from the middle
const GATE = 5 // half its width
const BAY = 3.4 // metres from pillar to pillar
/** Conifers along the front, as metres to the right and out, and size. */
const PINES = [[-47, 63, 0.62], [-41, 65, 0.7], [-31, 62.5, 0.66], [-20, 64, 0.5], [15, 63, 0.72], [22, 65, 0.6], [36, 62.5, 0.66], [47, 64, 0.7]]

/** One floor: a pale band, windows set back behind pillars, and a deeper band over them. */
interface Storey { x: Range; z: Range; foot: number; sill: number; head: number; top: number }

export class Parliament extends Landmark {
  /** The gate, which cars keep out of. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  trees: Planted[]

  constructor(anisotropy: number) {
    const { x, z, facing, shape } = PARLIAMENT
    super(build(), new THREE.Vector3(x, FLOOR, z), new THREE.Vector2(...facing), shape, anisotropy, (material, name) => {
      if (name === 'plaster') floodlight(material, 0.6, FLOOR, 26, '#f4f6e4')
      if (name === 'kalima') Object.assign(material, { emissive: new THREE.Color('#ffffff'), emissiveMap: material.map, emissiveIntensity: 0.18 })
    })
    this.steps = { centre: this.place(0, FENCE, 0), half: new THREE.Vector3(GATE, 3, 0.3), angle: this.group.rotation.y }
    this.trees = PINES.map(([right, forward, size]) => {
      const at = this.place(-right, forward, 0)
      return { kind: 'pine', x: at.x, z: at.z, size }
    })
  }

  /** Nobody can go in. */
  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right) < 56 && forward > BACK && forward < 56
  }
}

function build(): THREE.Group {
  const [plaster, glass, stone, iron, bars, kalima, flag, awning, solid] = Array.from({ length: 9 }, () => new Surface())
  const mass = (xs: Range, ys: Range, zs: Range) => {
    plaster.box(xs, ys, zs)
    solid.box(xs, ys, zs)
  }
  const storey = ({ x: [x0, x1], z: [z0, z1], foot, sill, head, top }: Storey) => {
    solid.box([x0, x1], [foot, top], [z0, z1])
    glass.box([x0 + 1.1, x1 - 1.1], [sill, head], [z0 + 1.1, z1 - 1.1])
    plaster.box([x0, x1], [foot, sill], [z0, z1])
    plaster.box([x0, x1], [head, top], [z0, z1])
    for (const [from, to, along] of [[x0, x1, true], [z0, z1, false]] as const) {
      const n = Math.round((to - from) / BAY)
      for (let k = 0; k <= n; k++) {
        const at = from + 0.45 + ((to - from - 0.9) * k) / n
        for (const [near, far] of (along ? [[z1 - 1.2, z1 - 0.15], [z0 + 0.15, z0 + 1.2]] : [[x1 - 1.2, x1 - 0.15], [x0 + 0.15, x0 + 1.2]]) as Range[]) {
          const [across, out]: Range[] = [[at - 0.42, at + 0.42], [near, far]]
          plaster.box(along ? across : out, [sill, head], along ? out : across)
        }
      }
    }
  }

  // Two long floors, the upper one set back.
  storey({ x: [-56, 56], z: [BACK, 56], foot: DOWN, sill: 1.1, head: 3.4, top: 5 })
  storey({ x: [-45.5, 45.5], z: [BACK + 5, 50], foot: 5, sill: 5.9, head: 7.5, top: 9.6 })
  // Two more on each side of the middle, set back again, whose bands stand out.
  for (const side of [-1, 1]) {
    const x: Range = side < 0 ? [-42, -17.5] : [17.5, 42]
    storey({ x, z: [BACK + 10, 44], foot: 9.6, sill: 10.1, head: 11.6, top: 13.1 })
    storey({ x, z: [BACK + 10, 44], foot: 13.1, sill: 13.1, head: 14.5, top: 16 })
  }
  // What joins them, and what stands on the roof.
  mass([-18, 18], [9.6, 15], [BACK + 12, 36])
  mass([-13, -7], [21, 22.6], [-22, -16])
  mass([5, 9], [21, 22.4], [2, 7])
  // The block in the middle comes forward to the face of the floor below it.
  mass([-14.5, 14.5], [9.6, 21], [-36, 50])

  // The Kalima, in a frame let into the wall.
  const [half, low, high] = [9.6, 10.2, 12.3]
  kalima.sheet('front', 50, [-half, half], [low, high], 0.06)
  for (const y of [low - 0.12, high]) plaster.box([-half - 0.12, half + 0.12], [y, y + 0.12], [50, 50.16])
  for (const x of [-half - 0.12, half]) plaster.box([x, x + 0.12], [low, high], [50, 50.16])

  // The way in: a porch over the doors, with a step up to them.
  mass([-6.5, 6.5], [3.4, 4.2], [56, 60])
  for (const x of [-6, -2, 2, 6]) mass([x - 0.3, x + 0.3], [-1, 3.4], [59.2, 59.8])
  stone.box([-7, 7], [-1.5, 0.12], [55.5, 60.6])
  solid.box([-7, 7], [-1.5, 0.12], [55.5, 60.6])

  // The flag.
  iron.box([-0.08, 0.08], [21, 32], [29.92, 30.08])
  flag.sheet('front', 30, [0.08, 4], [29.2, 31.8], 0)

  // White bars between black posts along the front, with the gate open, and a striped awning beside it.
  for (const side of [-1, 1]) {
    const [near, far] = [GATE, 62]
    const across = (a: number, b: number): Range => (side < 0 ? [-b, -a] : [a, b])
    const n = Math.round((far - near) / 3)
    for (let k = 0; k <= n; k++) {
      const x = near + ((far - near) * k) / n
      iron.box(across(x - 0.12, x + 0.12), [DOWN, 1.5], [FENCE - 0.12, FENCE + 0.12])
      if (k === n) break
      const next = near + ((far - near) * (k + 1)) / n
      for (let b = x + 0.27; b < next - 0.15; b += 0.21) bars.box(across(b - 0.03, b + 0.03), [-2.6, 1.05], [FENCE - 0.03, FENCE + 0.03])
      for (const y of [-1, 0.85]) bars.box(across(x, next), [y, y + 0.08], [FENCE - 0.045, FENCE + 0.045])
    }
    solid.box(across(near, far), [DOWN, 1.5], [FENCE - 0.12, FENCE + 0.12])
  }
  awning.box([7, 17], [1.5, 1.62], [73, 78], 2)
  for (const x of [7.2, 12, 16.8]) for (const z of [73.2, 77.8]) bars.box([x - 0.05, x + 0.05], [DOWN, 1.5], [z - 0.05, z + 0.05])

  const group = new THREE.Group()
  group.add(
    plaster.mesh('plaster', drawn(512, 512, drawPlaster)), glass.mesh('glass', plain('#35302b')), stone.mesh('stone', plain('#b9b4a8')),
    iron.mesh('iron', plain('#1d1f20')), bars.mesh('iron', plain('#e4e4de')), kalima.mesh('kalima', drawn(2048, 224, drawKalima)),
    flag.mesh('flag', drawn(192, 128, drawFlag)), awning.mesh('awning', drawn(128, 128, drawAwning)), solid.mesh('solid', plain('#fff')))
  return group
}

/** White, in panels three metres wide with faint joints. */
function drawPlaster(g: CanvasRenderingContext2D) {
  let seed = 5
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 2; i++) {
      const tone = 232 + next() * 6
      g.fillStyle = `rgb(${tone + 2},${tone},${tone - 9})`
      g.fillRect(i * 256, j * 128, 256, 128)
    }
  }
  g.fillStyle = 'rgba(120,112,95,0.05)'
  for (let k = 0; k < 60; k++) g.fillRect(next() * 512, next() * 512, 2 + next() * 5, 20 + next() * 90)
  g.fillStyle = 'rgba(120,112,95,0.28)'
  for (let i = 0; i < 2; i++) g.fillRect(i * 256, 0, 2, 512)
  for (let j = 0; j < 4; j++) g.fillRect(0, j * 128, 512, 2)
}

/** Silver letters on slate, with an ornament at each end. */
function drawKalima(g: CanvasRenderingContext2D) {
  g.fillStyle = '#39444c'
  g.fillRect(0, 0, 2048, 224)
  g.fillStyle = g.strokeStyle = '#e9edee'
  for (const [x, way] of [[60, 1], [1988, -1]]) {
    g.save()
    g.translate(x, 112)
    g.scale(way, 1)
    g.lineWidth = 7
    for (const [u, v, r] of [[40, 0, 34], [86, -34, 22], [86, 34, 22], [14, -60, 16], [14, 60, 16], [126, 0, 14]]) {
      g.beginPath()
      g.arc(u, v, r, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.arc(u, v, r * 0.4, 0, Math.PI * 2)
      g.fill()
    }
    g.restore()
  }
  g.direction = 'rtl'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 150px "Aref Ruqaa", "Noto Naskh Arabic", "Traditional Arabic", "Geeza Pro", "Times New Roman", serif'
  g.fillText('لا إله إلا الله محمد رسول الله', 1024, 112, 1560)
}

function drawAwning(g: CanvasRenderingContext2D) {
  g.fillStyle = '#1f4a3a'
  g.fillRect(0, 0, 128, 128)
  g.fillStyle = '#7a2432'
  g.fillRect(0, 0, 64, 128)
}
