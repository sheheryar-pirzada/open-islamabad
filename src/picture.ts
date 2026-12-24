/**
 * Turns what the camera sees into the finished picture. Corners and places where things meet are
 * shaded, bright lights glow a little, and then the colours are brought into the range of a screen.
 */
import * as THREE from 'three'
import { LAMPS } from './daylight.ts'

const CORNER = /* glsl */`varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`

const DEPTH = /* glsl */`
  uniform highp sampler2D depth; uniform vec2 lens, range, texel;
  vec2 snap( vec2 uv ) { return ( floor( uv / texel ) + 0.5 ) * texel; } // the middle of a pixel, or flat walls come out striped
  float farOff( vec2 uv ) { // metres in front of the camera
    float z = textureLod( depth, uv, 0.0 ).r * 2.0 - 1.0;
    return 2.0 * range.x * range.y / ( range.y + range.x - z * ( range.y - range.x ) );
  }
  vec3 spot( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * lens * z, - z ); }`

/** How much of the sky each place is hidden from by what is close to it. */
const SHADE = /* glsl */`${DEPTH}
  varying vec2 at;
  void main() {
    vec2 here = snap( at );
    float z = farOff( here );
    if ( z > 900.0 ) { gl_FragColor = vec4( 1.0 ); return; }
    vec3 p = spot( here, z );
    // The way the surface faces, from whichever neighbours belong to it.
    vec2 dx = vec2( texel.x, 0.0 ), dy = vec2( 0.0, texel.y );
    vec3 l = p - spot( here - dx, farOff( here - dx ) ), r = spot( here + dx, farOff( here + dx ) ) - p;
    vec3 d = p - spot( here - dy, farOff( here - dy ) ), u = spot( here + dy, farOff( here + dy ) ) - p;
    vec3 n = normalize( cross( abs( l.z ) < abs( r.z ) ? l : r, abs( d.z ) < abs( u.z ) ? d : u ) );
    float reach = clamp( 0.45 + z * 0.035, 0.5, 9.0 );
    vec2 size = min( reach / ( lens * z ) * 0.5, vec2( 0.12 ) );
    float turn = 6.2832 * fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) );
    float hidden = 0.0;
    for ( int i = 0; i < 12; i ++ ) {
      float k = ( float( i ) + 0.5 ) / 12.0, angle = turn + float( i ) * 2.4;
      vec2 uv = snap( here + vec2( cos( angle ), sin( angle ) ) * size * sqrt( k ) );
      vec3 v = spot( uv, farOff( uv ) ) - p;
      float away = length( v );
      hidden += max( dot( v, n ) / max( away, 0.001 ) - 0.12 - z * 0.0004, 0.0 ) * ( 1.0 - smoothstep( reach * 0.5, reach * 1.6, away ) );
    }
    gl_FragColor = vec4( vec3( clamp( 1.0 - hidden * 0.26, 0.0, 1.0 ) ), 1.0 );
  }`

const FINISH = /* glsl */`${DEPTH}
  uniform sampler2D seen, shade; uniform vec2 half2; uniform float fog, glow; varying vec2 at;
  vec3 blurred( float level, vec2 step ) {
    vec2 o = step * exp2( level ) * 0.5;
    return ( textureLod( seen, at + o, level ).rgb + textureLod( seen, at - o, level ).rgb
      + textureLod( seen, at + vec2( o.x, - o.y ), level ).rgb + textureLod( seen, at - vec2( o.x, - o.y ), level ).rgb ) * 0.25;
  }
  void main() {
    vec3 c = textureLod( seen, at, 0.0 ).rgb;
    float z = farOff( at ), sum = 0.0, weight = 0.0;
    // Smooth out the shading, but not across edges.
    for ( int j = -1; j <= 2; j ++ ) for ( int i = -1; i <= 2; i ++ ) {
      vec2 uv = at + ( vec2( i, j ) - 0.5 ) * half2;
      float w = 1.0 / ( 0.02 + abs( farOff( snap( uv ) ) - z ) / z );
      sum += texture2D( shade, uv ).r * w; weight += w;
    }
    float through = exp( - fog * fog * z * z ) * ( 1.0 - smoothstep( 300.0, 900.0, z ) );
    c *= mix( 1.0, sum / weight, through );
    vec2 step = 1.0 / vec2( textureSize( seen, 0 ) );
    vec3 light = blurred( 3.0, step ) * 0.4 + blurred( 4.0, step ) * 0.3 + blurred( 5.0, step ) * 0.2 + blurred( 6.0, step ) * 0.1;
    c += max( light - 0.08, 0.0 ) * glow;
    gl_FragColor = vec4( c, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb += ( fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) ) - 0.5 ) / 255.0; // no bands in the sky
  }`

export class Picture {
  private seen: THREE.WebGLRenderTarget
  private shade: THREE.WebGLRenderTarget
  private uniforms
  private shading: THREE.ShaderMaterial
  private finish: THREE.ShaderMaterial
  private screen: THREE.Mesh
  private flat = new THREE.Camera()

  constructor() {
    this.seen = new THREE.WebGLRenderTarget(1, 1, {
      // Half the size of the usual format, with fewer steps of each colour: see the end of the sky in scenery.ts.
      format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType),
    })
    this.shade = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
    this.uniforms = {
      seen: { value: this.seen.texture }, shade: { value: this.shade.texture }, depth: { value: this.seen.depthTexture },
      lens: { value: new THREE.Vector2() }, range: { value: new THREE.Vector2() },
      texel: { value: new THREE.Vector2() }, half2: { value: new THREE.Vector2() }, fog: { value: 0 }, glow: { value: 0 },
    }
    const make = (fragmentShader: string) =>
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: CORNER, fragmentShader, depthTest: false, depthWrite: false })
    this.shading = make(SHADE)
    this.finish = make(FINISH)
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finish)
    this.screen.frustumCulled = false
  }

  resize(width: number, height: number) {
    this.seen.setSize(width, height)
    const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)]
    this.shade.setSize(w, h)
    this.uniforms.texel.value.set(1 / width, 1 / height)
    this.uniforms.half2.value.set(1 / w, 1 / h)
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, fog: number) {
    const { uniforms, screen } = this
    renderer.setRenderTarget(this.seen)
    renderer.render(scene, camera)
    const tall = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    uniforms.lens.value.set(tall * camera.aspect, tall)
    uniforms.range.value.set(camera.near, camera.far)
    uniforms.fog.value = fog
    uniforms.glow.value = 0.03 + 0.22 * LAMPS.value
    screen.material = this.shading
    renderer.setRenderTarget(this.shade)
    renderer.render(screen, this.flat)
    screen.material = this.finish
    renderer.setRenderTarget(null)
    renderer.render(screen, this.flat)
  }
}
