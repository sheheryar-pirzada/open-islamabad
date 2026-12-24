/** The fountain at the top of Jinnah Avenue, in line with the Presidency. Only the outline of its basin is known, from above. */
import * as THREE from 'three'
import { FOUNTAIN } from './keepout.ts'
import { Landmark } from './landmark.ts'
import { plain, Surface } from './masonry.ts'

const WATER = 573.75 // metres above sea level, just over the ground on the higher side
const RIM = 0.35 // metres from there to the top of the wall
const DEEP = 0.45
const THICK = 0.965 // the inside of the wall, as part of the outside
/** The basin, in metres right and out from its middle for someone facing the Presidency. */
const EDGE = [[-21, -26], [-21, -9], [-16, -9], [-16, 0], [-22, 0], [-22, 12], [-15, 12], [-15, 20], [15, 20], [15, 11], [20, 11], [20, -1], [15, -1], [15, -10], [19, -10], [19, -24]]
  .map(([x, z]) => new THREE.Vector2(x, z))

export class Fountain extends Landmark {
  /** The basin, which cars keep out of. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  constructor(anisotropy: number) {
    const { x, z, facing, shape } = FOUNTAIN
    super(build(), new THREE.Vector3(x, WATER, z), new THREE.Vector2(...facing), shape, anisotropy, () => {})
    this.steps = { centre: this.place(0, -2, 0), half: new THREE.Vector3(18, 2, 22), angle: this.group.rotation.y }
  }

  roofed(): boolean {
    return false
  }
}

function build(): THREE.Group {
  const [stone, water, solid] = Array.from({ length: 3 }, () => new Surface())
  const inner = EDGE.map((p) => p.clone().multiplyScalar(THICK))
  /** From `top` down, with what is `within` left out. */
  const slab = (edge: THREE.Vector2[], top: number, deep: number, within?: THREE.Vector2[]) => {
    const shape = new THREE.Shape(edge)
    if (within) shape.holes.push(new THREE.Path(within))
    return new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0)
  }
  stone.parts.push(slab(EDGE, RIM, 3, inner))
  water.parts.push(slab(inner, 0, 0.1))
  solid.parts.push(slab(EDGE, RIM, 3, inner), slab(inner, -DEEP, 2))
  const group = new THREE.Group()
  group.add(stone.mesh('stone', plain('#c3beb1')), water.mesh('water', plain('#64807f')), solid.mesh('solid', plain('#fff')))
  return group
}
