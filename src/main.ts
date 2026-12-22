import * as THREE from 'three'
import './style.css'
import { Atmosphere, TIME_CHOICES } from './atmosphere.ts'
import { Soundscape } from './audio.ts'
import { Benches } from './benches.ts'
import { Buses } from './buses.ts'
import { Centaurus } from './centaurus.ts'
import { HAZE } from './daylight.ts'
import { Detail } from './detail.ts'
import { Dressing } from './dressing.ts'
import { Drone } from './drone.ts'
import { Kites } from './glider.ts'
import { Grass } from './ground.ts'
import { Headlights } from './headlights.ts'
import { Hud, setStatus } from './hud.ts'
import { store } from './store.ts'
import { Input } from './input.ts'
import { blow, loadKit } from './kit.ts'
import { MetroStation } from './metro.ts'
import { Minimap } from './minimap.ts'
import { RIDE } from './models.ts'
import { Monument } from './monument.ts'
import { Mosque } from './mosque.ts'
import { Pace } from './pace.ts'
import { Picture } from './picture.ts'
import { Pedestrians, type Vehicle } from './pedestrians.ts'
import { Physics } from './physics.ts'
import { Player } from './player.ts'
import { School } from './school.ts'
import { Light, makeHorizon, makeSky, type Grounds } from './scenery.ts'
import { City } from './tiles.ts'
import { timings } from './timing.ts'
import { SALOON, Traffic } from './traffic.ts'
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

  // Phones draw straight to the screen.
  const picture = matchMedia('(pointer: coarse)').matches ? null : new Picture()

  const world = await World.load()
  const scene = new THREE.Scene()
  const fog = scene.fog = new THREE.FogExp2(HAZE, 0.000038)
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
  const dressing = new Dressing(world, city, kit.shapes, kit.material, kit.lamp, (x, z) => grounds.contains(x, z) || buses.passes(x, z) || world.flyovers.some((it) => it.within(x, z, 0.5)), school.trees)
  physics.dressing = detail.dressing = dressing
  const grass = new Grass(world)
  const tunnels = new THREE.Group().add(...world.underpasses.map((underpass) => makeTunnel(world, city, underpass)), ...world.flyovers.map((flyover) => makeDeck(world, flyover)))
  for (const model of [...landmarks.children, ...tunnels.children]) physics.addModel(model)
  for (const { steps } of modelled) physics.addBarrier(steps.centre, steps.half, steps.angle)
  const traffic = await Traffic.create(world, city, physics, (x, z) => !grounds.contains(x, z))
  const people = await Pedestrians.load(world, city, physics, dressing, grounds, { mosque, monument, centaurus, stations })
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
  player.onCar = (at) => traffic.clear(at)
  const kites = new Kites(world)
  scene.add(sky, light.group, city.group, makeHorizon(world), landmarks, tunnels, player.group, kites.mesh, dressing.group, grass.mesh, traffic.group, buses.group, people.group)
  const saved = store.load()
  // ?time=night and ?weather=65 (a WMO weather code) show a particular sky.
  const asked = new URLSearchParams(location.search)
  const time = TIME_CHOICES.find((it) => it === asked.get('time')) ?? saved.prefs.time
  const air = new Atmosphere(fog, light, time, asked.has('weather') ? Number(asked.get('weather')) : null,
    (time) => store.savePrefs({ ...store.load().prefs, time }))
  air.finished = picture !== null
  const lights = new Headlights()
  scene.add(air.rain.mesh, lights.group)
  const sound = new Soundscape(saved.prefs.muted, (muted) => store.savePrefs({ ...store.load().prefs, muted }))
  sound.mount(document.querySelector('#hud-right')!)
  air.mount(document.querySelector('#hud-right')!)
  const minimap = new Minimap(world, city, player, traffic, buses, saved.prefs.map, (map) => store.savePrefs({ ...store.load().prefs, map }))
  addEventListener('keydown', (event) => {
    if (event.repeat || document.body.classList.contains('welcoming')) return
    if (event.code === 'KeyM') sound.setMuted(!sound.muted)
    if (event.code === 'KeyT') air.next()
    if (event.code === 'KeyN') minimap.toggle()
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
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75) * pace.scale)
    renderer.setSize(innerWidth, innerHeight, false)
    picture?.resize(renderer.domElement.width, renderer.domElement.height)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  const pace = new Pace(resize)
  addEventListener('resize', resize)
  resize()

  let last = performance.now()
  let textDue = 0
  let ready = false
  const was = new THREE.Vector3()
  const ahead = new THREE.Vector3()
  const chassis = new THREE.Matrix4()
  const state = { settled: false, frames: 0, renderer, drone, city, player, physics, detail, dressing, grass, benches, traffic, buses, people, sound, air, lights, minimap, pace, timings }
  if (import.meta.env.DEV) Object.assign(window, { game: state })
  renderer.setAnimationLoop((now) => {
    pace.frame((now - last) / 1000, ready && state.settled)
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1)
    last = now
    was.copy(player.position)
    player.update(dt)
    sound.update(dt, player.listen(dt), air.wet, air.wind)
    kites.update(player.position, now / 1000)
    state.settled = city.update(camera.position, ready ? 5 : 30)
    blow(dt, air.wind)
    if (ready) dressing.update(camera, dt)
    // Lead the player by a couple of seconds, unless they have just jumped somewhere.
    ahead.subVectors(player.position, was).multiplyScalar(2 / Math.max(dt, 0.001))
    if (ahead.length() > 70) ahead.setLength(ahead.length() > 2000 ? 0 : 70)
    detail.update(ahead.add(player.position), player.altitude, dt, 3)
    benches.update(camera.position)
    if (ready) {
      const cars: Vehicle[] = traffic.taxis.filter((it) => it.active).map(({ position, yaw, speed, kind }) => ({ position, yaw, speed, wide: kind.wide, long: kind.long }))
      const own = player.mode === 'drive' ? { position: player.car.position, yaw: player.car.yaw, speed: player.car.speed, wide: SALOON.wide, long: SALOON.long } : null
      if (own) cars.push(own)
      people.update(camera, player.position, player.mode === 'walk', cars, own, air.hour, air.wet, dt)
      const inTheWay = [...player.inTheWay(), ...people.inTheWay()]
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
    // No rain in the tunnels, or under the roofs of the landmarks when near the ground.
    const { x, y, z } = camera.position
    const under = y < world.bed(x, z) - 0.5 || (player.mode !== 'drone' && player.altitude < 12 && grounds.roofed(x, z))
    air.update(dt, camera.position, !under)
    lights.begin(air.dim)
    if (player.mode === 'drive') {
      const { group } = player.car.model
      group.updateMatrix()
      chassis.makeTranslation(0, -RIDE, 0).premultiply(group.matrix)
      lights.add(chassis, SALOON.head, chassis, SALOON.tail, camera.position)
      lights.drive(chassis, SALOON.head)
    }
    if (ready) {
      traffic.light(lights, camera.position)
      buses.light(lights, camera.position)
    }
    lights.end(fog.density, renderer.domElement.height)
    light.follow(camera, world.ground(camera.position.x, camera.position.z, camera.position.y))
    hud.update()
    minimap.update(dt)
    if (now > textDue) {
      textDue = now + 250
      hud.updateText(air.text)
      remember()
    }
    if (picture) picture.render(renderer, scene, camera, fog.density)
    else renderer.render(scene, camera)
    state.frames++
  })
}

start().catch((error: unknown) => {
  console.error(error)
  setStatus(error instanceof Error ? error.message : 'Could not start.')
})
