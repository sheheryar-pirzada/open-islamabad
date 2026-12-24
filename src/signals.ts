/**
 * Traffic lights, where the map has them: a pole on the left with an arm out over the road, a row of three lamps at its
 * end and a column of three lower down. The red is nearest the pole, and the green at the tip. Each road into a junction
 * has a turn of its own. Also where zebra crossings are.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Headlights } from './headlights.ts'
import { BUSWAY, nearest, type Survey } from './survey.ts'
import type { MapInfo, World } from './world.ts'

const [GREEN, AMBER, CLEAR] = [11, 3, 1.5] // seconds of each, the last being red for everyone
const SLOT = GREEN + AMBER + CLEAR
const KNOWN = 1000 // metres from the camera within which they work
const DRAWN = 650
const GLOWS = 420
const MOST = 160 // drawn at once
const OFFS = [0.9, 1.6, 2.6, 4] // metres from the edge of the road to try the pole at
const [ARM, HIGH] = [4, 6.05] // how long the arm is as modelled, and how high its end, in metres
const APART = 0.36 // metres between lamps

/** One road into a junction. `x` and `z` are the middle of the road where cars stop, and `ux` and `uz` the way they are going. */
export interface Approach { x: number; z: number; ux: number; uz: number; oneWay: boolean; junction: number; phase: number; phases: number }
/** The same once the road there is known. `foot` is the pole, `side` 1 if that is on the left, and `reach` how long the arm is. */
export interface Standing extends Approach { width: number; foot: [x: number, z: number]; side: number; reach: number }
/** A zebra crossing, over a road that runs along `ux` and `uz`. */
export interface Zebra { x: number; z: number; ux: number; uz: number; width: number }
export type Colour = 0 | 1 | 2 // red, amber, green

export const approachesOf = ({ signals }: MapInfo): Approach[] => (signals ?? []).map(([x, z, heading, oneWay, junction, phase, phases]) =>
  ({ x, z, ux: Math.cos(heading), uz: Math.sin(heading), oneWay: oneWay === 1, junction, phase, phases }))

/** The road through a place that runs along `ux` and `uz`, either way. */
function roadAt(survey: Survey, x: number, z: number, ux: number, uz: number) {
  let best: { x: number; z: number; width: number } | null = null
  let closest = 4
  for (const s of survey.segmentsNear(x, z)) {
    if (s.kind > 2 || s.width < 5 || s.width === BUSWAY || s.under || s.raised) continue
    const p = nearest(x, z, s.ax, s.az, s.bx, s.bz)
    const long = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1
    if (p.distance >= closest || Math.abs((s.bx - s.ax) * ux + (s.bz - s.az) * uz) / long < 0.85) continue
    closest = p.distance
    best = { x: p.x, z: p.z, width: s.width }
  }
  return best
}

/** Where a traffic light stands, or null if there is no room for it. The worker comes to the same answer. */
export function stand(survey: Survey, approach: Approach): Standing | null {
  const { ux, uz, oneWay } = approach
  const road = roadAt(survey, approach.x, approach.z, ux, uz)
  if (!road) return null
  const { x, z, width } = road
  for (const side of oneWay ? [1, -1] : [1]) {
    for (const extra of OFFS) {
      const off = side * (width / 2 + extra)
      const foot: [number, number] = [x + uz * off, z - ux * off]
      if (survey.carriageway(...foot) || survey.built(...foot, 0.5)) continue
      return { ...approach, x, z, width, foot, side, reach: THREE.MathUtils.clamp(extra + width * (oneWay ? 0.4 : 0.2), 2.6, 5.6) }
    }
  }
  return null
}

/** Crossings on the map, but for those at traffic lights, which come with them. */
export function zebrasOf(survey: Survey, info: MapInfo, x: number, z: number, within: number): Zebra[] {
  return (info.crossings ?? []).flatMap(([cx, cz, heading]) => {
    if (Math.max(Math.abs(cx - x), Math.abs(cz - z)) > within) return []
    if ((info.signals ?? []).some(([sx, sz]) => Math.hypot(sx - cx, sz - cz) < 22)) return []
    const [ux, uz] = [Math.cos(heading), Math.sin(heading)]
    const road = roadAt(survey, cx, cz, ux, uz)
    return road ? [{ ...road, ux, uz }] : []
  })
}

/** What a traffic light shows at a time in seconds. */
export function showing({ junction, phase, phases }: Approach, time: number): Colour {
  const round = Math.max(phases, 2) * SLOT
  const t = (time + junction * 7.3 + round - phase * SLOT) % round
  return t < GREEN ? 2 : t < GREEN + AMBER ? 1 : 0
}

