/**
 * The Cabinet Secretariat, beside the way up to the Presidency: a low floor with openings, and a tall one on it of
 * white panels with dark slits between, under a flat roof that reaches out past them. Built from distant pictures of
 * the front and the south side. The other sides are taken to match.
 */
import * as THREE from 'three'
import { CABINET } from './keepout.ts'
import { Landmark } from './landmark.ts'
import { drawn, drawPaint, plain, storey, Surface, type Range } from './masonry.ts'

const FLOOR = 578.4 // metres above sea level: the ground along the front. It rises by four metres to the back.
const DOWN = -5 // metres from there to below the lowest ground
const WIDE = 59 // half of it
const LONG = 55
const TERRACE = 4.6 // the top of the low floor
const EAVES = 11
const BAY = 3.6 // metres from slit to slit
const SLIT = 0.6

export class Cabinet extends Landmark {
  /** The way in, which cars keep out of. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  constructor(anisotropy: number) {
    const { x, z, facing, shape } = CABINET
    super(build(), new THREE.Vector3(x, FLOOR, z), new THREE.Vector2(...facing), shape, anisotropy, () => {})
    this.steps = { centre: this.place(0, LONG, 0), half: new THREE.Vector3(6, 3, 0.3), angle: this.group.rotation.y }
  }

  /** Nobody can go in. */
  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right) < WIDE && Math.abs(forward) < LONG
  }
}

function build(): THREE.Group {
  const [wall, glass, solid] = Array.from({ length: 3 }, () => new Surface())
  storey({ wall, glass, solid }, { x: [-WIDE, WIDE], z: [-LONG, LONG], foot: DOWN, sill: 0.5, head: 3, top: TERRACE })

  // The tall floor: dark all round, with panels over it.
  const [w, l] = [WIDE - 0.8, LONG - 0.8]
  const tall: Range = [TERRACE, EAVES]
  glass.box([-w + 0.4, w - 0.4], tall, [-l + 0.4, l - 0.4])
  solid.box([-w, w], tall, [-l, l])
  for (const [out, reach, ahead] of [[l, w, true], [w, l, false]] as const) {
    const n = Math.round((reach * 2) / BAY)
    const bay = (reach * 2) / n
    for (const side of [-1, 1]) {
      const depth: Range = side < 0 ? [-out, -out + 0.45] : [out - 0.45, out]
      for (let k = 0; k < n; k++) {
        const from = -reach + k * bay
        // Towards the front of each side there is glass instead, with thin bars.
        const open = !ahead && (k === n - 2 || k === n - 3)
        const along: Range = open ? [from - 0.1, from + 0.1] : [from + (k ? SLIT / 2 : 0), from + bay - (k < n - 1 ? SLIT / 2 : 0)]
        if (ahead) wall.box(along, tall, depth)
        else wall.box(depth, tall, along)
      }
    }
  }

  for (const surface of [wall, solid]) {
    surface.box([-WIDE - 1.2, WIDE + 1.2], [EAVES, EAVES + 1], [-LONG - 1.2, LONG + 1.2])
    surface.box([50, 57], [EAVES + 1, EAVES + 4.6], [36, 43])
  }

  const group = new THREE.Group()
  group.add(wall.mesh('plaster', drawn(256, 256, drawPaint)), glass.mesh('glass', plain('#33302d')), solid.mesh('solid', plain('#fff')))
  return group
}
