/**
 * Taxis, private cars, motorbikes and lorries going about the city. The names here say taxi for all of them. They keep to the
 * left, slow for bends and for whatever is in front, and pick a turning at each junction. Only
 * those near the player exist. One left far behind is put back on a road somewhere ahead.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { REFLECT, REFLECT_PARS, WET } from './daylight.ts'
import type { Headlights, Lamps } from './headlights.ts'
import { livery } from './motorbike-art.ts'
import * as motorbike from './motorbike.ts'
import { GROUPS, type Physics } from './physics.ts'
import type { Leg, RoadNet, Stop } from './roads.ts'
import type { Signals } from './signals.ts'
import { makeRiders } from './riders.ts'
import { loadModel } from './load.ts'
import type { City, Segment } from './tiles.ts'
import { paintTrucks } from './truck-art.ts'
import * as truck from './truck.ts'
import type { World } from './world.ts'

const NEAREST = 45 // metres from the player that one may appear, once the first have been placed
const FURTHEST = 700
const GONE = 950
const CLOSE_UP = [75, 45] // metres within which the full model is drawn, and on a phone
const FACES = 14 // and within which people on motorbikes are drawn in full
const SOLID = 60
const CEILING = 900 // too high up to see them
const PACE = [16, 12.5, 8.5] // metres a second on each kind of road
const LIMIT = [80 / 3.6, 60 / 3.6, 60 / 3.6] // and the most they may do there
const BUSWAY = 7 // metres wide, which no other road of its kind is
/** Fit for lorries. */
const large = ({ kind, width }: Segment) => kind < 2 && width >= 7

/** A model, with its axles, half the track, the wheels, and half its length and width, all in metres. */
export interface Kind {
  name: string; wheel: string
  front: number; rear: number; track: number; radius: number; long: number; wide: number; high: number
  head: Lamps; tail: Lamps
  paints: string[] // empty if painted already. Listed more than once if common
  /** Has two wheels, one behind the other, and leans. `clothes` are the colours its rider may wear. */
  clothes?: string[]
  /** Slow, and keeps to the bigger roads. */
  heavy?: boolean
}
const TAXI = { wheel: 'wheel', front: -1.02, rear: 1.14, track: 0.6, radius: 0.262, long: 1.65, wide: 0.7, high: 1.4,
  head: { x: 0.49, y: 0.565, z: -1.62 }, tail: { x: 0.57, y: 0.66, z: 1.64 }, paints: [] } // as in tools/build_taxi.py
const [WHITE, SILVER, GREY, BLACK, RED, BLUE] = ['#eceded', '#b4b8bb', '#4d5257', '#101114', '#8c121c', '#27507f']
const BIKE = { wheel: 'bike-wheel', front: motorbike.FRONT, rear: motorbike.REAR, track: 0.3, radius: motorbike.RADIUS, long: 0.95, wide: 0.36, high: 1.7,
  head: { x: 0.01, y: 0.82, z: -0.53 }, tail: { x: 0.01, y: 0.65, z: 0.92 }, paints: ['#c20f15', '#c20f15', '#101113', '#c20f15', '#1a2fae', '#c20f15', '#101113'] }
const TRUCK = { wheel: 'truck-wheel', front: truck.FRONT, rear: truck.REAR, track: truck.TRACK, radius: truck.RADIUS, long: 3.98, wide: 1.28, high: 4.4,
  head: { x: 0.845, y: 1.4, z: -3.84 }, tail: { x: 1.0, y: 0.99, z: 3.92 }, heavy: true }
