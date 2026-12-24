/** Paragliding: rising air over the Margalla slopes and in thermals, slow sinking everywhere else. */
import * as THREE from 'three'
import type { Person } from './avatar.ts'
import { WIND as WEATHER } from './daylight.ts'
import type { Physics } from './physics.ts'
import type { City } from './tiles.ts'
import { Wing } from './wing.ts'
import type { World } from './world.ts'

// Brisker than a real wing, because the city is large.
const [SLOW, TRIM, FAST] = [9, 15, 25]
const BREEZE = new THREE.Vector2(1.2, -5) // up the face of the hills on any sunny day, besides the wind there is
const MOST_WIND = 7 // metres a second. No one would fly in more, but the game lets them.
const THERMAL_GAP = 1300
const TOW = 9 // metres a second, going up on the launch line
const DOWN = new THREE.Vector3(0, -1, 0)

interface Thermal { x: number; z: number; strength: number }

function thermal(i: number, j: number): Thermal {
  const r = (n: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + n * 74.7) * 43758.5453
    return s - Math.floor(s)
  }
  return { x: (i + 0.2 + 0.6 * r(1)) * THERMAL_GAP, z: (j + 0.2 + 0.6 * r(2)) * THERMAL_GAP, strength: 2.6 + 2 * r(3) }
}

function* thermalsNear(x: number, z: number, rings: number): Generator<Thermal> {
  const [ci, cj] = [Math.floor(x / THERMAL_GAP), Math.floor(z / THERMAL_GAP)]
  for (let i = ci - rings; i <= ci + rings; i++) {
    for (let j = cj - rings; j <= cj + rings; j++) yield thermal(i, j)
  }
}

export class Glider {
  wing = new Wing()
  /** The pilot's chest. */
  position = new THREE.Vector3()
  yaw = 0
  bank = 0
  speed = TRIM
  climb = 0
  private physics: Physics
  private map: World
  private city: City
  private towTo = -Infinity
  private airborne = 0
  private fold = 0
  private wind = new THREE.Vector2()
  private rough = 0
  private clock = 0

  constructor(physics: Physics, map: World, city: City) {
    this.physics = physics
    this.map = map
    this.city = city
    this.wing.group.visible = false
  }

  /** Whether a launch line is still pulling the wing up. */
  get towed(): boolean {
    return this.position.y < this.towTo
  }

  start(at: THREE.Vector3, yaw: number, speed: number) {
    this.position.copy(at)
    this.yaw = yaw
    this.bank = this.airborne = 0
    this.speed = THREE.MathUtils.clamp(speed, SLOW, FAST)
    this.climb = 1
    const ground = this.map.ground(at.x, at.z)
    if (at.y - ground > 60) this.towTo = -Infinity
    else {
      // From a hillside facing out, a few steps are enough. On flat land, get a tow.
      const ahead = this.map.ground(at.x - Math.sin(yaw) * 350, at.z - Math.cos(yaw) * 350)
      this.towTo = Math.max(ground, at.y) + (ground - ahead > 50 ? 12 : 140)
    }
    this.wing.group.visible = true
  }

  stop() {
    this.wing.group.visible = false
  }

  /** Speed of the air going up at a place. */
  private lift(x: number, z: number, altitude: number): number {
    const h = (dx: number, dz: number) => this.map.ground(x + dx, z + dz)
    const slopeX = (h(80, 0) - h(-80, 0)) / 160
    const slopeZ = (h(0, 80) - h(0, -80)) / 160
    const ridge = Math.max(0, (BREEZE.x + this.wind.x * 0.6) * slopeX + (BREEZE.y + this.wind.y * 0.6) * slopeZ) * 2.4 * Math.exp(-altitude / 260)
    let warm = 0
    for (const t of thermalsNear(x, z, 1)) {
      warm += t.strength * Math.exp(-(((x - t.x) ** 2 + (z - t.z) ** 2) / 150 ** 2))
    }
    return Math.min(ridge, 5) + warm * THREE.MathUtils.smoothstep(altitude, 20, 90) * (1 - THREE.MathUtils.smoothstep(altitude, 1100, 1500))
  }

