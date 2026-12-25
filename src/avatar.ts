/**
 * The player's own figure, put together from the choices made on the starting screen. The bodies,
 * everything they can wear, and how they move come from tools/build_person.py. Faces -z.
 */
import * as THREE from 'three'
import { POSES, Seating } from './astride.ts'
import { locks, skinned, unpacked, type Dye } from './hair.ts'
import { loadModel } from './load.ts'
import { served } from './served.ts'

export const CHOICES = {
  body: { man: 'Man', woman: 'Woman' },
  skin: { fair: '#e2b08a', wheat: '#d39f74', tan: '#c48c60', brown: '#a5724a', deep: '#80553a', dark: '#5c3c2a' },
  glasses: { none: 'None', clear: 'Glasses', sun: 'Sunglasses' },
  hair: {
    bald: 'Bald', buzz: 'Buzz cut', short: 'Side parting', crop: 'Crop', quiff: 'Quiff', swept: 'Swept back', curly: 'Curly', wavy: 'Wavy',
    bob: 'Bob', long: 'Long', tail: 'Ponytail', bun: 'Bun', braid: 'Plait',
  },
  hairLength: { short: 'Shorter', medium: 'Medium', long: 'Longer' },
  hairColour: {
    black: '#1c1715', dark: '#2d221c', brown: '#453325', chestnut: '#63402a', auburn: '#6b3320', henna: '#96400f', honey: '#96683a', grey: '#8b8a87', white: '#dcdad4',
  },
  grey: { none: 'None', touch: 'A touch', some: 'Some', half: 'Half' },
  beard: { none: 'Clean shaven', stubble: 'Stubble', goatee: 'Goatee', boxed: 'Trimmed', full: 'Full' },
  beardLength: { close: 'Close', medium: 'Medium', long: 'Long', flowing: 'Very long' },
  moustache: { none: 'None', thin: 'Pencil', chevron: 'Natural', walrus: 'Thick', horseshoe: 'Horseshoe', handlebar: 'Handlebar' },
  beardColour: { match: 'match', black: '#1c1715', dark: '#2d221c', brown: '#453325', henna: '#a3440c', grey: '#8b8a87', white: '#dcdad4' },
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
    body: 'man', skin: 'tan', glasses: 'none', hair: 'short', hairLength: 'medium', hairColour: 'black', grey: 'none',
    beard: 'boxed', beardLength: 'close', moustache: 'chevron', beardColour: 'match', headwear: 'none',
    outfit: 'shalwar', top: 'white', bottom: 'match', over: 'waistcoat', extra: 'black',
  },
  woman: {
    body: 'woman', skin: 'tan', glasses: 'none', hair: 'long', hairLength: 'medium', hairColour: 'black', grey: 'none',
    beard: 'none', beardLength: 'close', moustache: 'none', beardColour: 'match', headwear: 'none',
    outfit: 'shalwar', top: 'green', bottom: 'white', over: 'shawl', extra: 'pink',
  },
}
export const DEFAULT_LOOK = PRESETS.man

/** Beards that are more than a shadow, and hair that may be longer or shorter. */
const GROWN = new Set(['goatee', 'boxed', 'full'])
const VARIED = new Set(['short', 'crop', 'quiff', 'swept', 'curly', 'wavy', 'bob', 'long', 'tail', 'braid'])
/** What a beard was called when it came with a moustache. */
const BEFORE: Record<string, Partial<Look>> = {
  moustache: { beard: 'none', moustache: 'chevron' }, short: { beard: 'boxed', moustache: 'chevron' }, full: { beard: 'full', beardLength: 'medium', moustache: 'chevron' },
}

/** What may be chosen, given the rest. */
export function allowed(look: Look, key: keyof Look): string[] {
  const all = Object.keys(CHOICES[key])
  const woman = look.body === 'woman'
  if (key === 'headwear') return all.filter((it) => !(woman ? ['topi', 'pakol', 'sindhi'] : ['dupatta', 'hijab']).includes(it))
  if (key === 'beard' || key === 'moustache') return woman ? ['none'] : all
  if (key === 'bottom') return look.outfit === 'shalwar' ? all : all.filter((it) => it !== 'match')
  return all
}

