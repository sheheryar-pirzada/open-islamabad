/**
 * Turns what the camera sees into the finished picture. Corners and places where things meet are
 * shaded, the sun is seen in the air, bright lights glow a little, and then the colours are brought into
 * the range of a screen. Speed, heat and a lens out of focus each blur it in their own way.
 */
import * as THREE from 'three'
import { DAY, GLINT, LAMPS, POUR, SUN, TIME } from './daylight.ts'
import { MOOD, setMood } from './mood.ts'
import { LAST } from './reflections.ts'
import type { Light } from './scenery.ts'

const CORNER = /* glsl */`varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`

const DEPTH = /* glsl */`
  uniform highp sampler2D depth; uniform vec2 lens, range, texel;
  vec2 snap( vec2 uv ) { return ( floor( uv / texel ) + 0.5 ) * texel; } // the middle of a pixel, or flat walls come out striped
  float farOff( vec2 uv ) { // metres in front of the camera
    float z = textureLod( depth, uv, 0.0 ).r * 2.0 - 1.0;
    return 2.0 * range.x * range.y / ( range.y + range.x - z * ( range.y - range.x ) );
  }
  vec3 spot( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * lens * z, - z ); }`

/** Red is how much of the sky each place sees past what is close to it, and green how much sunlit air is in front of it. */
const SHADE = /* glsl */`${DEPTH}
  uniform highp sampler2DShadow sunMap; uniform mat4 sunward; uniform float beams, deep; varying vec2 at;
  float grain() { return fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) ); }
  // Step through the air as far as shadows are drawn, and see which of it the sun reaches.
  float sunlit( vec2 uv, float z ) {
    if ( beams <= 0.0 ) return 0.0;
    vec3 end = spot( uv, 1.0 ); float slant = length( end ), far = min( z * slant, deep ), sum = 0.0;
    end /= slant;
    for ( int i = 0; i < 24; i ++ ) {
      float t = far * ( float( i ) + grain() ) / 24.0;
      vec4 p = sunward * vec4( end * t, 1.0 );
      vec2 out2 = abs( p.xy - 0.5 );
      float lit = max( out2.x, out2.y ) > 0.495 || p.z > 1.0 ? 1.0 : texture( sunMap, vec3( p.xy, p.z - 0.0002 ) );
      sum += lit * exp( - 5.0 * t / deep );
    }
    sum *= far / deep * 5.0 / 24.0;
    // Beams show for the dark between them, so make more of the difference.
    return sqrt( min( sum * sum * 0.6 + sum * 0.4, 1.0 ) );
  }
  void main() {
    vec2 here = snap( at );
    float z = farOff( here ), air = sunlit( here, z );
    if ( z > 900.0 ) { gl_FragColor = vec4( 1.0, air, 1.0, 1.0 ); return; }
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
    gl_FragColor = vec4( clamp( 1.0 - hidden * 0.26, 0.0, 1.0 ), air, 1.0, 1.0 );
  }`

/** The frame as reflections.ts wants it. */
const KEEP = /* glsl */`${DEPTH}
  uniform sampler2D seen; varying vec2 at;
  void main() { gl_FragColor = vec4( textureLod( seen, at, 0.0 ).rgb, min( farOff( snap( at ) ), 60000.0 ) ); }`

/** How far the eye has opened, which is one pixel. It takes a moment to get used to the light or the dark. */
const EYE = /* glsl */`
  uniform sampler2D seen, eye; uniform float usual, haste;
  void main() {
    float level = max( log2( float( max( textureSize( seen, 0 ).x, 1 ) ) ) - 3.0, 0.0 ), sum = 0.0, weight = 0.0;
    for ( int j = 0; j < 5; j ++ ) for ( int i = 0; i < 7; i ++ ) {
      vec2 uv = ( vec2( i, j ) + 0.5 ) / vec2( 7.0, 5.0 ), off = uv - 0.5;
      float w = exp( - 5.0 * dot( off, off ) );
      sum += log( clamp( dot( textureLod( seen, uv, level ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.002, 2.0 ) ) * w; weight += w;
    }
    float open = clamp( pow( usual / exp( sum / weight ), 0.4 ), 0.78, 1.55 ), was = texelFetch( eye, ivec2( 0 ), 0 ).r;
    gl_FragColor = vec4( was > 0.0 ? mix( was, open, haste ) : open, 0.0, 0.0, 1.0 );
  }`


