/**
 * How hair, beards and the skin they grow from are drawn. The locks come from tools/person_hair.py: narrow cards with
 * strands painted on them, whose colours say which way the hair runs and how much light gets to it.
 */
import * as THREE from 'three'

/** What a head of hair is dyed, and how much of it has turned. */
export interface Dye { colour: string; grey: number }

const OLD = new THREE.Color('#7f7c78')

/** From the numbers a part is packed as to metres, standing as modelled. */
export function unpacked(part: THREE.SkinnedMesh): THREE.Matrix4 {
  const { bones, boneInverses } = part.skeleton
  return new THREE.Matrix4().multiplyMatrices(bones[0].matrixWorld, boneInverses[0])
}

/**
 * Light runs along hair, so it shines in a band across it, once in white off the surface and again in its own colour from
 * within, and soaks round to the dark side.
 */
const SHINE = /* glsl */`
  varying vec3 vAlong;
  float hairLit, hairTone;
  float band( vec3 along, vec3 halfway, float tight ) {
    float across = dot( along, halfway );
    return smoothstep( -1.0, 0.0, across ) * pow( max( 1.0 - across * across, 0.0 ), tight * 0.5 );
  }
  void RE_Direct_Hair( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    float facing = dot( geometryNormal, directLight.direction );
    float round = saturate( ( facing + 0.3 ) / 1.3 );
    vec3 halfway = normalize( directLight.direction + geometryViewDir );
    vec3 along = normalize( vAlong );
    float slip = ( hairTone - 0.5 ) * 0.35;
    float white = band( normalize( along + geometryNormal * ( slip - 0.08 ) ), halfway, 110.0 );
    float own = band( normalize( along + geometryNormal * ( slip + 0.14 ) ), halfway, 22.0 );
    float seen = saturate( facing * 2.0 + 0.4 ) * hairLit;
    reflectedLight.directDiffuse += directLight.color * round * BRDF_Lambert( material.diffuseColor );
    reflectedLight.directSpecular += directLight.color * seen * ( white * 0.02 + own * ( material.diffuseColor * 0.32 + 0.0022 ) );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Hair`

/** For locks of hair, or a beard. `map` is the picture of strands, and `sway` how far the ends of hair
 * that hangs below the `nape` are swung, in the world. */
export function locks(map: THREE.Texture, { colour, grey }: Dye, open: THREE.Matrix4, sway: { value: THREE.Vector3 }, nape: number, beard = false): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ map, color: colour, roughness: 0.62, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.36, alphaToCoverage: true })
  const uniforms = { old: { value: OLD }, turned: { value: grey }, open: { value: open }, sway, nape: { value: nape } }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vAlong; varying vec3 vRest; uniform mat4 open; uniform vec3 sway; uniform float nape;
        vec3 unfold( vec2 f ) {
          f = f * 2.0 - 1.0;
          vec3 d = vec3( f, 1.0 - abs( f.x ) - abs( f.y ) );
          float over = max( -d.z, 0.0 );
          d.xy -= vec2( d.x >= 0.0 ? over : -over, d.y >= 0.0 ? over : -over );
          return normalize( d );
        }`)
      .replace('#include <skinning_vertex>', /* glsl */`#include <skinning_vertex>
        vAlong = normalize( normalMatrix * mat3( skinMatrix ) * ( inverse( mat3( open ) ) * unfold( color.rg ) ) );
        vRest = ( open * vec4( position, 1.0 ) ).xyz;`)
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
        float hangs = clamp( ( nape - vRest.y ) / 0.32, 0.0, 1.2 );
        mvPosition.xyz += mat3( viewMatrix ) * sway * hangs * sqrt( hangs );
        gl_Position = projectionMatrix * mvPosition;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 old; uniform float turned; varying vec3 vRest;')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${SHINE}`)
      .replace('#include <map_fragment>', /* glsl */`
        vec4 lock = texture2D( map, vMapUv );
        hairTone = lock.r;
        hairLit = vColor.b;
        diffuseColor.a = lock.a;`)
      .replace('#include <color_fragment>', /* glsl */`
        // The lighter strands go first, and the temples and the chin before the rest.
        float early = ${beard ? 'smoothstep( 0.05, 0.0, abs( vRest.x ) )' : 'smoothstep( 0.045, 0.075, abs( vRest.x ) )'} * 0.5 + 0.5;
        float line = mix( 0.88, 0.36, turned * early );
        float gone = turned > 0.0 ? smoothstep( line - 0.06, line + 0.06, hairTone ) : 0.0;
        diffuseColor.rgb = mix( diffuseColor.rgb, old, gone ) * ( 0.3 + 1.4 * hairTone ) * mix( 0.32, 1.0, hairLit );`)
      // It is lit as the round head it lies on, not as the flat cards.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= hairLit * 0.5; reflectedLight.indirectDiffuse *= 0.45 + 0.55 * hairLit;')
  }
  material.customProgramCacheKey = () => `locks ${beard}`
  return material
}

