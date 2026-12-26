/** The F-16 in tools/build_jet.py, with the parts that move, the fire behind it and the vapour round it. It faces -z. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DAY, LAMPS } from './daylight.ts'
import { served } from './served.ts'
import { loadShapes, shiny } from './traffic.ts'
import { Trail } from './trail.ts'

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** Two places along each hinge, from left to right or from the bottom up, as printed by tools/build_jet.py.
 * Turning a part by more than nothing takes its back edge down, or to the right. */
const HINGES: Record<string, [THREE.Vector3, THREE.Vector3]> = {
  'flap-l': [at(-3.56, 0, 2.104), at(-1.135, 0, 1.804)],
  'flap-r': [at(1.135, 0, 1.804), at(3.56, 0, 2.104)],
  'tail-l': [at(-2.1, -0.174, 5.2), at(-1.1, 0, 5.2)],
  'tail-r': [at(1.1, 0, 5.2), at(2.1, -0.174, 5.2)],
  'brake-lu': [at(-1.08, 0.06, 5.06), at(-0.7, 0.06, 5.06)],
  'brake-ld': [at(-1.08, -0.06, 5.06), at(-0.7, -0.06, 5.06)],
  'brake-ru': [at(0.7, 0.06, 5.06), at(1.08, 0.06, 5.06)],
  'brake-rd': [at(0.7, -0.06, 5.06), at(1.08, -0.06, 5.06)],
  rudder: [at(0, 1.2, 4.895), at(0, 3.05, 6.133)],
}
/** Where the pilot's eyes are. */
export const EYE = at(0, 0.985, -3.96)
export const NOZZLE = 6.2 // metres behind the middle
const TIPS = [at(-4.76, 0, 3.6), at(4.76, 0, 3.6)]
const WINGTIPS = [at(-4.57, 0, 3), at(4.57, 0, 3)]

/** What the pilot is doing with it, each from -1 to 1 or from 0 to 1. */
export interface Pose {
  roll: number
  pitch: number
  yaw: number
  brake: number
  /** The engine short of the afterburner, and the afterburner. */
  power: number
  burner: number
  /** How much vapour there is over the wings, and in a cone round the middle near the speed of sound. */
  vapour: number
  cone: number
}

const NOISE = /* glsl */`
  float chance( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
  float lumps( vec3 p ) {
    vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    vec2 o = vec2( 0, 1 );
    return mix( mix( mix( chance( i ), chance( i + o.yxx ), f.x ), mix( chance( i + o.xyx ), chance( i + o.yyx ), f.x ), f.y ),
      mix( mix( chance( i + o.xxy ), chance( i + o.yxy ), f.x ), mix( chance( i + o.xyy ), chance( i + o.yyy ), f.x ), f.y ), f.z );
  }`

/** Passes on what the pieces of shader below need: the place on the shape, and how squarely it is seen. */
const PLACED = /* glsl */`varying vec2 vUv; varying vec3 spot; varying float square;
  void main() {
    vUv = uv; spot = position;
    vec4 p = modelViewMatrix * vec4( position, 1.0 );
    square = abs( dot( normalize( normalMatrix * normal ), normalize( p.xyz ) ) );
    gl_Position = projectionMatrix * p;
  }`

export class JetModel {
  readonly group = new THREE.Group()
  /** Smoke from the pods on the wing tips, green on the left and white on the right, and vapour. These stay behind in the world. */
  readonly trails = new THREE.Group()
  readonly pose: Pose = { roll: 0, pitch: 0, yaw: 0, brake: 0, power: 0.6, burner: 0, vapour: 0, cone: 0 }
  private parts = new Map<string, { hinge: THREE.Object3D; axis: THREE.Vector3 }>()
  /** What the pilot does not see from the seat. */
  private outside: THREE.Object3D[] = []
  private seated = false
  private coming: Promise<void> | null = null
  /** Whether it is here to be flown. */
  ready = false
  private smoke = ['#0a7a3e', '#f2f4f0'].map((colour) => new Trail({ colour, life: 20, width: [0.5, 15], opacity: 0.85, gap: 9, most: 700 }))
  private tips = [0, 1].map(() => new Trail({ colour: '#ffffff', life: 0.8, width: [0.12, 0.7], opacity: 0.6, gap: 3, most: 130 }))
  private contrail = new Trail({ colour: '#ffffff', life: 26, width: [1.2, 26], opacity: 0.7, gap: 14, most: 800 })
  private fire: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  /** The same seen from behind, as slices across it. */
  private slices: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private vapour: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private cone: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private lamps: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private clock = { value: 0 }

