/**
 * The Presidency (Aiwan-e-Sadr), on the rise behind Parliament House: a long white base with slits for windows, and
 * two floors on top that step in like a pyramid, each behind pillars under a thin roof that reaches out past them.
 * Built from distant pictures of the front and the north side. The far sides are taken to match.
 */
import * as THREE from 'three'
import { PRESIDENCY } from './keepout.ts'
import { floodlight, Landmark } from './landmark.ts'
import { drawFlag, drawn, plain, Surface, type Range, type Side } from './masonry.ts'
import type { Planted } from './planted.ts'

const FLOOR = 586.4 // metres above sea level: the ground along the front. It rises by eight metres to the back.
const DOWN = -5 // metres from there to below the lowest ground
const WIDE = 46.5 // half the base
const LONG = 91.5
const TOP = 10 // the roof of the base
const DOOR = 5.5 // half the width of the way in
const MIDDLE = 53 // metres out to the middle of the pyramid, which rises just behind the front wall
const BAY = 3.7 // metres from pillar to pillar
/** Conifers beside the building, as metres to the right and out, and size. */
const PINES = [[-54, 84, 0.8], [-55, 60, 0.95], [-54, 30, 0.85], [54, 82, 0.8], [55, 52, 1], [56, 40, 0.9], [55, -5, 0.95], [-55, -20, 0.9]]

/** One floor of the pyramid, by half its width: the walls, the pillars before them, and the roof over both. */
interface Tier { wall: number; pillar: number; roof: number; foot: number; head: number }
const TIERS: Tier[] = [
  { wall: 22.6, pillar: 24.8, roof: 26.8, foot: 12.4, head: 17.6 },
  { wall: 12.4, pillar: 14.4, roof: 16.3, foot: 19.2, head: 22.4 },
]

export class Presidency extends Landmark {
  /** The way in, which cars keep out of. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  trees: Planted[]

  constructor(anisotropy: number) {
    const { x, z, facing, shape } = PRESIDENCY
    super(build(), new THREE.Vector3(x, FLOOR, z), new THREE.Vector2(...facing), shape, anisotropy, (material, name) => {
      if (name === 'plaster') floodlight(material, 0.6, FLOOR, 28, '#ffc08a')
    })
    this.steps = { centre: this.place(0, LONG, 0), half: new THREE.Vector3(DOOR, 3, 0.3), angle: this.group.rotation.y }
    this.trees = PINES.map(([right, forward, size]) => {
      const at = this.place(-right, forward, 0)
      return { kind: 'pine', x: at.x, z: at.z, size }
    })
  }

  /** Nobody can go in. */
  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right) < WIDE && Math.abs(forward) < LONG
  }
}

