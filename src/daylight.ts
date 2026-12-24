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
/** How wet the ground is, 0 to 1. It lags behind the rain. */
export const WET = { value: 0 }
/** How hard it is raining now, 0 to 1. */
export const POUR = { value: 0 }
/** Where the wind is blowing to, east and south, in metres a second. */
export const WIND = new THREE.Vector2()
/** Seconds, for ripples. */
export const TIME = { value: 0 }

/** For shaders that reflect the sky. Use with `skyLight`. */
export const REFLECT = {
  haze: { value: HAZE }, zenith: { value: ZENITH }, sunward: { value: SUN }, glint: { value: GLINT }, day: DAY,
}
export const REFLECT_PARS = /* glsl */`
  uniform vec3 haze, zenith, sunward, glint; uniform float day;
  // The sky in a direction, with the sun spread over a patch as sharp as \`tight\`.
  vec3 skyLight( vec3 way, float tight, float sun ) {
    vec3 c = mix( haze, zenith, pow( clamp( way.y, 0.0, 1.0 ), 0.55 ) );
    c = mix( c, vec3( 0.13, 0.15, 0.11 ) * day, smoothstep( 0.02, -0.12, way.y ) ); // the city below
    return c + glint * sun * pow( max( dot( way, sunward ), 0.0 ), tight );
  }`
