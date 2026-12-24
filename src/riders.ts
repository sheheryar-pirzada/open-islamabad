/** People on motorbikes: the figures of src/crowd.ts, seated once and for all in the poses from tools/build_riders.mjs. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { farMotorbike } from './motorbike.ts'
import { served } from './served.ts'
import { BLACK, Shaping, type Finish } from './shaping.ts'

type Pose = 'ride' | 'behind' | 'aside'
interface Rider {
  outfit: string
  pose: Pose
  /** Skin, hair, top, bottom and shawl. Whatever has none takes the colour of each rider. */
  colours: (string | null)[]
  /** From 0 to 1. */
  beard?: number
  helmet?: boolean
}

/** Who rides, by the name of the kind of traffic. */
const RIDERS: Record<string, Rider[]> = {
  solo: [{ outfit: 'man-shirt', pose: 'ride', colours: ['#a87450', '#14100d', null, '#2a3038', null], beard: 0.35, helmet: true }],
  lone: [{ outfit: 'man-shalwar', pose: 'ride', colours: ['#9a6844', '#14100d', null, null, null], beard: 0.5 }],
  pair: [
    { outfit: 'man-shalwar', pose: 'ride', colours: ['#a06d49', '#14100d', null, null, null], beard: 0.85 },
    { outfit: 'man-kurta', pose: 'behind', colours: ['#b58460', '#1a1410', '#3f566e', '#26303f', null], beard: 0.35 },
  ],
  couple: [
    { outfit: 'man-shalwar', pose: 'ride', colours: ['#a87450', '#14100d', null, null, null], beard: 0.35 },
    { outfit: 'woman-dupatta', pose: 'aside', colours: ['#b98a66', '#14100d', '#8d2f56', '#e9e2d3', '#d98aa4'] },
  ],
}
const HEAD = 47 // its place among the bones, as in tools/build_crowd.mjs

/** Shapes by name: `<kind>-near`, `-riders` and `-far`, which has the motorbike too. */
export async function makeRiders(): Promise<Map<string, THREE.BufferGeometry>> {
  const [{ scene }, poses] = await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(served('models/crowd.glb')),
    fetch(served('models/riding.json')).then((found) => {
      if (!found.ok) throw new Error('Could not load the riders. Run "npm run riders".')
      return found.json() as Promise<Record<Pose, number[]>>
    }),
  ])
  scene.updateMatrixWorld(true)
  const figures = new Map<string, THREE.Mesh>()
  scene.traverse((it) => { if (it instanceof THREE.Mesh) figures.set(it.name || it.parent!.name, it) })
  const shapes = new Map<string, THREE.BufferGeometry>()
  for (const [kind, riders] of Object.entries(RIDERS)) {
    for (const [level, name] of ['near', 'riders', 'far'].entries()) {
      const parts = riders.flatMap((it) => {
        const seated = seat(figures.get(`${it.outfit}-${level}`)!, it, poses[it.pose])
        return it.helmet ? [seated, helmet(poses[it.pose], level ? 0.5 : 1)] : [seated]
      })
      if (name === 'far') parts.push(numbered(farMotorbike(new Shaping(0.5), kind === 'lone' ? '#121315' : '#b3131a').done()))
      shapes.set(`${kind}-${name}`, mergeGeometries(parts))
    }
  }
  return shapes
}

