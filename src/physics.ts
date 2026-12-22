/** Solid ground and buildings near the player, using Rapier. */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import type { Dressing } from './dressing.ts'
import { CELL, type City } from './tiles.ts'
import type { World } from './world.ts'

export const STEP = 1 / 60
const RINGS = 2 // cells kept solid on each side of the player's
const REBASE = 1000

const [SOLID, WALKER, CAR, BARRIER, PROBE, THIN] = [1, 2, 4, 8, 16, 32]
const groups = (is: number, meets: number) => (is << 16) | meets
export const GROUPS = {
  solid: groups(SOLID, 0xffff),
  walker: groups(WALKER, SOLID | CAR | THIN),
  car: groups(CAR, SOLID | WALKER | BARRIER | THIN),
  barrier: groups(BARRIER, CAR), // stops cars, and nothing else
  person: groups(THIN, WALKER), // others on foot. Cars never touch them.
  thin: groups(THIN, WALKER | CAR), // trunks and garden walls, which the camera ignores
  wheels: groups(CAR, SOLID),
  probe: groups(PROBE, SOLID),
}

export interface Hit { distance: number; normal: THREE.Vector3 }

export class Physics {
  sim: RAPIER.World
  /** Physics uses 32-bit numbers, so it works relative to a point that stays near the player. */
  origin = new THREE.Vector3()
  /** How far the picture is between the last step and the next, 0 to 1. */
  alpha = 1
  dressing: Dressing | null = null
  private map: World
  private city: City
  /** `stage` is 0 for the ground alone, 1 with buildings, and 2 with trees and garden walls too. */
  private chunks = new Map<string, { body: RAPIER.RigidBody; stage: number }>()
  private spare = 0

  private constructor(map: World, city: City) {
    this.map = map
    this.city = city
    this.sim = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.sim.timestep = STEP
  }

  static async create(map: World, city: City): Promise<Physics> {
    await RAPIER.init()
    return new Physics(map, city)
  }

  toLocal(p: THREE.Vector3): THREE.Vector3 {
    return p.clone().sub(this.origin)
  }

  toWorld(p: { x: number; y: number; z: number }): THREE.Vector3 {
    return new THREE.Vector3(p.x, p.y, p.z).add(this.origin)
  }

  /** Run whole steps to cover `dt`, calling `each` before every one. */
  advance(dt: number, each: () => void) {
    this.spare += dt
    while (this.spare >= STEP) {
      this.spare -= STEP
      each()
      this.sim.step()
    }
    this.alpha = this.spare / STEP
  }

  /** Make the surroundings of `p` solid, nearest first, one or two cells a frame. */
  follow(p: THREE.Vector3) {
    if (Math.hypot(p.x - this.origin.x, p.z - this.origin.z) > REBASE) this.rebase(p)
    this.load(p, RINGS, 2)
    const { x0, z0 } = this.map.info
    for (const [key, { body }] of this.chunks) {
      const [i, j] = key.split(',').map(Number)
      const away = Math.max(Math.abs((p.x - x0) / CELL - i - 0.5), Math.abs((p.z - z0) / CELL - j - 0.5))
      if (away < RINGS + 1.5) continue
      this.sim.removeRigidBody(body)
      this.chunks.delete(key)
    }
  }

