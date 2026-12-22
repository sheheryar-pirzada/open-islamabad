/** Exploring on foot. */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { Person } from './avatar.ts'
import { GROUPS, STEP, type Physics } from './physics.ts'
import type { City } from './tiles.ts'
import type { World } from './world.ts'

const [HALF, RADIUS] = [0.55, 0.3]
const MIDDLE = HALF + RADIUS + 0.02 // feet to centre
const WALK = 2.2
const RUN = 7
const JUMP = 4.8
const STEEPEST = Math.cos(THREE.MathUtils.degToRad(50))
const DOWN = new THREE.Vector3(0, -1, 0)

export class Walker {
  person = new Person()
  /** At the feet. */
  position = new THREE.Vector3()
  velocity = new THREE.Vector3()
  yaw = 0
  grounded = false
  private physics: Physics
  private map: World
  private city: City
  private body: RAPIER.RigidBody
  private collider: RAPIER.Collider
  private controller: RAPIER.KinematicCharacterController
  private last = new THREE.Vector3()
  private now = new THREE.Vector3()
  private air = 0
  private jump = 0
  /** What a slope leaves of the usual pace. */
  private effort = 1

  constructor(physics: Physics, map: World, city: City) {
    this.physics = physics
    this.map = map
    this.city = city
    this.body = physics.sim.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    this.collider = physics.sim.createCollider(
      RAPIER.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(GROUPS.walker), this.body)
    this.controller = physics.sim.createCharacterController(0.02)
    this.controller.enableAutostep(0.4, 0.15, false)
    this.controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(50))
    this.controller.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(55))
    this.controller.setApplyImpulsesToDynamicBodies(false)
    this.body.setEnabled(false)
  }

  start(feet: THREE.Vector3, yaw: number, velocity = new THREE.Vector3()) {
    this.now.copy(feet)
    this.last.copy(feet)
    this.position.copy(feet)
    this.velocity.copy(velocity)
    this.yaw = yaw
    this.air = this.jump = 0
    this.body.setEnabled(true)
    this.move()
    this.person.group.visible = true
  }

  stop() {
    this.body.setEnabled(false)
  }

  wantJump() {
    this.jump = 0.15 // a press just before landing still counts
  }

  private move() {
    const { x, y, z } = this.physics.toLocal(this.now)
    this.body.setTranslation({ x, y: y + MIDDLE, z }, true)
  }

  /** One physics step. `heading` is where forward points; x and y come from the controls. */
  step(x: number, y: number, run: boolean, heading: number) {
    const wish = new THREE.Vector3(x, 0, -y)
    if (wish.lengthSq() > 1) wish.normalize()
    const moving = wish.lengthSq() > 0.01
    wish.applyAxisAngle(THREE.Object3D.DEFAULT_UP, heading)
    // The slope underfoot, whether hillside, ramp or roof.
    const under = this.grounded ? this.physics.ray(this.now.clone().setY(this.now.y + 0.5), DOWN, 1.2) : null
    const floor = under && under.normal.y > STEEPEST ? under.normal : null
    if (moving && floor) {
      // Climbing is slow, and so is picking a way down where it is steep.
      const grade = -(floor.x * wish.x + floor.z * wish.z) / floor.y
      const pace = grade > 0 ? 1 / (1 + 1.1 * grade) : 1 - 0.5 * Math.min(1, Math.max(0, -grade - 0.3))
      this.effort += (pace - this.effort) * (1 - Math.exp(-STEP * 6))
    }
    wish.multiplyScalar((run ? RUN : WALK) * this.effort)
    const grip = 1 - Math.exp(-STEP * (this.grounded ? 10 : 1.5))
    this.velocity.x += (wish.x - this.velocity.x) * grip
    this.velocity.z += (wish.z - this.velocity.z) * grip
    if (moving) this.yaw += wrap(Math.atan2(-wish.x, -wish.z) - this.yaw) * (1 - Math.exp(-STEP * 11))

    this.jump -= STEP
    this.air = this.grounded ? 0 : this.air + STEP
    if (this.jump > 0 && this.air < 0.12) {
      this.velocity.y = JUMP
      this.jump = 0
      this.air = 1
    } else if (this.grounded) this.velocity.y = -1
    else this.velocity.y = Math.max(this.velocity.y - 12 * STEP, -40)
    if (this.velocity.y > 0) this.controller.disableSnapToGround()
    else this.controller.enableSnapToGround(0.45)

    // Where the ground is not solid yet, wait for it.
    if (!this.physics.solidAt(this.now)) this.velocity.set(0, 0, 0)
    this.last.copy(this.now)
    const { x: px, z: pz } = this.now
    const step = this.velocity.clone().multiplyScalar(STEP)
    // Go along the slope rather than into it, which would be taken for a wall.
    if (floor && this.velocity.y <= 0) step.y = -(floor.x * step.x + floor.z * step.z) / floor.y - 0.002
    if (this.city.wet(px + step.x * 8, pz)) step.x = this.velocity.x = 0
    if (this.city.wet(px, pz + step.z * 8)) step.z = this.velocity.z = 0
    this.move()
    this.controller.computeColliderMovement(this.collider, step, undefined, GROUPS.walker)
    const done = this.controller.computedMovement()
    const falling = this.grounded ? 0 : -this.velocity.y
    this.grounded = this.controller.computedGrounded()
    // A heavy landing takes the run out of the legs.
    if (this.grounded && falling > 6) {
      const keep = Math.max(0.15, 1 - (falling - 6) / 9)
      this.velocity.x *= keep
      this.velocity.z *= keep
    }
    this.now.add(done)
    // Running into a wall loses speed. A slope only shortens the step a little, and does not.
    if (Math.hypot(done.x, done.z) < Math.hypot(step.x, step.z) * 0.6) {
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, done.x / STEP, 0.5)
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, done.z / STEP, 0.5)
    }
    if (this.velocity.y > 0 && done.y < step.y * 0.5) this.velocity.y = 0

    const { x0, z0 } = this.map.info
    this.now.x = THREE.MathUtils.clamp(this.now.x, x0 + 500, -x0 - 500)
    this.now.z = THREE.MathUtils.clamp(this.now.z, z0 + 500, -z0 - 500)
    const ground = this.map.ground(this.now.x, this.now.z, this.now.y)
    if (this.now.y < ground - 0.5) this.now.y = ground
    this.move()
  }

  draw(dt: number) {
    this.position.lerpVectors(this.last, this.now, this.physics.alpha)
    const speed = Math.hypot(this.velocity.x, this.velocity.z)
    const { group } = this.person
    group.position.copy(this.position)
    group.rotation.set(0, this.yaw, 0, 'YXZ')
    this.person.move(dt, speed, this.air > 0.25)
  }
}

export function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}