  /** Fetch the jet itself, which is left until someone wants to fly it. If that fails it can be asked for again. */
  load(): Promise<void> {
    this.coming ??= Promise.all([loadShapes('jet'), new THREE.TextureLoader().loadAsync(served('models/jet.webp'))])
      .then(([shapes, picture]) => {
        this.build(shapes, picture)
        this.ready = true
      })
      .catch((error: unknown) => {
        this.coming = null
        throw error
      })
    return this.coming
  }

  private build(shapes: Map<string, THREE.BufferGeometry>, picture: THREE.Texture) {
    const { group } = this
    const paint = painted(picture)
    const glass = shiny(true)
    const part = (name: string, to: THREE.Object3D = group) => {
      const shape = shapes.get(name)
      if (!shape) throw new Error(`The jet has no ${name}. Run "npm run jet" again.`)
      shape.computeBoundingSphere() // the file has it for the shape as packed
      const clear = name === 'glass' || name === 'visor'
      const mesh = new THREE.Mesh(shape, clear ? glass : paint)
      mesh.castShadow = !clear
      mesh.receiveShadow = !clear
      if (clear) mesh.renderOrder = 1
      to.add(mesh)
      return mesh
    }
    part('body')
    part('visor').material = new THREE.MeshBasicMaterial({ color: '#8fd6b0', transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })
    this.outside = [part('glass'), part('pilot')]
    this.inside = this.seated
    for (const [name, [from, to]] of Object.entries(HINGES)) {
      const hinge = new THREE.Group()
      hinge.position.copy(from)
      part(name, hinge).position.copy(from).negate()
      group.add(hinge)
      this.parts.set(name, { hinge, axis: to.clone().sub(from).normalize() })
    }
  }

