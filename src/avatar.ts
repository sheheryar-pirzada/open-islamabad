/**
 * The player's own figure, put together from the choices made on the starting screen. The bodies,
 * everything they can wear, and how they move come from tools/build_person.py. Faces -z.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { POSES, Seating } from './astride.ts'
import { served } from './served.ts'

export const CHOICES = {
  body: { man: 'Man', woman: 'Woman' },
  skin: { fair: '#e2b08a', wheat: '#d39f74', tan: '#c48c60', brown: '#a5724a', deep: '#80553a', dark: '#5c3c2a' },
  glasses: { none: 'None', clear: 'Glasses', sun: 'Sunglasses' },
  hair: { short: 'Short', swept: 'Swept', curly: 'Curly', bob: 'Bob', long: 'Long', tail: 'Ponytail', bun: 'Bun', bald: 'Bald' },
  hairColour: { black: '#2b2422', brown: '#4a2f1e', chestnut: '#74431f', henna: '#8f3a14', grey: '#8b8a87', white: '#dcdad4' },
  beard: { none: 'None', stubble: 'Stubble', moustache: 'Moustache', short: 'Short beard', full: 'Full beard' },
  headwear: { none: 'None', topi: 'Topi', pakol: 'Pakol', sindhi: 'Sindhi topi', dupatta: 'Dupatta', hijab: 'Hijab', cap: 'Cap' },
  outfit: { shalwar: 'Shalwar kameez', kurta: 'Kurta and jeans', shirt: 'Shirt and trousers', tshirt: 'T-shirt and jeans' },
  top: {
    white: '#eeebe2', cream: '#d9c9a3', sky: '#8fb4cf', navy: '#22304f', green: '#1d6b48', maroon: '#6f1d2b',
    pink: '#d2668b', mustard: '#c9922b', grey: '#6d7277', black: '#1d1e21',
  },
  bottom: { match: 'match', white: '#eeebe2', denim: '#35507a', faded: '#7d97b5', khaki: '#a08a62', grey: '#4d5156', black: '#1d1e21' },
  over: { none: 'None', waistcoat: 'Waistcoat', shawl: 'Shawl' },
  extra: {
    black: '#1f2023', brown: '#5b4130', camel: '#a9824f', grey: '#73777b', navy: '#24345a', green: '#1c6a47',
    red: '#9c2430', pink: '#d77a9c', teal: '#1f7d80', white: '#ece9e0',
  },
} as const

export type Look = { [K in keyof typeof CHOICES]: string }

const PRESETS: Record<string, Look> = {
  man: {
    body: 'man', skin: 'tan', glasses: 'none', hair: 'short', hairColour: 'black', beard: 'short', headwear: 'none',
    outfit: 'shalwar', top: 'white', bottom: 'match', over: 'waistcoat', extra: 'black',
  },
  woman: {
    body: 'woman', skin: 'tan', glasses: 'none', hair: 'long', hairColour: 'black', beard: 'none', headwear: 'none',
    outfit: 'shalwar', top: 'green', bottom: 'white', over: 'shawl', extra: 'pink',
  },
}
export const DEFAULT_LOOK = PRESETS.man

/** What may be chosen, given the rest. */
export function allowed(look: Look, key: keyof Look): string[] {
  const all = Object.keys(CHOICES[key])
  const woman = look.body === 'woman'
  if (key === 'headwear') return all.filter((it) => !(woman ? ['topi', 'pakol', 'sindhi'] : ['dupatta', 'hijab']).includes(it))
  if (key === 'beard') return woman ? ['none'] : all
  if (key === 'bottom') return look.outfit === 'shalwar' ? all : all.filter((it) => it !== 'match')
  return all
}

/** The nearest look that makes sense, from anything: an old save, or a change of one part. */
export function mend(value: unknown): Look {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const preset = PRESETS[raw.body === 'woman' ? 'woman' : 'man']
  const look = { ...preset }
  for (const key of Object.keys(CHOICES) as (keyof Look)[]) {
    const wish = raw[key]
    if (typeof wish === 'string' && Object.hasOwn(CHOICES[key], wish)) look[key] = wish
  }
  for (const key of ['headwear', 'beard'] as const) if (!allowed(look, key).includes(look[key])) look[key] = 'none'
  if (!allowed(look, 'bottom').includes(look.bottom)) look.bottom = look.outfit === 'shirt' ? 'khaki' : 'denim'
  return look
}