/** One figure, bent into a pose. */
function seat(figure: THREE.Mesh, { colours, beard = 0, helmet }: Rider, pose: number[]): THREE.BufferGeometry {
  const { position, normal, _tone: tone, _roots: roots, _joints: joints, _weights: weights } = figure.geometry.attributes
  const sole: number = figure.userData.sole ?? figure.parent!.userData.sole ?? 0
  const n = position.count
  const [places, facings, shades, gloss] = [3, 3, 3, 2].map((size) => new Float32Array(n * size))
  const [p, q, m] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4()]
  const own = colours.map((hex) => new THREE.Color(hex ?? '#ffffff'))
  const hair = own[1]
  const slot = (i: number) => Math.round(tone.getW(i))
  for (let i = 0; i < n; i++) {
    // The bones know them barefoot, and the figures stand on their soles.
    p.fromBufferAttribute(position, i).applyMatrix4(figure.matrixWorld).y -= sole
    q.fromBufferAttribute(normal, i)
    const rows = new Array<number>(12).fill(0)
    for (let k = 0; k < 4; k++) {
      const [bone, weight] = [Math.round(joints.getComponent(i, k)), weights.getComponent(i, k)]
      if (weight) for (let c = 0; c < 12; c++) rows[c] += pose[bone * 12 + c] * weight
    }
    m.set(...(rows as [number, number, number, number, number, number, number, number, number, number, number, number]), 0, 0, 0, 1)
    p.applyMatrix4(m).toArray(places, i * 3)
    q.transformDirection(m).toArray(facings, i * 3)
    // As in the shader of src/crowd.ts.
    const which = slot(i)
    const colour = which < 5 ? own[which] : WHITE
    const shade = [tone.getX(i), tone.getY(i), tone.getZ(i)].map((t) => (t / 255) ** 2 * 2)
    const worn = [colour.r, colour.g, colour.b].map((c, j) => c * shade[j])
    if (which === 0) {
      const hairy = Math.max(roots.getX(i) * 0.9, roots.getY(i) * beard)
      ;[hair.r, hair.g, hair.b].forEach((c, j) => { worn[j] += (c * 0.8 - worn[j]) * hairy })
    }
    shades.set(worn, i * 3)
    gloss.set([which === 5 ? 0.3 : 0.06, which < 5 && colours[which] === null ? 0 : 1], i * 2)
  }
  // Leave out bare feet inside shoes, and hair inside a helmet.
  const index: number[] = []
  const all = figure.geometry.index!
  for (let i = 0; i < all.count; i += 3) {
    const three = [all.getX(i), all.getX(i + 1), all.getX(i + 2)]
    if (three.some((at) => roots.getW(at) > 0.5 || (helmet && slot(at) === 1))) continue
    index.push(...three)
  }
  const out = new THREE.BufferGeometry().setIndex(index)
  const set = (name: string, array: Float32Array, size: number) => out.setAttribute(name, new THREE.BufferAttribute(array, size))
  set('position', places, 3)
  set('normal', facings, 3)
  set('color', shades, 3)
  set('uv', gloss, 2)
  set('uv1', new Float32Array(n * 2), 2)
  return out
}

/** An open one, with its visor pushed up. */
function helmet(pose: number[], detail: number): THREE.BufferGeometry {
  const s = new Shaping(detail)
  const shell: Finish = { colour: '#17191d', shine: 0.95 }
  const [y, z] = [1.688, -0.052]
  /** Around the head from the left of the face to the right of it, and from the bottom to the top. */
  const round = (size: number, face: number, low: number, high: number) => (across: number, up: number): [number, number, number] => {
    const rise = low + (high - low) * up
    // The opening for the face closes over the brow.
    const open = face * Math.sqrt(Math.max(0, 1 - (Math.max(rise + 0.35, 0) / 0.75) ** 2))
    const about = open - Math.PI / 2 + across * (Math.PI * 2 - open * 2)
    return [Math.cos(about) * Math.cos(rise) * 0.125 * size, y + Math.sin(rise) * 0.14 * size, z + Math.sin(about) * Math.cos(rise) * 0.15 * size]
  }
  s.skin(round(1, 1.15, -0.95, Math.PI / 2), detail < 1 ? [14, 8] : [34, 18], shell, true)
  s.skin((across, up) => {
    const [a, rise] = [-Math.PI / 2 - 1.15 + across * 2.3, 0.42 + up * 0.55]
    return [Math.cos(a) * Math.cos(rise) * 0.133, y + Math.sin(rise) * 0.148, z + Math.sin(a) * Math.cos(rise) * 0.16]
  }, [detail < 1 ? 6 : 16, 3], { colour: '#30363d', shine: 1 }, true)
  s.both((side) => s.rod([side * 0.085, 1.62, z - 0.03], [side * 0.03, 1.572, z - 0.055], 0.007, BLACK, 0.007, 6)) // the strap
  const head = new THREE.Matrix4().set(...(pose.slice(HEAD * 12, HEAD * 12 + 12) as [number, number, number, number, number, number, number, number, number, number, number, number]), 0, 0, 0, 1)
  return numbered(s.done().applyMatrix4(head))
}

/** With an index, which shapes need before they can be joined to one that has it. */
const numbered = (shape: THREE.BufferGeometry) => shape.setIndex(Array.from({ length: shape.attributes.position.count }, (_, i) => i))
const WHITE = new THREE.Color('#ffffff')
