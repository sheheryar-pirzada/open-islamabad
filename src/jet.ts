/**
 * Flying the F-16. It goes where the nose points, as the computers in the real one see to, and speed is traded
 * for height and for tight turns. It will not fly into the ground, which the real one also sees to.
 */
import * as THREE from 'three'
import { JetModel } from './jet-model.ts'
import type { Physics } from './physics.ts'
import type { World } from './world.ts'

const { clamp, smoothstep } = THREE.MathUtils
const G = 9.81
export const SOUND = 340 // metres a second, near enough at any height here
const [MOST_G, LEAST_G] = [9, -3]
const CORNER = 160 // metres a second, below which the wings cannot give all of that
const STALL = 78
const ROLL = 3.6 // radians a second
// Metres a second squared. All stronger than in life, so that it is never long in getting anywhere.
const [DRY, WET] = [11, 9]
const DRAG = 1.3e-4
const BRAKE = 2.6e-4
const COST = 0.085 // of pulling, for each G squared
const CEILING = 8500
const EDGE = 1800 // metres from the end of the map at which it turns back
const LOW = 14 // metres above the ground to keep to
const QUICK = 1.5 // how much tighter it turns than it would in life for what the pilot feels
const RESCUE = 6.2 * G * QUICK // how hard it can count on pulling out by itself
const UP = new THREE.Vector3(0, 1, 0)

export interface Stick {
  /** Right, back (which is up), and right again with the feet, from -1 to 1. */
  roll: number
  pull: number
  yaw: number
  /** 1 to open the throttle and -1 to close it. */
  throttle: number
  burner: boolean
  brake: boolean
  /** Close the throttle for now, whatever it is set to. */
  idle?: boolean
}
export type Stunt = 'left' | 'right' | 'loop' | 'turn'
export type Warning = '' | 'PULL UP' | 'STALL' | 'TURNING BACK'

const REST: Stick = { roll: 0, pull: 0, yaw: 0, throttle: 0, burner: false, brake: false }

export class Jet {
  model: JetModel
  position = new THREE.Vector3()
  turn = new THREE.Quaternion()
  velocity = new THREE.Vector3(0, 0, -200)
  throttle = 0.65
  smoking = false
  /** What the pilot feels, in G. */
  load = 1
  warning: Warning = ''
  /** Flying, or still on its way after the pilot has left. */
  active = false
  /** Called for a manoeuvre worth a mention, for passing the speed of sound, and for hitting something. */
  onFeat: (title: string, note: string) => void = () => {}
  onBoom: () => void = () => {}
  onCrash: () => void = () => {}
  /** Stopped where it is, while the picture is dark. */
  held = false
  private map: World
  private physics: Physics
  private rates = new THREE.Vector3() // up, left and left over, in radians a second
  private power = 0.65
  private burner = 0
  private brake = 0
  private vapour = 0
  private stunt: { kind: Stunt; pitched: number; rolled: number } | null = null
  private clock = 0
  /** How long the stick has been held over, as a tap should do less. */
  private over = 0
  /** Coming level after a manoeuvre. */
  private evening = false
  private leaving = 0
  private rescue = false
  private homing = false
  /** What it has been through since it was last flying straight and level. */
  private feat = { pitched: 0, rolled: 0, pulled: 0, seconds: 0, inverted: false, heading: 0, height: 0 }
  private knife = 0
  private low = 0
  private fast = false

  constructor(shapes: Map<string, THREE.BufferGeometry>, map: World, physics: Physics) {
    this.model = new JetModel(shapes)
    this.map = map
    this.physics = physics
  }

  get speed(): number {
    return this.velocity.length()
  }

  get mach(): number {
    return this.speed / SOUND
  }

  get altitude(): number {
    const { x, y, z } = this.position
    return y - this.map.ground(x, z, y)
  }

