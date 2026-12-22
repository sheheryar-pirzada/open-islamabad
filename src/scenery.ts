/** Sky, light, distant hills, and placeholder shapes for two landmarks. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { groundColour } from './tiles.ts'
import type { World } from './world.ts'

export const HAZE = new THREE.Color('#c3ced6')
const SUN = new THREE.Vector3(-0.62, 0.55, 0.56).normalize() // mid-afternoon, from the south-west

export function makeSky(): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: { haze: { value: HAZE }, zenith: { value: new THREE.Color('#5f8db5') }, sun: { value: SUN } },
      vertexShader: `varying vec3 dir;
        void main() {
          dir = position;
          gl_Position = ( projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ) ).xyww; // at infinity
        }`,
      fragmentShader: `uniform vec3 haze, zenith, sun; varying vec3 dir;
        void main() {
          vec3 d = normalize( dir );
          vec3 c = mix( haze, zenith, pow( clamp( d.y, 0.0, 1.0 ), 0.55 ) );
          float s = max( dot( d, sun ), 0.0 );
          c += vec3( 1.0, 0.86, 0.62 ) * ( pow( s, 900.0 ) + 0.18 * pow( s, 12.0 ) );
          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -1
  sky.frustumCulled = false
  return sky
}

export class Light {
  group = new THREE.Group()
  private sun = new THREE.DirectionalLight('#fff0d8', 2.7)

  constructor() {
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.normalBias = 1
    this.group.add(this.sun, this.sun.target, new THREE.HemisphereLight('#cfe0ee', '#8b8577', 1.5))
  }

  /** Keep the shadowed area ahead of the camera, and larger when flying higher. */
  follow(camera: THREE.PerspectiveCamera, ground: number) {
    const reach = THREE.MathUtils.clamp((camera.position.y - ground) * 2.2, 110, 2200)
    const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0)
    if (forward.lengthSq() > 0) forward.normalize()
    const step = (reach * 2) / 32 // move in steps, so shadow edges do not shimmer
    const target = camera.position.clone().addScaledVector(forward, reach * 0.7)
    target.set(Math.round(target.x / step) * step, Math.round(ground / 20) * 20, Math.round(target.z / step) * step)
    this.sun.target.position.copy(target)
    this.sun.position.copy(target).addScaledVector(SUN, 5000)
    const cam = this.sun.shadow.camera
    const size = Math.ceil(reach / 50) * 50
    if (cam.right !== size) {
      cam.left = cam.bottom = -size
      cam.right = cam.top = size
      this.sun.shadow.normalBias = Math.min(size / 250, 1)
      cam.near = 1000
      cam.far = 9000
      cam.updateProjectionMatrix()
    }
  }
}

/** Coarse terrain all round the tiled map. */
export function makeHorizon(world: World): THREE.Mesh {
  const { cell, halfX, halfZ } = world.info.horizon
  const { x0, z0 } = world.info
  const w = (halfX * 2) / cell + 1
  const h = (halfZ * 2) / cell + 1
  const at = (i: number, j: number) =>
    world.horizon[Math.min(Math.max(j, 0), h - 1) * w + Math.min(Math.max(i, 0), w - 1)] / 10
  const position = new Float32Array(w * h * 3)
  const colour = new Float32Array(w * h * 3)
  const c = new THREE.Color()
  const index: number[] = []
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      const x = i * cell - halfX
      const z = j * cell - halfZ
      // One row of cells dips under the detailed map, so no gap shows at the seam.
      const under = Math.abs(x) < -x0 && Math.abs(z) < -z0
      position.set([x, at(i, j) - (under ? 60 : 0), z], k * 3)
      const slope = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * cell)
      groundColour(c, at(i, j), slope * 1.5).toArray(colour, k * 3)
      const covered = x > x0 && x + cell < -x0 && z > z0 && z + cell < -z0
      if (i < w - 1 && j < h - 1 && !covered) index.push(k, k + w, k + 1, k + 1, k + w, k + w + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
  geometry.computeVertexNormals()
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }))
}

const PALE = new THREE.MeshLambertMaterial({ color: '#dedcd6', side: THREE.DoubleSide, flatShading: true })
const GLASS = new THREE.MeshLambertMaterial({ color: '#7d8a90' })

function part(geometry: THREE.BufferGeometry, x: number, y: number, z: number, material = PALE): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** The mosque's raised platform. Nobody drives here, and nobody lands inside the hall. */
export interface Courtyard {
  centre: THREE.Vector3
  half: THREE.Vector3
  angle: number
  contains(x: number, z: number): boolean
  inHall(x: number, z: number): boolean
}

