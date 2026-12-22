/** The Centaurus, made by tools/build_centaurus.py: three towers standing through the wavy roof of the mall. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Landmark } from './landmark.ts'
import { HAZE, SUN, ZENITH } from './scenery.ts'
import type { World } from './world.ts'

const FACING = new THREE.Vector2(0.5277, 0.8494) // the front looks across Jinnah Avenue
const FLOOR = 558.9 // metres above sea level: the forecourt, just clear of the ground at its highest

export class Centaurus extends Landmark {
  /** The steps and forecourt, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  static async load(world: World, anisotropy: number): Promise<Centaurus> {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/centaurus.glb`)
    return new Centaurus(world, scene, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number) {
    const site = world.info.landmarks['The Centaurus Mall']
    if (!site) throw new Error('The map is older than the Centaurus. Run "npm run map" again.')
    super(scene, new THREE.Vector3(site.centre[0], FLOOR, site.centre[1]), FACING, anisotropy, (material, name) => {
      if (name === 'glass') mirror(material, 8, 10, 0.3)
      if (name === 'hall') mirror(material, 4, 4, 0.22)
      // Shops and signs are lit. The pale forecourt throws light up at the front, which has its back to the sun.
      const glow = { shops: 0.5, posters: 0.25, gold: 0.6, white: 0.25, red: 0.3, green: 0.3, blue: 0.3, plum: 0.3, stone: 0.16 }[name]
      if (glow) {
        const emissive = material.map ? new THREE.Color('#fff1dc') : material.color.clone()
        Object.assign(material, { emissive, emissiveMap: material.map, emissiveIntensity: glow })
      }
    })
    this.steps = { centre: this.place(0, 44.5, 0), half: new THREE.Vector3(96, 12, 6), angle: this.group.rotation.y }
  }

  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    // The steps come further out on the left, where the ground is lower.
    return right > -99 && right < 98 && forward > -41.5 && forward < (right > 0 ? 47.5 : 51.5)
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return right > -98 && right < 96 && Math.abs(forward) < 40.5
  }
}

/** Make glass reflect the sky. Each pane, of `across` by `up` in the picture, sits at a slightly different angle. */
function mirror(material: THREE.MeshLambertMaterial, across: number, up: number, least: number) {
  material.customProgramCacheKey = () => 'mirror'
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      haze: { value: HAZE }, zenith: { value: ZENITH }, sunward: { value: SUN },
      panes: { value: new THREE.Vector2(across, up) }, least: { value: least },
    })
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 haze, zenith, sunward; uniform vec2 panes; uniform float least;`)
      .replace('#include <opaque_fragment>', `
        vec2 pane = floor( vMapUv * panes );
        vec3 tilt = fract( sin( vec3( dot( pane, vec2( 12.99, 78.23 ) ), dot( pane, vec2( 39.35, 11.14 ) ), dot( pane, vec2( 73.16, 52.24 ) ) ) ) * 43758.5 ) - 0.5;
        float close = 1.0 - smoothstep( 0.1, 0.6, max( fwidth( vMapUv.x ) * panes.x, fwidth( vMapUv.y ) * panes.y ) );
        vec3 toEye = normalize( vViewPosition ), face = normalize( normal + tilt * 0.035 * close );
        vec3 seen = inverseTransformDirection( reflect( - toEye, face ), viewMatrix );
        vec3 sky = mix( haze, zenith, pow( clamp( seen.y, 0.0, 1.0 ), 0.55 ) );
        sky = mix( sky, vec3( 0.13, 0.15, 0.11 ), smoothstep( 0.02, -0.12, seen.y ) ); // the city below
        sky += vec3( 1.0, 0.86, 0.62 ) * 1.6 * pow( max( dot( seen, sunward ), 0.0 ), 220.0 );
        float shine = least + ( 1.0 - least ) * pow( 1.0 - clamp( dot( toEye, face ), 0.0, 1.0 ), 5.0 );
        outgoingLight = mix( outgoingLight, sky, shine );
        #include <opaque_fragment>`)
  }
}
