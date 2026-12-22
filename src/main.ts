import * as THREE from 'three'
import './style.css'
import { Soundscape } from './audio.ts'
import { Benches } from './benches.ts'
import { Buses } from './buses.ts'
import { Centaurus } from './centaurus.ts'
import { Detail } from './detail.ts'
import { Dressing } from './dressing.ts'
import { Drone } from './drone.ts'
import { Kites } from './glider.ts'
import { Grass } from './ground.ts'
import { Hud, setStatus } from './hud.ts'
import { store } from './store.ts'
import { Input } from './input.ts'
import { blow, loadKit } from './kit.ts'
import { MetroStation } from './metro.ts'
import { Monument } from './monument.ts'
import { Mosque } from './mosque.ts'
import { Physics } from './physics.ts'
import { Player } from './player.ts'
import { School } from './school.ts'
import { HAZE, Light, makeHorizon, makeSky, type Grounds } from './scenery.ts'
import { City } from './tiles.ts'
import { timings } from './timing.ts'
import { Traffic } from './traffic.ts'
import { makeDeck } from './deck.ts'
import { makeTunnel } from './tunnel.ts'
import { Welcome } from './welcome.ts'
import { World } from './world.ts'

async function start() {
  const welcome = new Welcome()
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
  const [physics, kit, mosque, monument, centaurus, stations, school] = await Promise.all([
    Physics.create(world, city), loadKit(), Mosque.load(world, anisotropy), Monument.load(world, anisotropy), Centaurus.load(world, anisotropy),
    MetroStation.load(world, anisotropy), School.load(world, anisotropy)])
  const modelled = [mosque, monument, centaurus, ...stations, school]
  const landmarks = new THREE.Group().add(...modelled.map(({ group }) => group))
  const grounds: Grounds = {
    contains: (x, z) => modelled.some((it) => it.contains(x, z)),
    roofed: (x, z) => modelled.some((it) => it.roofed(x, z)),
  }
  const buses = await Buses.load(world, physics, stations)
  const dressing = new Dressing(world, city, kit.shapes, kit.material, (x, z) => grounds.contains(x, z) || buses.passes(x, z) || world.flyovers.some((it) => it.within(x, z, 0.5)), school.trees)
  physics.dressing = detail.dressing = dressing
  const grass = new Grass(world)
  const tunnels = new THREE.Group().add(...world.underpasses.map((underpass) => makeTunnel(world, city, underpass)), ...world.flyovers.map((flyover) => makeDeck(world, flyover)))
  for (const model of [...landmarks.children, ...tunnels.children]) physics.addModel(model)
  for (const { steps } of modelled) physics.addBarrier(steps.centre, steps.half, steps.angle)
  const traffic = await Traffic.create(world, city, physics, (x, z) => !grounds.contains(x, z))
  const player = new Player(world, city, physics, new Input(canvas), camera, drone, grounds, traffic.shapes)
  welcome.attach({
    wear: (look) => player.wear(look),
    // Come down to stand before the mosque, unless already out and about.
    begin: () => {
      if (player.mode !== 'drone') return
      const [x, z] = world.info.landmarks['Faisal Mosque'].centre
      const view = drone.viewOf(x, z, 330, 60, 150)
      drone.jump(view)
      camera.rotation.set(view.pitch, view.yaw, 0, 'YXZ')
      player.go('walk')
    },
  })
  const kites = new Kites(world)
  scene.add(sky, light.group, city.group, makeHorizon(world), landmarks, tunnels, player.group, kites.mesh, dressing.group, grass.mesh, traffic.group, buses.group)
  const saved = store.load()
  const sound = new Soundscape(saved.prefs.muted, (muted) => store.savePrefs({ ...store.load().prefs, muted }))
  sound.mount(document.querySelector('#hud-right')!)
  addEventListener('keydown', (event) => {
    if (event.code === 'KeyM' && !event.repeat && !document.body.classList.contains('welcoming')) sound.setMuted(!sound.muted)
  })
  const hud = new Hud(world, drone, player, saved.prefs, (prefs) => store.savePrefs({ ...store.load().prefs, labels: prefs.labels }))

  // Start above Blue Area, looking up the avenue to the mosque and the hills.
  // ?at=x,z,height,yaw,pitch opens a particular view instead.
  // Otherwise resume the last visit.
  const at = new URLSearchParams(location.search).get('at')?.split(',').map(Number)
  if (at?.length === 5 && at.every(Number.isFinite)) {
    const [x, z, height, yaw, pitch] = at
    drone.jump({ position: new THREE.Vector3(x, world.ground(x, z) + height, z), yaw, pitch })
  } else if (saved.last) {
    player.restore(saved.last)
    physics.follow(player.position)
  } else {
    drone.jump({ position: new THREE.Vector3(500, world.ground(500, 1500) + 520, 1500), yaw: 0.42, pitch: -0.16 })
  }

  const remember = () => {
    const { mode, position } = player
    const { yaw, pitch } = player.view()
    store.saveLast({ mode, x: position.x, y: position.y, z: position.z, yaw, pitch })
  }
  addEventListener('pagehide', remember)
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') remember()
  })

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
  const state = { settled: false, frames: 0, renderer, drone, city, player, physics, detail, dressing, grass, benches, traffic, buses, sound, timings }
  if (import.meta.env.DEV) Object.assign(window, { game: state })
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1)
    last = now
    was.copy(player.position)
    player.update(dt)
    sound.update(dt, player.listen(dt))
    kites.update(player.position, now / 1000)
    state.settled = city.update(camera.position, ready ? 5 : 30)
    blow(now / 1000)
    if (ready) dressing.update(camera, dt)
    // Lead the player by a couple of seconds, unless they have just jumped somewhere.
    ahead.subVectors(player.position, was).multiplyScalar(2 / Math.max(dt, 0.001))
    if (ahead.length() > 70) ahead.setLength(ahead.length() > 2000 ? 0 : 70)
    detail.update(ahead.add(player.position), player.altitude, dt, 3)
    benches.update(camera.position)
    if (ready) {
      const inTheWay = player.inTheWay()
      buses.update(camera.position, player.position, inTheWay, traffic.taxis, dt)
      traffic.update(camera.position, player.position, [...inTheWay, ...buses.inTheWay(player.position)], dt)
    }
    grass.update(camera.position)
    if (!ready && city.loaded >= 40) {
      ready = true
      welcome.arrive()
      setStatus('')
    }
    if (city.failed) setStatus(city.failed.message)
    light.follow(camera, world.ground(camera.position.x, camera.position.z, camera.position.y))
    hud.update()
    if (now > textDue) {
      textDue = now + 250
      hud.updateText()
      remember()
    }
    renderer.render(scene, camera)
    state.frames++
  })
}

start().catch((error: unknown) => {
  console.error(error)
  setStatus(error instanceof Error ? error.message : 'Could not start.')
})