  /** The way it is going over the ground. Straight up, the way it lies. */
  get heading(): number {
    const { x, y, z } = this.velocity
    const way = Math.hypot(x, z) > Math.abs(y) * 0.05 ? this.velocity : new THREE.Vector3(0, y > 0 ? -1 : 1, 0).applyQuaternion(this.turn)
    return Math.atan2(-way.x, -way.z)
  }

  get afterburner(): number {
    return this.burner
  }

  get thrust(): number {
    return this.power
  }

  start(at: THREE.Vector3, yaw: number, speed: number, climb = 0.06) {
    this.position.copy(at)
    this.turn.setFromEuler(new THREE.Euler(climb, yaw, 0, 'YXZ'))
    this.velocity.set(0, 0, -speed).applyQuaternion(this.turn)
    this.rates.set(0, 0, 0)
    this.throttle = this.power = 0.65
    this.burner = this.brake = this.vapour = this.over = this.leaving = this.knife = this.low = 0
    this.stunt = null
    this.rescue = this.homing = this.held = this.fast = this.smoking = false
    this.warning = ''
    this.load = 1
    this.active = this.model.group.visible = true
    this.model.clear()
    this.settle()
  }

  /** The pilot has gone, and it flies on out of sight. */
  leave() {
    this.leaving = 7
    this.stunt = null
    this.smoking = this.held = false
    this.model.inside = false
  }

  /** Take it away at once. */
  remove() {
    this.active = this.model.group.visible = false
    this.model.clear()
  }

  /** A manoeuvre that flies itself. Touching the stick ends it. */
  perform(kind: Stunt) {
    if (this.stunt || this.rescue || this.homing || this.held) return
    this.stunt = { kind, pitched: 0, rolled: 0 }
    this.evening = true
  }