/** Stand-in until the Blender model in stage 3: podium, folded tent roof, four minarets. */
function faisalMosque(world: World): { group: THREE.Group; courtyard: Courtyard } | null {
  const site = world.info.landmarks['Faisal Mosque']
  if (!site) return null
  const [a, b, c] = site.rect
  const length = Math.hypot(a[0] - b[0], a[1] - b[1])
  const width = Math.hypot(b[0] - c[0], b[1] - c[1])
  const group = new THREE.Group()
  // Local +x points along the complex towards the qibla, where the hall stands.
  group.rotation.y = -Math.atan2(a[1] - b[1], a[0] - b[0])
  const base = Math.max(...site.rect.map(([x, z]) => world.ground(x, z)))
  group.position.set(site.centre[0], base, site.centre[1])
  group.add(part(new THREE.BoxGeometry(length, 24, width), 0, -6, 0))
  const floor = 6
  const hall = length / 2 - 62
  const r = 38
  const apex = [0, 42, 0]
  const rim: number[][] = []
  for (const [x, z] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    rim.push([x * r, 1, z * r])
    const [mx, mz] = x === z ? [0, z] : [x, 0] // middle of the side that follows this corner
    rim.push([mx * r * 0.94, 17, mz * r * 0.94])
  }
  const roof: number[] = []
  rim.forEach((p, i) => roof.push(...apex, ...rim[(i + 1) % 8], ...p))
  const tent = new THREE.BufferGeometry()
  tent.setAttribute('position', new THREE.Float32BufferAttribute(roof, 3))
  tent.computeVertexNormals()
  group.add(part(tent, hall, floor, 0))
  group.add(part(new THREE.BoxGeometry(r * 1.45, 12, r * 1.45), hall, floor + 6, 0, GLASS))
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      group.add(part(new THREE.BoxGeometry(5, 62, 5), hall + x * (r + 5), floor + 31, z * (r + 5)))
      group.add(part(new THREE.ConeGeometry(3.4, 20, 4).rotateY(Math.PI / 4), hall + x * (r + 5), floor + 72, z * (r + 5)))
    }
  }
  // Two flights of steps up to the courtyard, either side of the building that
  // stands at the end away from the hall.
  const [rise, run] = [0.3, 0.55]
  const cos = Math.cos(group.rotation.y)
  const sin = Math.sin(group.rotation.y)
  const steps: THREE.BufferGeometry[] = []
  let out = 0
  for (let top = floor - rise; steps.length < 90; top -= rise) {
    const x = -length / 2 - out
    const ground = world.ground(group.position.x + x * cos, group.position.z - x * sin) - base
    if (top < ground) break
    steps.push(new THREE.BoxGeometry(run, 4, 32).translate(x - run / 2, top - 2, 0))
    out += run
  }
  for (const side of steps.length ? [-1, 1] : []) {
    const flight = part(mergeGeometries(steps), 0, 0, side * 38)
    // Underfoot it is a plain ramp, which is steadier to walk on than separate steps.
    const low = floor - steps.length * rise
    const [near, far] = [-length / 2, -length / 2 - out]
    const ramp = new THREE.BufferGeometry()
    ramp.setAttribute('position', new THREE.Float32BufferAttribute([
      near, floor, -16, far - run, low - rise, -16, near, floor, 16, far - run, low - rise, 16,
      near, low - 4, -16, far - run, low - 4, -16, near, low - 4, 16, far - run, low - 4, 16,
    ], 3))
    ramp.setIndex([0, 1, 2, 2, 1, 3, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6])
    flight.userData.solid = ramp
    group.add(flight)
  }
  const local = (x: number, z: number) => {
    const [dx, dz] = [x - group.position.x, z - group.position.z]
    return [dx * cos - dz * sin, dx * sin + dz * cos]
  }
  const half = new THREE.Vector3((length + out) / 2 + 1, 40, width / 2 + 1)
  const courtyard: Courtyard = {
    centre: new THREE.Vector3(group.position.x - (out / 2) * cos, base, group.position.z + (out / 2) * sin),
    half,
    angle: group.rotation.y,
    contains(x, z) {
      const [u, v] = local(x, z)
      return Math.abs(u + out / 2) < half.x + 3 && Math.abs(v) < half.z + 3
    },
    inHall(x, z) {
      const [u, v] = local(x, z)
      return Math.abs(u - hall) < r + 9 && Math.abs(v) < r + 9
    },
  }
  return { group, courtyard }
}

/** Stand-in for the Pakistan Monument: four large and three small petals. */
function monument(world: World): THREE.Group {
  const [x, z] = world.info.landmarks['Pakistan Monument'].centre
  const group = new THREE.Group()
  group.position.set(x, world.ground(x, z), z)
  group.add(part(new THREE.CylinderGeometry(42, 44, 5, 40), 0, 0, 0))
  const petal = (angle: number, spread: number, height: number, radius: number) => {
    const g = new THREE.PlaneGeometry(1, 1, 12, 8)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2
      const v = p.getY(i) + 0.5
      const t = angle + u * spread * (0.55 + 0.45 * v)
      const out = radius + v * v * 9
      p.setXYZ(i, Math.cos(t) * out, 2 + v * height * (1 - 0.35 * u * u), Math.sin(t) * out)
    }
    g.computeVertexNormals()
    group.add(part(g, 0, 0, 0))
  }
  for (let i = 0; i < 4; i++) petal((i * Math.PI) / 2, 0.55, 20, 20)
  for (let i = 0; i < 3; i++) petal(((i + 0.5) * Math.PI) / 2, 0.2, 11, 21)
  return group
}

export function makeLandmarks(world: World): { group: THREE.Group; courtyard: Courtyard | null } {
  const group = new THREE.Group()
  const mosque = faisalMosque(world)
  if (mosque) group.add(mosque.group)
  group.add(monument(world))
  return { group, courtyard: mosque?.courtyard ?? null }
}
