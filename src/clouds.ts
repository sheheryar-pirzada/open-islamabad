/**
 * Heaped clouds that stand over the city and drift with the wind, made by tools/build_clouds.py. Each is a picture
 * turned to face the camera. It was taken from five heights and under six lights, which add up to any light there is.
 */
import * as THREE from 'three'
import { HAZE, ZENITH } from './daylight.ts'
import { skyPicture, skyUniforms } from './scenery.ts'

const MOST = matchMedia('(pointer: coarse)').matches ? 70 : 150
const SPAN = 36000 // metres across the square of them, which goes along with the camera
const BASE = 2050 // height above the sea of their undersides, which is some 1500 m over the city
const ALOFT = 2.5 // how much faster they go than the wind at the ground
const KINDS = 4
const HEIGHTS = [-78, -42, -8, 30, 75] // degrees the camera is above them in each row of the pictures, as in tools/build_clouds.py
const TALL = 1.5 / 2.4 // of a picture against its width
const FLOORS = [0.26, 0.42, 0.6, 0.24].map((down) => down / 2.4) // from the middle of a picture down to the underside, against its width
const SIZES = [[1700, 3400], [2100, 4200], [2900, 5000], [2400, 5200]] // metres across each kind, at least and at most

const { clamp, smoothstep } = THREE.MathUtils
const wrap = (value: number, size: number) => ((value % size) + size) % size

/** `luck` decides how cloudy it has to be for this one to be there. */
interface Heap { x: number; z: number; lift: number; kind: number; size: number; flip: number; luck: number }