export const KINDS: Kind[] = [
  { name: 'yellow', ...TAXI },
  { name: 'black', ...TAXI },
  // The rest as in tools/build_cars.py
  { name: 'saloon', wheel: 'saloon-wheel', front: -1.385, rear: 1.315, track: 0.775, radius: 0.322, long: 2.315, wide: 0.9, high: 1.42,
    head: { x: 0.7, y: 0.68, z: -2.07 }, tail: { x: 0.7, y: 0.9, z: 2.07 },
    paints: [WHITE, BLACK, WHITE, GREY, SILVER, RED, WHITE, BLUE, BLACK] },
  { name: 'family', wheel: 'family-wheel', front: -1.38, rear: 1.32, track: 0.76, radius: 0.317, long: 2.31, wide: 0.888, high: 1.465,
    head: { x: 0.66, y: 0.74, z: -2.1 }, tail: { x: 0.64, y: 0.92, z: 2.13 },
    paints: [WHITE, SILVER, GREY, WHITE, RED, BLACK, SILVER, BLUE] },
  { name: 'hatch', wheel: 'hatch-wheel', front: -1.15, rear: 1.31, track: 0.648, radius: 0.281, long: 1.698, wide: 0.738, high: 1.475,
    head: { x: 0.57, y: 0.71, z: -1.63 }, tail: { x: 0.49, y: 0.5, z: 1.72 },
    paints: [WHITE, SILVER, WHITE, '#3f7fae', GREY, WHITE, BLACK, SILVER] },
  { name: 'solo', ...BIKE, clothes: ['#e8e8e6', '#7f9fc4', '#7a2b2f', '#c9b48c', '#3b5a45', '#2c3e63', '#8b9096'] },
  { name: 'lone', ...BIKE, clothes: ['#e2dccb', '#8fa3b5', '#77705f', '#eeeee9', '#566657', '#a48d6c', '#4b5563'] },
  { name: 'pair', ...BIKE, clothes: ['#dcd6c6', '#6f8296', '#7d7768', '#e6e4dc', '#4b5563'] },
  { name: 'couple', ...BIKE, clothes: ['#e9e6dc', '#9aa7b1', '#8a7c66', '#5a6675'] },
  { name: 'truck-0', ...TRUCK, paints: ['#f1bd1c', '#1d7a4c', '#1c58b8'] },
  { name: 'truck-1', ...TRUCK, paints: ['#c2272b', '#e8862a', '#0f7f86'] },
]
/** The player's car, which is one of them. */
export const SALOON = KINDS.find(({ name }) => name === 'saloon')!
/** And the taxi they can drive. */
export const YELLOW = KINDS[0]
/** And their motorbike, though they ride it themselves. */
export const SOLO = KINDS.find(({ name }) => name === 'solo')!
const MIX = [4, 5, 0, 2, 7, 3, 6, 4, 1, 9, 5, 2, 8, 4, 3, 6, 2, 0, 4, 10] // which kinds, over and over

/** What a taxi on hire has been told to do. */
export interface Hire {
  /** The rest of the way, and metres left of all of it. */
  legs: Leg[]
  left: number
  /** Pull in and stop. */
  halt: boolean
  /** Go wherever it likes. */
  wander: boolean
}

export interface Taxi {
  kind: Kind
  paint: THREE.Color
  clothes: THREE.Color
  position: THREE.Vector3
  yaw: number
  pitch: number
  roll: number
  /** How far a motorbike leans into a bend, on top of that. */
  lean: number
  speed: number
  spin: number
  steer: number
  /** The road ahead. `along` is how far along the first leg the point being steered for is. */
  legs: Leg[]
  along: number
  lane: number // -1 for the outer lane of a one-way road, 1 for the inner
  hurry: number
  waiting: number
  /** At a red light, or behind someone who is, which is no reason to be cleared out of the way. */
  held: boolean
  active: boolean
  hire: Hire | null
  /** How far it has pulled in to the kerb, 0 to 1. */
  kerb: number
  /** Whether the player is in it, and looking out from inside. */
  ridden: boolean
  inside: boolean
}

/** Roads fit for a taxi to stop on. */
export const roomy = ({ width, under, raised }: Segment) => width >= 5 && !under && !raised

/** Someone taxis must not run into. */
export interface Obstacle { x: number; y: number; z: number; radius: number }

const { clamp } = THREE.MathUtils
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