  /** Which way it is leaning, to the right, from -π to π. */
  get bank(): number {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.turn)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.turn)
    return Math.atan2(-right.y, up.y)
  }

  update(dt: number, given: Stick) {
    if (!this.active) return
    this.clock += dt
    if (this.leaving > 0 && (this.leaving -= dt) <= 0) {
      this.remove()
      return
    }
    if (this.held) return
    let stick = this.leaving > 0 ? REST : given
    this.throttle = clamp(this.throttle + stick.throttle * dt * 0.55, 0, 1)
    if (stick.roll || stick.pull) {
      this.stunt = null
      this.evening = false
    }
    this.over = stick.roll ? Math.min(this.over + dt / 0.4, 1) : 0
    stick = { ...stick, roll: stick.roll * (0.3 + 0.7 * this.over) }
    this.watch()
    if (this.stunt) stick = this.fly(this.stunt, stick)
    if (this.homing) stick = { ...stick, ...this.steer(new THREE.Vector3(-this.position.x, 0, -this.position.z).normalize()) }
    if (this.rescue) {
      // Up and ahead, or the way its back is turned if it is going straight down. Slower is tighter.
      const way = UP.clone().applyQuaternion(this.turn).multiplyScalar(this.speed * 0.3).add(this.velocity).setY(0).normalize()
      stick = { ...stick, ...this.steer(way.setY(0.8).normalize()), burner: false, brake: this.speed > 180 && this.velocity.y < -40 }
    }

    this.move(dt, stick)
    this.judge(dt)
    if (this.leaving <= 0) this.touch(dt)
    this.draw(dt, stick)
  }

  /** Look out for the ground, and for the end of the map. */
  private watch() {
    const { position: p, velocity: v, map } = this
    const { x0, z0 } = map.info
    const past = (by: number) => Math.abs(p.x) > -x0 - by || Math.abs(p.z) > -z0 - by
    const inward = -(p.x * v.x + p.z * v.z) / Math.max(Math.hypot(p.x, p.z) * Math.hypot(v.x, v.z), 1)
    if (!this.homing && past(EDGE) && inward < 0.5) {
      this.homing = true
      this.stunt = null
    } else if (this.homing && inward > 0.9) {
      this.homing = false
      this.evening = true
    }

    // How it would go if it rolled upright and pulled up now, against how the ground goes.
    const { speed } = this
    const flat = Math.hypot(v.x, v.z)
    // Going nearly straight down, there is no telling yet which way it will come out.
    const sure = flat > speed * 0.1
    let [x, y, z, slope] = [p.x, p.y, p.z, Math.asin(clamp(v.y / speed, -1, 1))]
    const over = 0.35 + (sure ? Math.max(Math.abs(this.bank) - 0.3, 0) / ROLL : 0)
    const spare = this.rescue ? 30 : 0
    const STEP = 0.3
    let close = y < map.ground(x, z, y) + LOW + spare
    for (let t = 0; t < 7 && !close && y - p.y < 500; t += STEP) {
      if (t >= over) slope = Math.min(slope + (RESCUE / speed) * STEP, 1)
      const along = sure ? (Math.cos(slope) * speed * STEP) / flat : 0
      x += v.x * along
      z += v.z * along
      y += Math.sin(slope) * speed * STEP
      close = y < map.ground(x, z, p.y) + LOW + spare
    }
    if (close) this.stunt = null
    this.rescue = close
    this.warning = close && (this.altitude > LOW * 1.5 || v.y < -8) ? 'PULL UP' : speed < STALL ? 'STALL' : this.homing ? 'TURNING BACK' : ''
  }

  /** How to hold the stick to come round to a direction. */
  private steer(way: THREE.Vector3): { roll: number; pull: number; yaw: number } {
    const seen = way.clone().applyQuaternion(this.turn.clone().invert())
    const off = Math.acos(clamp(-seen.z, -1, 1))
    if (off < 0.12 || (off < 0.5 && seen.y < 0 && Math.abs(seen.x) < 0.2)) {
      return { roll: clamp(-this.bank * 1.2, -1, 1), pull: clamp(seen.y * 4, -1, 1), yaw: 0 }
    }
    const round = Math.atan2(seen.x, seen.y)
    return { roll: clamp(round * 1.6, -1, 1), pull: Math.abs(round) < 1 ? clamp(off * 2.5, 0, 1) * Math.cos(round) : 0, yaw: 0 }
  }

  private fly(stunt: NonNullable<Jet['stunt']>, stick: Stick): Stick {
    const { kind } = stunt
    if (kind === 'left' || kind === 'right') {
      const rest = Math.PI * 2 - Math.abs(stunt.rolled)
      if (rest < 0.06) this.stunt = null
      // A little back on the stick takes it round the outside of a barrel.
      return { ...stick, roll: (kind === 'left' ? -1 : 1) * clamp(rest * 1.1, 0.12, 0.85), pull: rest > 0.5 ? 0.3 : 0 }
    }
    if (kind === 'loop') {
      if (stunt.pitched > Math.PI * 2 - 0.12) this.stunt = null
      // All the power on the way up, and none coming down, or it would come out much lower than it went in.
      const down = stunt.pitched > Math.PI * 0.9
      return { ...stick, burner: !down, idle: down, brake: down && this.speed > 190, pull: clamp((Math.PI * 2 - stunt.pitched) * 2, 0.15, 1) }
    }
    // Half a loop, and then half a roll at the top.
    if (stunt.pitched < Math.PI - 0.15 && !stunt.rolled) return { ...stick, burner: true, pull: 0.95 }
    const rest = Math.abs(this.bank)
    stunt.rolled ||= 0.001
    if (rest < 0.08) this.stunt = null
    return { ...stick, roll: clamp(rest * 1.1, 0.12, 0.8) }
  }

  private move(dt: number, stick: Stick) {
    const { rates, turn, velocity, position } = this
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    const speed = Math.max(this.speed, 25)
    const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(turn)
    const up = UP.clone().applyQuaternion(turn)
    const thin = Math.exp(-position.y / 9500)
    const hold = Math.min(1, (speed / CORNER) ** 2) // how much the wings can give
    const { bank } = this

    // Round each way. Left alone it holds its course, and comes level if it is nearly so.
    const alone = !this.stunt && !stick.roll
    const levelling = alone && (this.evening || Math.abs(bank) < 0.4) ? clamp(-bank * 0.6, -0.4, 0.4) : 0
    let pull = stick.pull * (stick.pull > 0 ? MOST_G - 1 : -LEAST_G) * hold
    if (!this.stunt && Math.abs(nose.y) < 0.01 && Math.abs(bank) < 0.05) this.evening = false
    if (!stick.pull && !this.stunt && up.y > 0.5 && (this.evening || Math.abs(nose.y) < 0.06)) pull = clamp((-nose.y * (this.evening ? 1.6 : 0.5) * speed) / G, -2.5, 4)
    if (position.y > CEILING && nose.y > 0) pull = Math.min(pull, -up.y * 4 * smoothstep(position.y, CEILING, CEILING + 400))
    rates.x += (Math.min((pull * G * QUICK) / speed, 1.1) - rates.x) * ease(5)
    rates.y += (-stick.yaw * 0.22 * hold - rates.y) * ease(3)
    rates.z += (-(stick.roll + levelling) * ROLL * (0.35 + 0.65 * hold) - rates.z) * ease(6)
    turn.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rates.x * dt, rates.y * dt, rates.z * dt)))
    // Leaning over is enough to turn, though pulling as well is much quicker.
    const lean = smoothstep(up.y, 0, 0.2) * (1 - nose.y * nose.y)
    const round = (G * Math.tan(clamp(bank, -1.25, 1.25)) * lean) / speed
    turn.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, -round * dt)).normalize()
    if (this.stunt) {
      this.stunt.pitched += rates.x * dt
      if (this.stunt.kind !== 'turn' || this.stunt.rolled) this.stunt.rolled += -rates.z * dt
    }

    // The way it moves comes round after the nose, and gravity has the rest.
    nose.set(0, 0, -1).applyQuaternion(turn)
    const way = velocity.clone().normalize().lerp(nose, ease(3.4 * (0.25 + 0.75 * hold))).normalize()
    this.load += (up.y / Math.max(Math.cos(clamp(bank, -1.25, 1.25)) * lean + 1 - lean, 0.3) + (rates.x * speed) / (G * QUICK) - this.load) * ease(8)
    this.power += ((stick.idle ? 0 : this.throttle) - this.power) * ease(1.6)
    this.burner += (Number(stick.burner) - this.burner) * ease(stick.burner ? 3 : 5)
    this.brake += (Number(stick.brake && !stick.burner) - this.brake) * ease(4)
    const push = (DRY * Math.max(this.power, this.burner) + WET * this.burner) * thin ** 0.5
    const slow = (DRAG + BRAKE * this.brake) * speed * speed * thin + COST * Math.max(this.load - 1, 0) ** 2
    velocity.copy(way).multiplyScalar(Math.max(speed + (push - slow - G * way.y) * dt, 25))
    const sinking = 1 - Math.min(1, (speed / STALL) ** 2)
    if (sinking > 0) {
      // Too slow to fly, it falls, and the nose goes down after it.
      velocity.y -= G * sinking * dt * 1.5
      const after = new THREE.Quaternion().setFromUnitVectors(nose, velocity.clone().normalize())
      turn.premultiply(new THREE.Quaternion().slerp(after, ease(1.4 * sinking + 0.2))).normalize()
    }
    position.addScaledVector(velocity, dt)
  }

  /** Notice what has just been flown. */
  private judge(dt: number) {
    const { feat, rates, velocity, position, speed } = this
    if (this.leaving > 0) return
    const up = UP.clone().applyQuaternion(this.turn)
    const slope = velocity.y / speed
    feat.pitched += rates.x * dt
    feat.rolled -= rates.z * dt
    feat.pulled += this.load * dt
    feat.seconds += dt
    if (up.y < -0.5) feat.inverted = true
    if (up.y > 0.9 && Math.abs(slope) < 0.4) {
      if (feat.inverted) {
        const [turned, gained] = [Math.cos(this.heading - feat.heading), position.y - feat.height]
        const rolls = Math.round(Math.abs(feat.rolled) / (Math.PI * 2))
        if (feat.pitched > 5) this.onFeat('Loop', `${Math.round(speed * 3.6)} km/h out of the bottom`)
        else if (feat.pitched > 2.1 && turned < -0.5 && gained > 150) this.onFeat('Immelmann turn', `Up ${Math.round(gained)} m and back the other way`)
        else if (feat.pitched > 2.1 && turned < -0.5 && gained < -150) this.onFeat('Split S', `Down ${Math.round(-gained)} m and back the other way`)
        else if (rolls > 0) {
          const name = feat.pulled / feat.seconds > 1.6 ? 'Barrel roll' : 'Aileron roll'
          this.onFeat(rolls > 1 ? `${name} × ${rolls}` : name, `${feat.rolled > 0 ? 'To the right' : 'To the left'} in ${feat.seconds.toFixed(1)} s`)
        }
      }
      Object.assign(feat, { pitched: 0, rolled: 0, pulled: 0, seconds: 0, inverted: false, heading: this.heading, height: position.y })
    }
    // On its side, and close to the ground. Each is mentioned once, until it ends.
    this.knife = Math.abs(up.y) < 0.3 && Math.abs(slope) < 0.3 && Math.abs(rates.z) < 0.5 && this.load < 3 && !this.homing ? this.knife + dt : 0
    if (this.knife >= 2 && this.knife - dt < 2) this.onFeat('Knife edge', 'Flying on its side')
    const { altitude } = this
    this.low = altitude < 60 && speed > 170 && Math.abs(slope) < 0.12 && !this.rescue ? this.low + dt : 0
    if (this.low >= 3 && this.low - dt < 3) this.onFeat('Low pass', `${Math.round(altitude)} m up at ${Math.round(speed * 3.6)} km/h`)
    if (!this.fast && this.mach > 1.005) {
      this.fast = true
      this.onFeat('Supersonic', 'Faster than sound')
      this.onBoom()
    } else if (this.fast && this.mach < 0.95) this.fast = false
  }

  /** Buildings are solid, and so is the ground if it comes to that. */
  private touch(dt: number) {
    const { position: p, velocity: v, map } = this
    const ground = map.ground(p.x, p.z, p.y)
    if (p.y < ground + 3) {
      p.y = ground + 3
      if (v.y < 0) v.y = 0
    }
    if (p.y - ground > 400) return
    const way = v.clone().normalize()
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.turn)
    for (const side of [0, -4.5, 4.5]) {
      const hit = this.physics.ray(p.clone().addScaledVector(right, side), way, this.speed * dt + 5)
      // The ground is seen to elsewhere.
      if (!hit || p.y + way.y * hit.distance < map.ground(p.x + way.x * hit.distance, p.z + way.z * hit.distance, p.y) + 2) continue
      this.held = true
      this.onCrash()
      return
    }
  }

  private settle() {
    const { group } = this.model
    group.position.copy(this.position)
    group.quaternion.copy(this.turn)
  }

  private draw(dt: number, stick: Stick) {
    const { model, mach } = this
    const { pose } = model
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    pose.roll += (stick.roll - pose.roll) * ease(12)
    pose.pitch += (clamp((this.load - 1) / 8, -0.5, 1) - pose.pitch) * ease(10)
    pose.yaw += (stick.yaw - pose.yaw) * ease(10)
    pose.brake = this.brake
    pose.power = this.power
    pose.burner = this.burner
    this.vapour += (smoothstep(this.load, 4.5, 8) * smoothstep(this.speed, 110, 190) - this.vapour) * ease(5)
    pose.vapour = this.vapour
    pose.cone = smoothstep(mach, 0.955, 0.985) * (1 - smoothstep(mach, 1.015, 1.05))
    this.settle()
    model.draw(this.clock, this.smoking, smoothstep(this.position.y, 5500, 6500))
  }
}
