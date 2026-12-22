/** A building modelled on its own in Blender, set down on the map. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HAZE, SUN, ZENITH, type Grounds } from './scenery.ts'

const THIN = 700 // metres beyond which railings are too fine to draw

/** In the Blender file, x is right and y is forward for someone looking out of the front. */
export abstract class Landmark implements Grounds {
  group = new THREE.Group()
  private facing: THREE.Vector2

  /** `facing` is the way the front looks, east and south. `finish` can change how a surface is drawn. */
  protected constructor(scene: THREE.Group, position: THREE.Vector3, facing: THREE.Vector2, anisotropy: number,
    finish: (material: THREE.MeshLambertMaterial, name: string) => void) {
    const { group } = this
    this.facing = facing.clone().normalize()
    group.position.copy(position)
    group.rotation.y = Math.atan2(-facing.x, -facing.y)
    scene.updateMatrixWorld(true)
    const solid: THREE.BufferGeometry[] = []
    const parts: THREE.Mesh[] = []
    scene.traverse((part) => {
      if (part instanceof THREE.Mesh) parts.push(part)
    })
    for (const part of parts) {
      if (part.name.startsWith('solid') || part.parent?.name.startsWith('solid')) {
        solid.push(plain(part))
        continue
      }
      const { color, map, name } = part.material as THREE.MeshStandardMaterial
      if (map) map.anisotropy = anisotropy
      const material = new THREE.MeshLambertMaterial({ color, map, side: THREE.DoubleSide })
      if (name === 'lamp') material.emissive.set('#8a7f63')
      finish(material, name)
      const mesh = new THREE.Mesh(part.geometry, material)
      part.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale)
      mesh.castShadow = !material.transparent
      mesh.receiveShadow = true
      mesh.userData.solid = null
      if (name === 'iron') {
        const levels = new THREE.LOD()
        levels.addLevel(mesh, 0).addLevel(new THREE.Object3D(), THIN)
        group.add(levels)
      } else group.add(mesh)
    }
    const walk = new THREE.Mesh(mergeGeometries(solid))
    walk.visible = false
    group.add(walk)
  }

  /** From metres right, forward and up, as in the Blender file, to the world. */
  place(right: number, forward: number, up: number): THREE.Vector3 {
    return new THREE.Vector3(right, up, -forward).applyEuler(this.group.rotation).add(this.group.position)
  }

  protected local(x: number, z: number): [right: number, forward: number] {
    const [dx, dz] = [x - this.group.position.x, z - this.group.position.z]
    const { facing } = this
    return [dz * facing.x - dx * facing.y, dx * facing.x + dz * facing.y]
  }

  abstract contains(x: number, z: number): boolean
  abstract roofed(x: number, z: number): boolean
}

/** Just the triangles of a mesh, where they stand. */
function plain(mesh: THREE.Mesh): THREE.BufferGeometry {
  const { index, attributes: { position } } = mesh.geometry
  const points = new Float32Array(position.count * 3)
  const p = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray(points, i * 3)
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(points, 3))
  out.setIndex(Array.from(index?.array ?? points.slice(0, position.count).map((_, i) => i)))
  return out
}

/** Make glass reflect the sky. Each pane, of `across` by `up` in the picture, sits at a slightly different angle. */
export function mirror(material: THREE.MeshLambertMaterial, across: number, up: number, least: number) {
  material.customProgramCacheKey = () => 'mirror'
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      haze: { value: HAZE }, zenith: { value: ZENITH }, sunward: { value: SUN },
      panes: { value: new THREE.Vector2(across, up) }, least: { value: least },
    })
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 haze, zenith, sunward; uniform vec2 panes; uniform float least;`)
      .replace('#include <opaque_fragment>', `
        vec2 pane = floor( vMapUv * panes );
        vec3 tilt = fract( sin( vec3( dot( pane, vec2( 12.99, 78.23 ) ), dot( pane, vec2( 39.35, 11.14 ) ), dot( pane, vec2( 73.16, 52.24 ) ) ) ) * 43758.5 ) - 0.5;
        float close = 1.0 - smoothstep( 0.1, 0.6, max( fwidth( vMapUv.x ) * panes.x, fwidth( vMapUv.y ) * panes.y ) );
        vec3 toEye = normalize( vViewPosition ), face = normalize( normal + tilt * 0.035 * close );
        vec3 seen = inverseTransformDirection( reflect( - toEye, face ), viewMatrix );
        vec3 sky = mix( haze, zenith, pow( clamp( seen.y, 0.0, 1.0 ), 0.55 ) );
        sky = mix( sky, vec3( 0.13, 0.15, 0.11 ), smoothstep( 0.02, -0.12, seen.y ) ); // the city below
        sky += vec3( 1.0, 0.86, 0.62 ) * 1.6 * pow( max( dot( seen, sunward ), 0.0 ), 220.0 );
        float shine = least + ( 1.0 - least ) * pow( 1.0 - clamp( dot( toEye, face ), 0.0, 1.0 ), 5.0 );
        outgoingLight = mix( outgoingLight, sky, shine );
        diffuseColor.a = mix( diffuseColor.a, 1.0, shine );
        #include <opaque_fragment>`)
  }
}
