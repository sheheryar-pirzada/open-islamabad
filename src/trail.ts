/** Ribbons of smoke and vapour left hanging in the air, always turned to face the camera. */
import * as THREE from 'three'
import { DAY } from './daylight.ts'

export interface TrailKind {
  colour: string
  /** Seconds until it has gone. */
  life: number
  /** Metres across when new, and at the end. */
  width: [number, number]
  opacity: number
  /** Metres between one place and the next along it, and the most places to remember. */
  gap: number
  most: number
}

const PER = 7 // numbers for each corner: the strength, the time it was left, which side, and the way it lies, then how far along

export class Trail {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private kind: TrailKind
  private spots: Float32Array
  private facts: Float32Array
  private used = 0
  private run = 0
  private last = new THREE.Vector3()
  private newest = -Infinity
  private along = new THREE.Vector3()

  constructor(kind: TrailKind) {
    this.kind = kind
    const { most, colour, life, width, opacity } = kind
    this.spots = new Float32Array(most * 2 * 3)
    this.facts = new Float32Array(most * 2 * PER)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(this.spots, 3).setUsage(THREE.DynamicDrawUsage))
    const facts = new THREE.InterleavedBuffer(this.facts, PER).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('left', new THREE.InterleavedBufferAttribute(facts, 3, 0)) // strength, when, and side
    geometry.setAttribute('lies', new THREE.InterleavedBufferAttribute(facts, 4, 3)) // the way it lies, and how far along
    const index: number[] = []
    for (let i = 0; i < most - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3)
    geometry.setIndex(index)
    geometry.setDrawRange(0, 0)
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        now: { value: 0 }, life: { value: life }, width: { value: new THREE.Vector2(...width) },
        colour: { value: new THREE.Color(colour) }, opacity: { value: opacity }, day: DAY,
      },
      vertexShader: `uniform float now, life; uniform vec2 width; attribute vec3 left; attribute vec4 lies;
        varying float side, seen, run, age;
        #include <fog_pars_vertex>
        void main() {
          age = clamp( ( now - left.y ) / life, 0.0, 1.0 );
          side = left.z; run = lies.w;
          vec4 mvPosition = viewMatrix * vec4( position, 1.0 );
          vec3 lie = mat3( viewMatrix ) * lies.xyz;
          vec3 across = cross( lie, normalize( mvPosition.xyz ) );
          // Seen from the end there is no telling which way is across, so it fades there.
          float turned = length( across );
          mvPosition.xyz += across / max( turned, 0.001 ) * side * 0.5 * mix( width.x, width.y, pow( age, 0.75 ) );
          seen = left.x * ( 1.0 - age ) * smoothstep( 0.0, 0.12, turned );
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 colour; uniform float opacity, day; varying float side, seen, run, age;
        #include <common>
        #include <fog_pars_fragment>
        float chance( vec2 p ) { return fract( sin( dot( p, vec2( 12.99, 78.23 ) ) ) * 43758.5 ); }
        float lumps( vec2 p ) {
          vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( chance( i ), chance( i + vec2( 1, 0 ) ), f.x ), mix( chance( i + vec2( 0, 1 ) ), chance( i + vec2( 1, 1 ) ), f.x ), f.y );
        }
        void main() {
          // Smooth at first, and more ragged as it spreads.
          float ragged = lumps( vec2( run * 0.09, side * 1.6 + 7.0 ) ) * 0.6 + lumps( vec2( run * 0.23, side * 3.1 ) ) * 0.4;
          float edge = 1.0 - smoothstep( 0.15, 1.0, abs( side ) + ( ragged - 0.5 ) * 0.9 * sqrt( age ) );
          float round = 0.82 + 0.18 * sqrt( max( 1.0 - side * side, 0.0 ) );
          gl_FragColor = vec4( colour * round * ( 0.12 + 0.88 * day ), opacity * seen * edge * mix( 1.0, 0.55 + 0.9 * ragged, age ) );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 3
  }

  /** Forget all of it, as after a jump. */
  clear() {
    this.used = 0
    this.mesh.visible = false
    this.mesh.geometry.setDrawRange(0, 0)
  }

  /** Carry it on to where its source is now, in seconds, `strength` from 0 to 1. */
  extend(at: THREE.Vector3, now: number, strength: number) {
    const { kind, spots, facts, mesh } = this
    mesh.material.uniforms.now.value = now
    if (strength > 0.01) this.newest = now
    if (now - this.newest > kind.life) {
      if (this.used) this.clear()
      return
    }
    // The first place moves along with the source, until it is far enough from the second to stay.
    if (!this.used || at.distanceTo(this.last) > kind.gap) {
      const kept = Math.min(this.used, kind.most - 1)
      spots.copyWithin(6, 0, kept * 6)
      facts.copyWithin(PER * 2, 0, kept * PER * 2)
      if (this.used) this.run += at.distanceTo(this.last)
      this.used = kept + 1
      this.last.copy(at)
    }
    this.along.subVectors(at, this.last)
    if (this.along.lengthSq() < 0.01 && this.used > 1) this.along.set(at.x - spots[6], at.y - spots[7], at.z - spots[8])
    this.along.normalize()
    const run = this.run + at.distanceTo(this.last)
    for (const side of [0, 1]) {
      at.toArray(spots, side * 3)
      facts.set([strength, now, side * 2 - 1, this.along.x, this.along.y, this.along.z, run], side * PER)
    }
    const { position, left } = mesh.geometry.attributes
    position.needsUpdate = true
    ;(left as THREE.InterleavedBufferAttribute).data.needsUpdate = true
    mesh.geometry.setDrawRange(0, Math.max(this.used - 1, 0) * 6)
    mesh.visible = this.used > 1
  }
}
