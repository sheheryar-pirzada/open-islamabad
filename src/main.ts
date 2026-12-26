import * as THREE from 'three'
import './style.css'
import { Atlas } from './atlas.ts'
import { Atmosphere, TIME_CHOICES } from './atmosphere.ts'
import { Soundscape } from './audio.ts'
import { loadPacker } from './bc7.ts'
import { Benches } from './benches.ts'
import { Buses, loadRoute } from './buses.ts'
import { Campus } from './campus.ts'
import { Centaurus } from './centaurus.ts'
import { Chat } from './chat.ts'
import { Crew } from './crew.ts'
import { HAZE } from './daylight.ts'
import { Detail } from './detail.ts'
import { Dressing } from './dressing.ts'
import { Drone } from './drone.ts'
import { Kites } from './glider.ts'
import { Grass } from './ground.ts'
import { Fade } from './fade.ts'
import { far, Guide, lasting } from './guide.ts'
import { Headlights } from './headlights.ts'
import { Hud, setStatus } from './hud.ts'
import { store } from './store.ts'
import { Input } from './input.ts'
import { Jobs } from './jobs.ts'
import { Cabinet } from './cabinet.ts'
import { Court } from './court.ts'
import { Fountain } from './fountain.ts'
import { Footbridge } from './footbridge.ts'
import { keptClear } from './keepout.ts'
import { blow, loadKit } from './kit.ts'
import { Line } from './line.ts'
import { MetroStation } from './metro.ts'
import { Minimap } from './minimap.ts'
import { Monument } from './monument.ts'
import { Mosque } from './mosque.ts'
import { Pace } from './pace.ts'
import { NOZZLE } from './jet-model.ts'
import { Photo } from './photo.ts'
import { Picture } from './picture.ts'
import { Parked } from './parked.ts'
import { Pedestrians, type Vehicle } from './pedestrians.ts'
import { Parliament } from './parliament.ts'
import { Presidency } from './presidency.ts'
import { Physics } from './physics.ts'
import { Planting } from './planting.ts'
import { Player } from './player.ts'
import { Rides } from './rides.ts'
import { RoadNet } from './roads.ts'
import { School } from './school.ts'
import { Light, makeHorizon, makeSky, type Grounds } from './scenery.ts'
import { City } from './tiles.ts'
import { timed, timings } from './timing.ts'
import { Signals } from './signals.ts'
import { Traffic } from './traffic.ts'
import { Trip, type Card } from './trip.ts'
import { makeDeck } from './deck.ts'
import { makeTunnel } from './tunnel.ts'
import { Visor } from './visor.ts'
import { Welcome } from './welcome.ts'
import { World } from './world.ts'

