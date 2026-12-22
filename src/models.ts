/** Stand-in shapes for the things that move, until the Blender models. All face -z. */
import * as THREE from 'three'

const paint = (color: string) => new THREE.MeshLambertMaterial({ color })
const CLOTH = paint('#e6e2d6')
const SKIN = paint('#a9785a')
const DARK = paint('#2d3033')
const BODY = paint('#c9ccc8')
const WINDOW = paint('#3b464d')

function add(to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  to.add(mesh)
  return mesh
}

export class Person {
  group = new THREE.Group()
  private arms: THREE.Group[] = []
  private legs: THREE.Group[] = []

  /** 1.72 m tall, in shalwar kameez, with the origin at the feet. */
  constructor() {
    add(this.group, new THREE.CylinderGeometry(0.17, 0.25, 0.86, 12), CLOTH, 0, 1.02)
    add(this.group, new THREE.SphereGeometry(0.175, 12, 8).scale(1.15, 0.6, 0.9), CLOTH, 0, 1.42)
    add(this.group, new THREE.CylinderGeometry(0.055, 0.06, 0.12, 8), SKIN, 0, 1.52)
    add(this.group, new THREE.SphereGeometry(0.115, 14, 10).scale(0.9, 1.1, 1), SKIN, 0, 1.62)
    add(this.group, new THREE.SphereGeometry(0.122, 14, 8, 0, Math.PI * 2, 0, 1.5).scale(0.92, 1.05, 1), DARK, 0, 1.635, 0.012)
    for (const side of [-1, 1]) {
      const arm = new THREE.Group()
      arm.position.set(side * 0.225, 1.4, 0)
      add(arm, new THREE.CapsuleGeometry(0.05, 0.46, 3, 8), CLOTH, 0, -0.26)
      add(arm, new THREE.SphereGeometry(0.05, 8, 6), SKIN, 0, -0.57)
      const leg = new THREE.Group()
      leg.position.set(side * 0.1, 0.85, 0)
      add(leg, new THREE.CapsuleGeometry(0.085, 0.62, 3, 8), CLOTH, 0, -0.4)
      add(leg, new THREE.BoxGeometry(0.09, 0.07, 0.25), DARK, 0, -0.815, -0.04)
      this.arms.push(arm)
      this.legs.push(leg)
      this.group.add(arm, leg)
    }
  }

  /** `phase` runs through a stride; `effort` is 0 standing, 1 running. */
  stride(phase: number, effort: number, airborne: boolean) {
    const swing = airborne ? 0.5 : Math.sin(phase) * (0.15 + 0.65 * effort) * Math.min(effort * 6, 1)
    this.legs[0].rotation.x = swing
    this.legs[1].rotation.x = -swing
    this.arms[0].rotation.x = -swing * 0.8
    this.arms[1].rotation.x = swing * 0.8
    this.arms[0].rotation.z = -0.08
    this.arms[1].rotation.z = 0.08
    this.group.rotation.x = -0.12 * effort
  }

  /** Sitting back in a harness, holding the brake lines. `pull` is -1 left to 1 right. */
  hang(pull: number) {
    for (const leg of this.legs) leg.rotation.x = 1.25
    this.arms[0].rotation.set(2.7 + Math.min(pull, 0) * 0.7, 0, -0.2)
    this.arms[1].rotation.set(2.7 - Math.max(pull, 0) * 0.7, 0, 0.2)
    this.group.rotation.x = 0.2
  }
}

export const WHEELS: [x: number, z: number][] = [[-0.73, -1.22], [0.73, -1.22], [-0.73, 1.2], [0.73, 1.2]]
export const WHEEL_RADIUS = 0.3

export class CarModel {
  group = new THREE.Group()
  wheels: THREE.Group[] = []

  /** A small hatchback of no particular make. The origin is the middle of the body. */
  constructor() {
    const side = (points: [number, number][], width: number) => {
      const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)))
      return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
        .translate(0, 0, -width / 2).rotateY(-Math.PI / 2)
    }
    add(this.group, side([[-1.85, -0.3], [1.8, -0.3], [1.85, 0.25], [1.7, 0.42], [-0.95, 0.42], [-1.8, 0.22]], 1.6), BODY)
    add(this.group, side([[-0.95, 0.42], [1.7, 0.42], [1.4, 0.92], [-0.2, 0.92]], 1.4), WINDOW)
    add(this.group, side([[-0.24, 0.92], [1.42, 0.92], [1.3, 0.98], [-0.1, 0.98]], 1.42), BODY)
    add(this.group, new THREE.BoxGeometry(1.62, 0.14, 0.1), DARK, 0, -0.2, -1.84)
    add(this.group, new THREE.BoxGeometry(1.62, 0.14, 0.1), DARK, 0, -0.2, 1.82)
    for (const x of [-0.6, 0.6]) {
      add(this.group, new THREE.BoxGeometry(0.3, 0.12, 0.08), paint('#f6f1dd'), x, 0.1, -1.81)
      add(this.group, new THREE.BoxGeometry(0.24, 0.14, 0.08), paint('#a03028'), x, 0.18, 1.81)
    }
    for (const [x, z] of WHEELS) {
      const wheel = new THREE.Group()
      wheel.rotation.order = 'YXZ'
      wheel.position.set(x, -0.3, z)
      add(wheel, new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.2, 18).rotateZ(Math.PI / 2), DARK)
      add(wheel, new THREE.BoxGeometry(0.21, 0.34, 0.07), BODY)
      add(wheel, new THREE.BoxGeometry(0.21, 0.07, 0.34), BODY)
      this.wheels.push(wheel)
      this.group.add(wheel)
    }
  }
}

/** Thin fabric, so sunlight glows through to the underside. */
function canopyMaterial(): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#ffffff' })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      'totalEmissiveRadiance *= vColor.rgb * 0.45;')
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