/** Whether a choice makes any difference, given the rest. */
export function matters(look: Look, key: keyof Look): boolean {
  const bearded = look.beard !== 'none' || look.moustache !== 'none'
  if (key === 'beard' || key === 'moustache') return look.body === 'man'
  if (key === 'beardLength') return GROWN.has(look.beard)
  if (key === 'beardColour') return bearded
  if (key === 'hairLength') return VARIED.has(look.hair) && look.headwear !== 'hijab'
  if (key === 'grey') return look.hairColour !== 'white'
  return true
}

/** The nearest look that makes sense, from anything: an old save, or a change of one part. */
export function mend(value: unknown): Look {
  let raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  if (typeof raw.beard === 'string' && raw.moustache === undefined) raw = { moustache: 'none', ...raw, ...(Object.hasOwn(BEFORE, raw.beard) ? BEFORE[raw.beard] : {}) }
  const preset = PRESETS[raw.body === 'woman' ? 'woman' : 'man']
  const look = { ...preset }
  for (const key of Object.keys(CHOICES) as (keyof Look)[]) {
    const wish = raw[key]
    if (typeof wish === 'string' && Object.hasOwn(CHOICES[key], wish)) look[key] = wish
  }
  for (const key of ['headwear', 'beard', 'moustache'] as const) if (!allowed(look, key).includes(look[key])) look[key] = 'none'
  if (!allowed(look, 'bottom').includes(look.bottom)) look.bottom = look.outfit === 'shirt' ? 'khaki' : 'denim'
  return look
}

/** The same person in the other body, with hair and clothes to suit. */
export function swapBody(look: Look, body: string): Look {
  const { skin, hairColour, grey, glasses } = look
  return { ...PRESETS[body === 'woman' ? 'woman' : 'man'], skin, hairColour, grey, glasses }
}

export function randomLook(): Look {
  const one = (list: string[]) => list[Math.floor(Math.random() * list.length)]
  const look = { ...PRESETS[one(['man', 'woman'])] }
  for (const key of ['skin', 'hair', 'hairLength', 'hairColour', 'beard', 'beardLength', 'moustache', 'outfit', 'top', 'over', 'extra'] as const) look[key] = one(allowed(look, key))
  if (Math.random() < 0.6) look.hairColour = 'black'
  if (look.body === 'woman' && !['curly', 'wavy', 'bob', 'long', 'tail', 'bun', 'braid'].includes(look.hair)) look.hair = one(['long', 'braid', 'wavy'])
  if (look.body === 'man' && ['bob', 'long', 'tail', 'bun', 'braid'].includes(look.hair)) look.hair = one(['short', 'crop', 'quiff', 'swept'])
  look.grey = Math.random() < 0.2 ? one(['touch', 'some', 'half']) : 'none'
  if (look.beardLength === 'flowing' && look.beard !== 'full') look.beardLength = 'medium'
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
  /** How high the eyes are. */
  eyes: number
  /** Where hair grows on the picture of the skin. */
  growth: Record<string, number[]>
}

const fetched = new Map<string, Promise<unknown>>()

/** Fetch something once. A lost connection should not last for good. */
function once<T>(name: string, make: () => Promise<T>): Promise<T> {
  let found = fetched.get(name) as Promise<T> | undefined
  if (!found) {
    found = make()
    found.catch(() => fetched.delete(name))
    fetched.set(name, found)
  }
  return found
}

function sorted(scene: THREE.Object3D, body: string): Map<string, THREE.SkinnedMesh> {
  const parts = new Map<string, THREE.SkinnedMesh>()
  scene.updateMatrixWorld(true)
  scene.traverse((it) => {
    if (it instanceof THREE.SkinnedMesh) parts.set(it.name.slice(body.length + 1), it)
  })
  return parts
}

const kit = (body: string) => once(body, async (): Promise<Kit> => {
  const { scene, animations } = await loadModel(body)
  const parts = sorted(scene, body)
  let notes = {} as Pick<Kit, 'soles' | 'eyes' | 'growth'>
  scene.traverse((it) => {
    if (it.userData.soles) notes = it.userData as typeof notes
  })
  for (const part of parts.values()) part.removeFromParent()
  return { root: scene, parts, clips: new Map(animations.map((clip) => [clip.name, clip])), soles: notes.soles, eyes: notes.eyes, growth: notes.growth }
})

