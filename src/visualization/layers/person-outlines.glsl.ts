import { MASK_UV } from './composite.glsl'
import { MAX_CONTOURS } from './outline-motion'

// The outline effects' one pass (person-outlines.ts): it takes the finished stack and draws Shockwave, Disperse, Glow and Contours on it, all from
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
 * arm or a gap, where it turns around: the push shrinks with it, so the picture does not tear there.
 *
 * Disperse next: the outer part of each person, `uDisperse.z` deep (more for a heavier hit), is drawn out past the outline along the way the distance grows, as far as
 * `uDisperse.x` at most and a different length from one place on the outline to the next (fine noise read at the pixel's foot on the
 * outline), so it spreads in rays at the screen's own sharpness. Over that whole stretch it breaks into pieces of three sizes, fewer the further out:
 * where there is none, a pixel on the person shows `uBehind`, the stack as it is off a person, so what is behind them shows through. Glow then adds its color, falling off away from the outline and much faster into the person, so it is a rim of light around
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
  // How far the people's rim is drawn out past the outline (x), which pattern the burst has (y) and how deep the rim is (z). None at an x of 0.
  uniform vec4 uDisperse;
  // The stack as it is off a person, for what shows where a person has thinned out. The picture itself where there is no such thing.
  uniform sampler2D uBehind;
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

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  // Smooth noise, 0 to 1, one grain to a unit of \`p\`. Another pattern for each burst.
  float grain(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float seed = uDisperse.y * 7.0;
    return mix(
      mix(hash(vec3(cell, seed)), hash(vec3(cell + vec2(1.0, 0.0), seed)), f.x),
      mix(hash(vec3(cell + vec2(0.0, 1.0), seed)), hash(vec3(cell + vec2(1.0, 1.0), seed)), f.x),
      f.y
    );
  }

  void main() {
    vec2 at = ${MASK_UV};
    float reach = distanceAt(at);
    vec2 uv = vUv;
    vec2 away = vec2(0.0);
    if (uWave.z != 0.0 || uDisperse.x > 0.0) {
      vec2 texel = 1.0 / uFieldSize;
      // The way the distance grows on screen: the field's first row is the top, and its columns run the other way for the camera.
      vec2 slope = vec2(
        (distanceAt(at + vec2(texel.x, 0.0)) - reach) * (uMaskMirrored ? -1.0 : 1.0) / (texel.x / uMaskCrop.z * uAspect),
        (reach - distanceAt(at + vec2(0.0, texel.y))) / (texel.y / uMaskCrop.w)
      );
      away = slope / max(length(slope), 1.0);
    }
    if (uWave.z != 0.0) {
      float ring = 0.5 + 0.5 * cos(3.14159265 * min(abs(reach - uWave.x) / uWave.y, 1.0));
      uv -= away * ring * uWave.z * vec2(1.0 / uAspect, 1.0);
    }
    vec3 color = texture2D(uPicture, uv).rgb;
    if (uDisperse.x > 0.0 && reach > -uDisperse.z && reach < uDisperse.x) {
      vec2 screen = vUv * vec2(uAspect, 1.0);
      // Where on the outline this pixel lies straight in or out from: all the pixels of one ray share it.
      vec2 foot = screen - away * reach;
      // How far this ray is drawn out: a quarter of the way everywhere, so the whole outline swells, and the rest by the ray.
      float tip = uDisperse.x * (0.25 + 0.75 * grain(foot / (uPixel * 4.0)));
      // How far along the stretch from the rim's inner end to the ray's tip this pixel is.
      float along = (reach + uDisperse.z) / (tip + uDisperse.z);
      if (along < 1.0) {
        // Pieces of three sizes laid over each other, so they come large and small with frayed edges: fine dust drawn out along the
        // ray, and shards and chunks that are less so. Fewer of them further out.
        float pieces =
          0.25 * grain((foot + away * reach * 0.2) / (uPixel * 1.5) + 17.0) +
          0.35 * grain((foot + away * reach * 0.35) / (uPixel * 6.0) + 43.0) +
          0.4 * grain((foot + away * reach * 0.5) / (uPixel * 22.0) + 71.0);
        // The three together stay between about 0.15 and 0.85, so that is stretched to the whole range.
        pieces = (pieces - 0.15) / 0.7;
        // Thinning slowly at first, so with a deep break plenty still reaches past the outline.
        float shows = 1.0 - smoothstep(-0.03, 0.03, pieces - pow(1.0 - along, 0.75));
        // The rim's own picture, from where along it this pixel would be with the rim at rest.
        vec2 back = away * (reach + uDisperse.z * (1.0 - along)) * vec2(1.0 / uAspect, 1.0);
        vec3 rest = reach < 0.0 ? texture2D(uBehind, uv).rgb : color;
        color = mix(rest, texture2D(uPicture, uv - back).rgb, shows);
      }
    }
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
