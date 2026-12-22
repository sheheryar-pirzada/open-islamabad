/** Rain, or now and then snow, falling in a box that goes along with the camera. */
import * as THREE from 'three'
import { HAZE } from './daylight.ts'

const DROPS = 7000
const BOX = new THREE.Vector3(36, 24, 36)

const wrap = (value: number, size: number) => ((value % size) + size) % size

export class Rain {
  readonly mesh: THREE.LineSegments
  private fallen = new THREE.Vector3()
  private uniforms = {
    shift: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() },
    colour: { value: new THREE.Color() }, strength: { value: 0 },
  }

  constructor() {
    const seeds = new Float32Array(DROPS * 6)
    const ends = new Float32Array(DROPS * 2)
    for (let i = 0; i < DROPS; i++) {
      const seed = [Math.random() * BOX.x, Math.random() * BOX.y, Math.random() * BOX.z]
      seeds.set([...seed, ...seed], i * 6)
      ends[i * 2 + 1] = 1
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
    geometry.setAttribute('end', new THREE.BufferAttribute(ends, 1))
    const box = `vec3( ${BOX.toArray().map((side) => side.toFixed(1)).join(', ')} )`
    this.mesh = new THREE.LineSegments(geometry, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: `uniform vec3 shift, streak; attribute float end; varying float seen;
        void main() {
          vec3 p = mod( position + shift, ${box} ) - 0.5 * ${box};
          seen = ( 1.0 - smoothstep( 9.0, 17.0, length( p ) ) ) * ( 1.0 - end * 0.7 );
          gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * ( p - streak * end ), 1.0 );
        }`,
      fragmentShader: `uniform vec3 colour; uniform float strength; varying float seen;
        void main() {
          gl_FragColor = vec4( colour, seen * strength );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 5
  }

  /** `amount` and `snow` go from 0 to 1, and the wind is in metres a second. */
  update(dt: number, camera: THREE.Vector3, amount: number, snow: number, windX: number, windZ: number) {
    this.mesh.visible = amount > 0.02
    if (!this.mesh.visible) return
    const { shift, streak, colour, strength } = this.uniforms
    const { fallen } = this
    const speed = THREE.MathUtils.lerp(9, 1.3, snow)
    fallen.set(wrap(fallen.x + windX * dt, BOX.x), wrap(fallen.y - speed * dt, BOX.y), wrap(fallen.z + windZ * dt, BOX.z))
    shift.value.set(wrap(fallen.x - camera.x, BOX.x), wrap(fallen.y - camera.y, BOX.y), wrap(fallen.z - camera.z, BOX.z))
    streak.value.set(windX, -speed, windZ).multiplyScalar(THREE.MathUtils.lerp(0.05, 0.03, snow))
    colour.value.copy(HAZE).lerp(WHITE, 0.25 + 0.4 * snow)
    strength.value = THREE.MathUtils.lerp(0.42, 0.9, snow)
    this.mesh.geometry.setDrawRange(0, Math.round(DROPS * Math.min(amount, 1)) * 2)
  }
}

const WHITE = new THREE.Color('#ffffff')
