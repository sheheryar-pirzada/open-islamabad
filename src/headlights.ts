/** Lamps on everything that is driven: white in front, red behind, and the light thrown on the road ahead. */
import * as THREE from 'three'
import { LAMPS } from './daylight.ts'

/** Where the lamps of a vehicle are, in metres. It faces -z, with its origin on the road. */
export interface Lamps { x: number; y: number; z: number }

const MOST = 400 // vehicles
const NEAR = 260 // metres within which the road ahead is lit
const LONG = 24
const WHITE = [1, 0.9, 0.72]
const RED = [1, 0.05, 0.03]

export class Headlights {
  readonly group = new THREE.Group()
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  private beams: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  /** The player's own, which light up what is in front as well as the road. */
  private spot = new THREE.SpotLight('#ffe6bd', 0, 70, 0.5, 0.75, 1)
  private lamps = 0
  private lit = 0
  private own = false
  private strength = 0

  constructor() {
    const geometry = new THREE.BufferGeometry()
    for (const name of ['position', 'color', 'facing']) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MOST * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage))
    }
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { strength: { value: 0 }, tall: { value: 1 }, density: { value: 0 } },
      vertexShader: `uniform float strength, tall, density; attribute vec3 color, facing; varying vec3 glow;
        void main() {
          vec4 at = viewMatrix * vec4( position, 1.0 );
          float far = length( at.xyz );
          // Brightest from straight ahead, and dark from the other side.
          float turned = dot( facing, normalize( cameraPosition - position ) );
          float size = 0.6 * projectionMatrix[ 1 ][ 1 ] * tall * 0.5 / max( far, 0.1 );
          gl_PointSize = max( size, 2.5 );
          glow = color * strength * smoothstep( -0.05, 0.75, turned ) * exp( - pow( far * density, 2.0 ) ) * min( 1.0, 0.35 + size / 2.5 );
          at.xyz *= 1.0 - min( 0.25 / far, 0.5 ); // a little nearer, clear of the bodywork
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: `varying vec3 glow;
        void main() {
          float r = length( gl_PointCoord - 0.5 ) * 2.0;
          float core = 1.0 - smoothstep( 0.12, 0.34, r ), halo = pow( max( 1.0 - r, 0.0 ), 2.5 );
          gl_FragColor = vec4( glow * ( core * 1.6 + halo * 0.55 ), 1.0 );
          #include <colorspace_fragment>
        }`,
    }))
    this.beams = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(13, LONG).rotateX(-Math.PI / 2).translate(0, 0.12, -LONG / 2),
      // Fog would show the shape it is drawn on.
      new THREE.MeshBasicMaterial({ map: beamPicture(), color: '#ffe3b4', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
      MOST)
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.points.frustumCulled = this.beams.frustumCulled = false
    // The spot stays in the scene when it is off, as adding a light means building every shader again.
    this.group.add(this.points, this.beams, this.spot, this.spot.target)
  }

  /** Start a frame. `dim` from 0 to 1 is how far fog and rain call for lamps by day. */
  begin(dim: number) {
    this.lamps = this.lit = 0
    this.own = false
    this.strength = Math.max(LAMPS.value, dim)
  }

  /** Light a vehicle, standing at `front`. The back may be a part of its own, as on a bendy bus. What it throws on the road stays flat if it leans. */
  add(front: THREE.Matrix4, head: Lamps, back: THREE.Matrix4, tail: Lamps, camera: THREE.Vector3, lean = 0) {
    if (this.strength < 0.01 || this.lamps + 4 > MOST * 4) return
    this.pair(front, head, -1, WHITE)
    this.pair(back, tail, 1, RED)
    if (LAMPS.value < 0.01 || AT.setFromMatrixPosition(front).distanceTo(camera) > NEAR) return
    this.beams.setMatrixAt(this.lit++, BEAM.makeRotationZ(-lean).setPosition(0, 0, head.z).premultiply(front))
  }

  /** A lamp that only glows, such as a traffic light, facing along `fx` and `fz`. */
  glow({ x, y, z }: THREE.Vector3, colour: number[], fx: number, fz: number) {
    if (this.strength < 0.01 || this.lamps >= MOST * 4) return
    const { position, color, facing } = this.points.geometry.attributes
    position.setXYZ(this.lamps, x, y, z)
    color.setXYZ(this.lamps, colour[0], colour[1], colour[2])
    facing.setXYZ(this.lamps++, fx, 0, fz)
  }

  /** Light the way for the player. */
  drive(car: THREE.Matrix4, head: Lamps) {
    this.own = true
    this.spot.position.set(0, head.y + 0.35, head.z - 0.1).applyMatrix4(car)
    this.spot.target.position.set(0, 0.35, head.z - 20).applyMatrix4(car)
  }

  end(fog: number, height: number) {
    const { geometry, material } = this.points
    material.uniforms.strength.value = this.strength
    material.uniforms.density.value = fog
    material.uniforms.tall.value = height
    geometry.setDrawRange(0, this.lamps)
    this.points.visible = this.lamps > 0
    if (this.lamps) for (const name of ['position', 'color', 'facing']) geometry.attributes[name].needsUpdate = true
    this.beams.count = this.lit
    this.beams.visible = this.lit > 0
    this.beams.material.opacity = LAMPS.value * 0.5
    if (this.lit) this.beams.instanceMatrix.needsUpdate = true
    this.spot.intensity = this.own ? LAMPS.value * 26 : 0
  }

  private pair(matrix: THREE.Matrix4, { x, y, z }: Lamps, way: number, colour: number[]) {
    const { position, color, facing } = this.points.geometry.attributes
    AWAY.set(0, 0, way).transformDirection(matrix)
    for (const side of [-1, 1]) {
      AT.set(side * x, y, z).applyMatrix4(matrix)
      position.setXYZ(this.lamps, AT.x, AT.y, AT.z)
      color.setXYZ(this.lamps, colour[0], colour[1], colour[2])
      facing.setXYZ(this.lamps++, AWAY.x, AWAY.y, AWAY.z)
    }
  }
}

const [AT, AWAY, BEAM] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4()]

/** Two beams that spread and run together, brightest a few metres ahead. The car is at the bottom. */
function beamPicture(): THREE.Texture {
  const [wide, long] = [64, 128]
  const canvas = document.createElement('canvas')
  canvas.width = wide
  canvas.height = long
  const g = canvas.getContext('2d')!
  const image = g.createImageData(wide, long)
  for (let j = 0; j < long; j++) {
    const ahead = 1 - (j + 0.5) / long
    for (let i = 0; i < wide; i++) {
      const across = ((i + 0.5) / wide) * 2 - 1
      const spread = 0.1 + 0.5 * ahead
      const beam = [-0.1, 0.1].reduce((sum, lamp) => sum + Math.exp(-(((across - lamp) / spread) ** 2) * 2.4), 0) / 2
      const edge = Math.min(1, (1 - Math.abs(across)) * 5)
      const along = THREE.MathUtils.smoothstep(ahead, 0.01, 0.16) * (1 - THREE.MathUtils.smoothstep(ahead, 0.2, 1)) ** 1.3
      const value = 255 * beam * along * edge
      image.data.set([value, value, value, 255], (j * wide + i) * 4)
    }
  }
  g.putImageData(image, 0, 0)
  return new THREE.CanvasTexture(canvas)
}