  constructor() {
    const { group } = this
    // The fire: a long cone, brightest where the gas meets the air again and again.
    const lathe = (points: [number, number][], sides: number) =>
      new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides).rotateX(Math.PI / 2)
    this.fire = new THREE.Mesh(lathe([[0.4, 0], [0.44, 0.08], [0.4, 0.25], [0.31, 0.5], [0.18, 0.78], [0.02, 1]], 28), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { burner: { value: 0 }, clock: this.clock },
      vertexShader: PLACED,
      fragmentShader: `uniform float burner, clock; varying vec3 spot; varying float square; ${NOISE}
        void main() {
          float back = clamp( spot.z, 0.0, 1.0 );
          float beads = pow( 0.5 + 0.5 * cos( back * 34.0 ), 3.0 ) * ( 1.0 - back ) * 1.5;
          float flicker = 0.75 + 0.5 * lumps( vec3( spot.xy * 4.0, back * 9.0 - clock * 38.0 ) );
          vec3 colour = mix( vec3( 0.55, 0.5, 1.0 ), vec3( 1.0, 0.42, 0.12 ), smoothstep( 0.05, 0.6, back ) );
          colour = mix( colour, vec3( 1.0, 0.9, 0.75 ), clamp( beads, 0.0, 1.0 ) * 0.7 );
          float seen = pow( clamp( square, 0.0, 1.0 ), 1.6 ) * pow( 1.0 - back, 1.3 ) * flicker * ( 0.7 + beads );
          gl_FragColor = vec4( colour * seen * burner * 3.2, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    const discs = Array.from({ length: 9 }, (_, i) => {
      const back = 0.03 + i / 10
      return new THREE.CircleGeometry(0.44 * (1 - back * 0.75), 20).translate(0, 0, back)
    })
    this.slices = new THREE.Mesh(mergeGeometries(discs), this.fire.material.clone())
    Object.assign(this.slices.material, {
      uniforms: this.fire.material.uniforms,
      fragmentShader: `uniform float burner; varying vec2 vUv; varying vec3 spot; varying float square;
        void main() {
          float out2 = length( vUv - 0.5 ) * 2.0;
          vec3 colour = mix( vec3( 1.0, 0.86, 0.7 ), vec3( 1.0, 0.4, 0.14 ), clamp( out2 * 0.8 + spot.z * 0.7, 0.0, 1.0 ) );
          gl_FragColor = vec4( colour * pow( max( 1.0 - out2, 0.0 ), 1.7 ) * ( 1.0 - spot.z ) * square * square * burner * 1.1, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.fire.position.z = this.slices.position.z = NOZZLE - 0.35
    this.glow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 28), new THREE.MeshBasicMaterial({ color: '#000000', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }))
    this.glow.position.z = NOZZLE - 1.2

    // Vapour is drawn on shapes that are only there while it is.
    const mist = (geometry: THREE.BufferGeometry, seen: string) => new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { amount: { value: 0 }, clock: this.clock, day: DAY },
      vertexShader: PLACED,
      fragmentShader: `uniform float amount, clock, day; varying vec2 vUv; varying vec3 spot; varying float square; ${NOISE}
        void main() {
          float rough = lumps( vec3( spot.x * 2.3, spot.y * 2.3, spot.z * 0.9 - clock * 26.0 ) );
          float seen = ${seen};
          gl_FragColor = vec4( vec3( 0.93, 0.95, 0.97 ) * ( 0.08 + 0.92 * day ), clamp( seen * amount, 0.0, 1.0 ) );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    const sheet = new THREE.PlaneGeometry(9, 4.4, 24, 10).rotateX(-Math.PI / 2)
    const p = sheet.attributes.position
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i), p.getZ(i) / 4.4 + 0.5] // z from 0 in front to 1 behind
      const front = -1.85 + Math.abs(x) * 0.84
      p.setXYZ(i, x, 0.28 + 0.5 * Math.sin(Math.PI * Math.min(z * 1.2, 1)) + 0.9 * Math.exp(-x * x), front + z * (4.6 - Math.abs(x) * 0.3))
    }
    sheet.computeVertexNormals()
    this.vapour = mist(sheet, 'smoothstep( 0.0, 0.25, vUv.y ) * smoothstep( 1.0, 0.8, vUv.y ) * smoothstep( 0.0, 0.12, vUv.x ) * smoothstep( 1.0, 0.88, vUv.x ) * smoothstep( 0.12, 0.8, rough ) * ( 0.35 + 0.65 * smoothstep( 0.5, 0.0, abs( vUv.x - 0.5 ) ) ) * 0.62')
    this.cone = mist(lathe([[0.9, -1.6], [2.4, -0.6], [3.9, 0.7], [5, 2.1], [5.5, 3.2]], 48), 'smoothstep( -1.6, 0.4, spot.z ) * smoothstep( 3.2, 0.9, spot.z ) * ( 0.25 + 0.9 * rough ) * ( 0.35 + 0.65 * square ) * 0.6')
    this.vapour.renderOrder = this.cone.renderOrder = 4

    const lamps = new THREE.BufferGeometry()
    lamps.setAttribute('position', new THREE.Float32BufferAttribute([-4.57, 0.11, 1.22, 4.57, 0.11, 1.22, 0, 2.83, 6.1], 3))
    lamps.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.08, 0.05, 0.1, 1, 0.3, 1, 1, 1], 3))
    this.lamps = new THREE.Points(lamps, new THREE.PointsMaterial({ size: 0.7, map: spark(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
    group.add(this.fire, this.slices, this.glow, this.vapour, this.cone, this.lamps)
    this.trails.add(...[...this.smoke, ...this.tips, this.contrail].map((it) => it.mesh))
    this.group.visible = false
  }

  /** Leave out what the pilot does not see from the seat. */
  set inside(inside: boolean) {
    this.seated = inside
    for (const part of this.outside) part.visible = !inside
  }

  get inside(): boolean {
    return this.seated
  }

  clear() {
    for (const trail of [...this.smoke, ...this.tips, this.contrail]) trail.clear()
  }

  private turn(name: string, angle: number) {
    const { hinge, axis } = this.parts.get(name)!
    hinge.quaternion.setFromAxisAngle(axis, angle)
  }

  /** Set everything as `pose` says. `now` is in seconds. */
  draw(now: number, smoking: boolean, high: number) {
    const { pose: { roll, pitch, yaw, brake, power, burner, vapour, cone }, group } = this
    this.clock.value = now % 1000
    this.turn('flap-l', roll * 0.32 + pitch * 0.06)
    this.turn('flap-r', -roll * 0.32 + pitch * 0.06)
    this.turn('tail-l', -pitch * 0.3 + roll * 0.12)
    this.turn('tail-r', -pitch * 0.3 - roll * 0.12)
    this.turn('rudder', yaw * 0.4)
    for (const side of ['l', 'r']) {
      this.turn(`brake-${side}u`, -brake * 0.95)
      this.turn(`brake-${side}d`, brake * 0.95)
    }
    this.fire.visible = this.slices.visible = burner > 0.02
    this.fire.material.uniforms.burner.value = burner
    this.fire.scale.set(1, 1, (5.5 + Math.sin(now * 61) * 0.25) * (0.3 + 0.7 * burner))
    this.slices.scale.copy(this.fire.scale)
    this.glow.material.color.setRGB(0.9, 0.3, 0.07).multiplyScalar(0.12 + 0.5 * power * power + 2.2 * burner)
    this.vapour.visible = vapour > 0.02
    this.vapour.material.uniforms.amount.value = vapour
    this.cone.visible = cone > 0.02
    this.cone.material.uniforms.amount.value = cone
    this.lamps.visible = LAMPS.value > 0.05
    // The one on the fin flashes.
    this.lamps.geometry.attributes.color.setXYZ(2, ...(now % 1.1 < 0.09 ? [2, 2, 2] : [0.12, 0.12, 0.12]) as [number, number, number])
    this.lamps.geometry.attributes.color.needsUpdate = true

    group.updateMatrixWorld()
    const p = new THREE.Vector3()
    this.smoke.forEach((it, i) => it.extend(p.copy(TIPS[i]).applyMatrix4(group.matrixWorld), now, Number(smoking)))
    this.tips.forEach((it, i) => it.extend(p.copy(WINGTIPS[i]).applyMatrix4(group.matrixWorld), now, vapour))
    this.contrail.extend(p.set(0, 0, NOZZLE + 6).applyMatrix4(group.matrixWorld), now, high)
  }
}

/** The paint of the jet, on its second texture coordinates. The instruments are lit in the dark. */
function painted(map: THREE.Texture): THREE.Material {
  map.flipY = false
  map.channel = 1
  map.anisotropy = 8
  map.colorSpace = THREE.SRGBColorSpace
  const paint = shiny(false) as THREE.MeshLambertMaterial
  paint.side = THREE.DoubleSide
  paint.map = map
  const shine = paint.onBeforeCompile
  paint.onBeforeCompile = (shader, renderer) => {
    shine.call(paint, shader, renderer)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float lit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nlit = 1.0 - uv.y;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float lit;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * lit * ( 0.55 - 0.35 * day );')
  }
  return paint
}

/** A soft round light. */
function spark(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const g = canvas.getContext('2d')!
  const fade = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  fade.addColorStop(0, '#ffffff')
  fade.addColorStop(0.3, '#ffffff88')
  fade.addColorStop(1, '#ffffff00')
  g.fillStyle = fade
  g.fillRect(0, 0, 32, 32)
  return new THREE.CanvasTexture(canvas)
}