const FINISH = /* glsl */`${DEPTH}
  uniform sampler2D seen, shade, eye; uniform vec2 half2; uniform float fog, glow; varying vec2 at;
  uniform vec3 beam, sunAt, low, high; uniform vec2 depths;
  uniform mat4 before; uniform vec4 own; uniform float shutter; // for the blur of speed, which leaves out what the camera goes along with
  uniform vec4 hot; uniform vec3 hotSize; uniform float mirage, seconds; uniform vec4 upright;
  uniform vec3 focus; // where on the screen it is sharp, and how wide the lens is open
  float chance( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1130 ) + 0.317 ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
  float lumpy( vec2 p ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( chance( i ), chance( i + vec2( 1, 0 ) ), f.x ), mix( chance( i + vec2( 0, 1 ) ), chance( i + vec2( 1, 1 ) ), f.x ), f.y ) - 0.5;
  }
  // Hot air bends what is seen through it: behind the engine of the jet, and over roads in summer.
  vec2 shimmer( vec2 uv ) {
    float wide = lens.x / lens.y; vec2 off = vec2( 0.0 );
    if ( hotSize.z > 0.0 ) {
      vec2 a = hot.xy * vec2( wide, 1.0 ), b = hot.zw * vec2( wide, 1.0 ), p = uv * vec2( wide, 1.0 ), along = b - a;
      float t = clamp( dot( p - a, along ) / max( dot( along, along ), 1e-6 ), 0.0, 1.0 ), size = mix( hotSize.x, hotSize.y, t );
      float inside = 1.0 - smoothstep( 0.35, 1.0, length( p - a - along * t ) / size );
      vec2 q = p * vec2( 70.0, 48.0 ) + vec2( 0.0, seconds * 11.0 );
      off += vec2( lumpy( q ) + 0.5 * lumpy( q * 2.3 ), lumpy( q + 31.7 ) + 0.5 * lumpy( q * 2.3 + 9.1 ) ) * inside * ( 1.0 - 0.7 * t ) * hotSize.z;
    }
    if ( mirage > 0.0 ) {
      float z = farOff( snap( uv ) ), up = dot( upright, vec4( spot( uv, z ), 1.0 ) );
      float strong = mirage * smoothstep( 40.0, 200.0, z ) * exp( - max( up, 0.0 ) * 0.35 ) * step( z, 5000.0 );
      off += vec2( 0.4, 1.0 ) * vec2( lumpy( uv * vec2( 90.0, 160.0 ) + vec2( 0.0, seconds * 2.6 ) ), lumpy( uv * vec2( 50.0, 210.0 ) - vec2( 7.0, seconds * 3.4 ) ) ) * strong * 0.013;
    }
    return off / vec2( wide, 1.0 );
  }
  bool ours( vec2 uv ) { return own.w > 0.0 && distance( spot( uv, farOff( snap( uv ) ) ), own.xyz ) < own.w; }
  float blurAt( float z, float sharp ) { return min( focus.z * abs( z - sharp ) / ( z * max( sharp, 0.5 ) ), 0.03 ); }
  vec3 taken( vec2 uv ) {
    vec3 c = textureLod( seen, uv, 0.0 ).rgb;
    float turn = fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) );
    if ( focus.z > 0.0 ) {
      float sharp = farOff( snap( focus.xy ) ), z = farOff( snap( uv ) ), mine = blurAt( z, sharp ), wide = lens.x / lens.y, weight = 1.0;
      for ( int i = 0; i < 72; i ++ ) {
        float r = 0.03 * sqrt( ( float( i ) + 0.5 ) / 72.0 ), angle = float( i ) * 2.39996 + turn * 0.9;
        vec2 to = uv + vec2( cos( angle ) / wide, sin( angle ) ) * r;
        float there = farOff( snap( to ) ), theirs = blurAt( there, sharp );
        if ( there > z ) theirs = min( theirs, mine ); // what is behind does not spill over what is in front
        float w = smoothstep( r - 0.0015, r + 0.0015, theirs );
        c += min( textureLod( seen, to, 0.0 ).rgb, 12.0 ) * w; weight += w;
      }
      return c / weight;
    }
    if ( shutter > 0.0 && ! ours( uv ) ) {
      vec4 was = before * vec4( spot( uv, min( farOff( snap( uv ) ), 20000.0 ) ), 1.0 );
      vec2 moved = was.w > 0.1 ? ( uv - ( was.xy / was.w * 0.5 + 0.5 ) ) * shutter : vec2( 0.0 );
      moved *= min( 1.0, 0.035 / max( length( moved ), 1e-6 ) );
      if ( length( moved / texel ) > 1.0 ) {
        float weight = 1.0;
        for ( int i = 0; i < 10; i ++ ) {
          vec2 to = uv + moved * ( ( float( i ) + turn ) / 10.0 - 0.5 );
          if ( ours( to ) ) continue;
          c += textureLod( seen, to, 0.0 ).rgb; weight += 1.0;
        }
        c /= weight;
      }
    }
    return c;
  }
  vec3 blurred( float level, vec2 step ) {
    vec2 o = step * exp2( level ) * 0.5;
    return ( textureLod( seen, at + o, level ).rgb + textureLod( seen, at - o, level ).rgb
      + textureLod( seen, at + vec2( o.x, - o.y ), level ).rgb + textureLod( seen, at - vec2( o.x, - o.y ), level ).rgb ) * 0.25;
  }
  void main() {
    vec2 here = clamp( at + shimmer( at ), 0.0, 1.0 );
    vec3 c = taken( here );
    float z = farOff( snap( here ) ), weight = 0.0; vec2 sum = vec2( 0.0 );
    // Smooth out the shading, but not across edges.
    for ( int j = -1; j <= 2; j ++ ) for ( int i = -1; i <= 2; i ++ ) {
      vec2 uv = here + ( vec2( i, j ) - 0.5 ) * half2;
      float w = 1.0 / ( 0.02 + abs( farOff( snap( uv ) ) - z ) / z );
      sum += texture2D( shade, uv ).rg * w; weight += w;
    }
    sum /= weight;
    float through = exp( - fog * fog * z * z ) * ( 1.0 - smoothstep( 300.0, 900.0, z ) );
    c *= mix( 1.0, sum.x, through );
    // Dust and haze throw most of the light on, so the air is brightest towards the sun.
    float facing = dot( normalize( spot( here, 1.0 ) ), sunAt ), ahead = 0.0576 / ( 1.5776 - 1.52 * facing );
    c += beam * sum.y * sum.y * ( 0.03 + pow( ahead, 1.5 ) + 0.12 * pow( max( facing, 0.0 ), 4.0 ) );
    vec2 step = 1.0 / vec2( textureSize( seen, 0 ) );
    vec3 light = blurred( 3.0, step ) * 0.4 + blurred( 4.0, step ) * 0.3 + blurred( 5.0, step ) * 0.2 + blurred( 6.0, step ) * 0.1;
    c += max( light - 0.08, 0.0 ) * glow;
    gl_FragColor = vec4( c * texelFetch( eye, ivec2( 0 ), 0 ).r, 1.0 );
    #include <tonemapping_fragment>
    c = gl_FragColor.rgb;
    float bright = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = max( mix( vec3( bright ), c, depths.x ), 0.0 ) * mix( low, high, smoothstep( 0.0, 0.7, sqrt( bright ) ) );
    c = 0.18 * pow( c / 0.18, vec3( depths.y ) );
    gl_FragColor.rgb = clamp( c, 0.0, 1.0 );
    #include <colorspace_fragment>
    gl_FragColor.rgb += ( fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) ) - 0.5 ) / 255.0; // no bands in the sky
  }`

