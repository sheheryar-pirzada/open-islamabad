/**
 * Make the people in the streets from the figures in public/models, after tools/pack_person.mjs.
 * Each outfit becomes one light mesh in three levels of detail, in public/models/crowd.glb. How they
 * move becomes a table of bone positions, in public/models/crowd-moves.bin. Used by src/crowd.ts.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { Document, NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { quantize } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const MODELS = 'public/models/'
/** What a part is coloured by: one of the wearer's own colours, or always the same. As in src/crowd.ts. */
const [SKIN, HAIR, TOP, BOTTOM, EXTRA, FIXED] = [0, 1, 2, 3, 4, 5]

/** The outfits. `hat` keeps only the hair that shows below it. */
const OUTFITS = {
  'man-shalwar': { outfit: 'shalwar', hair: 'short' },
  'man-waistcoat': { outfit: 'shalwar', hair: 'short', over: 'waistcoat', head: 'topi' },
  'man-shawl': { outfit: 'shalwar', hair: 'short', over: 'shawl', head: 'pakol' },
  'man-kurta': { outfit: 'kurta', hair: 'swept' },
  'man-shirt': { outfit: 'shirt', hair: 'short' },
  'man-tshirt': { outfit: 'tshirt', hair: 'curly' },
  'woman-dupatta': { outfit: 'shalwar', hair: 'long', head: 'dupatta' },
  'woman-hijab': { outfit: 'shalwar', head: 'hijab' },
  'woman-shawl': { outfit: 'shalwar', hair: 'tail', over: 'shawl' },
  'woman-kurta': { outfit: 'kurta', hair: 'long' },
}

/** Faces in each part close up, and the share of them kept at each level. */
const FACES = {
  'skin-head': 3000, 'skin-hands': 900, 'skin-arms': 300, 'skin-feet': 500, eyes: 500,
  kameez: 2400, 'kameez-trim': 500, shalwar: 1100, jeans: 1100, shirt: 2200, tee: 1400,
  waistcoat: 900, shawl: 1300, dupatta: 1700, hijab: 1200, topi: 400, pakol: 600,
  chappal: 400, 'chappal-sole': 200, shoes: 500, trainers: 500, hair: 1500,
}
const LEVELS = [1, 0.22, 0.045]

/** The clips to keep, and how many moments of each. The first and last are not the same moment. */
const CLIPS = { idle: 40, stroll: 32, walk: 28, jog: 24 }

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const colour = (hex) => new THREE.Color(hex).toArray()

