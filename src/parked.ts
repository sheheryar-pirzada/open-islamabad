/** Cars and motorbikes left outside shops, where planting.ts has put them. Only the few closest are drawn in full. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Pool } from './kit.ts'
import { CLEAR, livery } from './motorbike-art.ts'
import { farMotorbike, turned } from './motorbike.ts'
import { PLACE, Places } from './planted.ts'
import { VEHICLES, type Vehicle } from './planting.ts'
import { Shaping } from './shaping.ts'
import { KINDS, shiny, SOLO, type Kind } from './traffic.ts'

/** Metres within which they are drawn in full, and how many at most. */
const CARS = { within: 16, most: 5 }
const BIKES = { within: 7, most: 4 }
const MOVE = 1.5 // metres the camera goes before that is looked at again
const STAND = 0.14 // how far a motorbike leans on its stand, in radians
const LOCK = 0.5 // and how far its bars are turned

export class Parked {
  group = new THREE.Group()
  private far: Record<Vehicle, Pool>
  private near: Record<Vehicle, Pool[]>
  private lists: Record<Vehicle, Places[]> = { saloon: [], family: [], hatch: [], bike: [] }
  private at = new THREE.Vector3(Infinity, 0, 0)
  private share: number

  constructor(shapes: Map<string, THREE.BufferGeometry>) {
    this.share = matchMedia('(pointer: coarse)').matches ? 0.4 : 1
    const [paint, glass, slashes] = [shiny(false), shiny(true), shiny(false, livery())]
    const shape = (name: string) => shapes.get(name)!
    const car = (name: string): Pool[] => {
      const kind = KINDS.find((it) => it.name === name)!
      return [new Pool(mergeGeometries([shape(`${name}-body`), ...wheels(shape(kind.wheel), kind)]), paint, true), new Pool(shape(`${name}-glass`), glass, false)]
    }
    const lean = (part: THREE.BufferGeometry) => part.rotateZ(STAND)
    const fork = turned(LOCK, new THREE.Matrix4())
    const wheel = (z: number) => shape('bike-wheel').clone().translate(0, SOLO.radius, z)
    this.near = {
      saloon: car('saloon'), family: car('family'), hatch: car('hatch'),
      bike: [new Pool(lean(shape('bike-body').clone()), slashes, true),
        new Pool(lean(mergeGeometries([shape('bike-fork').clone().applyMatrix4(fork), wheel(SOLO.front).applyMatrix4(fork), wheel(SOLO.rear)])), paint, true)],
    }
    this.far = {
      saloon: new Pool(shape('saloon-far'), paint, true), family: new Pool(shape('family-far'), paint, true), hatch: new Pool(shape('hatch-far'), paint, true),
      bike: new Pool(lean(farMotorbike(new Shaping(0.5, CLEAR), '#b3131a', true).done()), paint, true),
    }
    for (const pool of [...Object.values(this.far), ...Object.values(this.near).flat()]) this.group.add(pool.group)
  }

  /** Start over on what there is to draw. */
  begin() {
    for (const name of VEHICLES) this.lists[name] = []
    this.at.x = Infinity
  }

  add(name: Vehicle, places: Places) {
    if (places.count) this.lists[name].push(places)
  }

  update(camera: THREE.Vector3) {
    if (camera.distanceTo(this.at) < MOVE) return
    this.at.copy(camera)
    for (const [some, { within, most }] of [[['saloon', 'family', 'hatch'], CARS], [['bike'], BIKES]] as [Vehicle[], typeof CARS][]) {
      const close: { name: Vehicle; one: ArrayLike<number>; d: number }[] = []
      const rest = new Map(some.map((name) => [name, new Places()]))
      for (const name of some) {
        for (const { data } of this.lists[name]) {
          for (let i = 0; i < data.length; i += PLACE) {
            const one = data.slice(i, i + PLACE)
            const d = Math.hypot(one[6] - camera.x, one[7] - camera.y, one[8] - camera.z)
            if (d < within) close.push({ name, one, d })
            else copy(one, rest.get(name)!)
          }
        }
      }
      close.sort((a, b) => a.d - b.d)
      const full = new Map(some.map((name) => [name, new Places()]))
      close.forEach(({ name, one }, k) => copy(one, (k < most * this.share ? full : rest).get(name)!))
      for (const name of some) {
        for (const [pools, places] of [[[this.far[name]], rest.get(name)!], [this.near[name], full.get(name)!]] as const) {
          for (const pool of pools) {
            pool.begin()
            pool.add(places)
            pool.end()
          }
        }
      }
    }
  }
}

function copy(one: ArrayLike<number>, to: Places) {
  for (let i = 0; i < PLACE; i++) (to.data as number[]).push(one[i])
  to.count++
}

/** All four, with their hubs outwards. */
function wheels(wheel: THREE.BufferGeometry, { front, rear, track, radius }: Kind): THREE.BufferGeometry[] {
  return [front, rear].flatMap((z) => [-1, 1].map((side) => wheel.clone().rotateY(side < 0 ? Math.PI : 0).translate(side * track, radius, z)))
}