/** What the picture is told about each frame. */
export interface Shot {
  fog: number
  light: Light
  /** Seconds since the last one. */
  dt: number
  /** Height of the ground below the camera, and how far it shimmers in the heat, 0 to 1. */
  floor: number
  heat: number
  /** What the camera goes along with, and metres round it to keep sharp, or none if speed is not to blur anything. */
  own: { at: THREE.Vector3; size: number } | null
  /** An engine: where it is, the way it blows, and how hard. */
  engine: { at: THREE.Vector3; way: THREE.Vector3; power: number } | null
  /** Where on the screen to focus, 0 to 1 from the bottom left, and how wide the lens is open. */
  focus: { x: number; y: number; open: number } | null
}

export class Picture {
  private seen: THREE.WebGLRenderTarget
  private shade: THREE.WebGLRenderTarget
  private last: THREE.WebGLRenderTarget
  private eyes: THREE.WebGLRenderTarget[]
  readonly uniforms
  private shading: THREE.ShaderMaterial
  private finish: THREE.ShaderMaterial
  private keep: THREE.ShaderMaterial
  private look: THREE.ShaderMaterial
  private was = new THREE.Matrix4()
  private stood = new THREE.Vector3(Infinity, 0, 0)
  private screen: THREE.Mesh
  private flat = new THREE.Camera()

