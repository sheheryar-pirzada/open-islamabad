import * as THREE from 'three'
import './style.css'
import { Benches } from './benches.ts'
import { Centaurus } from './centaurus.ts'
import { Detail } from './detail.ts'
import { Dressing } from './dressing.ts'
import { Drone } from './drone.ts'
import { Kites } from './glider.ts'
import { Grass } from './ground.ts'
import { Hud, setStatus } from './hud.ts'
import { Input } from './input.ts'
import { blow, loadKit } from './kit.ts'
import { MetroStation } from './metro.ts'
import { Monument } from './monument.ts'
import { Physics } from './physics.ts'
import { Player } from './player.ts'
import { HAZE, Light, makeHorizon, makeLandmarks, makeSky, type Grounds } from './scenery.ts'
import { City } from './tiles.ts'
import { Traffic } from './traffic.ts'
import { World } from './world.ts'

async function start() {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true

  const world = await World.load()
  const scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2(HAZE, 0.000038)
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 70000)
  const drone = new Drone(world, camera)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const city = new City(world, anisotropy)
  const benches = new Benches(world, city)
  const detail = new Detail(city, anisotropy)
  const sky = makeSky()
  const light = new Light()
  const { group: landmarks, courtyard } = makeLandmarks(world)
  const [physics, kit, monument, centaurus, stations] = await Promise.all([
    Physics.create(world, city), loadKit(), Monument.load(world, anisotropy), Centaurus.load(world, anisotropy),
    MetroStation.load(world, anisotropy)])
  const modelled = [monument, centaurus, ...stations]
  landmarks.add(...modelled.map(({ group }) => group))
  const grounds: Grounds = {
    contains: (x, z) => !!courtyard?.contains(x, z) || modelled.some((it) => it.contains(x, z)),
    roofed: (x, z) => !!courtyard?.roofed(x, z) || modelled.some((it) => it.roofed(x, z)),
  }
  const dressing = new Dressing(world, city, kit.shapes, kit.material, grounds.contains)
  physics.dressing = detail.dressing = dressing
  const grass = new Grass(world)
  for (const landmark of landmarks.children) physics.addModel(landmark)
  if (courtyard) physics.addBarrier(courtyard.centre, courtyard.half, courtyard.angle)
  for (const { steps } of modelled) physics.addBarrier(steps.centre, steps.half, steps.angle)
  const traffic = await Traffic.create(world, city, physics, (x, z) => !grounds.contains(x, z))
  const player = new Player(world, city, physics, new Input(canvas), camera, drone, grounds)
  const kites = new Kites(world)
  scene.add(sky, light.group, city.group, makeHorizon(world), landmarks, player.group, kites.mesh, dressing.group, grass.mesh, traffic.group)
  const hud = new Hud(world, drone, player)

  // Start above Blue Area, looking up the avenue to the mosque and the hills.
  // ?at=x,z,height,yaw,pitch opens a particular view instead.
  const at = new URLSearchParams(location.search).get('at')?.split(',').map(Number)
  if (at?.length === 5 && at.every(Number.isFinite)) {
    const [x, z, height, yaw, pitch] = at
    drone.jump({ position: new THREE.Vector3(x, world.ground(x, z) + height, z), yaw, pitch })
  } else {
    drone.jump({ position: new THREE.Vector3(500, world.ground(500, 1500) + 520, 1500), yaw: 0.42, pitch: -0.16 })
  }

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    renderer.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  let last = performance.now()
  let textDue = 0
  let ready = false
  const was = new THREE.Vector3()
  const ahead = new THREE.Vector3()
  const state = { settled: false, frames: 0, renderer, drone, city, player, physics, detail, dressing, grass, benches, traffic }
  if (import.meta.env.DEV) Object.assign(window, { game: state })
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1)
    last = now
    was.copy(player.position)
    player.update(dt)
    kites.update(player.position, now / 1000)
    state.settled = city.update(camera.position, ready ? 5 : 30)
    blow(now / 1000)
    if (ready) dressing.update(camera, dt)
    // Lead the player by a couple of seconds, unless they have just jumped somewhere.
    ahead.subVectors(player.position, was).multiplyScalar(2 / Math.max(dt, 0.001))
    if (ahead.length() > 70) ahead.setLength(ahead.length() > 2000 ? 0 : 70)
    detail.update(ahead.add(player.position), player.altitude, dt, 3)
    benches.update(camera.position)
    if (ready) traffic.update(camera.position, player.position, player.inTheWay(), dt)
    grass.update(camera.position)
    if (!ready && city.loaded >= 40) {
      ready = true
      setStatus('')
    }
    if (city.failed) setStatus(city.failed.message)
    light.follow(camera, world.ground(camera.position.x, camera.position.z))
    hud.update()
    if (now > textDue) {
      textDue = now + 250
      hud.updateText()
    }
    renderer.render(scene, camera)
    state.frames++
  })
}

start().catch((error: unknown) => {
  console.error(error)
  setStatus(error instanceof Error ? error.message : 'Could not start.')
})