export class Signals {
  readonly group = new THREE.Group()
  private world: World
  private survey: Survey
  private all: { approach: Approach; standing: Standing | null | undefined }[]
  private near: Standing[] = []
  private drawn: Standing[] = []
  private shown: Colour[] = []
  private poles: THREE.InstancedMesh
  private arms: THREE.InstancedMesh
  private rows: THREE.InstancedMesh
  private lenses: THREE.InstancedMesh
  private time = 0
  private wait = 0

  constructor(world: World, survey: Survey) {
    this.world = world
    this.survey = survey
    this.all = approachesOf(world.info).map((approach) => ({ approach, standing: undefined }))
    const steel = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, most: number) => {
      const made = new THREE.InstancedMesh(geometry, material, most)
      made.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      made.frustumCulled = false
      made.castShadow = made.receiveShadow = material === steel
      made.count = 0
      this.group.add(made)
      return made
    }
    this.poles = mesh(makePole(), steel, MOST)
    this.arms = mesh(makeArm(), steel, MOST)
    this.rows = mesh(makeHousing(true), steel, MOST)
    this.lenses = mesh(new THREE.CircleGeometry(0.125, 14), new THREE.MeshBasicMaterial(), MOST * 6)
    this.lenses.setColorAt(0, DARK[0])
  }

  /** Those within reach of a place, for painting the road. */
  around(x: number, z: number, within: number): Standing[] {
    return this.all.flatMap((it) => {
      const { approach } = it
      if (Math.max(Math.abs(approach.x - x), Math.abs(approach.z - z)) > within) return []
      return this.settle(it) ?? []
    })
  }

  zebras(x: number, z: number, within: number): Zebra[] {
    return zebrasOf(this.survey, this.world.info, x, z, within)
  }

  update(camera: THREE.Vector3, dt: number) {
    this.time += dt
    this.wait -= dt
    if (this.wait < 0) {
      this.wait = 0.5
      const away = ({ x, z }: Approach) => Math.hypot(x - camera.x, z - camera.z)
      this.near = this.all.flatMap((it) => (away(it.approach) < KNOWN && this.settle(it)) || [])
      const height = camera.y - this.world.ground(camera.x, camera.z)
      const drawn = height > DRAWN ? [] : this.near.filter((it) => away(it) < DRAWN).slice(0, MOST)
      if (drawn.length !== this.drawn.length || drawn.some((it, i) => it !== this.drawn[i])) this.place(drawn)
    }
    let changed = false
    this.drawn.forEach((it, i) => {
      const now = showing(it, this.time)
      if (now === this.shown[i]) return
      this.shown[i] = now
      changed = true
      for (let k = 0; k < 6; k++) this.lenses.setColorAt(i * 6 + k, (k % 3 === now ? LIT : DARK)[k % 3])
    })
    if (changed) this.lenses.instanceColor!.needsUpdate = true
  }

  /** The glow round whichever lamps are on, after dark. */
  light(lights: Headlights, camera: THREE.Vector3) {
    this.drawn.forEach((it, i) => {
      if (Math.hypot(it.x - camera.x, it.z - camera.z) > GLOWS) return
      const now = this.shown[i]
      for (const row of [0, 3]) {
        this.lenses.getMatrixAt(i * 6 + row + now, AT)
        lights.glow(SPOT.setFromMatrixPosition(AT), GLOW[now], -it.ux, -it.uz)
      }
    })
  }

  /** Clear metres to where something driving along `fx` and `fz` must stop, or Infinity if it may go on. */
  ahead(x: number, z: number, fx: number, fz: number, speed: number, long: number): number {
    let room = Infinity
    for (const it of this.near) {
      const [dx, dz] = [it.x - x, it.z - z]
      if (Math.abs(dx) > 60 || Math.abs(dz) > 60 || it.ux * fx + it.uz * fz < 0.75) continue
      const left = dz * it.ux - dx * it.uz // of the middle of the road
      if (left > it.width / 2 + 0.6 || left < (it.oneWay ? -it.width / 2 - 0.6 : -0.4)) continue
      const front = dx * it.ux + dz * it.uz - long
      if (front < -1.2) continue // already past
      const now = showing(it, this.time)
      // On amber, go on if it is too late to stop gently.
      if (now === 2 || (now === 1 && front < speed ** 2 / 7)) continue
      room = Math.min(room, front)
    }
    return room
  }

  private settle(it: Signals['all'][number]): Standing | null {
    if (it.standing === undefined && this.survey.known(it.approach.x, it.approach.z, 30)) it.standing = stand(this.survey, it.approach)
    return it.standing ?? null
  }

  private place(drawn: Standing[]) {
    this.drawn = drawn
    this.shown = []
    drawn.forEach(({ ux, uz, foot: [x, z], side, reach }, i) => {
      // Facing those coming, with +x to their right.
      const base = BASE.makeRotationY(Math.atan2(-ux, -uz)).setPosition(x, this.world.ground(x, z), z)
      this.poles.setMatrixAt(i, base)
      this.arms.setMatrixAt(i, AT.makeScale((side * reach) / ARM, 1, 1).premultiply(base))
      const middle = side * (reach + 0.5)
      this.rows.setMatrixAt(i, AT.makeTranslation(middle, HIGH, 0).premultiply(base))
      for (let k = 0; k < 3; k++) {
        this.lenses.setMatrixAt(i * 6 + k, AT.makeTranslation(middle + side * (k - 1) * APART, HIGH, 0.146).premultiply(base))
        this.lenses.setMatrixAt(i * 6 + 3 + k, AT.makeTranslation(0, COLUMN + (1 - k) * APART, 0.296).premultiply(base))
      }
    })
    for (const mesh of [this.poles, this.arms, this.rows, this.lenses]) {
      mesh.count = mesh === this.lenses ? drawn.length * 6 : drawn.length
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}

const [AT, BASE, SPOT] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3()]
const LIT = [new THREE.Color(2.2, 0.05, 0.03), new THREE.Color(2, 0.8, 0.02), new THREE.Color(0.01, 1.15, 0.34)]
const DARK = ['#2c0d0d', '#33260c', '#0c2620'].map((it) => new THREE.Color(it))
const GLOW = [[1, 0.06, 0.03], [1, 0.5, 0.05], [0.06, 1, 0.42]]
const COLUMN = 3.1 // metres up to the middle of the lower lamps