/** How to find a place on the skin in the picture of what grows there, as tools/build_person.py wrote it down. */
type Spot = number[]

export interface Growth {
  picture: THREE.Texture
  stubble: THREE.Texture
  spots: Record<string, Spot>
  /** What grows, how thickly from 0 to 1, and the colour of its roots. */
  scalp: [thick: number, colour: string]
  beard: [style: string, thick: number, colour: string]
  moustache: [style: string, thick: number]
}

/** Skin, with cut hairs on it wherever hair and beard grow. Close to, each one can be seen. */
export function skinned(map: THREE.Texture, colour: THREE.Color, { picture, stubble, spots, scalp, beard, moustache }: Growth): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ map, color: colour, roughness: 0.6 })
  const nowhere = [0, 0, 0, 0, 0, 0, 0]
  const at = [spots.scalp, spots[beard[0]], spots[moustache[0]]].map((it) => it ?? nowhere)
  const uniforms = {
    grown: { value: picture }, stubble: { value: stubble },
    places: { value: at.map((it) => new THREE.Vector4(...it.slice(0, 4))) }, tiles: { value: at.map((it) => new THREE.Vector3(...it.slice(4))) },
    thick: { value: new THREE.Vector3(scalp[0], beard[1], moustache[1]) },
    scalpRoots: { value: new THREE.Color(scalp[1]) }, beardRoots: { value: new THREE.Color(beard[2]) },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <uv_pars_fragment>', /* glsl */`#include <uv_pars_fragment>
        uniform sampler2D grown, stubble; uniform vec4 places[ 3 ]; uniform vec3 tiles[ 3 ]; uniform vec3 thick, scalpRoots, beardRoots;
        const float FINE = 46.0;
        float grows( vec4 place, vec3 tile ) {
          vec2 p = vMapUv * place.xy + place.zw, q = ( p - tile.xy ) / max( tile.z, 0.001 );
          float there = tile.z > 0.0 && all( greaterThan( q, vec2( 0.004 ) ) ) && all( lessThan( q, vec2( 0.996 ) ) ) ? 1.0 : 0.0;
          return textureLod( grown, p, 0.0 ).r * there;
        }
        // The eye takes skin with half its light gone for barely shaded, so what is left of it has to go faster.
        // Hairs too fine to see from here are drawn larger, to keep the grain.
        float grain() {
          vec2 fine = vMapUv * FINE;
          float size = clamp( log2( max( length( fwidth( fine ) ) * 512.0 / 1.8, 1.0 ) ), 0.0, 4.0 );
          float whole = floor( size );
          return mix( texture2D( stubble, fine * exp2( - whole ) ).r, texture2D( stubble, fine * exp2( - whole - 1.0 ) + 0.37 ).r, size - whole ) * mix( 1.0, 1.35, size / 4.0 );
        }
        // The eye takes skin with half its light gone for barely shaded, so what is left of it has to go faster.
        float covered( float much, float hairs ) {
          float whole = 1.0 - pow( 1.0 - much, 2.4 );
          return clamp( whole * mix( 0.55, 1.0, much * much ) + hairs * min( much * 2.2, 1.0 ) * ( 1.0 - whole * 0.6 ), 0.0, 1.0 );
        }`)
      .replace('#include <color_fragment>', /* glsl */`
        float hairs = grain();
        float above = covered( grows( places[ 0 ], tiles[ 0 ] ) * thick.x, hairs );
        float below = covered( max( grows( places[ 1 ], tiles[ 1 ] ) * thick.y, grows( places[ 2 ], tiles[ 2 ] ) * thick.z ), hairs );
        diffuseColor.rgb = mix( mix( diffuseColor.rgb, scalpRoots, above ), beardRoots, below );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 1.0, max( above, below ) );')
  }
  material.customProgramCacheKey = () => 'skin with hair'
  return material
}
