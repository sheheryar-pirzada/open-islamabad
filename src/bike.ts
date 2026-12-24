/** The player's own motorbike. It drives on the same springs and tyres as a car, and is drawn leaning into the bends. */
import * as THREE from 'three'
import { Person } from './avatar.ts'
import { draws, type Make, type Model, type Stance } from './models.ts'
import { livery } from './motorbike-art.ts'
import { turned } from './motorbike.ts'
import { shiny, SOLO } from './traffic.ts'

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** A little over 5 horsepower, less what is lost on the way to the back wheel, and 82 kg before fuel and a rider. */
export const BIKE: Make = {
  kind: SOLO, colour: '#c20f15',
  ride: 0.508,
  mass: 155, power: 3300,
  inertia: at(60, 55, 40),
  boxes: [[at(0.3, 0.28, 0.9), at(0, 0.12, 0)], [at(0.22, 0.4, 0.26), at(0, 0.76, 0.15)]],
  handling: { pull: 3.6, drag: 0.27, rear: true, corner: 0.55, nimble: 5, reverse: 1.3, slide: 0.94, low: -0.42, rough: 0.3 },
}
const STAND = 0.13 // radians it leans on its side stand, to the left
const FOOT = 0.06 // and on the rider's foot
const MOST = 0.75 // and in a bend

export class BikeModel implements Model {
  group = new THREE.Group()
  make = BIKE
  driver = new Person()
  /** How far it leans to the left, in radians. */
  lean = STAND
  /** From the road up, so that it leans about where the tyres touch. */
  private stance = new THREE.Group()
  private fork = new THREE.Group()
  private wheels: THREE.Object3D[] = []
  private foot = 1
  private bars = 0.4

  constructor(shapes: Map<string, THREE.BufferGeometry>) {
    const { kind: { wheel, front, rear, radius }, colour } = this.make
    const [paint, pictures] = [shiny(false), shiny(false, livery())]
    const { stance, fork } = this
    stance.add(draws(shapes, 'bike-body', pictures, colour), fork, this.driver.group)
    fork.add(draws(shapes, 'bike-fork', paint, colour))
    fork.matrixAutoUpdate = false
    for (const [z, on] of [[front, fork], [rear, stance]] as const) {
      const it = draws(shapes, wheel, paint)
      it.position.set(0, radius, z)
      on.add(it)
      this.wheels.push(it)
    }
    this.driver.group.visible = false
    this.group.add(stance)
  }

  pose({ drops, spins, steering, speed, dt }: Stance) {
    const { stance, driver, make: { kind: { front, rear, radius } } } = this
    const ridden = driver.group.visible
    const pace = Math.abs(speed)
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    this.foot += (Number(pace < 1.5) - this.foot) * ease(pace < 1.5 ? 7 : 5)
    this.bars += ((ridden ? steering : 0.4) - this.bars) * ease(14)
    const bend = Math.atan((speed * pace * Math.tan(steering)) / ((rear - front) * 9.81))
    const lean = ridden ? THREE.MathUtils.clamp(bend, -MOST, MOST) + FOOT * this.foot : STAND
    this.lean += (lean - this.lean) * ease(7)
    // It goes up and down with its wheels, which are a pair on each axle as far as the springs know.
    const [ahead, behind] = [(drops[0] + drops[1]) / 2, (drops[2] + drops[3]) / 2]
    stance.position.y = -(ahead + behind) / 2 - radius
    stance.rotation.set(Math.atan((behind - ahead) / (rear - front)), 0, this.lean)
    turned(this.bars, this.fork.matrix)
    this.fork.matrixWorldNeedsUpdate = true
    this.wheels[0].rotation.x = spins[0]
    this.wheels[1].rotation.x = spins[2]
    if (ridden) driver.ride(this.fork.matrix, this.foot, this.lean)
  }

  stand(out: THREE.Matrix4) {
    this.group.updateMatrix()
    this.stance.updateMatrix()
    return out.multiplyMatrices(this.group.matrix, this.stance.matrix)
  }
}
