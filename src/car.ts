/** Relaxed driving, of anything on wheels. */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { WET } from './daylight.ts'
import type { Model } from './models.ts'
import { GROUPS, STEP, type Physics } from './physics.ts'
import type { City } from './tiles.ts'
import type { World } from './world.ts'

const REST = 0.32
const HIGHWAY = 80 / 3.6 // metres a second, on the largest roads
const STREET = 60 / 3.6 // and on every other road, and off them

/** How well tyres hold, where 1 is as much as the car weighs, and how much the surface drags. */
const TARMAC = { dry: 1.12, wet: 0.72, drag: 0.013, rough: 0 }
const EARTH = { dry: 0.72, wet: 0.46, drag: 0.07, rough: 1 }

const ALL = [0, 1, 2, 3]

export class Car<M extends Model = Model> {
  model: M
  position = new THREE.Vector3()
  /** Forward speed, negative in reverse. */
  speed = 0
  yaw = 0
  /** How hard the engine is working, from 0 to 1. */
  effort = 0
  /** False until the car has been put somewhere. */
  placed = false
  private physics: Physics
  private map: World
  private city: City
  private body: RAPIER.RigidBody
  private wheels: RAPIER.DynamicRayCastVehicleController
  private steering = 0
  private stuck = 0
  /** 0 on a road, 1 off it, and between the two while crossing the edge. */
  private off = 0
  private onEarth = false
  private limit = STREET
  private ticks = 0
  private last = { p: new THREE.Vector3(), q: new THREE.Quaternion() }
  private now = { p: new THREE.Vector3(), q: new THREE.Quaternion() }
  private dry = new THREE.Vector3()