/** One style of hair, beard or moustache. Without it they can still go about, only barer. */
const style = (body: string, name: string) => once(`${body}/${name}`, async () => sorted((await loadModel(`${body}/${name}`)).scene, body))
  .catch((error) => {
    console.warn(error)
    return new Map<string, THREE.SkinnedMesh>()
  })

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
const PACES: [clip: string, speed: number, stride: number][] = [['idle', 0, 0], ['stroll', 1.1, 1.1 * 1.14], ['walk', 2.2, 2.2 * 0.84], ['jog', 4, 4 * 0.7], ['run', 7, 7 * 0.6]]

/** How many seconds before a foot lands to say so: the time a recorded step takes to come down, and a little for the speakers. */
const HERALD = 0.06

/** How far each style is from its shortest shape to its longest. */
const LENGTHS = { short: 0, medium: 0.48, long: 1 }
const BEARDS = { close: 0, medium: 0.3, long: 0.65, flowing: 1 }
const GREYING = { none: 0, touch: 0.42, some: 0.68, half: 0.92 }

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
  /** Which way they faced and how fast they went a moment ago, and how that has them leaning: over to the left, and back. */
  private faced: number | null = null
  private last = 0
  private lean = new THREE.Vector2()
  /** How far the ends of long hair are swung, in the world, and as seen from the figure with how fast that changes. */
  private sway = { value: new THREE.Vector3() }
  private swing = new THREE.Vector2()
  private swinging = new THREE.Vector2()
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
    const names = [look.hair !== 'bald' && look.headwear !== 'hijab' && `hair-${look.hair}`, GROWN.has(look.beard) && `beard-${look.beard}`, look.moustache !== 'none' && `moustache-${look.moustache}`]
    const [body, ...styles] = await Promise.all([kit(look.body), ...names.filter((it) => it !== false).map((name) => style(look.body, name))])
    if (this.look !== look) return // changed again meanwhile
    const found = { ...body, parts: new Map([body.parts, ...styles].flatMap((parts) => [...parts])) }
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

  private add(from: Kit, name: string, material: THREE.Material, run?: [number, number], far = 0) {
    const part = from.parts.get(name)
    if (!part) return
    let { geometry } = part
    if (run) {
      // The same points, but only some of the faces.
      const whole = geometry
      geometry = new THREE.BufferGeometry()
      Object.assign(geometry.attributes, whole.attributes)
      Object.assign(geometry.morphAttributes, whole.morphAttributes)
      geometry.morphTargetsRelative = whole.morphTargetsRelative
      geometry.setIndex(whole.index)
      geometry.setDrawRange(...run)
    }
    const mesh = new THREE.SkinnedMesh(geometry, material)
    mesh.name = name
    // A cap has a fuller shape as well, for the crowd.
    const long = part.morphTargetDictionary?.long
    mesh.morphTargetInfluences?.fill(0)
    if (long !== undefined) mesh.morphTargetInfluences![long] = far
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
    const dye: Dye = { colour: CHOICES.hairColour[look.hairColour as 'black'], grey: GREYING[look.grey as 'none'] }
    const hair = dye.colour
    const beard: Dye = look.beardColour === 'match' ? dye : { colour: CHOICES.beardColour[look.beardColour as 'black'], grey: 0 }
    const long = outfit === 'shalwar' || outfit === 'kurta'
    const bright = new THREE.Color(top).getHSL({ h: 0, s: 0, l: 0 }).l > 0.4
    const trim = mix(top, bright ? '#4a4336' : '#e3c98a', 0.45)
    const add = (name: string, material: THREE.Material, run?: [number, number]) => this.add(from, name, material, run)

    const tone = CHOICES.skin[look.skin as 'tan']
    const skin = () => new THREE.MeshStandardMaterial({ map: texture(`skin-${body}`), color: over(tone, 0.8), roughness: 0.6 })
    const shaved = look.beard === 'stubble' ? 0.45 : 0.04
    const head = skinned(texture(`skin-${body}`), over(tone, 0.8), {
      picture: texture(`growth-${body}`, false), stubble: texture('stubble', false), spots: from.growth,
      scalp: [look.hair === 'bald' ? (body === 'woman' ? 0 : 0.16) : look.hair === 'buzz' ? 0.86 : 0.95, mix(tone, hair, 0.93)],
      beard: [look.beard in from.growth ? look.beard : 'stubble', body === 'woman' ? 0 : GROWN.has(look.beard) ? 0.86 : shaved, mix(tone, beard.colour, 0.92)],
      moustache: [look.moustache in from.growth ? look.moustache : 'chevron', body === 'woman' ? 0 : look.moustache !== 'none' ? 0.85 : 0],
    })
    add('skin-head', head, look.headwear === 'hijab' ? from.parts.get('skin-head')?.userData.hijab : undefined)
    add('skin-hands', skin())
    if (outfit === 'tshirt') add('skin-arms', skin())
    add('eyes', new THREE.MeshStandardMaterial({ map: texture('eyes'), roughness: 0.12, alphaTest: 0.5 }))
    const grey = look.hairColour === 'white' || look.hairColour === 'grey' || look.grey === 'half'
    add('brows', wisps(`brows-${body}`, grey ? mix(hair, '#8b8a87', 0.4) : mix(hair, '#17130f', 0.5)))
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

    const strands = texture('strands', false)
    const { headwear } = look
    /** Locks, and what they grow over. Only what shows from under a hat, or in front of a dupatta. */
    const grow = (name: string, colours: Dye, far: number, bearded = false) => {
      const part = from.parts.get(name)
      if (!part) return
      const run = (part.userData as Record<string, [number, number]>)[headwear === 'dupatta' ? 'dupatta' : 'hat']
      this.add(from, name, locks(strands, colours, unpacked(part), headwear === 'dupatta' ? { value: new THREE.Vector3() } : this.sway, from.eyes - 0.09, bearded), bearded || headwear === 'none' ? undefined : run, far)
    }
    if (look.hair !== 'buzz') grow(`cap-${look.hair}`, dye, LENGTHS[look.hairLength as 'medium']) // which is short enough for skin to show
    grow(`hair-${look.hair}`, dye, LENGTHS[look.hairLength as 'medium'])
    grow(`beard-${look.beard}`, beard, BEARDS[look.beardLength as 'medium'], true)
    grow(`moustache-${look.moustache}`, beard, 0, true)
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
    this.balance(dt, speed, airborne)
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

  /** Lean into bends, and into speeding up and slowing down. Long hair lags behind. */
  private balance(dt: number, speed: number, airborne: boolean) {
    const yaw = this.group.rotation.y
    const turned = this.faced === null || dt <= 0 ? 0 : Math.atan2(Math.sin(yaw - this.faced), Math.cos(yaw - this.faced)) / dt
    const gained = dt > 0 ? (speed - this.last) / dt : 0
    this.faced = yaw
    this.last = speed
    const { lean, swing, swinging } = this
    const still = airborne ? 0 : 1
    lean.x = damp(lean.x, clamp((turned * speed) / 9.8 * 0.5, -0.2, 0.2) * still, 7, dt)
    lean.y = damp(lean.y, clamp(gained * -0.016, -0.13, 0.11) * still, 6, dt)
    this.figure.rotation.set(lean.y, 0, lean.x)
    // A weight on a spring, never forward through the back.
    const pace = Math.min(speed / 7, 1)
    const beat = this.stride * Math.PI * 2
    const goal = [clamp(turned * 0.022, -0.09, 0.09) + 0.035 * pace * Math.sin(beat), 0.1 * pace + 0.022 * pace * Math.sin(beat * 2)]
    const step = Math.min(dt, 0.04)
    swinging.x += ((goal[0] - swing.x) * 90 - swinging.x * 9) * step
    swinging.y += ((goal[1] - swing.y) * 90 - swinging.y * 9) * step
    swing.addScaledVector(swinging, step)
    swing.y = Math.max(swing.y, 0)
    this.sway.value.set(swing.x, swing.y * 0.25, swing.y).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw)
  }

  /** Sit up straight again, off their feet. */
  private settle() {
    this.faced = null
    this.last = 0
    this.lean.set(0, 0)
    this.swing.set(0, 0)
    this.swinging.set(0, 0)
    this.sway.value.set(0, 0, 0)
    this.figure.rotation.set(0, 0, 0)
  }

  /** Sitting back in a harness, holding the brake lines. Each hand is pulled down from 0 to 1. */
  hang(left: number, right: number) {
    this.seated = null
    this.settle()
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
    this.settle()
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
    this.settle()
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