  /** Make the immediate surroundings of `p` solid right now, before something is put there. */
  ensure(p: THREE.Vector3) {
    if (Math.hypot(p.x - this.origin.x, p.z - this.origin.z) > REBASE) this.rebase(p)
    for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) this.dressing?.patches(p.x + u * CELL, p.z + v * CELL) // which works them out
    this.load(p, 1, Infinity)
    // New colliders can only be found by rays after a step, so take a negligible one.
    this.sim.timestep = 1e-6
    this.sim.step()
    this.sim.timestep = STEP
  }

  /** Whether the ground at `p` is solid yet. */
  solidAt(p: THREE.Vector3): boolean {
    const { x0, z0 } = this.map.info
    return this.chunks.has(`${Math.floor((p.x - x0) / CELL)},${Math.floor((p.z - z0) / CELL)}`)
  }

  ray(from: THREE.Vector3, direction: THREE.Vector3, reach: number): Hit | null {
    const hit = this.sim.castRayAndGetNormal(
      new RAPIER.Ray(this.toLocal(from), direction), reach, true, undefined, GROUPS.probe)
    return hit && { distance: hit.timeOfImpact, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) }
  }

  /** Height of the highest solid thing at (x, z), or the highest below `from`. */
  top(x: number, z: number, from = this.map.ground(x, z) + 400): number {
    const hit = this.ray(new THREE.Vector3(x, from, z), new THREE.Vector3(0, -1, 0), 420)
    return hit ? from - hit.distance : this.map.ground(x, z, from)
  }

  /** Make a model solid for good, as drawn or as the simpler shape in `userData.solid`.
   * Parts where that is null are left out. */
  addModel(model: THREE.Object3D) {
    model.updateWorldMatrix(true, true)
    const body = this.fixed(model.position)
    model.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || part.userData.solid === null) return
      const { index, attributes: { position } } = (part.userData.solid ?? part.geometry) as THREE.BufferGeometry
      const points = new Float32Array(position.count * 3)
      const p = new THREE.Vector3()
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld).sub(model.position).toArray(points, i * 3)
      }
      this.trimesh(points, Uint32Array.from(index?.array ?? Array.from({ length: position.count }, (_, i) => i)), body)
    })
  }

  /** An invisible wall that only cars run into. */
  addBarrier(centre: THREE.Vector3, half: THREE.Vector3, angle: number) {
    this.sim.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setRotation(turn(angle)).setCollisionGroups(GROUPS.barrier),
      this.fixed(centre))
  }

  private fixed(p: THREE.Vector3): RAPIER.RigidBody {
    const { x, y, z } = this.toLocal(p)
    return this.sim.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z))
  }

  private trimesh(points: Float32Array, index: Uint32Array, body: RAPIER.RigidBody) {
    this.sim.createCollider(
      RAPIER.ColliderDesc.trimesh(points, index, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setCollisionGroups(GROUPS.solid).setFriction(0.6), body)
  }

  private rebase(p: THREE.Vector3) {
    const origin = new THREE.Vector3(Math.round(p.x), 0, Math.round(p.z))
    const shift = this.origin.clone().sub(origin)
    this.origin.copy(origin)
    this.sim.forEachRigidBody((body) => {
      const t = body.translation()
      body.setTranslation({ x: t.x + shift.x, y: t.y, z: t.z + shift.z }, false)
      if (body.isKinematic()) body.setNextKinematicTranslation({ x: t.x + shift.x, y: t.y, z: t.z + shift.z })
    })
    this.sim.propagateModifiedBodyPositionsToColliders()
  }

  private load(p: THREE.Vector3, rings: number, most: number) {
    const { x0, z0 } = this.map.info
    const ci = Math.floor((p.x - x0) / CELL)
    const cj = Math.floor((p.z - z0) / CELL)
    for (let ring = 0; ring <= rings; ring++) {
      for (let j = cj - ring; j <= cj + ring; j++) {
        for (let i = ci - ring; i <= ci + ring; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring) continue
          const old = this.chunks.get(`${i},${j}`)
          if (old?.stage === 2) continue
          const [x, z] = [x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL]
          const stage = !this.city.tileAt(x, z)?.data ? 0 : this.dressing && !this.dressing.planned(x, z) ? 1 : 2
          if (old && stage <= old.stage) continue // until there is more to add
          if (old) this.sim.removeRigidBody(old.body)
          this.chunks.set(`${i},${j}`, { body: this.build(i, j, stage), stage })
          if (--most <= 0) return
        }
      }
    }
  }

  private build(ci: number, cj: number, stage: number): RAPIER.RigidBody {
    const { x0, z0, cell } = this.map.info
    const centre = new THREE.Vector3(x0 + (ci + 0.5) * CELL, 0, z0 + (cj + 0.5) * CELL)
    const body = this.fixed(centre)
    // The same triangles as the full-detail terrain.
    const n = CELL / cell
    const points: number[] = []
    const index: number[] = []
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        points.push((i - n / 2) * cell, this.map.at(ci * n + i, cj * n + j), (j - n / 2) * cell)
        const a = j * (n + 1) + i
        if (i < n && j < n) index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2)
      }
    }
    const levelled = this.map.benches?.solid(ci, cj)
    let ground = levelled ?? { points: new Float32Array(points), index: new Uint32Array(index) }
    for (const underpass of this.map.underpasses) {
      const reach = (underpass.length + CELL * 1.5) / 2 + underpass.info.half
      const [mx, mz] = underpass.at(0, underpass.length / 2)
      if (Math.hypot(centre.x - mx, centre.z - mz) < reach) ground = underpass.punch(ground.points, ground.index, [centre.x, centre.z])
    }
    if (ground.index.length) this.trimesh(ground.points, ground.index, body)
    const place = this.city.cellAt(centre.x, centre.z)
    if (!place) return body
    const { tile } = place
    const [ox, oz] = [tile.x - centre.x, tile.z - centre.z]
    for (const i of place.boxes) {
      const { x, z, w, d, angle, base, top } = tile.box(i)
      this.sim.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, (top - base) / 2, d / 2)
          .setTranslation(x + ox, (top + base) / 2, z + oz).setRotation(turn(angle))
          .setCollisionGroups(GROUPS.solid).setFriction(0.3), body)
    }
    for (const { x, z, w, d, angle, base, height } of (stage === 2 && this.dressing?.solids(ci, cj)) || []) {
      this.sim.createCollider(
        (d ? RAPIER.ColliderDesc.cuboid(w / 2, height / 2, d / 2) : RAPIER.ColliderDesc.cylinder(height / 2, w))
          .setTranslation(x - centre.x, base + height / 2, z - centre.z).setRotation(turn(angle))
          .setCollisionGroups(GROUPS.thin).setFriction(0.3), body)
    }
    for (const o of place.outlines) {
      const { ring, base, top } = tile.outline(o)
      const walls: number[] = []
      const faces: number[] = []
      const m = ring.length
      for (const { x, y } of ring) walls.push(x + ox, base, y + oz, x + ox, top, y + oz)
      for (let i = 0; i < m; i++) {
        const [a, b] = [i * 2, ((i + 1) % m) * 2]
        faces.push(a, a + 1, b, b, a + 1, b + 1)
      }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, [])) faces.push(a * 2 + 1, c * 2 + 1, b * 2 + 1)
      this.trimesh(new Float32Array(walls), new Uint32Array(faces), body)
    }
    return body
  }
}

function turn(angle: number) {
  return { x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) }
}