/** The same person in the other body, with hair and clothes to suit. */
export function swapBody(look: Look, body: string): Look {
  const { skin, hairColour, glasses } = look
  return { ...PRESETS[body === 'woman' ? 'woman' : 'man'], skin, hairColour, glasses }
}

export function randomLook(): Look {
  const one = (list: string[]) => list[Math.floor(Math.random() * list.length)]
  const look = { ...PRESETS[one(['man', 'woman'])] }
  for (const key of ['skin', 'hair', 'hairColour', 'beard', 'outfit', 'top', 'over', 'extra'] as const) look[key] = one(allowed(look, key))
  if (Math.random() < 0.6) look.hairColour = 'black'
  if (look.body === 'woman' && ['short', 'bald'].includes(look.hair)) look.hair = 'long'
  if (look.body === 'man' && !['short', 'swept', 'curly', 'bald'].includes(look.hair)) look.hair = 'swept'
  look.bottom = one(allowed(look, 'bottom'))
  look.headwear = Math.random() < 0.4 ? one(allowed(look, 'headwear')) : 'none'
  look.glasses = Math.random() < 0.3 ? one(['clear', 'sun']) : 'none'
  return mend(look)
}

// --- what comes from Blender -------------------------------------------------------------

/** A body, with every piece that fits it. Pieces are only copied from, never drawn. */
interface Kit {
  root: THREE.Object3D
  parts: Map<string, THREE.SkinnedMesh>
  clips: Map<string, THREE.AnimationClip>
  /** How thick each kind of sole is. */
  soles: Record<string, number>
}

const kits = new Map<string, Promise<Kit>>()

function kit(body: string): Promise<Kit> {
  let found = kits.get(body)
  if (!found) {
    found = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(served(`models/${body}.glb`)).then(({ scene, animations }) => {
      const parts = new Map<string, THREE.SkinnedMesh>()
      let soles = {}
      scene.traverse((it) => {
        if (it instanceof THREE.SkinnedMesh) parts.set(it.name.slice(body.length + 1), it)
        if (it.userData.soles) soles = it.userData.soles
      })
      for (const part of parts.values()) part.removeFromParent()
      return { root: scene, parts, clips: new Map(animations.map((clip) => [clip.name, clip])), soles }
    })
    // A lost connection should not last for good.
    found.catch(() => kits.delete(body))
    kits.set(body, found)
  }
  return found
}

const textures = new Map<string, THREE.Texture>()

function texture(name: string, colour = true): THREE.Texture {
  let found = textures.get(name)
  if (!found) {
    found = new THREE.TextureLoader().load(served(`models/person/${name}.webp`))
    found.flipY = false
    found.wrapS = found.wrapT = THREE.RepeatWrapping
    found.anisotropy = 8
    if (colour) found.colorSpace = THREE.SRGBColorSpace
    textures.set(name, found)
  }
  return found
}

/** The textures are light and dark about a middle shade, so a colour is made up for that. */
const over = (colour: string, middle: number) => new THREE.Color(colour).multiplyScalar(1 / new THREE.Color().setRGB(middle, 0, 0, THREE.SRGBColorSpace).r)
const mix = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()

// --- the figure ------------------------------------------------------------------------

const { clamp, damp } = THREE.MathUtils

/** The clips for getting about, slowest first: metres a second, and metres a stride. They match GAITS in tools/person_motion.py. */
const PACES: [clip: string, speed: number, stride: number][] = [['idle', 0, 0], ['stroll', 1.1, 1.1 * 1.14], ['walk', 2, 2 * 0.86], ['jog', 4, 4 * 0.7], ['run', 7, 7 * 0.6]]

/** How many seconds before a foot lands to say so: the time a recorded step takes to come down, and a little for the speakers. */
const HERALD = 0.06

const SHOES = new Set(['chappal', 'chappal-sole', 'shoes', 'trainers'])

interface Limb { upper: THREE.Bone; fore: THREE.Bone; hand: THREE.Bone }