const pictures = new Map()
/** A picture to read at (u, v), as four numbers from 0 to 1. */
async function picture(name) {
  if (!pictures.has(name)) {
    pictures.set(name, sharp(`${MODELS}person/${name}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info: { width, height } }) => (u, v) => {
      const x = Math.min(Math.floor((u - Math.floor(u)) * width), width - 1)
      const y = Math.min(Math.floor((v - Math.floor(v)) * height), height - 1)
      const i = (y * width + x) * 4
      return [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, data[i + 3] / 255]
    }))
  }
  return pictures.get(name)
}

/** From the packed numbers to metres, standing as modelled. It is the same for every bone. */
const unpacked = ({ skeleton }) => new THREE.Matrix4().multiplyMatrices(skeleton.bones[0].matrixWorld, skeleton.boneInverses[0])

async function load(body) {
  const file = await readFile(`${MODELS}${body}.glb`)
  const { scene, animations } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '')
  scene.updateMatrixWorld(true)
  const parts = new Map()
  let soles = {}
  scene.traverse((it) => {
    if (it.isSkinnedMesh) parts.set(it.name.slice(body.length + 1), it)
    if (it.userData.soles) soles = it.userData.soles
  })
  // The plain shape under each head of hair that is worn here, at its fullest.
  const styles = new Set(Object.entries(OUTFITS).filter(([name]) => name.startsWith(body)).map(([, { hair }]) => hair).filter(Boolean))
  for (const hair of styles) {
    const file = await readFile(`${MODELS}${body}/hair-${hair}.glb`)
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '')
    scene.updateMatrixWorld(true)
    scene.traverse((it) => {
      if (it.isSkinnedMesh && it.name.endsWith(`-cap-${hair}`)) parts.set(`cap-${hair}`, it)
    })
  }
  const { skeleton } = parts.get('skin-head')
  const open = unpacked(parts.get('skin-head'))
  return { body, scene, animations, parts, soles, skeleton, open }
}

/** One part, with a colour at every point in place of its pictures. */
async function part(kit, name, slot, tint, run) {
  const mesh = kit.parts.get(name)
  if (!mesh) throw new Error(`No ${name} for the ${kit.body}`)
  const { position, normal, uv, color, skinIndex, skinWeight } = mesh.geometry.attributes
  const fuller = mesh.geometry.morphAttributes.position?.[mesh.morphTargetDictionary?.full]
  const open = unpacked(mesh)
  const places = mesh.skeleton.bones.map(({ name }) => kit.skeleton.bones.findIndex((it) => it.name === name))
  let index = Array.from(mesh.geometry.index.array)
  if (run) index = index.slice(run[0], run[0] + run[1])
  const p = new THREE.Vector3()
  const more = new THREE.Vector3()
  const turn = new THREE.Matrix3().getNormalMatrix(open)
  // Points in the same place are one, so that the simplifier does not open the seams.
  const seen = new Map()
  const points = []
  const place = Array.from({ length: position.count }, (_, i) => {
    p.fromBufferAttribute(position, i)
    if (fuller) p.add(more.fromBufferAttribute(fuller, i))
    p.applyMatrix4(open)
    const key = [p.x, p.y, p.z].map((v) => Math.round(v * 5000)).join()
    let at = seen.get(key)
    const facing = new THREE.Vector3().fromBufferAttribute(normal, i).applyMatrix3(turn).normalize()
    if (at === undefined) {
      seen.set(key, (at = points.length))
      const [u, v] = [uv.getX(i), uv.getY(i)]
      const shade = color ? [color.getX(i), color.getY(i), color.getZ(i)] : [1, 1, 1]
      const { tone, roots = [0, 0], alpha = 1 } = tint(u, v, shade, p)
      const bones = [0, 1, 2, 3].map((k) => [places[skinIndex.getComponent(i, k)], skinWeight.getComponent(i, k)]).sort((a, b) => b[1] - a[1])
      points.push({ p: p.toArray(), n: facing, tone, roots, alpha, bones })
    } else points[at].n.add(facing)
    return at
  })
  const faces = []
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [place[index[i]], place[index[i + 1]], place[index[i + 2]]]
    if (a === b || b === c || c === a) continue
    // Leave out what is drawn clear.
    if ((points[a].alpha + points[b].alpha + points[c].alpha) / 3 < 0.4) continue
    faces.push(a, b, c)
  }
  for (const { n } of points) n.normalize()
  // Tuck the shoulders in, or they show through the simpler clothes.
  if (name === 'skin-head') for (const { p, n } of points) if (p[1] < 1.5 * (kit.body === 'man' ? 1 : 0.94)) n.toArray().forEach((it, i) => (p[i] -= it * 0.014))
  return { slot, points, faces: new Uint32Array(faces) }
}

/** The same part with about so many faces. */
function simplify({ slot, only, points, faces }, target) {
  if (faces.length / 3 > target) {
    const position = new Float32Array(points.flatMap(({ p }) => p))
    const about = new Float32Array(points.flatMap(({ n, tone, roots }) => [n.x, n.y, n.z, ...tone, ...roots]))
    let [fewer] = MeshoptSimplifier.simplifyWithAttributes(faces, position, 3, about, 8, [0.4, 0.4, 0.4, 0.7, 0.7, 0.7, 0.4, 0.4], null, target * 3, 1, ['Prune'])
    if (fewer.length > target * 3 * 1.6) [fewer] = MeshoptSimplifier.simplifySloppy(faces, position, 3, null, target * 3, 1)
    faces = fewer
  }
  return { slot, only, points, faces }
}

async function wardrobe(kit, name, { outfit, hair, over, head }) {
  const { body } = kit
  const skin = await picture(`skin-${body}`)
  const brow = await picture(`brows-${body}`)
  const cloth = await picture('cloth')
  const middle = linear(0.8)
  // The brows are drawn on pieces of their own, just over the skin.
  const brows = kit.parts.get('brows').geometry
  const browAt = []
  for (let i = 0; i < brows.index.count; i += 3) {
    for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.33, 0.33, 0.34]]) {
      const at = new THREE.Vector3()
      let [u, v] = [0, 0]
      ;[a, b, c].forEach((share, k) => {
        const j = brows.index.getX(i + k)
        at.addScaledVector(new THREE.Vector3().fromBufferAttribute(brows.attributes.position, j).applyMatrix4(kit.open), share)
        u += brows.attributes.uv.getX(j) * share
        v += brows.attributes.uv.getY(j) * share
      })
      browAt.push([at, brow(u, v)[3]])
    }
  }
  const bare = (u, v, shade, p) => {
    const tone = skin(u, v).slice(0, 3).map((c) => linear(c) / middle)
    let near = 0.006
    let hairy = 0
    for (const [at, alpha] of browAt) {
      const d = at.distanceTo(p)
      if (d < near) [near, hairy] = [d, alpha]
    }
    return { tone, roots: [Math.max(shade[0], hairy * 0.85), shade[1]] }
  }
  const woven = (kind) => (u, v, shade) => {
    const fold = cloth(u, v)
    const deep = kind === 'plain' ? 1 : 0.55 + 0.45 * fold[0]
    const wash = kind === 'denim' ? Math.min(Math.max((fold[1] * 2) ** 1.5, 0.45), 2) : 1
    return { tone: shade.map((c) => c * deep * wash) }
  }
  const fixed = (hex) => (u, v, shade) => ({ tone: colour(hex).map((c, i) => c * shade[i]) })
  const drawn = async (name, times = [1, 1, 1]) => {
    const read = await picture(name)
    return (u, v) => {
      const c = read(u, v)
      return { tone: c.slice(0, 3).map((it, i) => linear(it) * times[i]), alpha: c[3] }
    }
  }
  const long = outfit === 'shalwar' || outfit === 'kurta'
  const made = []
  /** `only` is for what is seen just with shoes on, or just with them off. */
  const add = async (name, slot, tint, { run, only } = {}) => made.push([FACES[name] ?? FACES.hair, { ...await part(kit, name, slot, tint, run), only }])

  await add('skin-head', SKIN, bare, { run: head === 'hijab' ? kit.parts.get('skin-head').userData.hijab : undefined })
  await add('skin-hands', SKIN, bare)
  if (outfit === 'tshirt') await add('skin-arms', SKIN, bare)
  await add('eyes', FIXED, await drawn('eyes'))
  if (long) {
    await add('kameez', TOP, woven('folds'))
    if (body === 'woman') await add('kameez-trim', EXTRA, woven('plain'))
  } else if (outfit === 'shirt') await add('shirt', TOP, woven('folds'))
  else await add('tee', TOP, woven('plain'))
  if (outfit === 'shalwar') await add('shalwar', BOTTOM, woven('plain'))
  else await add('jeans', BOTTOM, woven(outfit === 'shirt' ? 'folds' : 'denim'))
  const shoe = long ? 'chappal' : outfit === 'shirt' ? 'shoes' : 'trainers'
  await add('skin-feet', SKIN, bare, long ? {} : { only: 'barefoot' })
  if (long) {
    await add('chappal', FIXED, fixed(body === 'woman' ? '#8a5a2b' : '#5a3822'), { only: 'shod' })
    await add('chappal-sole', FIXED, fixed('#7d5736'), { only: 'shod' })
  } else await add(shoe, FIXED, await drawn(shoe, shoe === 'shoes' ? colour('#4a2c1b').map((c) => c / linear(0.5)) : undefined), { only: 'shod' })
  if (over) await add(over, EXTRA, woven('plain'))
  if (head) await add(head, { topi: FIXED, pakol: FIXED }[head] ?? EXTRA, head === 'topi' ? fixed('#e4e0d5') : head === 'pakol' ? fixed('#84694b') : woven('plain'))
  if (hair) {
    const runs = kit.parts.get(`cap-${hair}`).userData
    // Single strands would only show as specks, but a little light and dark along them does not.
    const soft = (u, v, shade, p) => ({ tone: [1, 1, 1].map(() => 0.85 + 0.12 * Math.sin(p.x * 260 + p.z * 90) * Math.sin(p.x * 97 - p.z * 140)) })
    await add(`cap-${hair}`, HAIR, soft, { run: head ? runs[head === 'dupatta' ? 'dupatta' : 'hat'] : undefined })
  }
  return { name, sole: kit.soles[shoe] ?? 0, made: made.filter(([, { faces }]) => faces.length) }
}

/** All the parts as one, on the soles of its shoes. */
function join(parts, sole) {
  const out = { position: [], normal: [], tone: [], roots: [], joints: [], weights: [], index: [] }
  for (const { slot, only, points, faces } of parts) {
    const place = new Map()
    for (const at of faces) {
      if (!place.has(at)) {
        place.set(at, out.position.length / 3)
        const { p, n, tone, roots, bones } = points[at]
        out.position.push(p[0], p[1] + sole, p[2])
        out.normal.push(n.x, n.y, n.z)
        // Squared again in the shader, which leaves more steps for the dark ones.
        out.tone.push(...tone.map((c) => Math.round(Math.sqrt(Math.min(c, 2) / 2) * 255)), slot)
        out.roots.push(Math.round(Math.min(roots[0], 1) * 255), Math.round(Math.min(roots[1], 1) * 255), only === 'shod' ? 255 : 0, only === 'barefoot' ? 255 : 0)
        const total = bones.reduce((sum, [, w]) => sum + w, 0)
        const w = bones.map(([, w]) => Math.round((w / total) * 255))
        w[0] += 255 - w.reduce((a, b) => a + b)
        out.joints.push(...bones.map(([bone]) => bone))
        out.weights.push(...w)
      }
      out.index.push(place.get(at))
    }
  }
  return out
}

/** Where every bone is at each moment: three rows of four numbers, in half precision. */
function moves({ scene, animations, skeleton, open }) {
  const mixer = new THREE.AnimationMixer(scene)
  const shut = open.clone().invert()
  const out = []
  const m = new THREE.Matrix4()
  for (const [name, count] of Object.entries(CLIPS)) {
    const clip = animations.find((it) => it.name === name)
    mixer.stopAllAction()
    const action = mixer.clipAction(clip)
    action.play()
    for (let i = 0; i < count; i++) {
      action.time = (i / count) * clip.duration
      mixer.update(0)
      scene.updateMatrixWorld(true)
      skeleton.bones.forEach((bone, k) => {
        const e = m.multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[k]).multiply(shut).elements
        for (let row = 0; row < 3; row++) for (let c = 0; c < 4; c++) out.push(THREE.DataUtils.toHalfFloat(e[c * 4 + row]))
      })
    }
  }
  return out
}

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready])
MeshoptSimplifier.useExperimentalFeatures = true
const kits = { man: await load('man'), woman: await load('woman') }
const document = new Document()
const buffer = document.createBuffer()
const scene = document.createScene()
const material = document.createMaterial()
for (const [name, outfit] of Object.entries(OUTFITS)) {
  const { made, sole } = await wardrobe(kits[name.split('-')[0]], name, outfit)
  const counts = LEVELS.map((share, level) => {
    const it = join(made.map(([faces, whole]) => simplify(whole, Math.max(Math.round(faces * share), 4))), sole)
    const attribute = (type, array, normalised = false) => document.createAccessor().setType(type).setArray(array).setNormalized(normalised).setBuffer(buffer)
    const primitive = document.createPrimitive().setMaterial(material)
      .setIndices(attribute('SCALAR', new Uint16Array(it.index)))
      .setAttribute('POSITION', attribute('VEC3', new Float32Array(it.position)))
      .setAttribute('NORMAL', attribute('VEC3', new Float32Array(it.normal)))
      .setAttribute('_TONE', attribute('VEC4', new Uint8Array(it.tone)))
      .setAttribute('_ROOTS', attribute('VEC4', new Uint8Array(it.roots), true))
      .setAttribute('_JOINTS', attribute('VEC4', new Uint8Array(it.joints)))
      .setAttribute('_WEIGHTS', attribute('VEC4', new Uint8Array(it.weights), true))
    scene.addChild(document.createNode(`${name}-${level}`).setExtras({ sole }).setMesh(document.createMesh(`${name}-${level}`).addPrimitive(primitive)))
    return `${it.index.length / 3} faces, ${it.position.length / 3} points`
  })
  console.log(name.padEnd(15), counts.join(' | '))
}
await document.transform(quantize({ pattern: /^(POSITION|NORMAL)$/, quantizePosition: 14, quantizeNormal: 8, quantizationVolume: 'scene' }))
document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(`${MODELS}crowd.glb`, document)
await writeFile(`${MODELS}crowd-moves.bin`, new Uint16Array([...moves(kits.man), ...moves(kits.woman)]))