export class Clouds {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  /** How deep in one the camera is, 0 to 1. */
  inside = 0
  /** Where the light is, and how bright it leaves a white wall. Set by atmosphere.ts. */
  readonly from = { value: new THREE.Vector3(0, 1, 0) }
  readonly lamp = { value: new THREE.Color() }
  private heaps: Heap[]
  private drift = new THREE.Vector2()
  private places = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(THREE.DynamicDrawUsage)
  private looks = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage)
  private shown: { heap: Heap; x: number; y: number; z: number; far: number; seen: number }[]

  constructor() {
    // The same sky each time, and evenly spread: each has a square of a grid to itself.
    let seed = 7
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const side = Math.ceil(Math.sqrt(MOST))
    const lucks = Array.from({ length: MOST }, (_, i) => (i + 0.5) / MOST)
    this.heaps = Array.from({ length: MOST }, (_, i) => {
      const luck = lucks.splice(Math.floor(chance() * lucks.length), 1)[0]
      // The tall ones come last, once there is plenty of cloud.
      const kind = luck > 0.45 && chance() < 0.4 ? 2 : [0, 1, 3][Math.floor(chance() * 3)]
      const [least, most] = SIZES[kind]
      return {
        x: ((i % side) + chance()) / side * SPAN, z: (Math.floor(i / side) + chance()) / side * SPAN, lift: chance() * 260,
        kind, size: least + (most - least) * chance() ** 1.5, flip: chance() < 0.5 ? -1 : 1, luck,
      }
    })
    this.shown = this.heaps.map((heap) => ({ heap, x: 0, y: 0, z: 0, far: 0, seen: 0 }))

    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.setAttribute('place', this.places)
    geometry.setAttribute('look', this.looks)
    geometry.instanceCount = 0
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        sides: { value: skyPicture('cumulus-a') }, faces: { value: skyPicture('cumulus-b') }, sheet: skyUniforms.sheet,
        from: this.from, lamp: this.lamp, haze: { value: HAZE }, zenith: { value: ZENITH }, glow: skyUniforms.glow, sun: skyUniforms.sun,
      },
      vertexShader: `uniform vec3 from, sun; attribute vec3 place; attribute vec4 look;
        varying vec2 at, low, high; varying float between, seen; varying vec3 light, up, dusk;
        const float rows[ 5 ] = float[ 5 ]( ${HEIGHTS.map((it) => it.toFixed(1)).join(', ')} );
        void main() {
          float size = look.y, flip = look.z;
          vec3 toward = normalize( cameraPosition - place );
          vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toward ) + vec3( 1e-5, 0.0, 0.0 ) ), above = cross( toward, right );
          // The two pictures from nearest this height, mixed only when it is about midway between them.
          float height = clamp( degrees( asin( clamp( toward.y, -1.0, 1.0 ) ) ), rows[ 0 ], rows[ 4 ] - 0.01 );
          int row = 0;
          for ( int i = 1; i < 4; i ++ ) if ( height >= rows[ i ] ) row = i;
          between = smoothstep( 0.2, 0.8, ( height - rows[ row ] ) / ( rows[ row + 1 ] - rows[ row ] ) );
          vec2 cell = vec2( look.x + 0.5 + position.x * flip, 0.5 - position.y );
          low = vec2( cell.x / ${KINDS}.0, 1.0 - ( float( row ) + cell.y ) / 5.0 );
          high = low - vec2( 0.0, 0.2 );
          at = position.xy * size;
          seen = look.w;
          // Directions as the picture has them: right, up, and out towards the camera.
          mat3 turned = transpose( mat3( right * flip, above, toward ) );
          light = turned * from; up = turned * vec3( 0.0, 1.0, 0.0 ); dusk = turned * normalize( vec3( sun.x, 0.12, sun.z ) );
          gl_Position = projectionMatrix * viewMatrix * vec4( place + ( right * position.x + above * position.y * ${TALL.toFixed(4)} ) * size, 1.0 );
        }`,
      fragmentShader: `uniform sampler2D sides, faces, sheet; uniform vec3 lamp, haze, zenith, glow;
        varying vec2 at, low, high; varying float between, seen; varying vec3 light, up, dusk;
        // How bright it is with the light from a direction, out of the six it was seen under.
        float lit( vec4 a, vec4 b, vec3 way ) {
          vec3 share = way * way;
          return ( ( way.x > 0.0 ? a.r : a.g ) * share.x + ( way.y > 0.0 ? a.b : b.r ) * share.y + ( way.z > 0.0 ? b.g : b.b * 2.0 ) * share.z ) / 1.6;
        }
        void main() {
          vec4 a = mix( texture2D( sides, low ), texture2D( sides, high ), between );
          // Close to, the edges are more ragged than the picture has room for.
          float torn = texture2D( sheet, at / 1700.0 ).a * 0.6 + texture2D( sheet, at / 610.0 + 0.3 ).a * 0.4;
          float solid = max( a.a - 0.012, 0.0 ) / 0.988; // the pictures are never quite empty
          float alpha = clamp( solid + ( torn - 0.42 ) * 4.0 * solid * ( 1.0 - solid ), 0.0, 1.0 ) * seen;
          if ( alpha < 0.004 ) discard;
          vec4 b = mix( texture2D( faces, low ), texture2D( faces, high ), between );
          float round = ( a.r + a.g + b.g ) / 4.8;
          vec3 c = lamp * 2.5 * lit( a, b, light );
          c += mix( haze, zenith, 0.4 ) * 1.1 * lit( a, b, up ) + haze * ( 0.42 * round + 0.1 ) + haze * vec3( 0.2, 0.19, 0.16 ) * lit( a, b, - up );
          c += glow * 1.3 * lit( a, b, dusk ); // the red of a low sun, for a while after it has set
          gl_FragColor = vec4( c, alpha );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1 // before anything else that can be seen through
  }

  /** `cloud` is how much of the sky is covered, 0 to 1, `fog` how thick the haze is, and the wind is in metres a second. */
  update(dt: number, camera: THREE.Vector3, cloud: number, fog: number, windX: number, windZ: number) {
    const { drift, shown, places, looks, mesh } = this
    drift.set(wrap(drift.x + windX * ALOFT * dt, SPAN), wrap(drift.y + windZ * ALOFT * dt, SPAN))
    // Past half cover the sheet above takes over, and these thin out to a few scraps below it.
    const share = Math.min(cloud * 1.25, 1) * (1 - 0.6 * smoothstep(cloud, 0.7, 0.95))
    this.inside = 0
    for (const it of shown) {
      const { heap } = it
      it.x = camera.x + wrap(heap.x + drift.x - camera.x, SPAN) - SPAN / 2
      it.z = camera.z + wrap(heap.z + drift.y - camera.z, SPAN) - SPAN / 2
      it.y = BASE + heap.lift + FLOORS[heap.kind] * heap.size
      const [dx, dy, dz] = [it.x - camera.x, it.y - camera.y, it.z - camera.z]
      it.far = Math.hypot(dx, dy, dz)
      const there = smoothstep(share, heap.luck - 0.04, heap.luck + 0.08)
      // Clouds stand above most of the haze.
      it.seen = there * (1 - smoothstep(Math.hypot(dx, dz), SPAN * 0.36, SPAN * 0.49)) * Math.exp(-((it.far * fog * 0.8) ** 2))
      // Flying into one, it gives way to white all round.
      const deep = Math.hypot(dx / 0.36, dy / 0.2, dz / 0.36) / heap.size
      this.inside = Math.max(this.inside, there * (1 - smoothstep(deep, 0.55, 1)))
      it.seen *= smoothstep(deep, 0.6, 1.2)
    }
    shown.sort((a, b) => b.far - a.far)
    let count = 0
    for (const { heap, x, y, z, seen: alone } of shown) {
      const seen = alone * (1 - this.inside) // nothing can be seen from inside one
      if (seen < 0.01) continue
      places.setXYZ(count, x, y, z)
      looks.setXYZW(count++, heap.kind, heap.size, heap.flip, clamp(seen, 0, 1))
    }
    places.needsUpdate = looks.needsUpdate = true
    mesh.geometry.instanceCount = count
    mesh.visible = count > 0
  }
}