export class Person {
  group = new THREE.Group()
  private figure = new THREE.Group()
  private worn: THREE.SkinnedMesh[] = []
  private unshod = false
  /** How thick the soles of their shoes are. */
  private sole = 0
  private look: Look
  private body = ''
  private mixer: THREE.AnimationMixer | null = null
  private actions = new Map<string, THREE.AnimationAction>()
  private bones = new Map<string, THREE.Bone>()
  private arms: Limb[] = []
  /** How the clip alone last had the arms, for `hang`. */
  private hung: THREE.Quaternion[] = []
  /** The middle of the hips above the feet, as modelled. */
  private hips = new THREE.Vector3()
  private stride = 0 // how far through one, from 0 to 1
  /** Which foot is about to land in this frame: -1 for the left, 1 for the right, or neither. */
  tread: -1 | 0 | 1 = 0
  private foot = 0
  private speed = 0
  private aloft = 0
  private clock = 0
  private seated: [THREE.Vector3, THREE.Vector3[]] | null = null
  /** On a motorbike, and how they sat down on it. */
  private riding: [THREE.Matrix4, number, number] | null = null
  private astride: Seating | null = null

  constructor(look: Look = DEFAULT_LOOK) {
    this.look = mend(look)
    this.group.add(this.figure)
  }

  /** Change into another look, as soon as it is here. */
  async wear(choice: Look) {
    const look = this.look = mend(choice)
    const found = await kit(look.body)
    if (this.look !== look) return // changed again meanwhile
    if (this.body !== look.body) this.embody(found, look.body)
    this.undress()
    this.dress(look, found)
    if (this.seated) this.sit(...this.seated)
    this.astride = null // in other shoes
    if (this.riding) this.ride(...this.riding)
  }

  /** Whether their shoes are off. */
  get barefoot() {
    return this.unshod
  }

  set barefoot(off: boolean) {
    if (off === this.unshod) return
    this.unshod = off
    this.shoe()
  }

  /** Shoes on or off. Feet only show in sandals, or in nothing. */
  private shoe() {
    const sandals = this.worn.some((it) => it.name === 'chappal')
    for (const mesh of this.worn) {
      if (SHOES.has(mesh.name)) mesh.visible = !this.unshod
      if (mesh.name === 'skin-feet') mesh.visible = this.unshod || sandals
    }
    this.figure.position.y = this.unshod ? 0 : this.sole
  }

