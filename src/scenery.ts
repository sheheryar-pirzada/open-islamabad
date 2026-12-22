/** Sky, light and distant hills. */
import * as THREE from 'three'
import { groundColour } from './tiles.ts'
import type { World } from './world.ts'

export const HAZE = new THREE.Color('#c3ced6')
export const ZENITH = new THREE.Color('#5f8db5')
export const SUN = new THREE.Vector3(-0.62, 0.55, 0.56).normalize() // mid-afternoon, from the south-west

export function makeSky(): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: { haze: { value: HAZE }, zenith: { value: ZENITH }, sun: { value: SUN } },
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

/** The grounds of a landmark. Nobody drives here, and nobody is set down where there is a roof. */
export interface Grounds {
  contains(x: number, z: number): boolean
  roofed(x: number, z: number): boolean
}
