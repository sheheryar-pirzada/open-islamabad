/** Relaxed driving. */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { CarModel, WHEELS, WHEEL_RADIUS } from './models.ts'
import { GROUPS, STEP, type Physics } from './physics.ts'
import type { City } from './tiles.ts'
import type { World } from './world.ts'

const TOP_SPEED = 38 // metres a second
const REVERSE = 8
const PULL = 1400 // newtons at each wheel
const REST = 0.32

export class Car {
  model: CarModel
  position = new THREE.Vector3()
  /** Forward speed, negative in reverse. */
  speed = 0
  yaw = 0
  /** False until the car has been put somewhere. */
  placed = false
  private physics: Physics
  private map: World
  private city: City
  private body: RAPIER.RigidBody
  private wheels: RAPIER.DynamicRayCastVehicleController
  private steering = 0
  private stuck = 0
  private last = { p: new THREE.Vector3(), q: new THREE.Quaternion() }
  private now = { p: new THREE.Vector3(), q: new THREE.Quaternion() }
  private dry = new THREE.Vector3()

  constructor(physics: Physics, map: World, city: City, shapes: Map<string, THREE.BufferGeometry>) {
    this.model = new CarModel(shapes)
    this.physics = physics
    this.map = map
    this.city = city
    this.body = physics.sim.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.6)
        .setAdditionalMassProperties(1000, { x: 0, y: -0.35, z: 0 }, { x: 1500, y: 1600, z: 550 }, { x: 0, y: 0, z: 0, w: 1 }))
    physics.sim.createCollider(
      RAPIER.ColliderDesc.cuboid(0.9, 0.32, 2.3).setTranslation(0, 0.1, 0).setDensity(0)
        .setFriction(0.2).setCollisionGroups(GROUPS.car), this.body)
    physics.sim.createCollider(
      RAPIER.ColliderDesc.cuboid(0.66, 0.22, 1.05).setTranslation(0, 0.64, 0.35).setDensity(0)
        .setFriction(0.2).setCollisionGroups(GROUPS.car), this.body)
    this.wheels = physics.sim.createVehicleController(this.body)
    WHEELS.forEach(([x, z], i) => {
      this.wheels.addWheel({ x, y: 0, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, REST, WHEEL_RADIUS)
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
    const p = new THREE.Vector3(x, h(0, 0), z).addScaledVector(normal, REST + WHEEL_RADIUS)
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

  /** One physics step, before the world moves. Without a driver the car just brakes. */
  step(controls: { x: number; y: number; brake: boolean } | null) {
    if (!this.placed) return
    const solid = this.physics.solidAt(this.now.p)
    if (solid !== this.body.isEnabled()) this.body.setEnabled(solid) // parked out of range
    if (!solid) return
    const { x, y, brake } = controls ?? { x: 0, y: 0, brake: true }
    if (x || y) this.body.wakeUp() // the engine alone does not wake a resting car
    const pace = Math.abs(this.speed)
    const most = THREE.MathUtils.lerp(0.62, 0.06, Math.min(pace / 30, 1) ** 0.6)
    this.steering += (-x * most - this.steering) * (1 - Math.exp(-STEP * 7))
    const against = y * this.speed < 0 && pace > 0.8
    const limit = y > 0 ? TOP_SPEED : REVERSE
    const engine = against || brake ? 0 : -y * PULL * Math.max(0, 1 - (pace / limit) ** 2)
    // Rolls gently to a stop, and then stays put on a hill.
    const drag = brake ? 26 : against ? 24 * Math.abs(y) : y ? 0 : pace < 1 ? 14 : 2
    for (let i = 0; i < 4; i++) {
      this.wheels.setWheelEngineForce(i, engine)
      this.wheels.setWheelBrake(i, drag)
      if (i < 2) this.wheels.setWheelSteering(i, this.steering)
    }
    this.wheels.updateVehicle(STEP, undefined, GROUPS.wheels)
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
    this.yaw = Math.atan2(-forward.x, -forward.z)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.now.q)
    this.stuck = up.y < 0.35 && Math.hypot(v.x, v.y, v.z) < 2 ? this.stuck + STEP : 0
    const { x, y, z } = this.now.p
    const { x0, z0 } = this.map.info
    return this.stuck > 1.5 || y < this.map.ground(x, z, y) - 3 || this.city.wet(x, z) ||
      Math.abs(x) > -x0 - 400 || Math.abs(z) > -z0 - 400
  }

  draw() {
    if (!this.placed) return
    const { group, wheels } = this.model
    group.position.lerpVectors(this.last.p, this.now.p, this.physics.alpha)
    group.quaternion.slerpQuaternions(this.last.q, this.now.q, this.physics.alpha)
    this.position.copy(group.position)
    wheels.forEach((wheel, i) => {
      wheel.position.y = -(this.wheels.wheelSuspensionLength(i) ?? REST)
      wheel.rotation.y = i < 2 ? this.steering : 0
      wheel.rotation.x = this.wheels.wheelRotation(i) ?? 0
    })
    this.model.steer(this.steering)
  }
}
