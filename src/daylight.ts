/** Colours and directions that follow the time and the weather. Shaders share these objects, so change them in place. */
import * as THREE from 'three'

export const HAZE = new THREE.Color('#c3ced6')
export const ZENITH = new THREE.Color('#5f8db5')
/** Towards the sun, wherever it is, even below the horizon. */
export const SUN = new THREE.Vector3(-0.62, 0.55, 0.56).normalize()
/** Light straight from the sun, as seen in the sky and in glass. Black once it has set or is behind cloud. */
export const GLINT = new THREE.Color(1, 0.86, 0.62)
/** How bright the surroundings are, for reflections with colours of their own: 1 on a clear day. */
export const DAY = { value: 1 }
/** How far lamps and windows are lit, 0 to 1. */
export const LAMPS = { value: 0 }
