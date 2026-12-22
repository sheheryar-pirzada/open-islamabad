/** The player's car and the paraglider's wing. Both face -z. */
import * as THREE from 'three'
import { DAY } from './daylight.ts'
import { Person } from './avatar.ts'
import { SALOON, shiny, YELLOW } from './traffic.ts'

function add(to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  to.add(mesh)
  return mesh
}

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** The player's own car is the saloon in tools/build_cars.py. */
const OWN = {
  kind: SALOON, colour: '#1c3f7a',
  ride: 0.55, // height of the origin above the road, at rest
  helm: 'saloon-helm', hub: at(0.387, 0.84, -0.54), tilt: 64, rim: 0.18, // the steering wheel
  seat: at(0.387, 0.54, -0.17), // where the driver's hips are
  back: at(-0.36, 0.52, 0.75), // and those of someone in the back
  mass: 1000, power: 62000, // watts at the front wheels
  inertia: at(1500, 1600, 550),
  boxes: [[at(0.9, 0.32, 2.3), at(0, 0.1, 0)], [at(0.66, 0.22, 1.05), at(0, 0.64, 0.35)]], // half the size, and the middle
}
export type Make = typeof OWN
/** And the taxi they can drive is the yellow one in tools/build_taxi.py. */
const CAB: Make = {
  kind: YELLOW, colour: '',
  ride: 0.5,
  helm: 'taxi-helm', hub: at(0.31, 0.88, -0.27), tilt: 62, rim: 0.17,
  seat: at(0.31, 0.57, 0.12),
  back: at(-0.31, 0.6, 0.86),
  mass: 780, power: 44000,
  inertia: at(760, 820, 330),
  boxes: [[at(0.7, 0.3, 1.64), at(0, 0.13, 0)], [at(0.55, 0.22, 0.85), at(0, 0.66, 0.35)]],
}
export const MAKES = { own: OWN, cab: CAB }
const SNUG = 0.92 // people are drawn this much smaller inside
const GEARING = 2.4 // how much further the steering wheel turns than the road wheels, as far as arms allow

export class CarModel {
  group = new THREE.Group()
  wheels: THREE.Group[] = []
  /** The player, at the wheel. Hidden while the car is parked. */
  driver = new Person()
  make: Make
  private shell = new THREE.Group()
  private helm = new THREE.Group()
  private up: THREE.Vector3
  private axle: THREE.Vector3

  /** The origin is the middle of the body, at the top of the springs. */
  constructor(shapes: Map<string, THREE.BufferGeometry>, make: Make) {
    this.make = make
    const { name, wheel: tyre, front, rear, track, radius } = make.kind
    const tilt = THREE.MathUtils.degToRad(make.tilt)
    this.up = at(0, Math.sin(tilt), -Math.cos(tilt))
    this.axle = at(0, Math.cos(tilt), Math.sin(tilt))
    const [paint, glass] = [shiny(false), shiny(true)]
    // One of each, but drawn as the traffic is, which is what lets the paint take a colour.
    const part = (to: THREE.Object3D, name: string) => {
      const mesh = new THREE.InstancedMesh(shapes.get(name)!, name.endsWith('glass') ? glass : paint, 1)
      mesh.setMatrixAt(0, new THREE.Matrix4())
      if (name.endsWith('body') && make.colour) mesh.setColorAt(0, new THREE.Color(make.colour))
      mesh.castShadow = !name.endsWith('glass')
      mesh.receiveShadow = true
      mesh.frustumCulled = false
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

  /** Turn the steering wheel, with the driver's hands on it. `angle` is that of the road wheels, to the left. */
  steer(angle: number) {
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

/** Thin fabric, so sunlight glows through to the underside. */
function canopyMaterial(): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#ffffff' })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.day = DAY
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float day;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb * 0.45 * day;')
  }
  return material
}

/** The wing and its lines. The origin is where the pilot's chest is. */
export function makeWing(): THREE.Group {
  const group = new THREE.Group()
  const [span, across, along] = [26, 24, 6]
  const canopy = new THREE.PlaneGeometry(1, 1, span, along)
  const p = canopy.attributes.position
  const colour = new Float32Array(p.count * 3)
  const tones = [new THREE.Color('#d9572b'), new THREE.Color('#f1ece0'), new THREE.Color('#1f6f78')]
  const point = (u: number, v: number) => {
    const angle = u * 0.95 // round the arch
    const chord = 2.5 * Math.sqrt(1 - 0.75 * u * u)
    return new THREE.Vector3(Math.sin(angle) * 5.4, 1.6 + Math.cos(angle) * 5 + 0.22 * Math.sin(Math.PI * Math.sqrt(v)), (v - 0.4) * chord)
  }
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2
    p.setXYZ(i, ...point(u, 0.5 - p.getY(i)).toArray())
    tones[Math.abs(u) > 0.72 ? 2 : Math.abs(u) > 0.35 ? 0 : 1].toArray(colour, i * 3)
  }
  canopy.setAttribute('color', new THREE.BufferAttribute(colour, 3))
  canopy.computeVertexNormals()
  add(group, canopy, canopyMaterial())
  const ends: number[] = []
  for (let i = 0; i <= across; i += 2) {
    const u = (i / across) * 2 - 1
    for (const v of [0.15, 0.7]) ends.push(Math.sign(u) * 0.22, 0.25, 0, ...point(u, v).toArray())
  }
  const lines = new THREE.BufferGeometry()
  lines.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3))
  group.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#3a3a3a', transparent: true, opacity: 0.55 })))
  return group
}