/** Paint and glass that catch the sun, and reflect the sky at a glancing angle. `map` goes over the paint, which shows wherever it is clear. */
export function shiny(glass: boolean, map: THREE.Texture | null = null): THREE.Material {
  const material = new THREE.MeshLambertMaterial(
    { map, vertexColors: true, transparent: glass, opacity: glass ? 0.42 : 1, depthWrite: !glass, side: glass ? THREE.DoubleSide : THREE.FrontSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, REFLECT)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float gloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngloss = uv.x;')
      .replace('#include <color_vertex>', /* glsl */`#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix( vColor.rgb, color.rgb, uv.y ); // only the paint, which is 0 here, as glTF turns textures over
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float gloss; ${REFLECT_PARS}`)
      .replace('#include <opaque_fragment>', /* glsl */`
        vec3 look = normalize( vViewPosition ), facing = normalize( normal );
        float glance = pow( 1.0 - clamp( dot( facing, look ), 0.0, 1.0 ), 4.0 );
        vec3 away = inverseTransformDirection( reflect( - look, facing ), viewMatrix );
        vec3 sky = skyLight( away, 60.0, 0.0 );
        // Beyond 1 it is metal, which shows more of what is around it than of its own colour.
        float metal = clamp( gloss - 1.0, 0.0, 1.0 ), polish = min( gloss, 1.0 );
        float mirror = max( polish * polish * ( 0.07 + 0.6 * glance ), metal * ( 0.72 + 0.28 * glance ) );
        outgoingLight = mix( outgoingLight, sky, mirror );
        #if NUM_DIR_LIGHTS > 0
          vec3 halfway = normalize( directionalLights[ 0 ].direction + look );
          outgoingLight += directLight.color * polish * polish * ( 0.35 + 0.5 * metal ) * pow( max( dot( facing, halfway ), 0.0 ), 140.0 );
        #endif
        diffuseColor.a = min( 1.0, diffuseColor.a + mirror );
        #include <opaque_fragment>`)
    if (!map) return // the jet has a picture of its own, which it is multiplied by as usual
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec4 over = texture2D( map, vMapUv ); // with its colours already multiplied by how solid it is
        diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - over.a ) + over.rgb;`)
  }
  return material
}

/** The parts of a model by name, as drawn in Blender. */
export async function loadShapes(model: string): Promise<Map<string, THREE.BufferGeometry>> {
  const { scene } = await loadModel(model)
  scene.updateMatrixWorld(true)
  const shapes = new Map<string, THREE.BufferGeometry>()
  scene.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    // The file is packed small, so undo the scale it was packed with.
    const geometry = part.geometry.clone() as THREE.BufferGeometry
    const packed = geometry.attributes.position
    const p = new THREE.Vector3()
    const position = new Float32Array(packed.count * 3)
    for (let i = 0; i < packed.count; i++) p.fromBufferAttribute(packed, i).applyMatrix4(part.matrixWorld).toArray(position, i * 3)
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    shapes.set(part.name || part.parent!.name, geometry)
  })
  return shapes
}

export class Traffic {
  group = new THREE.Group()
  taxis: Taxi[] = []
  private world: World
  private city: City
  private physics: Physics
  private allowed: (x: number, z: number) => boolean
  private meshes: Record<string, THREE.InstancedMesh>
  private closeUp: number
  private bodies: { body: RAPIER.RigidBody; taxi: Taxi | null }[] = []
  /** The parts of the cars, for the player's own. */
  shapes: Map<string, THREE.BufferGeometry>
  private open = new WeakMap<Segment, boolean>()
  private oneWay = new WeakMap<Segment, boolean>()
  private settled = false
  signals: Signals | null = null

  static async create(world: World, city: City, physics: Physics, allowed: (x: number, z: number) => boolean): Promise<Traffic> {
    const [taxi, cars, riders] = await Promise.all([loadShapes('taxi'), loadShapes('cars'), makeRiders()])
    const shapes = new Map([...taxi, ...cars, ...riders, ...motorbike.makeMotorbikes(), ...truck.makeTrucks()])
    return new Traffic(world, city, physics, allowed, shapes)
  }

  private constructor(world: World, city: City, physics: Physics, allowed: (x: number, z: number) => boolean,
    shapes: Map<string, THREE.BufferGeometry>) {
    this.world = world
    this.city = city
    this.physics = physics
    this.allowed = allowed
    this.shapes = shapes
    const phone = matchMedia('(pointer: coarse)').matches
    const count = phone ? 36 : 84
    this.closeUp = CLOSE_UP[phone ? 1 : 0]
    const [paint, glass, pictures, slashes, cloth] = [shiny(false), shiny(true), shiny(false, paintTrucks(phone)), shiny(false, livery()), shiny(false)]
    cloth.side = THREE.DoubleSide
    const riding = new Set(KINDS.filter(({ clothes }) => clothes).map(({ name }) => name))
    const look = (name: string) => name.endsWith('glass') ? glass : name.startsWith('truck') ? pictures : name === 'bike-body' ? slashes : riding.has(name.split('-')[0]) ? cloth : paint
    const mesh = (name: string, most: number) => {
      const made = new THREE.InstancedMesh(shapes.get(name)!, look(name), most)
      made.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      made.frustumCulled = false
      made.castShadow = !name.endsWith('glass')
      made.receiveShadow = true
      made.count = 0
      this.group.add(made)
      return made
    }
    const seen = new Map<Kind, number>()
    for (let i = 0; i < count; i++) {
      const kind = KINDS[MIX[i % MIX.length]]
      const nth = seen.get(kind) ?? 0
      seen.set(kind, nth + 1)
      this.taxis.push({
        kind, paint: new THREE.Color(kind.paints[nth % kind.paints.length] ?? '#ffffff'), clothes: new THREE.Color(kind.clothes?.[nth % kind.clothes.length]), position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, lean: 0, speed: 0, spin: 0, steer: 0,
        legs: [], along: 0, lane: 1, hurry: 1, waiting: 0, held: false, active: false,
        hire: null, kerb: 0, ridden: false, inside: false,
      })
    }
    this.meshes = {}
    for (const [kind, most] of seen) {
      for (const part of ['body', 'glass', 'driver', 'near', 'riders', 'far']) {
        if (shapes.has(`${kind.name}-${part}`)) this.meshes[`${kind.name}-${part}`] = mesh(`${kind.name}-${part}`, most)
      }
      this.meshes[kind.wheel] ??= mesh(kind.wheel, count * 4)
    }
    for (const part of ['bike-body', 'bike-fork']) this.meshes[part] = mesh(part, count)
    // Something to bump into, for the few that are closest.
    for (let i = 0; i < 8; i++) {
      const body = physics.sim.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
      physics.sim.createCollider(
        RAPIER.ColliderDesc.cuboid(0.7, 0.56, 1.66).setCollisionGroups(GROUPS.solid).setFriction(0.2), body)
      body.setEnabled(false)
      this.bodies.push({ body, taxi: null })
    }
  }

  update(camera: THREE.Vector3, player: THREE.Vector3, obstacles: Obstacle[], dt: number) {
    const height = camera.y - this.world.bed(camera.x, camera.z)
    this.group.visible = height < CEILING
    if (!this.group.visible) {
      this.settled = false
      for (const taxi of this.taxis) taxi.active = false
      this.touch(player)
      return
    }
    let spare = this.settled ? 1 : 4 // new ones each frame
    for (const taxi of this.taxis) {
      const away = Math.hypot(taxi.position.x - player.x, taxi.position.z - player.z)
      const stuck = taxi.waiting > 25 && away > NEAREST * 2
      if (taxi.hire && taxi.waiting > 9 && taxi.waiting < 100) this.unblock(taxi)
      if (taxi.active && (taxi.hire || (away < GONE && !stuck))) continue
      taxi.active = false
      if (spare-- > 0) this.appear(taxi, player)
    }
    if (this.taxis.every((taxi) => taxi.active)) this.settled = true
    for (const taxi of this.taxis) if (taxi.active) this.drive(taxi, obstacles, dt)
    this.touch(player)
    this.draw(camera)
  }

  /** Take away whatever is too close to a place. It turns up again elsewhere. */
  clear(at: THREE.Vector3) {
    for (const taxi of this.taxis) {
      if (!taxi.active || taxi.hire || taxi.position.distanceTo(at) > 11) continue
      taxi.active = false
      taxi.position.set(Infinity, 0, Infinity)
    }
  }

  /** Someone is waiting, so take away whatever has held a hired taxi up for too long. */
  private unblock(taxi: Taxi) {
    if (taxi.hire!.halt || taxi.hire!.left < 3) return
    this.clear(SPOT.set(-Math.sin(taxi.yaw), 0, -Math.cos(taxi.yaw)).multiplyScalar(6).add(taxi.position))
    taxi.waiting = 0
  }

  /** The nearest taxi stopped within reach. */
  stopped(at: THREE.Vector3, reach: number): Taxi | null {
    return this.taxis.filter((it) => it.active && !it.kind.paints.length && it.speed < 0.4 && it.position.distanceTo(at) < reach + it.kind.long * 0.6)
      .sort((a, b) => a.position.distanceToSquared(at) - b.position.distanceToSquared(at))[0] ?? null
  }

  /** Where on the network a taxi is, facing the way it can go. */
  whereabouts(taxi: Taxi, net: RoadNet): Stop | null {
    const [leg] = taxi.legs
    const { kind, under, raised } = leg.segment
    return net.snap(taxi.position.x, taxi.position.z, (s, oneWay) => {
      if (s.kind !== kind || s.under !== under || s.raised !== raised) return false
      const turn = Math.cos(heading({ segment: s, way: 1, from: 0, length: 0 }) - heading(leg))
      return (oneWay ? turn : Math.abs(turn)) > 0.7
    })
  }

  /** Send for a taxi: one that is passing, or else one from round the corner. */
  summon(net: RoadNet, to: Stop, player: THREE.Vector3, camera: THREE.Camera): Taxi | null {
    let best = null as { taxi: Taxi; legs: Leg[]; length: number; from: Stop | null } | null
    const cabs = this.taxis.filter((it) => !it.kind.paints.length && !it.hire)
    for (const taxi of cabs) {
      if (!taxi.active || taxi.position.distanceTo(player) > 260) continue
      const from = this.whereabouts(taxi, net)
      const way = from && from.distance < 8 && net.route(from, to, taxi.yaw)
      if (way && way.length > 25 && way.length < (best?.length ?? 650)) best = { taxi, legs: way.legs, length: way.length, from: null }
    }
    const look = camera.getWorldDirection(new THREE.Vector3())
    for (let i = 0; i < 30 && !best; i++) {
      const [angle, out] = [Math.random() * Math.PI * 2, 130 + Math.random() * 200]
      const from = net.snap(player.x + Math.sin(angle) * out, player.z + Math.cos(angle) * out, roomy)
      if (!from) continue
      const [dx, dz] = [from.x - camera.position.x, from.z - camera.position.z]
      const away = Math.hypot(dx, dz)
      if (away < 60 || (away < 170 && dx * look.x + dz * look.z > 0 && i < 20)) continue
      const way = net.route(from, to)
      if (!way || way.length < 60 || way.length > 1100 || !this.allowed(from.x, from.z)) continue
      const spare = cabs.filter((it) => !it.active || it.position.distanceTo(player) > 200)
        .sort((a, b) => Number(a.active) - Number(b.active) || b.position.distanceTo(player) - a.position.distanceTo(player))[0] ?? cabs[0]
      if (spare) best = { taxi: spare, legs: way.legs, length: way.length, from }
    }
    if (!best) return null
    if (best.from) this.setDown(best.taxi, best.legs)
    this.send(best.taxi, best.legs)
    return best.taxi
  }

  /** Keep a taxi where it is, for someone getting in or out. */
  hold(taxi: Taxi) {
    taxi.hire = { legs: [], left: 0, halt: true, wander: false }
  }

  /** Let a taxi go about its own business again. */
  release(taxi: Taxi) {
    taxi.hire = null
    taxi.waiting = 0
  }

  /** Give a taxi a way to go, from where it is. */
  send(taxi: Taxi, legs: Leg[]) {
    taxi.legs = [legs[0]]
    taxi.along = legs[0].from
    taxi.waiting = 0
    taxi.hire = { legs: legs.slice(1), left: Infinity, halt: false, wander: false }
  }

  /** Stand a taxi at the start of a way. */
  setDown(taxi: Taxi, legs: Leg[]) {
    taxi.legs = [legs[0]]
    taxi.along = legs[0].from
    taxi.lane = -1
    taxi.hurry = 1
    taxi.kerb = taxi.steer = taxi.waiting = 0
    const at = this.spot(taxi, legs[0], taxi.along)
    taxi.position.set(at.x, this.world.street(at.x, at.z), at.z)
    taxi.yaw = heading(legs[0])
    taxi.speed = PACE[legs[0].segment.kind] * 0.5
    taxi.active = true
    this.settle(taxi, 1)
  }

  /** Put a taxi on a road at random, out of the player's way. */
  private appear(taxi: Taxi, player: THREE.Vector3) {
    const least = this.settled ? 260 : NEAREST
    const angle = Math.random() * Math.PI * 2
    const out = least + (FURTHEST - least) * Math.sqrt(Math.random())
    const [x, z] = [player.x + Math.sin(angle) * out, player.z + Math.cos(angle) * out]
    const road = this.city.nearestRoad(x, z, (a, b) => this.allowed(a, b), true)
    if (!road || road.segment.width < 5 || !this.usable(road.segment)) return
    if (taxi.kind.heavy && !large(road.segment)) return
    if (Math.hypot(road.x - player.x, road.z - player.z) < least * 0.8) return
    if (this.taxis.some((other) => other.active && Math.hypot(other.position.x - road.x, other.position.z - road.z) < 14)) return
    const { segment } = road
    const way = this.isOneWay(segment) || Math.random() < 0.5 ? 1 : -1
    const length = Math.hypot(segment.bx - segment.ax, segment.bz - segment.az)
    const done = Math.hypot(road.x - segment.ax, road.z - segment.az)
    taxi.legs = [{ segment, way, from: way > 0 ? done : length - done, length }]
    taxi.along = taxi.legs[0].from
    taxi.lane = taxi.kind.heavy || Math.random() < 0.6 ? -1 : 1
    taxi.hurry = (taxi.kind.heavy ? 0.6 : 0.8) + Math.random() * (taxi.kind.heavy ? 0.15 : 0.35)
    const at = this.spot(taxi, taxi.legs[0], taxi.along)
    const top = segment.raised ? Infinity : -Infinity
    taxi.position.set(at.x, this.world.deck(at.x, at.z, top) ?? this.world.street(at.x, at.z), at.z)
    taxi.yaw = heading(taxi.legs[0])
    taxi.speed = PACE[segment.kind] * 0.6
    taxi.steer = taxi.lean = taxi.waiting = taxi.kerb = 0
    taxi.active = true
    this.settle(taxi, 1)
  }

  /** Whether a stretch is clear of buildings, which now and then stand on a mapped road. */
  private usable(segment: Segment): boolean {
    if (segment.kind === 1 && segment.width === BUSWAY) return false
    if (segment.under || segment.raised) return true
    let open = this.open.get(segment)
    if (open === undefined) {
      const { ax, az, bx, bz } = segment
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 6)
      open = true
      for (let i = 0; i <= steps && open; i++) {
        const [x, z] = [ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps]
        open = this.allowed(x, z) && !this.city.built(x, z, 1.5)
      }
      this.open.set(segment, open)
    }
    return open
  }

  /**
   * The tiles do not say which roads are one-way. The largest are, being mapped as two separate
   * carriageways. So is any other main road with one running the opposite way alongside.
   */
  private isOneWay(segment: Segment): boolean {
    if (segment.kind === 0) return true
    if (segment.kind === 2) return false
    let known = this.oneWay.get(segment)
    if (known === undefined) {
      const { ax, az, bx, bz } = segment
      const [x, z] = [(ax + bx) / 2, (az + bz) / 2]
      const length = Math.hypot(bx - ax, bz - az) || 1
      known = this.city.segmentsNear(x, z).some((s) => {
        if (s.kind !== 1) return false
        const [dx, dz] = [s.bx - s.ax, s.bz - s.az]
        if ((dx * (bx - ax) + dz * (bz - az)) / (length * (Math.hypot(dx, dz) || 1)) > -0.95) return false
        const { distance, t } = closest(s, x, z)
        return distance > 5 && distance < 32 && t > 0 && t < 1
      })
      this.oneWay.set(segment, known)
    }
    return known
  }

  /** The point in the lane some way along a leg. */
  private spot(taxi: Taxi, { segment, way, length, oneWay = this.isOneWay(segment) }: Leg, along: number) {
    const { ax, az, bx, bz, width } = segment
    const t = clamp(along / length, 0, 1)
    const u = way > 0 ? t : 1 - t
    const [dx, dz] = [((bx - ax) / length) * way, ((bz - az) / length) * way]
    // Left is towards (dz, -dx). Two-way roads have one lane each way.
    const usual = oneWay ? (width > 7 ? -taxi.lane * width * 0.22 : 0) : width * 0.25
    const lane = taxi.kind.clothes ? Math.max(width / 2 - 0.9, usual) : usual // motorbikes slip by along the edge
    const left = lane + (Math.max(width / 2 - 0.95, lane) - lane) * taxi.kerb
    return { x: ax + (bx - ax) * u + dz * left, z: az + (bz - az) * u - dx * left }
  }

  /** Choose where to go at the end of the last known leg. */
  private extend(taxi: Taxi) {
    if (taxi.hire && !taxi.hire.wander) {
      const next = taxi.hire.legs.shift()
      if (next) taxi.legs.push(next)
      return !!next
    }
    const last = taxi.legs[taxi.legs.length - 1]
    const { segment } = last
    const [x, z] = last.way > 0 ? [segment.bx, segment.bz] : [segment.ax, segment.az]
    const facing = heading(last)
    const choices: { leg: Leg; weight: number }[] = []
    for (const next of this.city.segmentsNear(x, z)) {
      if (next === segment || next.kind > 2 || next.width < 5) continue
      const { distance, t } = closest(next, x, z)
      if (distance > 1.2) continue
      // One passing overhead does not meet this one.
      if (next.raised !== segment.raised && (this.world.deck(x, z) ?? 0) - this.world.street(x, z) > 0.5) continue
      const length = Math.hypot(next.bx - next.ax, next.bz - next.az)
      for (const way of this.isOneWay(next) ? [1] : [1, -1]) {
        const from = (way > 0 ? t : 1 - t) * length
        if (length - from < 1.5) continue
        const leg = { segment: next, way, from, length }
        const turn = Math.abs(wrap(heading(leg) - facing))
        if (turn > 2.3 || !this.usable(next)) continue
        choices.push({ leg, weight: Math.exp(-1.1 * turn) * (taxi.kind.heavy && !large(next) ? 0.01 : next.kind === 2 ? 0.5 : 1) })
      }
    }
    let pick = Math.random() * choices.reduce((sum, c) => sum + c.weight, 0)
    const chosen = choices.find((c) => (pick -= c.weight) <= 0)
    // Nowhere to go, so turn round. A one-way road that runs out can only be left by vanishing.
    if (chosen) taxi.legs.push(chosen.leg)
    else if (!this.isOneWay(segment)) taxi.legs.push({ segment, way: -last.way, from: 0, length: last.length })
    else return false
    return true
  }

  private drive(taxi: Taxi, obstacles: Obstacle[], dt: number) {
    const { position } = taxi
    // Keep the point being steered for a little way in front.
    const lead = 4 + taxi.speed * 0.45
    let at = this.spot(taxi, taxi.legs[0], taxi.along)
    for (let i = 0; i < 40 && Math.hypot(at.x - position.x, at.z - position.z) < lead; i++) {
      taxi.along += 0.5
      if (taxi.along >= taxi.legs[0].length) {
        if (taxi.legs.length < 2 && !this.extend(taxi)) {
          if (taxi.hire && !taxi.hire.wander) taxi.along = taxi.legs[0].length
          else taxi.waiting = 100
          break
        }
        taxi.legs.shift()
        taxi.along = taxi.legs[0].from
      }
      at = this.spot(taxi, taxi.legs[0], taxi.along)
    }
    // Look further on, to slow before a bend rather than in it.
    let ahead = taxi.legs[0].length - taxi.along
    let bend = Math.abs(wrap(heading(taxi.legs[0]) - taxi.yaw))
    const sight = taxi.speed * 1.4 + 4
    for (let i = 1; ahead < sight && i < 12; i++) {
      if (!taxi.legs[i] && !this.extend(taxi)) break
      bend = Math.max(bend, Math.abs(wrap(heading(taxi.legs[i]) - taxi.yaw)))
      ahead += taxi.legs[i].length - taxi.legs[i].from
    }
    const { kind, width } = taxi.legs[0].segment
    let want = PACE[kind] * taxi.hurry * (width < 6 ? 0.75 : 1)
    want = Math.max(3.2, want * (1 - Math.min(bend, 1.2) * 0.72)) * (1 - 0.2 * WET.value) // slower in the wet
    want = Math.min(want, LIMIT[kind] ?? LIMIT[2])

    const { hire } = taxi
    if (hire && !hire.wander) {
      const rest = (legs: Leg[]) => legs.reduce((sum, { from, length }) => sum + length - from, 0)
      hire.left = Math.hypot(at.x - position.x, at.z - position.z) + taxi.legs[0].length - taxi.along + rest(taxi.legs.slice(1)) + rest(hire.legs)
      want = hire.left < 1.6 ? 0 : Math.min(want, Math.sqrt(3.2 * hire.left))
    }
    if (hire?.halt) want = 0
    const pulling = hire && (hire.halt || (!hire.wander && hire.left < 34))
    taxi.kerb = clamp(taxi.kerb + (pulling ? dt / 2.2 : -dt / 2), 0, 1)

    const room = this.room(taxi, obstacles)
    want = Math.min(want, Math.max(0, (room - 1.6) * 0.9))
    taxi.speed += clamp(want - taxi.speed, (hire?.halt ? -3.2 : -9) * dt, (taxi.kind.heavy ? 1.1 : 2.4) * dt)
    taxi.speed = Math.min(taxi.speed, LIMIT[kind] ?? LIMIT[2])
    if (taxi.speed < 0.05 && want === 0) taxi.speed = 0
    taxi.waiting = taxi.waiting >= 100 ? 100 : taxi.speed < 0.3 && !taxi.held ? taxi.waiting + dt : 0

    const base = taxi.kind.rear - taxi.kind.front
    const off = wrap(Math.atan2(position.x - at.x, position.z - at.z) - taxi.yaw)
    const reach = Math.max(Math.hypot(at.x - position.x, at.z - position.z), 2)
    const steer = clamp(Math.atan((2 * base * Math.sin(off)) / reach) * (Math.abs(off) > 1.6 ? 3 : 1), -0.68, 0.68)
    taxi.steer += (steer - taxi.steer) * (1 - Math.exp(-dt * 9))
    taxi.yaw = wrap(taxi.yaw + (taxi.speed * Math.tan(taxi.steer) * dt) / base)
    const lean = taxi.kind.clothes ? clamp(Math.atan((taxi.speed ** 2 * Math.tan(taxi.steer)) / (base * 9.8)), -0.55, 0.55) : 0
    taxi.lean += (lean - taxi.lean) * (1 - Math.exp(-dt * 6))
    position.x -= Math.sin(taxi.yaw) * taxi.speed * dt
    position.z -= Math.cos(taxi.yaw) * taxi.speed * dt
    taxi.spin -= (taxi.speed * dt) / taxi.kind.radius
    this.settle(taxi, 1 - Math.exp(-dt * 14))
  }

  /** Clear metres in front of the bumper. */
  private room(taxi: Taxi, obstacles: Obstacle[]): number {
    const { position, yaw } = taxi
    const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)]
    let room = 60
    let held = false
    const check = (x: number, y: number, z: number, wide: number, deep: number, still = false) => {
      if (Math.abs(y - position.y) > 3.5) return // on a bridge, or under one
      const [dx, dz] = [x - position.x, z - position.z]
      const front = dx * fx + dz * fz
      if (front < 0.5 || front > 60) return
      if (Math.abs(dx * fz - dz * fx) < wide + taxi.kind.wide + 0.15 && front - taxi.kind.long - deep < room) [room, held] = [front - taxi.kind.long - deep, still]
    }
    for (const other of this.taxis) {
      if (other === taxi || !other.active) continue
      if (Math.abs(other.position.x - position.x) > 60 || Math.abs(other.position.z - position.z) > 60) continue
      const along = Math.cos(other.yaw - yaw)
      // Leave oncoming ones to pass. Of two that cross, one always gives way, so neither waits for the other.
      if (along < -0.6 || (along < 0.6 && this.taxis.indexOf(other) > this.taxis.indexOf(taxi))) continue
      check(other.position.x, other.position.y, other.position.z, other.kind.wide + 0.05, other.kind.long, other.held)
    }
    for (const { x, y, z, radius } of obstacles) check(x, y, z, radius, radius)
    // Up on a flyover, those below are for others.
    const stop = taxi.legs[0].segment.raised ? Infinity : this.signals?.ahead(position.x, position.z, fx, fz, taxi.speed, taxi.kind.long) ?? Infinity
    if (stop < room) [room, held] = [stop, true]
    taxi.held = held
    return room
  }

  /** Stand on the ground, tilted as it is. */
  private settle(taxi: Taxi, ease: number) {
    const { position: p, yaw, kind: { front: ahead, rear: behind, track } } = taxi
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
    const g = (right: number, back: number) => this.world.ground(p.x + cos * right + sin * back, p.z - sin * right + cos * back, p.y)
    const [front, rear, right, left] = [g(0, ahead), g(0, behind), g(track, 0), g(-track, 0)]
    p.y += ((front + rear) / 2 - p.y) * ease
    taxi.pitch += (Math.atan2(front - rear, behind - ahead) - taxi.pitch) * ease
    taxi.roll += (Math.atan2(right - left, track * 2) - taxi.roll) * ease
  }

  private pose(taxi: Taxi, out: THREE.Quaternion) {
    return out.setFromEuler(EULER.set(taxi.pitch, taxi.yaw, taxi.roll + taxi.lean, 'YXZ'))
  }

  /** Move the solid shapes to the closest taxis. */
  private touch(player: THREE.Vector3) {
    const near = this.taxis
      .filter((t) => t.active && !t.ridden && t.position.distanceToSquared(player) < SOLID * SOLID)
      .sort((a, b) => a.position.distanceToSquared(player) - b.position.distanceToSquared(player))
      .slice(0, this.bodies.length)
    for (const slot of this.bodies) if (slot.taxi && !near.includes(slot.taxi)) slot.taxi = null
    for (const taxi of near) {
      if (this.bodies.some((slot) => slot.taxi === taxi)) continue
      const slot = this.bodies.find((s) => !s.taxi)!
      slot.taxi = taxi
      const { wide, high, long } = taxi.kind
      const tall = (high - 0.22) / 2 // clear of the road
      slot.body.collider(0).setHalfExtents({ x: wide, y: tall, z: long })
      slot.body.collider(0).setTranslationWrtParent({ x: 0, y: 0.22 + tall, z: 0 })
      slot.body.setTranslation(this.physics.toLocal(taxi.position), false)
      slot.body.setRotation(this.pose(taxi, TURN), false)
    }
    for (const { body, taxi } of this.bodies) {
      if (body.isEnabled() !== !!taxi) body.setEnabled(!!taxi)
      if (!taxi) continue
      body.setNextKinematicTranslation(this.physics.toLocal(taxi.position))
      body.setNextKinematicRotation(this.pose(taxi, TURN))
    }
  }

  /** Where a taxi stands. */
  standing(taxi: Taxi, out: THREE.Matrix4): THREE.Matrix4 {
    return out.compose(taxi.position, this.pose(taxi, TURN), ONE)
  }

  light(lights: Headlights, camera: THREE.Vector3) {
    for (const taxi of this.taxis) {
      if (!taxi.active) continue
      BODY.compose(taxi.position, this.pose(taxi, TURN), ONE)
      lights.add(BODY, taxi.kind.head, BODY, taxi.kind.tail, camera, taxi.lean)
    }
  }

  private draw(camera: THREE.Vector3) {
    const used: Record<string, number> = {}
    const put = (name: string, matrix: THREE.Matrix4, paint?: THREE.Color) => {
      used[name] ??= 0
      if (paint) this.meshes[name].setColorAt(used[name], paint)
      this.meshes[name].setMatrixAt(used[name]++, matrix)
    }
    for (const taxi of this.taxis) {
      if (!taxi.active) continue
      const { name, wheel, front, rear, track, radius, paints, clothes } = taxi.kind
      const paint = paints.length ? taxi.paint : undefined
      BODY.compose(taxi.position, this.pose(taxi, TURN), ONE)
      if (taxi.position.distanceTo(camera) > this.closeUp) {
        put(`${name}-far`, BODY, clothes ? taxi.clothes : paint) // which show more than the bike
        continue
      }
      put(clothes ? 'bike-body' : `${name}-body`, BODY, paint)
      if (clothes) {
        put(`${name}-${taxi.position.distanceTo(camera) < FACES ? 'near' : 'riders'}`, BODY, taxi.clothes)
        // The fork turns about the steering head, and the front wheel with it.
        motorbike.turned(taxi.steer, FORK).premultiply(BODY)
        put('bike-fork', FORK, paint)
        for (const [z, on] of [[front, FORK], [rear, BODY]] as const) {
          put(wheel, WHEEL.makeRotationX(taxi.spin).setPosition(0, radius, z).premultiply(on))
        }
        continue
      }
      if (!taxi.inside && this.meshes[`${name}-glass`]) put(`${name}-glass`, BODY)
      if (this.meshes[`${name}-driver`]) put(`${name}-driver`, BODY) // taxi drivers are part of the taxi
      for (const z of [front, rear]) {
        for (const side of [-1, 1]) {
          // The hub faces outwards, so on the left the wheel is turned about and rolls the other way.
          EULER.set(side * taxi.spin, (z === front ? taxi.steer : 0) + (side < 0 ? Math.PI : 0), 0, 'YXZ')
          WHEEL.compose(SPOT.set(side * track, radius, z), TURN.setFromEuler(EULER), ONE)
          put(wheel, WHEEL.premultiply(BODY))
        }
      }
    }
    for (const [name, mesh] of Object.entries(this.meshes)) {
      mesh.count = used[name] ?? 0
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}

const [EULER, TURN, SPOT] = [new THREE.Euler(), new THREE.Quaternion(), new THREE.Vector3()]
const [BODY, WHEEL, FORK, ONE] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3(1, 1, 1)]

/** Facing -z at 0, turning left as it grows. */
function heading({ segment, way }: Leg): number {
  return Math.atan2((segment.ax - segment.bx) * way, (segment.az - segment.bz) * way)
}

function closest(s: Segment, x: number, z: number) {
  const [dx, dz] = [s.bx - s.ax, s.bz - s.az]
  const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  return { t, distance: Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) }
}