  private undress() {
    for (const mesh of this.worn) {
      mesh.removeFromParent()
      mesh.skeleton.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
    this.worn = []
  }

  dispose() {
    this.undress()
    this.mixer?.stopAllAction()
  }

  /** Take on a man's or a woman's bones. */
  private embody({ root, clips }: Kit, body: string) {
    this.dispose()
    this.body = body
    this.figure.clear()
    this.bones.clear()
    this.actions.clear()
    this.hung = []
    const copy = root.clone()
    copy.traverse((it) => {
      if (it instanceof THREE.Bone) this.bones.set(it.name, it)
    })
    const bone = (name: string) => this.bones.get(name)!
    this.arms = ['l', 'r'].map((side) => ({ upper: bone(`upperarm_${side}`), fore: bone(`lowerarm_${side}`), hand: bone(`hand_${side}`) }))
    // Measured before it joins the figure, which may be in a car somewhere.
    const at = (name: string) => bone(name).getWorldPosition(new THREE.Vector3())
    this.hips.addVectors(at('thigh_l'), at('thigh_r')).multiplyScalar(0.5)
    this.figure.add(copy)
    this.mixer = new THREE.AnimationMixer(copy)
    for (const [name, clip] of clips) {
      const action = this.mixer.clipAction(clip)
      action.play()
      action.paused = true
      action.setEffectiveWeight(name === 'idle' ? 1 : 0)
      this.actions.set(name, action)
    }
    this.mixer.update(0)
  }

  private add(from: Kit, name: string, material: THREE.Material, run?: [number, number]) {
    const part = from.parts.get(name)
    if (!part) return
    let { geometry } = part
    if (run) {
      // The same points, but only some of the faces.
      const whole = geometry
      geometry = new THREE.BufferGeometry()
      Object.assign(geometry.attributes, whole.attributes)
      geometry.setIndex(whole.index)
      geometry.setDrawRange(...run)
    }
    const mesh = new THREE.SkinnedMesh(geometry, material)
    mesh.name = name
    mesh.position.copy(part.position)
    mesh.quaternion.copy(part.quaternion)
    mesh.scale.copy(part.scale)
    mesh.bind(new THREE.Skeleton(part.skeleton.bones.map((it) => this.bones.get(it.name)!), part.skeleton.boneInverses), part.bindMatrix)
    mesh.castShadow = !material.transparent
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    this.figure.children[0].add(mesh)
    this.worn.push(mesh)
  }

  private dress(look: Look, from: Kit) {
    const { body, outfit } = look
    const top = CHOICES.top[look.top as 'white']
    const bottom = look.bottom === 'match' ? top : CHOICES.bottom[look.bottom as 'white']
    const extra = CHOICES.extra[look.extra as 'black']
    const hair = CHOICES.hairColour[look.hairColour as 'black']
    const long = outfit === 'shalwar' || outfit === 'kurta'
    const bright = new THREE.Color(top).getHSL({ h: 0, s: 0, l: 0 }).l > 0.4
    const trim = mix(top, bright ? '#4a4336' : '#e3c98a', 0.45)
    const add = (name: string, material: THREE.Material, run?: [number, number]) => this.add(from, name, material, run)

    const skin = () => skinned(look, hair)
    add('skin-head', skin(), look.headwear === 'hijab' ? from.parts.get('skin-head')?.userData.hijab : undefined)
    add('skin-hands', skin())
    if (outfit === 'tshirt') add('skin-arms', skin())
    add('eyes', new THREE.MeshStandardMaterial({ map: texture('eyes'), roughness: 0.12, alphaTest: 0.5 }))
    const grey = look.hairColour === 'white' || look.hairColour === 'grey'
    add('brows', wisps(`brows-${body}`, grey ? hair : mix(hair, '#17130f', 0.5)))
    add('lashes', wisps(`lashes-${body}`, '#120c09'))

    if (long) {
      add('kameez', cloth(top, 'folds'))
      if (body === 'woman') add('kameez-trim', cloth(trim))
      else add('buttons', cloth(trim))
    } else if (outfit === 'shirt') {
      add('shirt', cloth(top, 'folds'))
      add('shirt-buttons', cloth(trim))
    } else add('tee', cloth(top))
    if (outfit === 'shalwar') add('shalwar', cloth(bottom))
    else add('jeans', cloth(bottom, outfit === 'shirt' ? 'folds' : 'denim'))
    const shoe = long ? 'chappal' : outfit === 'shirt' ? 'shoes' : 'trainers'
    add('skin-feet', skin())
    const leather = body === 'woman' ? '#8a5a2b' : '#5a3822'
    if (long) {
      add('chappal', new THREE.MeshStandardMaterial({ color: leather, roughness: 0.5, side: THREE.DoubleSide }))
      add('chappal-sole', new THREE.MeshStandardMaterial({ color: mix(leather, '#c79a63', 0.35), vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }))
    } else {
      const shiny = shoe === 'shoes'
      add(shoe, new THREE.MeshStandardMaterial({ map: texture(shoe), color: shiny ? over('#4a2c1b', 0.5) : '#ffffff', roughness: shiny ? 0.42 : 0.7, side: THREE.DoubleSide }))
    }
    this.sole = from.soles[shoe] ?? 0
    this.shoe()

    if (look.over === 'waistcoat') {
      add('waistcoat', cloth(extra))
      add('waistcoat-buttons', new THREE.MeshStandardMaterial({ color: '#c9a35a', roughness: 0.35, metalness: 0.3 }))
    }
    if (look.over === 'shawl' && look.headwear !== 'dupatta') add('shawl', cloth(extra))

    if (look.beard !== 'none' && look.beard !== 'stubble') add(`beard-${look.beard}`, new THREE.MeshStandardMaterial({ color: hair, vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }))
    const { headwear } = look
    if (look.hair !== 'bald' && headwear !== 'hijab') {
      const name = `hair-${look.hair}`
      const runs = from.parts.get(name)?.userData as Record<string, [number, number]> | undefined
      const sheet = { bob: 'long', bun: 'tail' }[look.hair] ?? look.hair
      add(name, new THREE.MeshStandardMaterial({ map: texture(`hair-${sheet}`), color: over(hair, 0.5), roughness: 0.72, side: THREE.DoubleSide, alphaTest: 0.42 }),
        headwear === 'none' ? undefined : runs?.[headwear === 'dupatta' ? 'dupatta' : 'hat'])
    }
    if (headwear === 'sindhi') add('sindhi', new THREE.MeshStandardMaterial({ map: texture('sindhi'), roughness: 0.8, side: THREE.DoubleSide }))
    else if (headwear !== 'none') add(headwear, cloth({ topi: '#f1eee6', pakol: '#84694b' }[headwear] ?? extra))
    if (look.glasses !== 'none') {
      const dark = look.glasses === 'sun'
      add('glasses', new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.3 }))
      add('lenses', new THREE.MeshStandardMaterial({
        color: dark ? '#0c0e10' : '#dfeaf0', roughness: 0.08, side: THREE.DoubleSide, transparent: true, opacity: dark ? 0.93 : 0.16, depthWrite: false,
      }))
    }
  }

  // --- moving ---------------------------------------------------------------------------

  /** Set how much of each clip there is, and how far through it is, from 0 to 1. */
  private play(mixed: Record<string, [weight: number, at: number]>) {
    for (const [name, action] of this.actions) {
      const [weight, at] = mixed[name] ?? [0, 0]
      action.enabled = true
      action.setEffectiveWeight(weight)
      action.time = (at % 1) * action.getClip().duration
    }
    this.mixer?.update(0)
  }

  /** On foot, at some metres a second. The feet keep pace with the ground. */
  move(dt: number, speed: number, airborne: boolean) {
    this.seated = null
    this.clock += dt
    this.speed = damp(this.speed, speed < 0.05 ? 0 : speed, 12, dt)
    this.aloft = damp(this.aloft, Number(airborne), airborne ? 9 : 14, dt)
    let i = 1
    while (i < PACES.length - 1 && this.speed > PACES[i][1]) i++
    const [[slow, low, short], [fast, high, far]] = [PACES[i - 1], PACES[i]]
    const share = clamp((this.speed - low) / (high - low), 0, 1)
    // From standing the steps grow, but do not come any faster.
    const length = short ? short + (far - short) * share : far * Math.max(share, 0.25)
    this.stride = (this.stride + (dt * this.speed) / length) % 1
    // The left foot lands as a stride begins and the right one halfway. Slowing down may put a landing off, but it is not told twice.
    const halves = (this.stride + (HERALD * this.speed) / length) * 2
    const foot = Math.floor(halves) % 2
    this.tread = 0
    if (foot !== this.foot && halves % 1 < 0.5) {
      this.foot = foot
      this.tread = foot ? 1 : -1
    }
    const ground = 1 - this.aloft
    const at = (name: string) => (name === 'idle' ? this.clock / 6 : this.stride)
    this.play({ [slow]: [(1 - share) * ground, at(slow)], [fast]: [share * ground, at(fast)], air: [this.aloft, this.clock / 1.33] })
  }

  /** Sitting back in a harness, holding the brake lines. Each hand is pulled down from 0 to 1. */
  hang(left: number, right: number) {
    this.seated = null
    // The mixer leaves a bone alone when its clip has not moved it, so take back the last turn, or they would add up.
    const bones = this.arms.flatMap(({ upper, fore }) => [upper, fore])
    if (this.hung.length) bones.forEach((bone, i) => bone.quaternion.copy(this.hung[i]))
    this.play({ hang: [1, performance.now() / 3000] })
    this.hung = bones.map((bone) => bone.quaternion.clone())
    this.group.rotation.x = 0
    this.arms.forEach(({ upper, fore }, i) => {
      const down = i ? right : left
      this.turn(upper, new THREE.Vector3(0, 0, 1), i ? -0.17 : 0.17) // hands as far apart as the straps they hold on to
      this.turn(upper, new THREE.Vector3(1, 0, 0), -0.55 * down)
      this.turn(fore, new THREE.Vector3(1, 0, 0), 0.5 * down)
    })
  }

  /** Where a bone is now, beside the figure's parts. Nothing until they are here. */
  joint(name: string): THREE.Vector3 | null {
    const bone = this.bones.get(name)
    return bone ? this.group.worldToLocal(bone.getWorldPosition(new THREE.Vector3())) : null
  }

  /** Turn a bone about an axis of the whole figure. */
  private turn(bone: THREE.Bone, axis: THREE.Vector3, angle: number) {
    const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion())
    const local = axis.clone().applyQuaternion(this.figure.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(parent.invert())
    bone.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(local, angle))
  }

  /** At the wheel: `hips` is where to sit, and `hands` where to hold on, left first. Both are beside `group`. */
  sit(hips: THREE.Vector3, hands: THREE.Vector3[]) {
    this.seated = [hips, hands]
    const { group, figure } = this
    group.rotation.set(0, 0, 0)
    group.position.copy(hips).sub(this.hips.clone().add(figure.position).multiplyScalar(group.scale.x))
    if (!this.mixer) return
    this.play({ sit: [1, 0] })
    group.updateWorldMatrix(true, true)
    const at = (it: THREE.Object3D) => it.getWorldPosition(new THREE.Vector3())
    this.arms.forEach(({ upper, fore, hand }, i) => {
      // The wrist stops short of the rim, for the hand to reach it.
      const [shoulder, elbow, wrist] = [at(upper), at(fore), at(hand)]
      const world = group.parent ? hands[i].clone().applyMatrix4(group.parent.matrixWorld) : hands[i].clone()
      const goal = world.sub(shoulder)
      goal.setLength(Math.max(goal.length() - 0.085, 0.1))
      const [a, b] = [shoulder.distanceTo(elbow), elbow.distanceTo(wrist)]
      const far = clamp(goal.length(), Math.abs(a - b) + 0.01, a + b - 0.004)
      goal.setLength(far)
      const out = new THREE.Vector3((i ? 1 : -1) * 0.55, -1, 0.1).transformDirection(group.matrixWorld)
      const along = goal.clone().normalize()
      const drop = out.addScaledVector(along, -out.dot(along)).normalize()
      const angle = Math.acos(clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1))
      const bent = along.clone().multiplyScalar(Math.cos(angle) * a).addScaledVector(drop, Math.sin(angle) * a)
      point(upper, elbow.sub(shoulder), bent)
      upper.updateWorldMatrix(false, true)
      point(fore, at(hand).sub(at(fore)), shoulder.clone().add(goal).sub(at(fore)))
      fore.updateWorldMatrix(false, true)
    })
  }

  /** On a motorbike that `group` stands beside, holding its bars. The rest is as for `Seating.steer`. */
  ride(bars: THREE.Matrix4, foot: number, lean: number) {
    this.riding = [bars, foot, lean]
    if (!this.mixer) return
    const { group } = this
    // Worked out as if it stood in the middle of the world, facing north.
    const { parent } = group
    group.parent = null
    if (!this.astride) {
      group.position.set(0, 0, 0)
      group.rotation.set(0, 0, 0)
      this.play({ sit: [1, 0] })
      group.updateMatrixWorld(true)
      this.astride = new Seating(this.bones)
      this.astride.sit(POSES.ride)
    } else group.updateMatrixWorld(true)
    this.astride.steer(bars, foot, lean)
    group.parent = parent
  }
}

