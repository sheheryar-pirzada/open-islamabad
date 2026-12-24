/**
 * The arched footbridges over 7th Avenue: a pair of steel ribs over the road, with a deck hung between them and stairs
 * down to the footpaths. Drawn from dashcam pictures, and set where those and the paths on the map say they stand.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Plot } from './keepout.ts'
import type { World } from './world.ts'

/** The middle of each, between the carriageways, and the way it runs, east and south. */
const PLACES = [
  { at: [1338.9, -1557.4], along: [0.845, -0.534] },
  { at: [1825.7, -783.9], along: [0.847, -0.532] },
]
// In metres. Heights are above the road.
const DECK = 6.4 // the floor
const HALF = 22 // from the middle to the top of the stairs
const CROWN = 14.2
const SPAN = 29 // from the middle to where the arch would meet the road
const RIB = { apart: 1.75, wide: 0.45, deep: 0.7 } // `apart` is from the middle of the deck
const WALK = 1.2 // half the width of the floor
const RAIL = 1.1
const SLOPE = 0.5 // of the stairs
const TREAD = 0.34
const HANGERS = 2.9 // metres apart
const FINE = 450 // metres beyond which the bars of the railings are too thin to draw
const STEEL = '#c3cad3'
const PAINT = '#e4e7ea'
const CONCRETE = '#a9a69d'

type Point = [x: number, y: number, z: number]

const arch = (x: number) => CROWN * (1 - (x / SPAN) ** 2)

/** x runs along the bridge, y is up from the road, and z is across the bridge. */
export class Footbridge {
  group = new THREE.Group()
  /** Where nothing grows. The road itself is left out. */
  plot: Plot
  /** What keeps cars off the stairs. */
  stops: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }[]

  static all(world: World): Footbridge[] {
    const steel = new THREE.MeshLambertMaterial({ vertexColors: true })
    const letters = lettering()
    return PLACES.map(({ at: [x, z], along: [ux, uz] }) => new Footbridge(world, x, z, ux, uz, steel, letters))
  }

  private constructor(world: World, x: number, z: number, ux: number, uz: number, steel: THREE.Material, letters: THREE.Material) {
    const { group } = this
    // Clear of the higher carriageway.
    const road = Math.max(...[-10, -5, 0, 5, 10].map((s) => world.ground(x + ux * s, z + uz * s)))
    group.position.set(x, road, z)
    group.rotation.y = Math.atan2(-uz, ux)
    const parts: THREE.BufferGeometry[] = []
    const bars: THREE.BufferGeometry[] = []
    const walk: THREE.BufferGeometry[] = []
    const beam = (a: Point, b: Point, wide: number, tall: number, colour = STEEL, into = parts) => into.push(tint(bar(a, b, wide, tall), colour))

    // The ribs, and the struts that hold them together where there is headroom.
    for (const side of [-1, 1]) {
      parts.push(tint(rib(side * RIB.apart), STEEL))
      walk.push(plain(rib(side * RIB.apart)))
    }
    const hung = Array.from({ length: 15 }, (_, i) => (i - 7) * HANGERS).filter((s) => arch(s) > DECK + 0.6)
    hung.forEach((s, i) => {
      for (const side of [-RIB.apart, RIB.apart]) beam([s, DECK - 0.2, side], [s, arch(s), side], 0.05, 0.05)
      if (arch(s) < DECK + 3) return
      beam([s, arch(s), -RIB.apart], [s, arch(s), RIB.apart], 0.2, 0.2)
      const next = hung[i + 1]
      if (next === undefined || arch(next) < DECK + 3) return
      const side = i % 2 ? RIB.apart : -RIB.apart
      beam([s, arch(s), side], [next, arch(next), -side], 0.14, 0.14)
    })

    // The deck, with a lattice under it.
    beam([-HALF, DECK - 0.08, 0], [HALF, DECK - 0.08, 0], WALK * 2 + 0.3, 0.16, CONCRETE)
    for (const side of [-1.4, 1.4]) beam([-HALF, DECK - 0.27, side], [HALF, DECK - 0.27, side], 0.22, 0.6)
    for (let s = -HALF, side = -1.3; s < HALF - 0.1; s += 2, side = -side) {
      beam([s, DECK - 0.45, side], [s + 2, DECK - 0.45, -side], 0.1, 0.1)
      beam([s, DECK - 0.45, -1.3], [s, DECK - 0.45, 1.3], 0.1, 0.12)
    }
    walk.push(plain(bar([-HALF, DECK - 0.3, 0], [HALF, DECK - 0.3, 0], WALK * 2 + 0.6, 0.6)))
    const railing = (a: Point, b: Point) => {
      for (const side of [-1, 1]) {
        const at = ([px, py]: Point, up: number): Point => [px, py + up, side * (WALK + 0.12)]
        for (const up of [0.12, RAIL]) beam(at(a, up), at(b, up), 0.06, 0.06, PAINT)
        const n = Math.round(Math.abs(b[0] - a[0]) / 0.2)
        for (let k = 0; k <= n; k++) {
          const foot: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, 0]
          // A post at every tenth.
          beam(at(foot, 0), at(foot, RAIL), k % 10 ? 0.022 : 0.06, k % 10 ? 0.022 : 0.06, PAINT, k % 10 ? bars : parts)
        }
        walk.push(plain(bar(at(a, RAIL / 2), at(b, RAIL / 2), 0.1, RAIL)))
      }
    }
    railing([-HALF, DECK, 0], [HALF, DECK, 0])

    // Stairs down to whatever height the ground is there.
    let reach = 0
    this.stops = []
    for (const way of [-1, 1]) {
      const ground = (s: number) => world.ground(x + ux * s * way, z + uz * s * way) - road
      let foot = HALF
      while (foot < HALF + 24 && DECK - (foot - HALF) * SLOPE > ground(foot)) foot += TREAD
      reach = Math.max(reach, foot)
      const low = DECK - (foot - HALF) * SLOPE
      const [top, bottom]: Point[] = [[way * HALF, DECK, 0], [way * foot, low, 0]]
      const steps = Math.round((foot - HALF) / TREAD)
      for (let k = 0; k < steps; k++) {
        const y = DECK - (k + 1) * TREAD * SLOPE
        const s = HALF + k * TREAD
        beam([way * s, y - 0.05, 0], [way * (s + TREAD), y - 0.05, 0], WALK * 2, 0.24, CONCRETE)
      }
      for (const side of [-1, 1]) {
        beam([top[0], top[1] - 0.25, side * (WALK + 0.1)], [bottom[0], bottom[1] - 0.25, side * (WALK + 0.1)], 0.16, 0.45)
      }
      railing(top, bottom)
      // A smooth ramp underfoot, as steps would jolt.
      walk.push(plain(bar([top[0], top[1] - 0.15, 0], [bottom[0] + way * 0.6, bottom[1] - 0.15 - 0.6 * SLOPE, 0], WALK * 2 + 0.3, 0.3)))
      const middle = (HALF + foot) / 2
      const under = DECK - (middle - HALF) * SLOPE - 0.4
      for (const side of [-0.9, 0.9]) {
        const column: [Point, Point] = [[way * middle, ground(middle) - 0.5, side], [way * middle, under, side]]
        beam(...column, 0.3, 0.3, CONCRETE)
        walk.push(plain(bar(...column, 0.3, 0.3)))
      }
      const stop = foot - 0.8
      this.stops.push({
        centre: new THREE.Vector3(x + ux * stop * way, road + low + 1, z + uz * stop * way),
        half: new THREE.Vector3(0.2, 1.2, WALK), angle: group.rotation.y,
      })
    }

    const solid = new THREE.Mesh(mergeGeometries(walk))
    solid.visible = false
    const frame = new THREE.Mesh(mergeGeometries(parts), steel)
    const thin = new THREE.Mesh(mergeGeometries(bars), steel)
    frame.castShadow = frame.receiveShadow = thin.receiveShadow = true
    const words = [1, -1].map((side) => new THREE.Mesh(caption(side), letters))
    for (const part of [frame, thin, ...words]) part.userData.solid = null
    const near = new THREE.LOD()
    near.addLevel(thin, 0).addLevel(new THREE.Object3D(), FINE)
    group.add(solid, frame, near, ...words)
    this.plot = { x, z, facing: [ux, uz], shape: { kind: 'footbridge', half: reach + 1.5 } }
  }
}

