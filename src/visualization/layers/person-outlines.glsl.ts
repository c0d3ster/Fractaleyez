import { MASK_UV } from './composite.glsl'
import { MAX_CONTOURS } from './outline-motion'

// The outline effects' one pass (person-outlines.ts): it takes the finished stack and draws Shockwave, Glow and Contours on it, all from
// the distance to the people's outline.

/** For postprocessing's fullscreen triangle, which only has positions. */
export const outlineVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`

/**
 * `uDistance` holds how far each cell of the mask is from the outline, in heights of the whole picture (`uMaskCrop` makes them screen heights), negative on a person (outlineDistance). It lies
 * as the mask does, so it is read at the same place the composite reads the mask (MASK_UV): mirrored for the camera, not for a clip. It
 * is far coarser than the screen, so it is read through a cubic B-spline (four smoothed lookups), which leaves no corner at a cell's
 * border for a line to kink on.
 *
 * Shockwave first, since it moves the picture: a ring at `uWave.x` from the outline pushes what is behind it along the way the distance
 * grows. That slope is about 1 long (the distance and the step are both in screen heights), and shrinks to nothing along the middle of an
 * arm or a gap, where it turns around: the push shrinks with it, so the picture does not tear there. Glow then adds its color, falling off away from the outline and much faster into the person, so it is a rim of light around
 * them. Each of the Contours is a line where the distance equals its own, a pixel soft at its sides: it
 * lights the picture up to its own color, so lines close together keep their colors instead of adding up to white.
 */
export const outlineFragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uPicture;
  uniform sampler2D uDistance;
  uniform vec2 uFieldSize;
  uniform bool uMaskMirrored;
  uniform vec4 uMaskCrop;
  uniform float uAspect;
  // One screen pixel, in screen heights.
  uniform float uPixel;
  // Per line: where it is from the outline, half its width and how bright it is.
  uniform vec3 uLines[${MAX_CONTOURS}];
  uniform vec3 uLineColors[${MAX_CONTOURS}];
  uniform int uLineCount;
  // Where the ring is, half its width and how far it pushes, negative toward the inside. No wave at a push of 0.
  uniform vec3 uWave;
  // The glow's color at its brightness, and how far it spreads. None at 0.
  uniform vec4 uGlow;

  varying vec2 vUv;

  float distanceAt(vec2 uv) {
    vec2 at = uv * uFieldSize - 0.5;
    vec2 cell = floor(at);
    vec2 f = at - cell;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
    vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
    vec2 w3 = f * f * f / 6.0;
    vec2 w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1;
    vec2 g1 = w2 + w3;
    vec2 p0 = (cell + w1 / g0 - 0.5) / uFieldSize;
    vec2 p1 = (cell + w3 / g1 + 1.5) / uFieldSize;
    return (g0.y * (g0.x * texture2D(uDistance, vec2(p0.x, p0.y)).r + g1.x * texture2D(uDistance, vec2(p1.x, p0.y)).r)
      + g1.y * (g0.x * texture2D(uDistance, vec2(p0.x, p1.y)).r + g1.x * texture2D(uDistance, vec2(p1.x, p1.y)).r)) / uMaskCrop.w;
  }

  void main() {
    vec2 at = ${MASK_UV};
    float reach = distanceAt(at);
    vec2 uv = vUv;
    if (uWave.z != 0.0) {
      vec2 texel = 1.0 / uFieldSize;
      // The way the distance grows on screen: the field's first row is the top, and its columns run the other way for the camera.
      vec2 slope = vec2(
        (distanceAt(at + vec2(texel.x, 0.0)) - reach) * (uMaskMirrored ? -1.0 : 1.0) / (texel.x / uMaskCrop.z * uAspect),
        (reach - distanceAt(at + vec2(0.0, texel.y))) / (texel.y / uMaskCrop.w)
      );
      vec2 away = slope / max(length(slope), 1.0);
      float ring = 0.5 + 0.5 * cos(3.14159265 * min(abs(reach - uWave.x) / uWave.y, 1.0));
      uv -= away * ring * uWave.z * vec2(1.0 / uAspect, 1.0);
    }
    vec3 color = texture2D(uPicture, uv).rgb;
    if (uGlow.a > 0.0) {
      color += uGlow.rgb * (reach >= 0.0 ? exp(-reach / uGlow.a) : exp(reach * 4.0 / uGlow.a));
    }
    for (int i = 0; i < ${MAX_CONTOURS}; i++) {
      if (i >= uLineCount) break;
      vec3 contour = uLines[i];
      float line = contour.z * (1.0 - smoothstep(contour.y - uPixel, contour.y + uPixel, abs(reach - contour.x)));
      color = mix(color, max(color, uLineColors[i]), line);
    }
    gl_FragColor = vec4(min(color, vec3(1.0)), 1.0);
  }
`