async function start() {
  const welcome = new Welcome()
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!
  // Phones draw straight to the screen. Elsewhere picture.ts smooths the edges, so the canvas need not.
  const direct = matchMedia('(pointer: coarse)').matches
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: direct, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true

  const picture = direct ? null : new Picture()

  const world = await World.load()
  const scene = new THREE.Scene()
  const fog = scene.fog = new THREE.FogExp2(HAZE, 0.000038)
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 70000)
  const drone = new Drone(world, camera)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const city = new City(world, anisotropy)
  const crew = Crew.start(world)
  city.upload = (texture) => renderer.initTexture(texture)
  city.onTile = (tile, map) => crew?.tell({ type: 'tile', tile: tile.index, map })
  if (crew && renderer.extensions.has('EXT_texture_compression_bptc')) {
    loadPacker().then((module) => {
      crew.tell({ type: 'packer', module })
      city.packer = crew
    }).catch(console.warn) // and the pictures stay as they are, which only takes more memory
  }
  const benches = new Benches(world, city)
  const detail = new Detail(city, anisotropy)
  const sky = makeSky()
  const light = new Light()
  const red = loadRoute()
  const [physics, kit, mosque, monument, centaurus, stations, school, campus] = await Promise.all([
    Physics.create(world, city), loadKit(world.info), Mosque.load(world, anisotropy), Monument.load(world, anisotropy), Centaurus.load(world, anisotropy),
    MetroStation.load(world, anisotropy, red), School.load(world, anisotropy), Campus.load(world, anisotropy)])
  const parliament = new Parliament(anisotropy)
  const presidency = new Presidency(anisotropy)
  const modelled = [mosque, monument, centaurus, ...stations, school, campus, new Court(anisotropy), parliament, presidency, new Cabinet(anisotropy), ...Fountain.all(anisotropy)]
  const planted = [...school.trees, ...campus.trees, ...parliament.trees, ...presidency.trees]
  const landmarks = new THREE.Group().add(...modelled.map(({ group }) => group))
  const grounds: Grounds = {
    contains: (x, z) => modelled.some((it) => it.contains(x, z)),
    roofed: (x, z) => modelled.some((it) => it.roofed(x, z)),
    shoeless: (feet) => modelled.some((it) => it.shoeless(feet)),
  }
  const buses = await Buses.load(world, physics, stations, await red)
  const footbridges = Footbridge.all(world)
  const plots = [...modelled, ...footbridges].map((it) => it.plot)
  crew?.tell({ type: 'grounds', plots, lanes: buses.lanes, planted })
  const planting = new Planting(world, city, keptClear(world, plots, buses.lanes), planted)
  const dressing = new Dressing(world, city, kit, planting, crew)
  physics.dressing = detail.dressing = dressing
  const grass = new Grass(world)
  const tunnels = new THREE.Group().add(...world.underpasses.map((underpass) => makeTunnel(world, city, underpass)), ...world.flyovers.map((flyover) => makeDeck(world, flyover)),
    ...footbridges.map((it) => it.group))
  for (const model of [...landmarks.children, ...tunnels.children]) physics.addModel(model)
  for (const { centre, half, angle } of [...modelled.map((it) => it.steps), ...footbridges.flatMap((it) => it.stops)]) physics.addBarrier(centre, half, angle)
  const traffic = await Traffic.create(world, city, physics, (x, z) => !grounds.contains(x, z))
  const parked = new Parked(traffic.shapes)
  dressing.park(parked)
  const signals = detail.signals = traffic.signals = new Signals(world, city)
  const people = await Pedestrians.load(world, city, physics, dressing, grounds, { mosque, monument, centaurus, stations, campus })
  const input = new Input(canvas)
  const player = new Player(world, city, physics, input, camera, drone, grounds, traffic.shapes)
  // Whoever left in the jet comes back in it.
  if (store.load().last?.mode === 'fly') await player.jet.model.load().catch(console.error)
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
  // The way from place to place, and what to use it for.
  const net = new RoadNet()
  const spines = stations.flatMap((it) => it.spine)
  let joining: Generator<void> | null = null
  let sent = false
  const guide = new Guide(world, player, net)
  const atlas = new Atlas(world, city, player, guide, stations.map((it) => ({ name: `${it.stop} Metro station`, x: it.group.position.x, z: it.group.position.z })))
  const trip = new Trip()
  const fade = new Fade(() => state.settled)
  const rides = new Rides(player, traffic, guide, net, atlas, trip, camera, fade)
  const line = new Line(player, buses, stations, atlas, trip, fade)
  const jobs = new Jobs(world, city, physics, player, guide, net, trip)
  const chat = new Chat(people, player, world)
  guide.onArrive = (place) => trip.tell('You have arrived', place.name)
  const find = () => {
    if (player.bus) line.ask()
    else if (player.taxi) rides.ask()
    else atlas.open({
      title: 'Where to?',
      choices: [
        { label: 'Show me the way', pick: (place) => guide.set(place) },
        { label: 'Take a taxi there', pick: (place) => {
          guide.set(place)
          rides.hail()
        } },
      ],
      other: guide.place && !jobs.busy ? { label: 'Stop showing the way', pick: () => guide.clear() } : undefined,
    })
  }
  const card = (): Card | null => (player.awaitingJet ? { pointer: null, title: 'Getting the F-16 ready', note: 'Only the first time', choices: [] } : null) ?? chat.card ?? rides.card ?? jobs.card ?? line.card ?? (guide.place && {
    pointer: guide.pointer, title: guide.words, note: `${guide.place.name} · ${far(guide.left)} · ${lasting(guide.seconds)}`,
    choices: [{ label: 'Cancel', key: 'X', pick: () => guide.clear() }],
  })
  const kites = new Kites(world)
  scene.add(sky, light.group, city.group, makeHorizon(world), landmarks, tunnels, signals.group, player.group, kites.mesh, dressing.group, grass.mesh, parked.group, traffic.group, buses.group, people.group, guide.group, jobs.group)
  const saved = store.load()
  // ?time=night and ?weather=65 (a WMO weather code) show a particular sky.
  const asked = new URLSearchParams(location.search)
  const time = TIME_CHOICES.find((it) => it === asked.get('time')) ?? saved.prefs.time
  const air = new Atmosphere(fog, light, time, asked.has('weather') ? Number(asked.get('weather')) : null,
    (time) => store.savePrefs({ ...store.load().prefs, time }))
  air.finished = picture !== null
  // Rain lands on roofs, cars and trees where they are solid, and elsewhere on the ground.
  const [drop, down] = [new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]
  const land = (x: number, z: number, from: number) => {
    const hit = physics.solidAt(drop.set(x, from, z)) ? physics.ray(drop, down, 60) : null
    return hit ? from - hit.distance : from > world.ground(x, z) + 60 ? null : world.ground(x, z)
  }
  const below = { land, bed: (x: number, z: number) => world.bed(x, z) }
  const lights = new Headlights()
  scene.add(air.clouds.mesh, air.rain.group, lights.group)
  const sound = new Soundscape(saved.prefs.muted, (muted) => store.savePrefs({ ...store.load().prefs, muted }))
  player.onNoJet = () => trip.tell('The F-16 could not be fetched', 'Check the connection and choose it again')
  player.jet.onFeat = (title, note) => trip.tell(title, note, 3.5)
  player.jet.onBoom = () => sound.boom()
  // Too close to a building: it goes dark, and they are back up in the sky.
  player.jet.onCrash = () => {
    trip.tell('Too close', 'Back up to a safe height', 5)
    const again = () => {
      if (player.mode === 'fly') player.relaunch()
    }
    if (fade.busy) again()
    else fade.through(again)
  }
  const visor = new Visor(player, camera)
  const able = () => ready && picture !== null && !document.body.classList.contains('welcoming') && !document.querySelector('dialog[open]')
  const photo = new Photo(camera, input, world, canvas, able)
  sound.mount(document.querySelector('#hud-right')!)
  air.mount(document.querySelector('#hud-right')!)
  if (picture) photo.mount(document.querySelector('#hud-right')!, able)
  // Those who have asked their computer for less movement do not get the blur of speed.
  let blur = saved.prefs.blur && !matchMedia('(prefers-reduced-motion: reduce)').matches
  const minimap = new Minimap(world, city, player, traffic, buses, guide, saved.prefs.map,
    (map) => store.savePrefs({ ...store.load().prefs, map }), find, () => rides.coming)
  addEventListener('keydown', (event) => {
    if (event.repeat || document.body.classList.contains('welcoming')) return
    if (event.code === 'KeyM') sound.setMuted(!sound.muted)
    if (event.code === 'KeyT') air.next()
    if (event.code === 'KeyN') minimap.toggle()
    if (event.code === 'KeyB' && picture) {
      blur = !blur
      store.savePrefs({ ...store.load().prefs, blur })
      trip.tell(blur ? 'Motion blur on' : 'Motion blur off', 'B to change it', 2)
    }
    if (event.code === 'KeyG' && !event.metaKey && !event.ctrlKey) find()
  })
  const hud = new Hud(world, drone, player, saved.prefs, (prefs) => store.savePrefs({ ...store.load().prefs, labels: prefs.labels }), find)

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
    store.saveLast({ mode: mode === 'ride' ? 'walk' : mode, x: position.x, y: position.y, z: position.z, yaw, pitch })
  }
  addEventListener('pagehide', remember)
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') remember()
  })

  // Shapes are let go of once the graphics card has them, so if it is reset, start again from the same place.
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.setAnimationLoop(null)
    remember()
    location.reload()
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
  const state = { settled: false, frames: 0, renderer, drone, city, player, physics, detail, dressing, planting, signals, crew, grass, benches, traffic, buses, people, sound, air, lights, minimap, picture, photo, pace, timings, net, guide, atlas, rides, jobs, trip, line, chat, stations }
  if (import.meta.env.DEV) Object.assign(window, { game: state })
  renderer.setAnimationLoop((now) => {
    pace.frame((now - last) / 1000, ready && state.settled && !photo.on)
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1)
    last = now
    if (photo.on && picture) {
      photo.update(dt)
      air.rain.stand(dt, camera.position, below)
      picture.render(renderer, scene, camera, { fog: fog.density, light, dt, floor: world.ground(camera.position.x, camera.position.z, camera.position.y), heat: air.heat, own: null, engine: null, focus: photo.focus })
      photo.keep(canvas)
      return
    }
    was.copy(player.position)
    player.update(dt)
    sound.update(dt, player.listen(dt), { rain: air.wet, breeze: air.wind, hour: air.hour })
    kites.update(player.position, now / 1000)
    state.settled = city.update(camera.position, ready ? 5 : 30)
    blow(dt, air.wind)
    if (ready) dressing.update(camera, dt)
    parked.update(camera.position)
    // Lead the player by a couple of seconds, unless they have just jumped somewhere.
    ahead.subVectors(player.position, was).multiplyScalar(2 / Math.max(dt, 0.001))
    if (ahead.length() > 70) ahead.setLength(ahead.length() > 2000 ? 0 : 70)
    detail.update(ahead.add(player.position), player.altitude, dt, 3)
    benches.update(camera.position)
    if (ready) {
      const cars: Vehicle[] = traffic.taxis.filter((it) => it.active).map(({ position, yaw, speed, kind }) => ({ position, yaw, speed, wide: kind.wide, long: kind.long }))
      const { wide, long } = player.car.model.make.kind
      const own = player.mode === 'drive' ? { position: player.car.position, yaw: player.car.yaw, speed: player.car.speed, wide, long } : null
      if (own) cars.push(own)
      people.update(camera, player.position, player.mode === 'walk', cars, own, air.hour, air.wet, dt)
      const inTheWay = [...player.inTheWay(), ...people.inTheWay()]
      buses.update(camera.position, player.position, inTheWay, traffic.taxis, dt)
      signals.update(camera.position, dt)
      traffic.update(camera.position, player.position, [...inTheWay, ...buses.inTheWay(player.position)], dt)
      player.ride(dt)
      rides.update(dt)
      jobs.update(dt)
      line.update()
      chat.update()
    }
    guide.update(dt)
    // Join the roads up once the whole city is here. Without a worker, a little each frame.
    if (!net.ready && city.loaded === city.tiles.length && crew && !crew.failed) {
      if (!sent) crew.ask({ type: 'roads', posts: spines }).then((built) => net.adopt(built), () => {})
      sent = true
    } else if (!net.ready && city.loaded === city.tiles.length) {
      joining ??= net.build(city.all.map(({ x, z, data }) => ({ x, z, data: data! })), city.tileSize, (x, z) => !grounds.contains(x, z), spines)
      timed('roads', () => {
        const end = performance.now() + 3
        while (performance.now() < end && !joining!.next().done);
      })
    }
    grass.update(camera.position)
    for (const station of stations) station.show(camera.position)
    if (!ready && city.loaded >= 40) {
      ready = true
      welcome.arrive()
      setStatus('')
    }
    if (city.failed) setStatus(city.failed.message)
    // No rain in the tunnels, or under the roofs of the landmarks when near the ground.
    const { x, y, z } = camera.position
    const under = y < world.bed(x, z) - 0.5 || (player.mode !== 'drone' && player.altitude < 12 && grounds.roofed(x, z))
    air.update(dt, camera.position, !under, below)
    lights.begin(air.dim)
    if (player.mode === 'drive') {
      const { model } = player.car
      const { kind } = model.make
      model.stand(chassis)
      lights.add(chassis, kind.head, chassis, kind.tail, camera.position, player.riding ? player.cars.bike.model.lean : 0)
      lights.drive(chassis, kind.head)
    } else if (player.taxi) lights.drive(traffic.standing(player.taxi, chassis), player.taxi.kind.head)
    if (ready) {
      traffic.light(lights, camera.position)
      buses.light(lights, camera.position)
      signals.light(lights, camera.position)
    }
    lights.end(fog.density, renderer.domElement.height)
    light.follow(camera, world.ground(camera.position.x, camera.position.z, camera.position.y))
    hud.update()
    visor.update()
    minimap.update(dt)
    trip.show(card())
    atlas.update()
    if (now > textDue) {
      textDue = now + 250
      hud.updateText(air.text)
      remember()
    }
    if (picture) {
      const { jet, mode } = player
      const own = !blur ? null : mode === 'drive' ? { at: player.position, size: 3.2 } : mode === 'fly' ? { at: jet.position, size: 9 } : null
      const engine = mode === 'fly' && jet.model.group.visible
        ? { at: jet.model.group.localToWorld(new THREE.Vector3(0, 0, NOZZLE)), way: new THREE.Vector3(0, 0, 1).transformDirection(jet.model.group.matrixWorld), power: Math.max(jet.thrust * 0.6, jet.afterburner) } : null
      picture.render(renderer, scene, camera, { fog: fog.density, light, dt, floor: world.ground(camera.position.x, camera.position.z, camera.position.y), heat: air.heat, own, engine, focus: null })
    }
    else renderer.render(scene, camera)
    state.frames++
  })
}

start().catch((error: unknown) => {
  console.error(error)
  setStatus(error instanceof Error ? error.message : 'Could not start.')
})
