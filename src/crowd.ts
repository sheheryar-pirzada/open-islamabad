/**
 * Draws many people at once. The figures come from tools/build_crowd.mjs. The graphics card moves
 * them, from a table of where every bone is at each moment, so each person costs very little.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { CHOICES } from './avatar.ts'

/** As in tools/build_crowd.mjs. */
const BONES = 56
const CLIPS = { idle: 40, stroll: 32, walk: 28, jog: 24 }
type Clip = keyof typeof CLIPS
const STARTS = {} as Record<Clip, number>
let MOMENTS = 0
for (const [name, count] of Object.entries(CLIPS)) {
  STARTS[name as Clip] = MOMENTS
  MOMENTS += count
}
/** Metres a second, and metres in each stride, slowest first. They match PACES in src/avatar.ts. */
const PACES: [Clip, number, number][] = [['idle', 0, 0], ['stroll', 1.1, 1.254], ['walk', 2, 1.72], ['jog', 4, 2.8]]
const SLOTS = 6
/** Metres within which each level of detail is used. */
const WITHIN = [13, 48, Infinity]
const SHADOWS = 60

const MEN = ['man-shalwar', 'man-shalwar', 'man-shalwar', 'man-waistcoat', 'man-shawl', 'man-kurta', 'man-shirt', 'man-shirt', 'man-tshirt']
const WOMEN = ['woman-dupatta', 'woman-dupatta', 'woman-hijab', 'woman-shawl', 'woman-kurta']

/** Someone to draw. */
export interface Figure {
  /** Their row in the table of colours. */
  who: number
  outfit: string
  height: number
  barefoot: boolean
  position: THREE.Vector3
  yaw: number
  /** Metres a second, as it looks. It follows the true speed a moment later. */
  gait: number
  /** How far through a stride, and through standing about, from 0 to 1. */
  stride: number
  idle: number
}

const PARS = /* glsl */`
  attribute vec4 tone, roots, joints, weights, stepA, stepB;
  uniform highp sampler2D moves, colours;
  vec4 row0, row1, row2; float counted;
  // Whoever is barefoot has a number below zero. Shoes are marked in the third of the roots, and feet that shoes would hide in the fourth.
  bool hidden() { return ( stepA.w < 0.0 ? roots.z : roots.w ) > 0.5; }
  void gather( float moment, float share ) {
    for ( int i = 0; i < 4; i ++ ) {
      float w = weights[ i ] * share;
      if ( w < 0.004 ) continue;
      counted += w;
      ivec2 at = ivec2( int( joints[ i ] + 0.5 ) * 3, int( moment + 0.5 ) );
      row0 += w * texelFetch( moves, at, 0 );
      row1 += w * texelFetch( moves, at + ivec2( 1, 0 ), 0 );
      row2 += w * texelFetch( moves, at + ivec2( 2, 0 ), 0 );
    }
  }
  void pose() {
    row0 = row1 = row2 = vec4( 0.0 ); counted = 0.0;
    float b = stepB.w, a = 1.0 - b;
    gather( stepA.x, a * ( 1.0 - stepA.z ) );
    gather( stepA.y, a * stepA.z );
    gather( stepB.x, b * ( 1.0 - stepB.z ) );
    gather( stepB.y, b * stepB.z );
    // What was too little to count is made up for.
    float whole = 1.0 / max( counted, 0.01 );
    row0 *= whole; row1 *= whole; row2 *= whole;
  }`
const MOVED = 'vec4 rest = vec4( position, 1.0 );\nvec3 transformed = vec3( dot( row0, rest ), dot( row1, rest ), dot( row2, rest ) );\nif ( hidden() ) transformed = vec3( 0.0 );'

const { damp, clamp } = THREE.MathUtils

export class Crowd {
  group = new THREE.Group()
  private meshes = new Map<string, { mesh: THREE.InstancedMesh; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute }[]>()
  /** How thick the soles are that go with each outfit. */
  private soles = new Map<string, number>()
  private colours: THREE.DataTexture
  private view = new THREE.Frustum()

