/** COMSATS University Islamabad, made by tools/build_campus.py: the blocks, the library, the mosque, and the wall round them. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { LAMPS } from './daylight.ts'
import { inside, type Ring } from './keepout.ts'
import { Landmark, mirror } from './landmark.ts'
import type { Planted } from './planted.ts'
import type { World } from './world.ts'

// These are as in tools/build_campus.py.
const ORIGIN = [33.65, 73.156] as const
const FLOOR = 495 // metres above sea level
const KINDS: Planted['kind'][] = ['shade', 'eucalyptus', 'pine', 'palm', 'shrub']

const NORTH = new THREE.Vector2(0, -1) // the model lies as the map does
const FAR = 3500 // metres beyond which the smaller things are not drawn
const SMALL = new Set(['tyre', 'dark', 'lintel', 'sage', 'gold', 'purple', 'car white', 'car silver', 'car black', 'car red'])

/** The edge of the grounds, what is under a roof, and trees, as their kind, place and size. In metres east and north. */
interface Plan { grounds: Ring; roofs: Ring[]; trees: [kind: number, x: number, y: number, size: number][] }

export class Campus extends Landmark {
  /** The steps of the library, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  trees: Planted[]
  /** Each roof, with the least and most of it either way. */
  private roofs: { ring: Ring; box: THREE.Box2 }[]

  static async load(world: World, anisotropy: number): Promise<Campus> {
    const models = `${import.meta.env.BASE_URL}models/`
    const [{ scene }, plan] = await Promise.all([
      new GLTFLoader().loadAsync(`${models}comsats.glb`), fetch(`${models}comsats.json`).then((it) => it.json() as Promise<Plan>)])
    return new Campus(world, scene, plan, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, plan: Plan, anisotropy: number) {
    // The map leaves the grounds clear of other buildings.
    if (!world.info.landmarks['COMSATS University Islamabad']) throw new Error('The map is older than the university. Run "npm run map" again.')
    const [x, z] = world.fromLatLon(...ORIGIN)
    super(scene, new THREE.Vector3(x, FLOOR, z), NORTH, { kind: 'campus', edge: plan.grounds }, anisotropy, (material, name) => {
      if (name === 'glass') lit(material, 3, 2, 0.12)
      if (name === 'window') lit(material, 1, 1, 0.08)
      if (name === 'green window') lit(material, 2, 1, 0.1)
      if (name === 'solar') mirror(material, 1, 1, 0.06)
      const glow = { gold: 0.35, white: 0.1, flag: 0.15 }[name]
      if (glow) Object.assign(material, { emissive: material.color.clone(), emissiveIntensity: glow })
    })
    for (const mesh of [...this.group.children]) {
      if (!(mesh instanceof THREE.Mesh) || !SMALL.has((mesh.material as THREE.Material).name)) continue
      this.group.add(new THREE.LOD().addLevel(mesh, 0).addLevel(new THREE.Object3D(), FAR))
    }
    this.steps = { centre: this.place(-121, -57.5, 0), half: new THREE.Vector3(7, 12, 5), angle: this.group.rotation.y - 0.56 }
    this.roofs = plan.roofs.map((ring) => ({ ring, box: new THREE.Box2().setFromPoints(ring.map(([x, y]) => new THREE.Vector2(x, y))) }))
    this.trees = plan.trees.map(([kind, right, forward, size]) => {
      const { x, z } = this.place(right, forward, 0)
      return { kind: KINDS[kind], x, z, size }
    })
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return this.roofs.some(({ ring, box: { min, max } }) =>
      right > min.x && right < max.x && forward > min.y && forward < max.y && inside(ring, right, forward))
  }
}

/** Glass that reflects the sky by day, with a light on in some of the rooms after dark. */
function lit(material: THREE.MeshLambertMaterial, across: number, up: number, least: number) {
  mirror(material, across, up, least)
  const reflect = material.onBeforeCompile
  material.customProgramCacheKey = () => 'lit mirror'
  material.onBeforeCompile = (shader, renderer) => {
    reflect.call(material, shader, renderer)
    shader.uniforms.lamps = LAMPS
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 spot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nspot = ( modelMatrix * vec4( position, 1.0 ) ).xyz;')
    // Only the panes glow, which are bluer than their frames.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 spot; uniform float lamps;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 room = floor( spot / vec3( 4.6, 3.5, 4.6 ) );
        float on = step( 0.7, fract( sin( dot( room, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.5 ) );
        totalEmissiveRadiance += vec3( 1.0, 0.78, 0.48 ) * 0.75 * lamps * on * step( diffuseColor.r * 1.1, diffuseColor.b );`)
  }
}