  constructor(physics: Physics, map: World, city: City, model: M) {
    this.model = model
    const { mass, inertia, boxes, handling, kind: { front, rear, track, radius } } = model.make
    this.physics = physics
    this.map = map
    this.city = city
    this.body = physics.sim.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.6)
        .setAdditionalMassProperties(mass, { x: 0, y: handling.low, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 }))
    for (const [half, middle] of boxes) {
      physics.sim.createCollider(
        RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(middle.x, middle.y, middle.z).setDensity(0)
          .setFriction(0.2).setCollisionGroups(GROUPS.car), this.body)
    }
    this.wheels = physics.sim.createVehicleController(this.body)
    ;[[-track, front], [track, front], [-track, rear], [track, rear]].forEach(([x, z], i) => {
      this.wheels.addWheel({ x, y: 0, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, REST, radius)
      this.wheels.setWheelSuspensionStiffness(i, 30)
      this.wheels.setWheelSuspensionCompression(i, 2.6)
      this.wheels.setWheelSuspensionRelaxation(i, 3.6)
      this.wheels.setWheelMaxSuspensionForce(i, 20000)
      this.wheels.setWheelMaxSuspensionTravel(i, 0.24)
      this.wheels.setWheelFrictionSlip(i, 2.2)
    })
    this.body.setEnabled(false)
    this.model.group.visible = false
  }

  /** Set down on the road, which at a flyover is the one below unless `y` is up on it. */
  place(x: number, z: number, yaw: number, y = -Infinity) {
    this.physics.ensure(new THREE.Vector3(x, 0, z))
    // Lie flat on the slope, so the car does not drop onto one corner.
    const h = (dx: number, dz: number) => this.map.deck(x + dx, z + dz, y) ?? this.map.street(x + dx, z + dz)
    const normal = new THREE.Vector3(h(-1, 0) - h(1, 0), 2, h(0, -1) - h(0, 1)).normalize()
    const q = new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, normal)
      .multiply(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw))
    const p = new THREE.Vector3(x, h(0, 0), z).addScaledVector(normal, REST + this.model.make.kind.radius)
    this.body.setEnabled(true)
    this.body.setTranslation(this.physics.toLocal(p), true)
    this.body.setRotation(q, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    for (const state of [this.last, this.now]) {
      state.p.copy(p)
      state.q.copy(q)
    }
    this.dry.copy(p)
    this.position.copy(p)
    this.yaw = yaw
    this.speed = this.steering = this.stuck = 0
    this.placed = true
    this.model.group.visible = true
  }

  /** Take it off the road. */
  remove() {
    this.placed = false
    this.body.setEnabled(false)
    this.model.group.visible = false
  }

  /** One physics step, before the world moves. Without a driver the car just brakes. */
  step(controls: { x: number; y: number; brake: boolean } | null) {
    if (!this.placed) return
    const solid = this.physics.solidAt(this.now.p)
    if (solid !== this.body.isEnabled()) this.body.setEnabled(solid) // parked out of range
    this.effort = 0
    if (!solid) return
    const { mass, power, handling, kind: { front: ahead, rear: behind } } = this.model.make
    const { x, y, brake } = controls ?? { x: 0, y: 0, brake: true }
    if (x || y) this.body.wakeUp() // the engine alone does not wake a resting car
    const pace = Math.abs(this.speed)
    if (this.ticks++ % 8 === 0) {
      this.onEarth = !this.city.onRoad(this.now.p.x, this.now.p.z, 2)
      this.limit = this.roadLimit()
    }
    this.off += (Number(this.onEarth) - this.off) * (1 - Math.exp(-STEP * 8))
    const mix = (of: 'dry' | 'wet' | 'drag' | 'rough') => THREE.MathUtils.lerp(TARMAC[of], EARTH[of], this.off)
    const grip = THREE.MathUtils.lerp(mix('dry'), mix('wet'), WET.value)
    // Turn the wheels no further than the tyres can follow, and a touch more, so that it can still be overdone.
    const most = Math.min(0.62, Math.atan(((behind - ahead) * handling.corner * grip * 9.81) / Math.max(pace * pace, 1)) + 0.015)
    this.steering += (-x * most - this.steering) * (1 - Math.exp(-STEP * handling.nimble))
    const against = y * this.speed < 0 && pace > 0.8
    const pull = Math.min(handling.pull * mass, power / Math.max(pace, 1), grip * mass * 9.81 * 0.5) * (y > 0 ? 1 : 0.7 * Math.max(0, 1 - (pace / handling.reverse) ** 2))
    // Ease off as the limit nears, and hold the engine once it is reached.
    const room = THREE.MathUtils.clamp((this.limit - pace) / 1.2, 0, 1)
    const engine = against || brake ? 0 : -y * pull * room
    const parked = !controls
    if (engine && y > 0) this.effort = y * (0.4 + 0.6 * room)
    // Rolls to a stop against the engine, and then stays put on a hill.
    const idle = y || brake ? 0 : pace < 1 ? 14 : 1.2
    const governor = pace > this.limit ? Math.min(42, 10 + (pace - this.limit) * 14) : 0
    for (let i = 0; i < 4; i++) {
      const front = i < 2
      this.wheels.setWheelEngineForce(i, front !== handling.rear ? engine / 2 : 0)
      // The front does most of the braking. The handbrake only locks the back, which then steps out.
      const pedal = against ? Math.abs(y) * grip * (front ? 46 : 26) : 0 // as hard as the tyres allow
      this.wheels.setWheelBrake(i, (parked ? 26 : Math.max(pedal, idle, governor, brake && !front ? 45 * grip : 0)) * (mass / 1000))
      this.wheels.setWheelFrictionSlip(i, grip * (brake && !parked && !front && pace > 2 ? handling.slide : 1))
      if (i < 2) this.wheels.setWheelSteering(i, this.steering)
    }
    this.wheels.updateVehicle(STEP, undefined, GROUPS.wheels)
    if (pace < 0.5 || parked) return
    // Air and soft ground hold it back, and rough ground shakes it.
    const v = this.body.linvel()
    const down = ALL.filter((i) => this.wheels.wheelIsInContact(i)).length / 4
    const hold = (handling.drag * pace + (mass * 9.81 * mix('drag') * down) / Math.max(pace, 1)) * STEP
    this.body.applyImpulse({ x: -v.x * hold, y: 0, z: -v.z * hold }, true)
    const shake = mix('rough') * down * Math.min(pace, 14) * 2.2 * (mass / 1000) * handling.rough
    if (shake > 0.5) {
      const jolt = new THREE.Vector3((Math.random() - 0.5) * shake, 0, (Math.random() - 0.5) * shake * 0.6).applyQuaternion(this.now.q)
      this.body.applyTorqueImpulse(jolt, true)
    }
  }

  /** After the world has moved. Returns true if the car needs putting back on a road. */
  after(): boolean {
    if (!this.placed || !this.body.isEnabled()) return false
    this.last.p.copy(this.now.p)
    this.last.q.copy(this.now.q)
    this.now.p.copy(this.physics.toWorld(this.body.translation()))
    this.now.q.copy(this.body.rotation() as THREE.Quaternion)
    const v = this.body.linvel()
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.now.q)
    this.speed = forward.x * v.x + forward.y * v.y + forward.z * v.z
    if (Math.abs(this.speed) > this.limit) {
      // Come down to the limit rather than snapping, as when leaving a highway for a street.
      const pace = Math.max(this.limit, Math.abs(this.speed) - 16 * STEP)
      const scale = pace / Math.abs(this.speed)
      this.body.setLinvel({ x: v.x * scale, y: v.y, z: v.z * scale }, true)
      this.speed *= scale
    }
    this.yaw = Math.atan2(-forward.x, -forward.z)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.now.q)
    this.stuck = up.y < 0.35 && Math.hypot(v.x, v.y, v.z) < 2 ? this.stuck + STEP : 0
    const { x, y, z } = this.now.p
    const { x0, z0 } = this.map.info
    return this.stuck > 1.5 || y < this.map.ground(x, z, y) - 3 || this.city.wet(x, z) ||
      Math.abs(x) > -x0 - 400 || Math.abs(z) > -z0 - 400
  }

  draw(dt: number) {
    if (!this.placed) return
    const { group } = this.model
    group.position.lerpVectors(this.last.p, this.now.p, this.physics.alpha)
    group.quaternion.slerpQuaternions(this.last.q, this.now.q, this.physics.alpha)
    this.position.copy(group.position)
    this.model.pose({
      drops: ALL.map((i) => this.wheels.wheelSuspensionLength(i) ?? REST), spins: ALL.map((i) => this.wheels.wheelRotation(i) ?? 0),
      steering: this.steering, speed: this.speed, dt,
    })
  }

  /** 80 km/h on a highway, 60 on any other road or off it. */
  private roadLimit() {
    const { x, y, z } = this.now.p
    const raised = this.map.deck(x, z, y) !== null
    let kind = 2
    let best = Infinity
    // A wide road can reach into a cell that its middle never enters.
    const cells = new Set([[0, 0], [-7, -7], [7, -7], [-7, 7], [7, 7]].map(([dx, dz]) => this.city.cellAt(x + dx, z + dz)))
    for (const cell of cells) {
      for (const s of cell?.segments ?? []) {
        if (s.kind > 2 || (raised ? !s.raised : s.raised)) continue
        const d = away(x, z, s.ax, s.az, s.bx, s.bz)
        if (d < s.width / 2 + 1.5 && d < best) {
          best = d
          kind = s.kind
        }
      }
    }
    return kind === 0 ? HIGHWAY : STREET
  }
}

/** How far a point is from a stretch of road. */
function away(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const [dx, dz] = [bx - ax, bz - az]
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  return Math.hypot(x - ax - dx * t, z - az - dz * t)
}
