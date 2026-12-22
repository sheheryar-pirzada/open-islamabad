/** Stand-in shapes for the car and the wing, until the Blender models. All face -z. */
import * as THREE from 'three'

const paint = (color: string) => new THREE.MeshLambertMaterial({ color })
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