/** Swing a bone so that what lay one way from it, in the world, lies another. */
function point(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3) {
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion())
  const swing = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize())
  bone.quaternion.premultiply(parent).premultiply(swing).premultiply(parent.invert())
}

// --- materials -------------------------------------------------------------------------------

/** Skin, with the roots of the hair and beard showing through it. Where those are is in its colours. */
function skinned(look: Look, hair: string): THREE.Material {
  const woman = look.body === 'woman'
  const skin = CHOICES.skin[look.skin as 'tan']
  const material = new THREE.MeshStandardMaterial({ map: texture(`skin-${look.body}`), color: over(skin, 0.8), roughness: 0.6, vertexColors: true })
  const uniforms = {
    roots: { value: new THREE.Color(mix(skin, hair, 0.82)) },
    scalp: { value: look.hair === 'bald' ? (woman ? 0 : 0.12) : 0.9 },
    beard: { value: { none: 0, stubble: 0.5, moustache: 0.1, short: 0.85, full: 0.85 }[look.beard] ?? 0 },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 roots; uniform float scalp; uniform float beard;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(diffuseColor.rgb, roots, max(vColor.r * scalp, vColor.g * beard));')
  }
  return material
}

/** Cloth, darker in its folds. `kind` says which of the finer textures it has. */
function cloth(colour: string, kind: 'plain' | 'folds' | 'denim' = 'plain'): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ color: colour, vertexColors: true, roughness: 0.88, side: THREE.DoubleSide })
  if (kind === 'plain') return material
  material.normalMap = texture('cloth-normal', false)
  material.normalScale.set(0.9, -0.9)
  const detail = { value: texture('cloth', false) }
  const wash = kind === 'denim' ? 'clamp(pow(fold.g * 2.0, 1.5), 0.45, 2.2)' : '1.0'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detail = detail
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D detail;')
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec4 fold = texture2D(detail, vNormalMapUv);\ndiffuseColor.rgb *= mix(0.55, 1.0, fold.r) * ${wash};`)
  }
  material.customProgramCacheKey = () => `cloth ${kind}`
  return material
}

/** Brows and lashes lie on the skin. */
function wisps(name: string, colour: string): THREE.Material {
  const map = texture(name)
  const material = new THREE.MeshStandardMaterial({ map, color: colour, roughness: 0.9, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  // Only the shape comes from the texture.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a *= texture2D(map, vMapUv).a;')
  }
  return material
}
