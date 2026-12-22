import * as THREE from 'three'
import './style.css'
import { Drone } from './drone.ts'
import { Hud, setStatus } from './hud.ts'
import { HAZE, Light, makeHorizon, makeLandmarks, makeSky } from './scenery.ts'
import { City } from './tiles.ts'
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
  const drone = new Drone(world, camera, canvas)
  const city = new City(world, Math.min(8, renderer.capabilities.getMaxAnisotropy()))
  const sky = makeSky()
  const light = new Light()
  scene.add(sky, light.group, city.group, makeHorizon(world), makeLandmarks(world))
  const hud = new Hud(world, drone)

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
  const state = { settled: false, frames: 0, renderer, drone, city }
  if (import.meta.env.DEV) Object.assign(window, { game: state })
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1)
    last = now
    drone.update(dt)
    state.settled = city.update(camera.position, ready ? 5 : 30)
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