  /** `drop` folds the wing tips to come down fast. Returns true on touching down. */
  update(dt: number, x: number, y: number, drop: boolean): boolean {
    const { position: p } = this
    this.airborne += dt
    if (drop) this.towTo = -Infinity
    this.fold += (Number(drop) - this.fold) * (1 - Math.exp(-dt * 4))
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    this.speed += (TRIM + (y > 0 ? y * (FAST - TRIM) : y * (TRIM - SLOW)) - this.speed) * ease(1.1)
    this.bank += (x * 0.72 - this.bank) * ease(2.2)
    this.yaw -= ((9.81 * Math.tan(this.bank)) / Math.max(this.speed, 12)) * dt * 0.9

    const altitude = p.y - this.map.ground(p.x, p.z, p.y)
    this.wind.copy(WEATHER).clampLength(0, MOST_WIND)
    const sink = 1.05 + Math.max(0, this.speed - TRIM) * 0.17 + this.bank ** 2 * 1.4
    // Folded, it falls through any lift, but still slows near the ground.
    const fall = -Math.min(7, 1.5 + altitude * 0.15)
    const rising = this.lift(p.x, p.z, altitude)
    const glide = rising - sink
    // Rising air is lumpy, and so is wind close to the ground. Both rock the wing.
    this.clock += dt
    this.rough = Math.min(1, Math.abs(rising) * 0.16 + (this.wind.length() / MOST_WIND) * 0.5 * Math.exp(-altitude / 220)) * THREE.MathUtils.smoothstep(altitude, 4, 30)
    const lump = (a: number, b: number) => Math.sin(this.clock * a) * Math.sin(this.clock * b + 1.3)
    this.bank += lump(1.7, 0.63) * this.rough * 0.11 * dt * 4
    this.climb += lump(2.3, 0.81) * this.rough * 2.4 * dt
    const target = this.towed ? TOW : drop ? Math.min(glide, fall) : glide
    this.climb += (target - this.climb) * ease(this.towed ? 2 : 1.3)

    // The whole flight drifts with the wind, except near the ground, where there is less of it.
    const drift = this.towed ? 0 : THREE.MathUtils.smoothstep(altitude, 2, 60)
    const velocity = new THREE.Vector3(
      -Math.sin(this.yaw) * this.speed + this.wind.x * drift, this.climb, -Math.cos(this.yaw) * this.speed + this.wind.y * drift)
    const direction = velocity.clone().normalize()
    const wall = this.physics.ray(p, direction, velocity.length() * dt + 1.5)
    if (wall && wall.normal.y < 0.6) {
      // Slide off walls, turning to follow them.
      const out = wall.normal.setY(0).normalize()
      const into = velocity.dot(out)
      if (into < 0) velocity.addScaledVector(out, -into)
      p.addScaledVector(out, 2 * dt)
      const along = Math.atan2(-velocity.x - out.x * 3, -velocity.z - out.z * 3)
      this.yaw += Math.atan2(Math.sin(along - this.yaw), Math.cos(along - this.yaw)) * ease(6)
      this.speed = Math.max(SLOW, this.speed * (1 - dt))
    }
    p.addScaledVector(velocity, dt)

    const { x0, z0 } = this.map.info
    p.x = THREE.MathUtils.clamp(p.x, x0 + 600, -x0 - 600)
    p.z = THREE.MathUtils.clamp(p.z, z0 + 600, -z0 - 600)
    const ground = this.map.ground(p.x, p.z, p.y)
    if (this.city.wet(p.x, p.z)) {
      // Skim over the lake rather than land in it.
      if (p.y < ground + 2.5) {
        p.y = ground + 2.5
        this.climb = Math.max(this.climb, 0)
      }
      return false
    }
    if (p.y < ground + 0.9) p.y = ground + 0.9
    if (this.towed && this.airborne < 4) return false
    const below = this.physics.ray(p, DOWN, 1.25)
    return p.y - ground < 1.25 || (!!below && below.normal.y > 0.6)
  }

  draw(person: Person) {
    const { group } = person
    group.rotation.order = 'YXZ'
    group.rotation.set(0, this.yaw, -this.bank)
    group.position.set(0, -1.25, 0).applyEuler(group.rotation).add(this.position)
    // One brake to turn, and both to slow down.
    const slow = THREE.MathUtils.clamp((TRIM - this.speed) / (TRIM - SLOW), 0, 1) * 0.55
    const [left, right] = [-this.bank, this.bank].map((lean) => Math.min(slow + Math.max(lean / 0.72, 0), 1))
    person.hang(left, right)
    // The wing swings out over the pilot in a turn, and opens up from behind at launch.
    const open = THREE.MathUtils.smoothstep(this.airborne, 0, 0.9)
    this.wing.draw(this.position, {
      yaw: this.yaw, bank: this.bank * 1.06, lean: (1 - open) * 1.35 - (this.speed - TRIM) * 0.008,
      open: 0.35 + 0.65 * open, left, right, fold: this.fold, seconds: this.clock,
    }, person)
  }
}

const [FLOCKS, EACH] = [9, 6]

/** Black kites circling in the thermals, which is how a pilot finds them. */
export class Kites {
  mesh: THREE.InstancedMesh
  private map: World

  constructor(map: World) {
    this.map = map
    const bird = new THREE.BufferGeometry()
    bird.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.35, -1.1, 0.22, 0.12, 0, 0, 0.2, 0, 0, -0.35, 0, 0, 0.2, 1.1, 0.22, 0.12,
      0, 0, 0.1, -0.16, 0, 0.6, 0.16, 0, 0.6,
    ], 3))
    this.mesh = new THREE.InstancedMesh(bird, new THREE.MeshBasicMaterial({ color: '#3d342c', side: THREE.DoubleSide }), FLOCKS * EACH)
    this.mesh.frustumCulled = false
  }

  update(at: THREE.Vector3, seconds: number) {
    let n = 0
    const place = new THREE.Object3D()
    place.rotation.order = 'YXZ'
    for (const { x, z } of thermalsNear(at.x, at.z, 1)) {
      const ground = this.map.ground(x, z)
      for (let k = 0; k < EACH; k++) {
        const angle = seconds * (0.24 + k * 0.02) + k * 2.4
        const radius = 28 + k * 11
        const height = Math.max(ground + 130, Math.min(at.y, ground + 900)) + k * 16 - 30
        place.position.set(x + Math.cos(angle) * radius, height + Math.sin(seconds * 0.2 + k) * 8, z + Math.sin(angle) * radius)
        place.rotation.set(0, Math.PI - angle, 0.45)
        place.scale.setScalar(1.5)
        place.updateMatrix()
        this.mesh.setMatrixAt(n++, place.matrix)
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
