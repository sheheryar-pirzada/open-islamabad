/** Two fountains in line with the Presidency. Only the outlines of their basins are known, from above. */
import * as THREE from 'three'
import { FOUNTAIN, GARDEN, type Plot } from './keepout.ts'
import { Landmark } from './landmark.ts'
import { plain, Surface } from './masonry.ts'

const RIM = 0.35 // metres from the water to the top of the wall
const DEEP = 0.45
const THICK = 0.4

/** `water` is in metres above sea level, just over the ground on the higher side. `edge` is in metres right and out from the middle for someone facing the Presidency. */
interface Basin { plot: Plot; water: number; edge: [x: number, z: number][] }
/** At the top of Jinnah Avenue. */
const AVENUE: Basin = {
  plot: FOUNTAIN,
  water: 573.75,
  edge: [[-21, -26], [-21, -9], [-16, -9], [-16, 0], [-22, 0], [-22, 12], [-15, 12], [-15, 20], [15, 20], [15, 11], [20, 11], [20, -1], [15, -1], [15, -10], [19, -10], [19, -24]],
}
/** Where four paths meet in the garden: a cross, set square to them. */
const CROSS: Basin = {
  plot: GARDEN,
  water: 578.35,
  edge: [[-9, -5], [-9, 5], [-5, 5], [-5, 9], [5, 9], [5, 5], [9, 5], [9, -5], [5, -5], [5, -9], [-5, -9], [-5, -5]],
}

export class Fountain extends Landmark {
  /** The basin, which cars keep out of. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  static all(anisotropy: number): Fountain[] {
    return [AVENUE, CROSS].map((basin) => new Fountain(basin, anisotropy))
  }

  private constructor({ plot: { x, z, facing, shape }, water, edge }: Basin, anisotropy: number) {
    super(build(edge), new THREE.Vector3(x, water, z), new THREE.Vector2(...facing), shape, anisotropy, () => {})
    const { min, max } = new THREE.Box2().setFromPoints(edge.map((p) => new THREE.Vector2(...p)))
    this.steps = {
      centre: this.place(-(min.x + max.x) / 2, (min.y + max.y) / 2, 0),
      half: new THREE.Vector3((max.x - min.x) / 2 - 2, 2, (max.y - min.y) / 2 - 2),
      angle: this.group.rotation.y,
    }
  }

  roofed(): boolean {
    return false
  }
}

/** The same outline, `THICK` metres in. All its corners are square. */
function inset(edge: THREE.Vector2[]): THREE.Vector2[] {
  const turning = Math.sign(THREE.ShapeUtils.area(edge))
  return edge.map((p, i) => {
    const before = p.clone().sub(edge.at(i - 1)!).normalize()
    const after = edge[(i + 1) % edge.length].clone().sub(p).normalize()
    return new THREE.Vector2(p.x - (before.y + after.y) * THICK * turning, p.y + (before.x + after.x) * THICK * turning)
  })
}

function build(points: Basin['edge']): THREE.Group {
  const [stone, water, solid] = Array.from({ length: 3 }, () => new Surface())
  const edge = points.map((p) => new THREE.Vector2(...p))
  const inner = inset(edge)
  /** From `top` down, with what is `within` left out. */
  const slab = (outer: THREE.Vector2[], top: number, deep: number, within?: THREE.Vector2[]) => {
    const shape = new THREE.Shape(outer)
    if (within) shape.holes.push(new THREE.Path(within))
    return new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0)
  }
  stone.parts.push(slab(edge, RIM, 3, inner))
  water.parts.push(slab(inner, 0, 0.1))
  solid.parts.push(slab(edge, RIM, 3, inner), slab(inner, -DEEP, 2))
  const group = new THREE.Group()
  group.add(stone.mesh('stone', plain('#c3beb1')), water.mesh('water', plain('#64807f')), solid.mesh('solid', plain('#fff')))
  return group
}
