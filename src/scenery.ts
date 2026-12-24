/** Sky, light and distant hills. */
import * as THREE from 'three'
import { GLINT, HAZE, SUN, ZENITH } from './daylight.ts'
import { served } from './served.ts'
import { groundColour } from './tiles.ts'
import type { World } from './world.ts'

/** One of the pictures made by tools/build_clouds.py and tools/build_rain.py. They hold numbers, not colours. */
export function skyPicture(name: string, repeats = false): THREE.Texture {
  const picture = new THREE.TextureLoader().load(served(`models/sky/${name}.webp`))
  if (repeats) picture.wrapS = picture.wrapT = THREE.RepeatWrapping
  picture.anisotropy = 4
  return picture
}

/** Set by the weather and the time of day, in atmosphere.ts. */
export const skyUniforms = {
  haze: { value: HAZE }, zenith: { value: ZENITH }, sun: { value: SUN }, glint: { value: GLINT },
  moon: { value: new THREE.Vector3(0, -1, 0) },
  /** Along the horizon towards the sun, when it is low. */
  glow: { value: new THREE.Color(0, 0, 0) },
  /** How much of the sky is covered, and how far fog hides even that. */
  cloud: { value: 0 }, thick: { value: 0 },
  bright: { value: new THREE.Color() }, shade: { value: new THREE.Color() },
  drift: { value: new THREE.Vector2() },
  stars: { value: 0 },
  /** The underside of a sheet of cloud: the light through it, how it leans with the light from either way, and how thick it is. */
  sheet: { value: skyPicture('overcast', true) },
}

export function makeSky(): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: `varying vec3 dir;
        void main() {
          dir = position;
          gl_Position = ( projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ) ).xyww; // at infinity
        }`,
      fragmentShader: `uniform vec3 haze, zenith, sun, glint, moon, glow, bright, shade; uniform vec2 drift;
        uniform float cloud, thick, stars; uniform sampler2D sheet; varying vec3 dir;
        float chance( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
        float noise( vec2 p ) {
          vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( chance( vec3( i, 1.0 ) ), chance( vec3( i + vec2( 1, 0 ), 1.0 ) ), f.x ),
            mix( chance( vec3( i + vec2( 0, 1 ), 1.0 ) ), chance( vec3( i + vec2( 1, 1 ), 1.0 ) ), f.x ), f.y );
        }
        void main() {
          vec3 d = normalize( dir );
          float up = clamp( d.y, 0.0, 1.0 );
          vec3 c = mix( haze, zenith, pow( up, 0.55 ) );
          float toward = max( dot( normalize( d.xz + 1e-5 ), normalize( sun.xz + 1e-5 ) ), 0.0 );
          c += glow * ( 0.15 + 0.85 * toward * toward ) * exp( - up * 5.0 );
          float s = max( dot( d, sun ), 0.0 );
          vec3 beyond = glint * pow( s, 900.0 );
          c += glint * 0.18 * pow( s, 12.0 );
          if ( stars > 0.0 ) {
            vec3 cell = floor( d * 170.0 );
            float luck = chance( cell );
            float speck = 1.0 - smoothstep( 0.1, 0.42, length( fract( d * 170.0 ) - 0.5 ) );
            beyond += vec3( 0.85, 0.9, 1.0 ) * stars * speck * step( 0.994, luck ) * fract( luck * 7919.0 ) * smoothstep( 0.02, 0.3, d.y );
          }
          // The moon, drawn rather large, and lit from where the sun is.
          vec3 across = ( d - moon * dot( d, moon ) ) / 0.014;
          float out2 = dot( across, across );
          if ( dot( d, moon ) > 0.0 && out2 < 1.0 && d.y > -0.02 ) {
            vec3 face = across - moon * sqrt( 1.0 - out2 );
            float lit = smoothstep( -0.05, 0.12, dot( face, sun ) ) * ( 0.8 + 0.25 * noise( across.xy * 2.6 + across.z ) );
            beyond += vec3( 0.95, 0.93, 0.86 ) * lit * smoothstep( 1.0, 0.85, out2 ) * mix( 0.35, 1.0, stars );
          }
          float cover = 0.0;
          if ( cloud > 0.52 && d.y > 0.0 ) {
            // Below this the sky has only the clouds in clouds.ts, and above it a sheet closes in over them.
            float closed = smoothstep( 0.52, 0.92, cloud );
            vec2 at = ( d.xz / ( d.y + 0.14 ) * 1.5 - drift ) * vec2( 1.0, -1.0 );
            // Two sizes of it, one across the other, so that it is not seen to repeat.
            vec4 near = texture2D( sheet, at * 0.27 ), wide = texture2D( sheet, mat2( 0.8, 0.6, -0.6, 0.8 ) * at * 0.083 + 0.37 );
            float thickness = near.a * 0.55 + wide.a * 0.6;
            float edge = mix( 0.6, -0.2, closed );
            cover = smoothstep( edge, edge + 0.2, thickness );
            float through = clamp( near.r * 0.65 + wide.r * 0.45, 0.0, 1.0 );
            vec3 tone = mix( shade, bright, through ) * ( 1.0 + 0.5 * dot( ( near.gb - 0.5 ) + 0.6 * ( wide.gb - 0.5 ), sun.xz ) );
            tone += glint * 0.35 * pow( s, 8.0 ) * through;
            cover *= smoothstep( 0.0, 0.16, d.y ) * ( 1.0 - thick );
            c = mix( c, tone, cover * 0.96 );
          }
          c += beyond * ( 1.0 - cover ) * ( 1.0 - thick );
          #ifndef TONE_MAPPING
            // What picture.ts has this drawn to rounds down to one of few steps, blue having the fewest. A little noise keeps them from showing.
            c += exp2( floor( log2( max( c, 1e-4 ) ) ) - vec3( 6.0, 6.0, 5.0 ) ) * fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) );
          #endif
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

/** The sun, or the moon at night, and the light of the sky. */
export class Light {
  group = new THREE.Group()
  readonly sun = new THREE.DirectionalLight('#fff0d8', 2.7)
  readonly sky = new THREE.HemisphereLight('#cfe0ee', '#8b8577', 1.5)
  /** Towards whichever of them is shining. */
  readonly from = SUN.clone()

  constructor() {
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.normalBias = 1
    this.group.add(this.sun, this.sun.target, this.sky)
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
    this.sun.position.copy(target).addScaledVector(this.from, 5000)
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
  /** Whether shoes come off here, for someone whose feet are at a place. */
  shoeless(feet: THREE.Vector3): boolean
}