function build(): THREE.Group {
  const [plaster, glass, slits, iron, flag, solid] = Array.from({ length: 6 }, () => new Surface())
  const mass = (xs: Range, ys: Range, zs: Range) => {
    plaster.box(xs, ys, zs)
    solid.box(xs, ys, zs)
  }

  // The base, with the way in let into the front.
  const inner = LONG - 5
  mass([-WIDE, WIDE], [DOWN, TOP], [-LONG, inner])
  mass([-WIDE, -DOOR], [DOWN, TOP], [inner, LONG])
  mass([DOOR, WIDE], [DOWN, TOP], [inner, LONG])
  mass([-DOOR, DOOR], [6.2, TOP], [inner, LONG])
  mass([-DOOR, DOOR], [DOWN, 0.1], [inner, LONG])
  glass.sheet('front', inner, [-DOOR, DOOR], [0.1, 6.2])
  for (const x of [-1.9, 1.9]) plaster.box([x - 0.12, x + 0.12], [0.1, 6.2], [inner, inner + 0.2])
  for (const [side, wall, reach] of [['front', LONG, WIDE], ['back', -LONG, WIDE], ['left', -WIDE, LONG], ['right', WIDE, LONG]] as [Side, number, number][]) {
    const n = Math.round((reach * 2) / BAY)
    for (let k = 0; k < n; k++) {
      const at = -reach + (reach * 2 * (k + 0.5)) / n
      if (side === 'front' && Math.abs(at) < DOOR + 1) continue
      slits.sheet(side, wall, [at - 0.4, at + 0.4], [2.2, 8.6])
    }
  }

  // The pyramid, square and with its middle well forward. First its terrace, over a dark gap.
  const square = (half: number): [Range, Range] => [[-half, half], [MIDDLE - half, MIDDLE + half]]
  const slab = (half: number, ys: Range) => mass(square(half)[0], ys, square(half)[1])
  glass.box(square(31.4)[0], [TOP, 10.6], square(31.4)[1])
  slab(32, [10.6, TIERS[0].foot])
  for (const { wall, pillar, roof, foot, head } of TIERS) {
    slab(wall, [foot, head])
    const n = Math.round((pillar * 2) / BAY)
    for (const side of ['front', 'back', 'left', 'right'] as const) {
      const ahead = side === 'front' || side === 'back'
      const at = (side === 'front' || side === 'right' ? wall : -wall) + (ahead ? MIDDLE : 0)
      for (let k = 0; k < n; k++) {
        // Blank walls between tall windows, some of them narrow.
        const half = [1, 0.5, 0, 0.5, 1, 1, 0][k % 7]
        const middle = -pillar + (pillar * 2 * (k + 0.5)) / n
        const along = middle + (ahead ? 0 : MIDDLE)
        if (half && Math.abs(middle) + half < wall) glass.sheet(side, at, [along - half, along + half], [foot + 0.1, head - 0.1])
      }
    }
    for (let k = 0; k <= n; k++) {
      const at = -pillar + (pillar * 2 * k) / n
      for (const side of [-pillar, pillar]) {
        plaster.box([at - 0.2, at + 0.2], [foot, head], [MIDDLE + side - 0.2, MIDDLE + side + 0.2])
        if (k > 0 && k < n) plaster.box([side - 0.2, side + 0.2], [foot, head], [MIDDLE + at - 0.2, MIDDLE + at + 0.2])
      }
    }
    slab(roof, [head, head + 0.6])
  }
  // What the upper floor stands on, and the block at the very top.
  slab(23, [18.2, TIERS[1].foot])
  slab(6.5, [23, 24.7])

  for (const x of [-1.6, 1.6]) {
    iron.box([x - 0.07, x + 0.07], [24.7, 30.7], [MIDDLE + 3.93, MIDDLE + 4.07])
    flag.sheet('front', MIDDLE + 4, [x + 0.07, x + 2.6], [28.9, 30.6], 0)
  }

  const group = new THREE.Group()
  group.add(
    plaster.mesh('plaster', drawn(256, 256, drawPlaster)), glass.mesh('glass', plain('#3a332d')), slits.mesh('slit', drawn(32, 256, drawSlit)),
    iron.mesh('iron', plain('#d8d8d2')), flag.mesh('flag', drawn(192, 128, drawFlag)), solid.mesh('solid', plain('#fff')))
  return group
}

/** White paint, a little weathered. */
function drawPlaster(g: CanvasRenderingContext2D) {
  let seed = 11
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  g.fillStyle = '#ecebe3'
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = 'rgba(120,112,95,0.05)'
  for (let k = 0; k < 40; k++) g.fillRect(next() * 256, next() * 256, 1 + next() * 4, 15 + next() * 60)
}

/** A narrow window, with bars across all but the top of it. */
function drawSlit(g: CanvasRenderingContext2D) {
  g.fillStyle = '#2e2a27'
  g.fillRect(0, 0, 32, 256)
  g.fillStyle = '#cfccc2'
  for (let y = 92; y < 256; y += 14) g.fillRect(0, y, 32, 6)
}
