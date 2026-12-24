/** The cars the player can drive, and what they share with the motorbike in src/bike.ts. They face -z. */
import * as THREE from 'three'
import { Person } from './avatar.ts'
import { SALOON, shiny, YELLOW, type Kind } from './traffic.ts'

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** What sets how something drives, whatever it looks like. */
export interface Make {
  kind: Kind
  colour: string // empty if painted already
  ride: number // height of the origin above the road, at rest
  mass: number
  power: number // watts at the wheels
  inertia: THREE.Vector3
  boxes: [half: THREE.Vector3, middle: THREE.Vector3][]
  handling: Handling
}
export interface Handling {
  pull: number // newtons from the driven wheels, at most, for each kilogram
  drag: number // newtons of air resistance, times the speed squared
  rear: boolean // whether the back wheels are driven, rather than the front
  corner: number // how hard it is steered into a bend, where 1 is all that the tyres hold
  nimble: number // how fast it is steered, a second
  reverse: number // metres a second
  slide: number // how much the back tyres hold with the handbrake on, of what they would
  low: number // where its weight is, above the origin
  rough: number // how far rough ground shakes it
}
const CAR: Handling = { pull: 5.2, drag: 0.62, rear: false, corner: 1.25, nimble: 7, reverse: 8, slide: 0.62, low: -0.35, rough: 1 }

/** How it stands on its wheels, front left first. `drops` is how far each hangs below the origin. */
export interface Stance { drops: number[]; spins: number[]; steering: number; speed: number; dt: number }
export interface Model {
  group: THREE.Group
  /** The player, at the wheel. Hidden while it is parked. */
  driver: Person
  make: Make
  pose(stance: Stance): void
  /** Where it stands on the road, for its lamps. */
  stand(out: THREE.Matrix4): THREE.Matrix4
}

/** One of a shape, but drawn as the traffic is, which is what lets the paint take a colour. */
export function draws(shapes: Map<string, THREE.BufferGeometry>, name: string, material: THREE.Material, colour = '') {
  const mesh = new THREE.InstancedMesh(shapes.get(name)!, material, 1)
  mesh.setMatrixAt(0, new THREE.Matrix4())
  if (colour) mesh.setColorAt(0, new THREE.Color(colour))
  mesh.castShadow = !name.endsWith('glass')
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  return mesh
}

/** With a steering wheel, and seats. */
interface CarMake extends Make { helm: string; hub: THREE.Vector3; tilt: number; rim: number; seat: THREE.Vector3; back: THREE.Vector3 }
/** The player's own car is the saloon in tools/build_cars.py. */
const OWN: CarMake = {
  kind: SALOON, colour: '#1c3f7a',
  ride: 0.55,
  helm: 'saloon-helm', hub: at(0.387, 0.84, -0.54), tilt: 64, rim: 0.18, // the steering wheel
  seat: at(0.387, 0.54, -0.17), // where the driver's hips are
  back: at(-0.36, 0.52, 0.75), // and those of someone in the back
  mass: 1000, power: 62000,
  inertia: at(1500, 1600, 550),
  boxes: [[at(0.9, 0.32, 2.3), at(0, 0.1, 0)], [at(0.66, 0.22, 1.05), at(0, 0.64, 0.35)]],
  handling: CAR,
}
/** And the taxi they can drive is the yellow one in tools/build_taxi.py. */
const CAB: CarMake = {
  kind: YELLOW, colour: '',
  ride: 0.5,
  helm: 'taxi-helm', hub: at(0.31, 0.88, -0.27), tilt: 62, rim: 0.17,
  seat: at(0.31, 0.57, 0.12),
  back: at(-0.31, 0.6, 0.86),
  mass: 780, power: 44000,
  inertia: at(760, 820, 330),
  boxes: [[at(0.7, 0.3, 1.64), at(0, 0.13, 0)], [at(0.55, 0.22, 0.85), at(0, 0.66, 0.35)]],
  handling: CAR,
}
export const MAKES = { own: OWN, cab: CAB }
const SNUG = 0.92 // people are drawn this much smaller inside
const GEARING = 2.4 // how much further the steering wheel turns than the road wheels, as far as arms allow

export class CarModel implements Model {
  group = new THREE.Group()
  driver = new Person()
  make: CarMake
  private wheels: THREE.Group[] = []
  private shell = new THREE.Group()
  private helm = new THREE.Group()
  private up: THREE.Vector3
  private axle: THREE.Vector3

  /** The origin is the middle of the body, at the top of the springs. */
  constructor(shapes: Map<string, THREE.BufferGeometry>, make: CarMake) {
    this.make = make
    const { name, wheel: tyre, front, rear, track, radius } = make.kind
    const tilt = THREE.MathUtils.degToRad(make.tilt)
    this.up = at(0, Math.sin(tilt), -Math.cos(tilt))
    this.axle = at(0, Math.cos(tilt), Math.sin(tilt))
    const [paint, glass] = [shiny(false), shiny(true)]
    const part = (to: THREE.Object3D, name: string) => {
      const mesh = draws(shapes, name, name.endsWith('glass') ? glass : paint, name.endsWith('body') ? make.colour : '')
      to.add(mesh)
      return mesh
    }
    const { shell } = this
    shell.position.y = -make.ride
    part(shell, `${name}-body`)
    part(shell, `${name}-glass`).renderOrder = 1
    this.helm.position.copy(make.hub)
    part(this.helm, make.helm).position.copy(make.hub).negate()
    this.driver.group.scale.setScalar(SNUG)
    this.driver.group.visible = false
    shell.add(this.helm, this.driver.group)
    this.group.add(shell)
    for (const [x, z] of [[-track, front], [track, front], [-track, rear], [track, rear]]) {
      const wheel = new THREE.Group()
      wheel.rotation.order = 'YXZ'
      wheel.position.set(x, radius - make.ride, z)
      if (x < 0) part(wheel, tyre).rotation.y = Math.PI // the hub faces outwards
      else part(wheel, tyre)
      this.wheels.push(wheel)
      this.group.add(wheel)
    }
    this.steer(0)
  }

  pose({ drops, spins, steering }: Stance) {
    this.wheels.forEach((wheel, i) => {
      wheel.position.y = -drops[i]
      wheel.rotation.y = i < 2 ? steering : 0
      wheel.rotation.x = spins[i]
    })
    this.steer(steering)
  }

  stand(out: THREE.Matrix4) {
    this.group.updateMatrix()
    return out.makeTranslation(0, -this.make.ride, 0).premultiply(this.group.matrix)
  }

  /** Turn the steering wheel, with the driver's hands on it. `angle` is that of the road wheels, to the left. */
  private steer(angle: number) {
    const turn = angle * GEARING
    const { hub, rim, seat } = this.make
    this.helm.quaternion.setFromAxisAngle(this.axle, turn)
    if (!this.driver.group.visible) return
    const hands = [Math.PI - 0.3, 0.3].map((round) => hub.clone().addScaledVector(this.up, rim * Math.sin(round + turn))
      .add(new THREE.Vector3(rim * Math.cos(round + turn), 0, 0)))
    this.driver.sit(seat, hands)
  }

  /** Give someone a lift, on the back seat behind nobody, with their hands in their lap. */
  carry(someone: Person) {
    const { back } = this.make
    someone.group.scale.setScalar(SNUG)
    this.shell.add(someone.group)
    someone.sit(back, [-0.1, 0.1].map((x) => back.clone().add(at(x, 0.12, -0.36))))
  }
}
