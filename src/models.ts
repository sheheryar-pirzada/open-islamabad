/** The player's car and the paraglider's wing. Both face -z. */
import * as THREE from 'three'
import { DAY } from './daylight.ts'
import { Person } from './avatar.ts'
import { shiny } from './traffic.ts'

function add(to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  to.add(mesh)
  return mesh
}

/** The player's car is the saloon in tools/build_cars.py, and these are its axles, wheels and steering wheel. */
export const WHEELS: [x: number, z: number][] = [[-0.775, -1.385], [0.775, -1.385], [-0.775, 1.315], [0.775, 1.315]]
export const WHEEL_RADIUS = 0.32
export const RIDE = 0.55 // height of the origin above the road, at rest
const HUB = new THREE.Vector3(0.387, 0.84, -0.54)
const TILT = THREE.MathUtils.degToRad(64)
const [HELM_UP, HELM_AXLE] = [new THREE.Vector3(0, Math.sin(TILT), -Math.cos(TILT)), new THREE.Vector3(0, Math.cos(TILT), Math.sin(TILT))]
const SEAT = new THREE.Vector3(0.387, 0.54, -0.17) // where the driver's hips are
const SNUG = 0.92 // people are drawn this much smaller inside
const GEARING = 2.4 // how much further the steering wheel turns than the road wheels, as far as arms allow

export class CarModel {
  group = new THREE.Group()
  wheels: THREE.Group[] = []
  /** The player, at the wheel. Hidden while the car is parked. */
  driver = new Person()
  private helm = new THREE.Group()

  /** The origin is the middle of the body, at the top of the springs. */
  constructor(shapes: Map<string, THREE.BufferGeometry>, colour = '#1c3f7a') {
    const [paint, glass] = [shiny(false), shiny(true)]
    // One of each, but drawn as the traffic is, which is what lets the paint take a colour.
    const part = (to: THREE.Object3D, name: string) => {
      const mesh = new THREE.InstancedMesh(shapes.get(`saloon-${name}`)!, name === 'glass' ? glass : paint, 1)
      mesh.setMatrixAt(0, new THREE.Matrix4())
      if (name === 'body') mesh.setColorAt(0, new THREE.Color(colour))
      mesh.castShadow = name !== 'glass'
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      to.add(mesh)
      return mesh
    }
    const shell = new THREE.Group()
    shell.position.y = -RIDE
    part(shell, 'body')
    part(shell, 'glass').renderOrder = 1
    this.helm.position.copy(HUB)
    part(this.helm, 'helm').position.copy(HUB).negate()
    this.driver.group.scale.setScalar(SNUG)
    this.driver.group.visible = false
    shell.add(this.helm, this.driver.group)
    this.group.add(shell)
    for (const [x, z] of WHEELS) {
      const wheel = new THREE.Group()
      wheel.rotation.order = 'YXZ'
      wheel.position.set(x, WHEEL_RADIUS - RIDE, z)
      if (x < 0) part(wheel, 'wheel').rotation.y = Math.PI // the hub faces outwards
      else part(wheel, 'wheel')
      this.wheels.push(wheel)
      this.group.add(wheel)
    }
    this.steer(0)
  }

  /** Turn the steering wheel, with the driver's hands on it. `angle` is that of the road wheels, to the left. */
  steer(angle: number) {
    const turn = angle * GEARING
    this.helm.quaternion.setFromAxisAngle(HELM_AXLE, turn)
    if (!this.driver.group.visible) return
    const hands = [Math.PI - 0.3, 0.3].map((at) => HUB.clone().addScaledVector(HELM_UP, 0.18 * Math.sin(at + turn))
      .add(new THREE.Vector3(0.18 * Math.cos(at + turn), 0, 0)))
    this.driver.sit(SEAT, hands)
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