  static async load(most: number): Promise<Crowd> {
    const base = `${import.meta.env.BASE_URL}models/`
    const [{ scene }, moves] = await Promise.all([
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${base}crowd.glb`),
      fetch(`${base}crowd-moves.bin`).then((found) => {
        if (!found.ok) throw new Error('Could not load the people. Run "npm run crowd".')
        return found.arrayBuffer()
      }),
    ])
    return new Crowd(scene, new Uint16Array(moves), most)
  }

  private constructor(scene: THREE.Group, table: Uint16Array, most: number) {
    const moves = new THREE.DataTexture(table, BONES * 3, MOMENTS * 2, THREE.RGBAFormat, THREE.HalfFloatType)
    moves.needsUpdate = true
    this.colours = new THREE.DataTexture(new Float32Array(SLOTS * most * 4).fill(1), SLOTS, most, THREE.RGBAFormat, THREE.FloatType)
    const uniforms = { moves: { value: moves }, colours: { value: this.colours } }

    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 worn; ${PARS}`)
        .replace('#include <beginnormal_vertex>', 'pose();\nvec3 objectNormal = vec3( dot( row0.xyz, normal ), dot( row1.xyz, normal ), dot( row2.xyz, normal ) );')
        .replace('#include <begin_vertex>', /* glsl */`${MOVED}
          int who = int( abs( stepA.w ) - 0.5 ), slot = int( tone.w + 0.5 );
          vec4 own = texelFetch( colours, ivec2( slot, who ), 0 );
          vec3 shade = tone.rgb / 255.0;
          worn = own.rgb * shade * shade * 2.0;
          if ( slot == 0 ) { // hair shows through the skin
            vec4 hair = texelFetch( colours, ivec2( 1, who ), 0 );
            worn = mix( worn, hair.rgb * 0.8, max( roots.r * hair.a, roots.g * own.a ) );
          }`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 worn;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= worn;')
    }
    const shadow = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })
    shadow.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${PARS}`)
        .replace('#include <begin_vertex>', `pose();\n${MOVED}`)
    }

    scene.updateMatrixWorld(true)
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      const [, name, level] = /^(.*)-(\d)$/.exec(part.name || part.parent!.name)!
      const from = part.geometry as THREE.BufferGeometry
      const geometry = new THREE.BufferGeometry().setIndex(from.index)
      // The file is packed small, so undo the scale it was packed with.
      const p = new THREE.Vector3()
      const position = new Float32Array(from.attributes.position.count * 3)
      for (let i = 0; i < position.length; i += 3) p.fromBufferAttribute(from.attributes.position, i / 3).applyMatrix4(part.matrixWorld).toArray(position, i)
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
      geometry.setAttribute('normal', from.attributes.normal)
      for (const key of ['tone', 'roots', 'joints', 'weights']) geometry.setAttribute(key, from.attributes[`_${key}`])
      const [a, b] = [0, 1].map(() => new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage))
      geometry.setAttribute('stepA', a).setAttribute('stepB', b)
      const mesh = new THREE.InstancedMesh(geometry, material, most)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.customDepthMaterial = shadow
      mesh.castShadow = Number(level) < 2
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.count = 0
      this.group.add(mesh)
      if (!this.meshes.has(name)) this.meshes.set(name, [])
      this.meshes.get(name)![Number(level)] = { mesh, a, b }
      this.soles.set(name, part.userData.sole ?? part.parent!.userData.sole)
    })
  }

  /** Dress someone at random, as people here do. */
  dress(who: number): Figure {
    const one = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]
    const woman = Math.random() < 0.36
    const outfit = one(woman ? WOMEN : MEN)
    const long = !/shirt/.test(outfit)
    const pick = (from: Record<string, string>, names: string) => from[one(names.split(' '))]
    const top = pick(CHOICES.top, woman ? 'green maroon pink mustard sky navy cream white black' : long ? 'white white cream cream sky grey grey navy black' : 'white sky navy grey maroon green black')
    const bottom = /shalwar|waistcoat|shawl|dupatta|hijab/.test(outfit)
      ? (woman && Math.random() < 0.5 ? CHOICES.bottom.white : top)
      : pick(CHOICES.bottom, outfit === 'man-shirt' ? 'khaki grey black' : 'denim denim faded black')
    const extra = pick(CHOICES.extra, woman ? 'black white pink teal red navy camel green' : 'black black brown camel grey navy')
    const old = Math.random() < 0.16
    const hair = old ? pick(CHOICES.hairColour, 'grey white') : pick(CHOICES.hairColour, 'black black black brown')
    const skin = pick(CHOICES.skin, 'fair wheat wheat wheat tan tan tan brown')
    const beard = woman ? 0 : one([0, 0, 0.35, 0.5, 0.85])
    const tint = new THREE.Color()
    const row = [skin, hair, top, bottom, extra, '#ffffff'].flatMap((hex, slot) => {
      tint.set(hex)
      // No two dyes are quite alike.
      if (slot > 1 && slot < 5) tint.offsetHSL((Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.12 - 0.04, (Math.random() - 0.5) * 0.08)
      return [tint.r, tint.g, tint.b, slot === 0 ? beard : slot === 1 ? 0.9 : 1]
    })
    ;(this.colours.image.data as Float32Array).set(row, who * SLOTS * 4)
    this.colours.needsUpdate = true
    return {
      who, outfit, height: (woman ? 0.97 : 1) * (0.94 + Math.random() * 0.1), barefoot: false,
      position: new THREE.Vector3(), yaw: 0, gait: 0, stride: Math.random(), idle: Math.random(),
    }
  }

  /** Keep someone's legs in time with the ground. */
  step(it: Figure, speed: number, dt: number) {
    it.gait = damp(it.gait, speed < 0.05 ? 0 : speed, 9, dt)
    const { low, short, far, share } = between(it.gait / it.height)
    const length = low ? short + (far - short) * share : far * Math.max(share, 0.25)
    it.stride = (it.stride + (dt * it.gait) / (length * it.height)) % 1
    it.idle = (it.idle + dt / 6) % 1
  }

  draw(figures: Iterable<Figure>, camera: THREE.Camera) {
    camera.updateMatrixWorld()
    this.view.setFromProjectionMatrix(MATRIX.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const levels of this.meshes.values()) for (const { mesh } of levels) mesh.count = 0
    for (const it of figures) {
      const away = it.position.distanceTo(camera.position)
      BALL.center.copy(it.position).y += 0.9
      BALL.radius = away < SHADOWS ? 6 : 1.2 // a long shadow can show when they do not
      if (!this.view.intersectsSphere(BALL)) continue
      const { mesh, a, b } = this.meshes.get(it.outfit)![WITHIN.findIndex((within) => away < within)]
      const n = mesh.count++
      FEET.copy(it.position)
      if (it.barefoot) FEET.y -= this.soles.get(it.outfit)! * it.height
      mesh.setMatrixAt(n, MATRIX.compose(FEET, TURN.setFromAxisAngle(UP, it.yaw), SIZE.setScalar(it.height)))
      const { slow, fast, share } = between(it.gait / it.height)
      const first = it.outfit.startsWith('woman') ? MOMENTS : 0
      const at = (clip: Clip): [number, number, number] => {
        const count = CLIPS[clip]
        const moment = (clip === 'idle' ? it.idle : it.stride) * count
        const whole = Math.floor(moment) % count
        return [first + STARTS[clip] + whole, first + STARTS[clip] + ((whole + 1) % count), moment - Math.floor(moment)]
      }
      a.setXYZW(n, ...at(slow), it.barefoot ? -1 - it.who : 1 + it.who)
      b.setXYZW(n, ...at(fast), share)
    }
    for (const levels of this.meshes.values()) {
      for (const { mesh, a, b } of levels) {
        mesh.visible = mesh.count > 0
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = a.needsUpdate = b.needsUpdate = true
      }
    }
  }
}

/** The two clips either side of a speed, and how much of the faster one there is. */
function between(speed: number) {
  let i = 1
  while (i < PACES.length - 1 && speed > PACES[i][1]) i++
  const [[slow, low, short], [fast, high, far]] = [PACES[i - 1], PACES[i]]
  return { slow, fast, low, high, short, far, share: clamp((speed - low) / (high - low), 0, 1) }
}

const [MATRIX, TURN, SIZE, FEET] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()]
const UP = new THREE.Vector3(0, 1, 0)
const BALL = new THREE.Sphere()