  constructor() {
    this.seen = new THREE.WebGLRenderTarget(1, 1, {
      // Half the size of the usual format, with fewer steps of each colour: see the end of the sky in scenery.ts.
      format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType),
    })
    this.shade = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
    this.last = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    this.eyes = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
    LAST.lastSeen.value = this.last.texture
    this.uniforms = {
      seen: { value: this.seen.texture }, shade: { value: this.shade.texture }, depth: { value: this.seen.depthTexture },
      lens: { value: new THREE.Vector2() }, range: { value: new THREE.Vector2() },
      texel: { value: new THREE.Vector2() }, half2: { value: new THREE.Vector2() }, fog: { value: 0 }, glow: { value: 0 },
      sunMap: { value: null as THREE.Texture | null }, sunward: { value: new THREE.Matrix4() }, beams: { value: 0 }, deep: { value: 1 },
      beam: { value: new THREE.Color() }, sunAt: { value: new THREE.Vector3() },
      eye: { value: this.eyes[0].texture }, usual: { value: 0.2 }, haste: { value: 1 },
      low: MOOD.low, high: MOOD.high, depths: MOOD.depth,
      before: { value: new THREE.Matrix4() }, own: { value: new THREE.Vector4() }, shutter: { value: 0 },
      hot: { value: new THREE.Vector4() }, hotSize: { value: new THREE.Vector3() }, mirage: { value: 0 }, seconds: TIME, upright: { value: new THREE.Vector4() },
      focus: { value: new THREE.Vector3() },
    }
    const make = (fragmentShader: string) =>
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: CORNER, fragmentShader, depthTest: false, depthWrite: false })
    this.shading = make(SHADE)
    this.finish = make(FINISH)
    this.keep = make(KEEP)
    this.look = make(EYE)
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finish)
    this.screen.frustumCulled = false
  }

  resize(width: number, height: number) {
    this.seen.setSize(width, height)
    const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)]
    this.shade.setSize(w, h)
    this.last.setSize(w, h)
    LAST.lastOn.value = 0
    this.uniforms.texel.value.set(1 / width, 1 / height)
    this.uniforms.half2.value.set(1 / w, 1 / h)
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, shot: Shot) {
    const { uniforms, eyes } = this
    renderer.setRenderTarget(this.seen)
    renderer.render(scene, camera)
    const tall = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    uniforms.lens.value.set(tall * camera.aspect, tall)
    uniforms.range.value.set(camera.near, camera.far)
    uniforms.fog.value = shot.fog
    uniforms.glow.value = 0.03 + 0.22 * LAMPS.value
    setMood()
    this.air(camera, shot)
    this.speed(camera, shot)
    this.heat(camera, shot)
    if (shot.focus) uniforms.focus.value.set(shot.focus.x, shot.focus.y, shot.focus.open)
    else uniforms.focus.value.z = 0
    this.pass(renderer, this.shading, this.shade)
    this.pass(renderer, this.keep, this.last)
    // In the usual light of the time of day it is open as far as ever, so only what is darker or lighter than that counts.
    uniforms.usual.value = 0.024 + 0.125 * DAY.value ** 3
    uniforms.haste.value = 1 - Math.exp(-shot.dt * 1.6)
    this.pass(renderer, this.look, eyes[1])
    eyes.reverse()
    uniforms.eye.value = eyes[0].texture
    this.pass(renderer, this.finish, null)
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.screen.material = material
    renderer.setRenderTarget(to)
    renderer.render(this.screen, this.flat)
  }

  /** Beams of sunlight, strongest when it is low and the air is thick. */
  private air(camera: THREE.PerspectiveCamera, { light, fog }: Shot) {
    const { uniforms } = this
    const { shadow } = light.sun
    const low = 1 - THREE.MathUtils.smoothstep(SUN.y, 0.12, 0.75)
    const strength = GLINT.r > 0.01 && shadow.map ? (0.16 + 0.84 * low) * (1 + Math.min(fog / 0.0004, 1.5)) : 0
    uniforms.beams.value = strength
    uniforms.sunMap.value = shadow.map?.depthTexture ?? null
    uniforms.sunward.value.multiplyMatrices(shadow.matrix, camera.matrixWorld)
    uniforms.deep.value = shadow.camera.right * 1.6
    uniforms.beam.value.copy(GLINT).multiplyScalar(strength * 0.7 * (1 - 0.7 * POUR.value))
    uniforms.sunAt.value.copy(SUN).transformDirection(camera.matrixWorldInverse)
  }

  /** Where everything was on the last frame, for reflections and for the blur of speed. */
  private speed(camera: THREE.PerspectiveCamera, { own, dt }: Shot) {
    const { uniforms, was, stood } = this
    uniforms.before.value.multiplyMatrices(was, camera.matrixWorld)
    was.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    LAST.lastView.value.copy(was)
    LAST.lastOn.value = 1
    // Not when the view cuts to somewhere else.
    const jumped = stood.distanceTo(camera.position) > 25 + 900 * dt
    stood.copy(camera.position)
    // As a film camera has it, with the shutter open for half of a sixtieth of a second.
    uniforms.shutter.value = own && !jumped && dt > 0 ? Math.min(1 / 120 / dt, 1) : 0
    if (own) uniforms.own.value.set(...AT.copy(own.at).applyMatrix4(camera.matrixWorldInverse).toArray(), own.size)
  }

  private heat(camera: THREE.PerspectiveCamera, { engine, heat, floor }: Shot) {
    const { hot, hotSize, mirage, upright } = this.uniforms
    mirage.value = heat
    const m = camera.matrixWorld.elements
    upright.value.set(m[1], m[5], m[9], m[13] - floor)
    hotSize.value.z = 0
    if (!engine) return
    // From behind, it blows past the camera, so take only what is in front.
    const [off, back] = [AT.copy(engine.at).applyMatrix4(camera.matrixWorldInverse).z, AT.copy(engine.way).transformDirection(camera.matrixWorldInverse).z]
    const long = back > 0 ? Math.min(16, (-off - 3) / back) : 16
    const seen = [0, long].map((far) => {
      const p = AT.copy(engine.at).addScaledVector(engine.way, far).applyMatrix4(camera.matrixWorldInverse)
      const deep = Math.max(-p.z, 0.5)
      const q = p.clone().applyMatrix4(camera.projectionMatrix)
      return { x: q.x * 0.5 + 0.5, y: q.y * 0.5 + 0.5, deep, ahead: p.z < -0.5 }
    })
    if (seen.some((it) => !it.ahead)) return
    const [near, end] = seen
    const tall = this.uniforms.lens.value.y * 2
    hot.value.set(near.x, near.y, end.x, end.y)
    hotSize.value.set(0.8 / (near.deep * tall), (0.8 + 0.09 * long) / (end.deep * tall), 0.004 + 0.011 * engine.power)
  }
}

const AT = new THREE.Vector3()