const [STEEL, HOUSING] = ['#a9aeb0', '#17191b']

/** A part in one colour, ready to be joined to others. */
function tinted(part: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const out = part.index ? part.toNonIndexed() : part
  const { count } = out.attributes.position
  const tone = new THREE.Color(colour).toArray()
  out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => tone).flat(), 3))
  out.deleteAttribute('uv')
  return out
}

/** Three lamps in a black box, in a row or a column, each under a hood. */
function makeHousing(across: boolean): THREE.BufferGeometry {
  const [long, wide] = [APART * 3 + 0.08, 0.38]
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(across ? long : wide, across ? wide : long, 0.28)]
  for (const k of [-1, 0, 1]) {
    // The upper half of a short pipe.
    parts.push(new THREE.CylinderGeometry(0.15, 0.15, 0.2, 10, 1, true, Math.PI / 2, Math.PI)
      .rotateX(Math.PI / 2).translate(across ? k * APART : 0, across ? 0 : k * APART, 0.23))
  }
  return mergeGeometries(parts.map((part) => tinted(part, HOUSING)))
}

/** The pole and its lower lamps, on a foot painted amber and black. */
function makePole(): THREE.BufferGeometry {
  const parts = [tinted(new THREE.CylinderGeometry(0.075, 0.1, 6.2, 10).translate(0, 3.0, 0), STEEL),
    tinted(new THREE.SphereGeometry(0.08, 8, 5).translate(0, 6.1, 0), STEEL)]
  const bands = 4
  for (let k = 0; k < bands; k++) {
    const [low, high] = [0.4 - 0.05 * k, 0.4 - 0.05 * (k + 1)]
    parts.push(tinted(new THREE.CylinderGeometry(high, low, 0.16, 4).rotateY(Math.PI / 4).translate(0, 0.08 + k * 0.16, 0), k % 2 ? '#2a2a27' : '#dc9f38'))
  }
  parts.push(tinted(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 4).rotateY(Math.PI / 4).translate(0, -0.25, 0), '#8d8a82'))
  for (const y of [-0.42, 0.42]) parts.push(tinted(new THREE.BoxGeometry(0.06, 0.05, 0.16).translate(0, COLUMN + y, 0.1), STEEL))
  parts.push(makeHousing(false).translate(0, COLUMN, 0.15))
  // A box for its workings, on the far side.
  parts.push(tinted(new THREE.BoxGeometry(0.34, 0.5, 0.2).translate(0, 1.6, -0.18), '#b9bab4'))
  return mergeGeometries(parts)
}

/** The arm, bent up and out from the pole, and a lighter one below that holds it. */
function makeArm(): THREE.BufferGeometry {
  const bend = (thick: number, ...points: [x: number, y: number][]) => {
    const [a, b, c] = points.map(([x, y]) => new THREE.Vector3(x * ARM, y, 0))
    return tinted(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, b, c), 10, thick, 6), STEEL)
  }
  return mergeGeometries([bend(0.05, [0, 5.1], [0.42, 6.0], [1, HIGH]), bend(0.032, [0, 4.2], [0.2, 5.4], [0.6, 5.78])])
}
