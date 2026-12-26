/**
 * Rain, or now and then snow, made by tools/build_rain.py. Close to the camera each drop is drawn by itself, in a
 * box that goes along with it. Further off they are on sheets that stand round it, and where they land they splash.
 * A sheet stands for all the rain from there to the next one, so it thins out towards its foot, where the ground is
 * in the way of that.
 */
import * as THREE from 'three'
import { HAZE } from './daylight.ts'
import { skyPicture } from './scenery.ts'

const TOUCH = matchMedia('(pointer: coarse)').matches
const DROPS = TOUCH ? 10000 : 36000
const BOX = new THREE.Vector3(32, 24, 32)
const STREAKS = 8 // different drops in the picture
const SPEED = 9 // metres a second, for rain
const EYE = 0.045 // seconds that the eye runs together, which is how long a streak is
const SHEETS = TOUCH ? [14, 34] : [11, 21, 40] // metres from the camera
const SPLASHES = TOUCH ? 90 : 260
const NEAR = 13 // metres off that splashes can be seen
const LASTS = 0.24 // seconds, for a splash
const LEAN = 12 // metres each way over which the slope of the ground is taken

const { clamp, lerp } = THREE.MathUtils
const wrap = (value: number, size: number) => ((value % size) + size) % size

/** How high the first thing is that a drop falling at (x, z) would land on, or null if that is not known. */
export type Landing = (x: number, z: number, from: number) => number | null

/** What is below the camera: whatever drops land on, and the lie of the land without anything on it. */
export interface Below { land: Landing; bed: (x: number, z: number) => number }

