/** What wet roads and open water reflect: the last frame, followed along the ray, and the sky wherever that shows nothing. */
import * as THREE from 'three'

/** Set by picture.ts. Phones go without, and reflect only the sky. */
export const LAST = {
  /** The last frame at half the size, with how many metres off each place was in its alpha. */
  lastSeen: { value: null as THREE.Texture | null },
  /** From the world to where it was on that. */
  lastView: { value: new THREE.Matrix4() },
  lastOn: { value: 0 },
}

export const TRACE_PARS = /* glsl */`
  uniform highp sampler2D lastSeen; uniform mat4 lastView; uniform float lastOn;
  // What is along a ray from somewhere, as a colour and how sure it is. The softness is how far it is smeared.
  vec4 traced( vec3 from, vec3 way, float reach, float softness ) {
    if ( lastOn < 0.5 ) return vec4( 0.0 );
    vec4 start = lastView * vec4( from, 1.0 ), end = start + lastView * vec4( way, 0.0 ) * reach;
    if ( start.w < 0.5 ) return vec4( 0.0 );
    if ( end.w < 0.5 ) end = mix( start, end, ( start.w - 0.5 ) / ( start.w - end.w ) );
    // Even steps across the screen, so that nothing thin is stepped over, and no further than its edge.
    vec3 a = vec3( start.xy / start.w * 0.5 + 0.5, 1.0 / start.w ), run = vec3( end.xy / end.w * 0.5 + 0.5, 1.0 / end.w ) - a;
    vec2 edges = ( step( 0.0, run.xy ) - a.xy ) / ( abs( run.xy ) + 1e-5 ) * sign( run.xy + 1e-7 );
    float most = clamp( min( edges.x, edges.y ), 0.0, 1.0 ), before = 0.0, near = start.w;
    vec3 hider = vec3( 0.0 ); // where something first came between, and whether it did
    float jitter = fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) );
    for ( int i = 0; i < 32; i ++ ) {
      float t = most * ( float( i ) + 0.4 + 0.6 * jitter ) / 32.0;
      vec3 p = a + run * t; float far = 1.0 / p.z, there = textureLod( lastSeen, p.xy, 0.0 ).a;
      if ( far - there > 0.01 * far && min( near, far ) - there < 0.6 + 0.03 * far ) {
        // Somewhere since the last step. Halve it down to where.
        float low = before, high = t;
        for ( int k = 0; k < 5; k ++ ) {
          float middle = ( low + high ) * 0.5; p = a + run * middle;
          if ( 1.0 / p.z > textureLod( lastSeen, p.xy, 0.0 ).a ) high = middle; else low = middle;
        }
        p = a + run * high;
        vec2 side = smoothstep( vec2( 0.0 ), vec2( 0.09 ), min( p.xy, 1.0 - p.xy ) );
        float off = abs( 1.0 / p.z - start.w );
        return vec4( min( textureLod( lastSeen, p.xy, softness * ( 1.0 + log2( 1.0 + off * 0.2 ) ) ).rgb, 6.0 ), side.x * side.y );
      }
      if ( hider.z == 0.0 && far - there > 0.01 * far && far - there < 0.4 * far ) hider = vec3( p.xy, 1.0 );
      before = t; near = far;
    }
    // What is behind that cannot be known, but it is more likely to be like it than like the open sky.
    if ( hider.z > 0.0 ) {
      vec2 side = smoothstep( vec2( 0.0 ), vec2( 0.09 ), min( hider.xy, 1.0 - hider.xy ) );
      return vec4( min( textureLod( lastSeen, hider.xy, softness + 2.0 ).rgb, 6.0 ), 0.9 * side.x * side.y );
    }
    return vec4( 0.0 );
  }`