/** A straight bar from one point to another. `wide` is across the bridge, for one that runs along it. */
function bar(a: Point, b: Point, wide: number, tall: number): THREE.BufferGeometry {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)]
  const way = to.clone().sub(from)
  const length = way.length()
  way.normalize()
  const across = Math.abs(way.z) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)
  const up = across.clone().cross(way).normalize()
  across.crossVectors(way, up)
  return new THREE.BoxGeometry(length, tall, wide)
    .applyMatrix4(new THREE.Matrix4().makeBasis(way, up, across).setPosition(from.add(to).multiplyScalar(0.5)))
}

/** One of the two ribs, from below the ground on one side to the same on the other. */
function rib(z: number): THREE.BufferGeometry {
  const n = 44
  const end = SPAN + 0.8
  const ring = Array.from({ length: n + 1 }, (_, i) => {
    const s = -end + (2 * end * i) / n
    const slope = (-2 * CROWN * s) / SPAN ** 2
    const k = RIB.deep / 2 / Math.hypot(1, slope)
    return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([u, v]): Point => [s - slope * k * u, arch(s) + k * u, z + (v * RIB.wide) / 2])
  })
  const position: number[] = []
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) {
      const [a, b, c, d] = [ring[i][k], ring[i + 1][k], ring[i + 1][(k + 1) % 4], ring[i][(k + 1) % 4]]
      position.push(...a, ...d, ...c, ...a, ...c, ...b)
    }
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  out.computeVertexNormals()
  return out
}

/** Just what is needed to draw it, in one colour. */
function tint(shape: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const out = shape.index ? shape.toNonIndexed() : shape
  out.deleteAttribute('uv')
  const tone = new THREE.Color(colour).toArray()
  out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: out.attributes.position.count }, () => tone).flat(), 3))
  return out
}

/** Just what is needed to stand on it. */
function plain(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = shape.index ? shape.toNonIndexed() : shape
  out.deleteAttribute('uv')
  out.deleteAttribute('normal')
  return out
}

/** The strip along the top of the arch that has the name on it, on the outside of one rib. */
function caption(side: number): THREE.BufferGeometry {
  const [half, tall, n] = [4.6, 0.5, 12]
  const out = new THREE.PlaneGeometry(half * 2, tall, n, 1)
  const { position, normal } = out.attributes
  for (let i = 0; i < position.count; i++) {
    const s = position.getX(i) * side // so that it reads from left to right from either road
    position.setXYZ(i, s, arch(s) + position.getY(i), side * (RIB.apart + RIB.wide / 2 + 0.015))
    normal.setXYZ(i, 0, 0, side)
  }
  return out
}

function lettering(): THREE.Material {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 56
  const g = canvas.getContext('2d')!
  g.fillStyle = STEEL
  g.fillRect(0, 0, 1024, 56)
  g.fillStyle = '#23407a'
  g.font = 'bold 50px Arial, Helvetica, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('CAPITAL  DEVELOPMENT  AUTHORITY', 512, 31, 1010)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return new THREE.MeshLambertMaterial({ map })
}