export class Rain {
  readonly group = new THREE.Group()
  private drops: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private sheets: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>[]
  private splashes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  /** Where each splash is and how big, and then when it began and how long it takes. */
  private spots = new THREE.InstancedBufferAttribute(new Float32Array(SPLASHES * 4), 4).setUsage(THREE.DynamicDrawUsage)
  private starts = new THREE.InstancedBufferAttribute(new Float32Array(SPLASHES * 2).fill(-9), 2).setUsage(THREE.DynamicDrawUsage)
  private fallen = new THREE.Vector3()
  private was = new THREE.Vector3(Infinity, 0, 0)
  private going = new THREE.Vector3()
  private clock = 0
  private floor = NaN // how high what is under the camera is
  private uniforms = {
    shift: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() }, slant: { value: new THREE.Vector2() },
    // How far the ground is below the camera, and how it rises along x and z.
    below: { value: 0 }, rise: { value: new THREE.Vector2() },
    colour: { value: new THREE.Color() }, strength: { value: 0 }, snow: { value: 0 }, far: { value: 0 }, now: { value: 0 },
    picture: { value: skyPicture('rain') }, sheet: { value: skyPicture('rain-sheet', true) },
  }

  constructor() {
    this.drops = this.quads(DROPS, [-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 1], `uniform vec3 shift, streak; uniform float snow; attribute vec4 seed; varying vec2 at; varying float seen;
      const vec3 box = vec3( ${BOX.toArray().map((side) => side.toFixed(1)).join(', ')} );
      void main() {
        vec3 p = mod( seed.xyz + shift, box ) - 0.5 * box;
        float off = length( p ), reach = length( p / ( 0.5 * box ) );
        vec3 lie = normalize( streak ), across = cross( lie, normalize( p + 1e-4 ) );
        // No thinner than the screen can show, but then fainter.
        float real = mix( 0.0045 + 0.0055 * seed.w, 0.024 + 0.022 * seed.w, snow ), wide = max( real, off * 0.0013 );
        seen = ( 1.0 - smoothstep( 0.6, 1.0, reach ) ) * smoothstep( 0.6, 2.2, off ) * min( 1.0, 0.35 + 0.65 * real / wide );
        p += normalize( across + 1e-5 ) * position.x * wide * mix( 1.3, 1.0, snow ) - mix( streak, lie * wide, snow ) * position.y;
        at = vec2( mix( ( floor( fract( seed.w * 57.0 ) * ${STREAKS}.0 ) + position.x + 0.5 ) / ${STREAKS * 2}.0, position.x, snow ), mix( position.y, position.y - 0.5, snow ) );
        gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * p, 1.0 );
      }`, `uniform sampler2D picture; uniform vec3 colour; uniform float strength, snow; varying vec2 at; varying float seen;
      void main() {
        vec4 drop = snow > 0.5 ? vec4( 0.65, 0.0, 0.0, 1.0 - smoothstep( 0.1, 0.5, length( at ) ) ) : texture2D( picture, at );
        gl_FragColor = vec4( colour * drop.r * 1.6, drop.a * seen * strength );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`)
    const seeds = new Float32Array(DROPS * 4)
    for (let i = 0; i < DROPS; i++) seeds.set([Math.random() * BOX.x, Math.random() * BOX.y, Math.random() * BOX.z, Math.random()], i * 4)
    this.drops.geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4))

    // A drop on the picture of many is as large on the screen from each sheet, so they get coarser further off.
    this.sheets = SHEETS.map((reach, i) => {
      const round = Math.round((Math.PI * 2 * 11) / 4) + i * 2
      const size = (Math.PI * 2 * reach) / round // metres across the picture, which is twice as tall
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(reach, reach, reach * 2.6, 40, 1, true), this.material(
        `uniform vec2 slant; varying vec2 at; varying float level; varying vec3 spot;
        void main() {
          vec3 p = position; p.xz -= slant * p.y;
          spot = p;
          level = p.y / ${reach.toFixed(1)};
          at = vec2( uv.x * ${round}.0 + ${(i * 0.37).toFixed(2)}, position.y / ${(size * 2).toFixed(3)} );
          gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * p, 1.0 );
        }`, `uniform sampler2D sheet; uniform vec3 colour; uniform float strength, now, snow, far, below; uniform vec2 rise; varying vec2 at; varying float level; varying vec3 spot;
        void main() {
          // How many times as far off as the sheet the ground is, looking this way. Upwards there is none.
          float down = dot( rise, spot.xz ) - spot.y, ground = down > 0.0 ? below / down : 1e3;
          float room = smoothstep( 1.0, ${((SHEETS[i + 1] ?? reach * 1.9) / reach).toFixed(2)}, ground );
          vec4 rain = texture2D( sheet, at + vec2( 0.0, now * ${(SPEED / (size * 2) * 0.9).toFixed(3)} ) );
          gl_FragColor = vec4( colour * ( 0.3 + rain.r * 1.2 ), rain.a * strength * far * ( 1.0 - snow ) * ${(0.38 - i * 0.05).toFixed(2)} * ( 1.0 - smoothstep( 0.55, 1.2, abs( level ) ) ) * room );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`, THREE.BackSide))
      return mesh
    })

    this.splashes = this.quads(SPLASHES, [-0.5, -0.125, 0.5, -0.125, 0.5, 0.875, -0.5, 0.875], `uniform float now; attribute vec4 spot; attribute vec2 start; varying vec2 at; varying float seen;
      void main() {
        float age = ( now - start.x ) / start.y, frame = floor( clamp( age, 0.0, 0.999 ) * 16.0 );
        vec4 p = viewMatrix * vec4( spot.xyz, 1.0 );
        // Upright, but never seen quite edge on from above.
        vec3 up = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) + vec3( 0.0, 0.35, 0.0 ) );
        p.xyz += ( vec3( 1.0, 0.0, 0.0 ) * position.x + up * position.y ) * spot.w;
        seen = step( 0.0, age ) * step( age, 1.0 ) * ( 1.0 - smoothstep( ${(NEAR * 0.55).toFixed(1)}, ${NEAR.toFixed(1)}, - p.z ) );
        at = vec2( 0.5 + ( mod( frame, 4.0 ) + position.x + 0.5 ) / 8.0, 1.0 - ( floor( frame / 4.0 ) + 0.875 - position.y ) / 4.0 );
        gl_Position = seen > 0.0 ? projectionMatrix * p : vec4( 0.0, 0.0, 2.0, 1.0 );
      }`, `uniform sampler2D picture; uniform vec3 colour; varying vec2 at; varying float seen;
      void main() {
        vec4 water = texture2D( picture, at );
        gl_FragColor = vec4( colour * water.r * 1.6, water.a * seen * 0.6 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`)
    this.splashes.geometry.setAttribute('spot', this.spots)
    this.splashes.geometry.setAttribute('start', this.starts)

    this.group.add(...this.sheets, this.splashes, this.drops)
    this.group.children.forEach((part, i) => {
      part.frustumCulled = false
      part.renderOrder = 5 + i * 0.1
    })
    this.group.visible = false
  }

  /** `amount` and `snow` go from 0 to 1, and the wind is in metres a second. */
  update(dt: number, camera: THREE.Vector3, amount: number, snow: number, windX: number, windZ: number, below: Below) {
    const { fallen, was, going, group } = this
    // How the camera is moving, unless it has just been put somewhere else.
    going.subVectors(camera, was).divideScalar(Math.max(dt, 0.001))
    was.copy(camera)
    group.visible = amount > 0.02
    if (!group.visible) return
    if (going.length() > 400) going.set(0, 0, 0)
    const { streak, slant, colour, strength, now } = this.uniforms
    const speed = lerp(SPEED, 1.3, snow)
    this.clock = now.value = (this.clock + dt) % 3600
    this.uniforms.snow.value = snow
    this.uniforms.far.value = lerp(0.45, 1, Math.min(amount, 1)) // lighter rain is thinner in the distance too
    fallen.set(wrap(fallen.x + windX * dt, BOX.x), wrap(fallen.y - speed * dt, BOX.y), wrap(fallen.z + windZ * dt, BOX.z))
    this.stand(dt, camera, below)
    // On the move, it comes to meet the camera.
    streak.value.set(windX, -speed, windZ).addScaledVector(going, -0.6).multiplyScalar(EYE).clampLength(0, 1.6)
    slant.value.set(windX, windZ).divideScalar(SPEED).clampLength(0, 0.6)
    colour.value.copy(HAZE).lerp(WHITE, 0.12 + 0.4 * snow).multiplyScalar(1.15)
    strength.value = lerp(0.5 + 0.2 * amount, 0.9, snow)
    this.drops.geometry.instanceCount = Math.round(DROPS * Math.min(amount, 1) ** lerp(0.6, 1, snow))
    for (const [i, sheet] of this.sheets.entries()) sheet.visible = snow < 0.5 && amount > [0.1, 0.3, 0.5][i]
    this.splash(camera, amount * (1 - snow), below.land)
  }

  /** Put it round the camera, which in photo mode can move while the rain hangs still. */
  stand(dt: number, camera: THREE.Vector3, { land, bed }: Below) {
    if (!this.group.visible) return
    const { fallen, uniforms: { shift, below, rise } } = this
    shift.value.set(wrap(fallen.x - camera.x, BOX.x), wrap(fallen.y - camera.y, BOX.y), wrap(fallen.z - camera.z, BOX.z))
    const { x, y, z } = camera
    const floor = land(x, z, y) ?? bed(x, z)
    // Going over a car or the edge of a roof, it changes smoothly.
    this.floor = Math.abs(floor - this.floor) < 30 ? lerp(this.floor, floor, 1 - Math.exp(-dt * 5)) : floor
    below.value = Math.max(y - this.floor, 0.1)
    rise.value.set(bed(x + LEAN, z) - bed(x - LEAN, z), bed(x, z + LEAN) - bed(x, z - LEAN)).divideScalar(2 * LEAN)
  }

  /** Start new splashes in place of those that are over. */
  private splash(camera: THREE.Vector3, amount: number, land: Landing) {
    const { spots, starts, clock, splashes } = this
    const count = Math.round(SPLASHES * clamp(amount * 1.1, 0, 1))
    splashes.visible = count > 0
    splashes.geometry.instanceCount = count
    for (let i = 0; i < count; i++) {
      const age = clock - starts.getX(i)
      if (age >= 0 && age < starts.getY(i)) continue
      // Evenly by distance, which puts more of them close by.
      const [angle, away] = [Math.random() * Math.PI * 2, 0.8 + Math.random() * (NEAR - 0.8)]
      const [x, z] = [camera.x + Math.cos(angle) * away, camera.z + Math.sin(angle) * away]
      const y = land(x, z, camera.y + 25)
      starts.setXY(i, clock, LASTS * (0.7 + 0.6 * Math.random()))
      // Those that are too far below, or not on anything, are left out this time.
      spots.setXYZW(i, x, y ?? 0, z, y === null || camera.y - y > NEAR ? 0 : 0.1 + 0.12 * Math.random())
    }
    spots.needsUpdate = starts.needsUpdate = true
  }

  private quads(count: number, corners: number[], vertex: string, fragment: string) {
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap((v, i) => (i % 2 ? [v, 0] : [v])), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.instanceCount = count
    return new THREE.Mesh(geometry, this.material(vertex, fragment, THREE.DoubleSide))
  }

  private material(vertexShader: string, fragmentShader: string, side: THREE.Side) {
    return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side, uniforms: this.uniforms, vertexShader, fragmentShader })
  }
}

const WHITE = new THREE.Color('#ffffff')
