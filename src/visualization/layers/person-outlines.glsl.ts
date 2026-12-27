import { MASK_UV } from './composite.glsl'
import { MAX_CONTOURS } from './outline-motion'

/** How many sizes of fragment the Disperse has: each twice the side of the one before, and thrown less far. */
export const DISPERSE_SIZES = 3
// Where the mask is read for a place on the screen other than this pixel's.
const MASK_AT = MASK_UV.replace(/vUv/g, 'uv')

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
 * Disperse next: the screen is cut into squares of DISPERSE_SIZES sizes, and each square near the outline is a fragment thrown out along
 * the way the distance grows at its middle, by its own share of `uDisperse.x`. A square shows the picture from that far back the way it
 * came, moved as one block, when that place is on a person: so pieces of them lie outside the outline, fewer the further out, and the
 * rim itself is shuffled. It reads the distance without the smoothing, since a block has no line to kink. Glow then adds its color, falling off away from the outline and much faster into the person, so it is a rim of light around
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
  // How far the furthest fragment has flown, which way the outline is broken up, the smallest fragment's side and where one has faded out. None at a flight of 0.
  uniform vec4 uDisperse;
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

  vec2 maskAt(vec2 uv) {
    return ${MASK_AT};
  }

  float blockDistance(vec2 uv) {
    return texture2D(uDistance, maskAt(uv)).r / uMaskCrop.w;
  }

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  // The picture a fragment brings to this pixel, and how much of it shows (a). Nothing where no fragment lies.
  vec4 fragmentAt(vec2 uv) {
    vec4 found = vec4(0.0);
    vec2 texel = 1.5 / uFieldSize;
    // One mask step on the screen, in screen heights.
    vec2 stride = vec2(texel.x / uMaskCrop.z * uAspect, texel.y / uMaskCrop.w);
    float side = uDisperse.z * ${(2 ** (DISPERSE_SIZES - 1)).toFixed(1)};
    // Largest first, so the small ones lie over the large.
    for (int i = ${DISPERSE_SIZES - 1}; i >= 0; i--) {
      vec2 cell = floor(vUv * vec2(uAspect, 1.0) / side);
      vec2 middle = (cell + 0.5) * side / vec2(uAspect, 1.0);
      float here = blockDistance(middle);
      float size = float(i);
      // The small ones fly the whole way, the large ones less.
      float flight = uDisperse.x * (1.0 - 0.28 * size) * hash(vec3(cell, uDisperse.y * 7.0 + size));
      // Only the rim breaks up: deeper in than the flight goes, a person stays whole.
      if (here > -0.5 * uDisperse.x && here < uDisperse.w && flight > uPixel) {
        vec2 slope = vec2(
          (blockDistance(middle + vec2(stride.x / uAspect, 0.0)) - here) / stride.x,
          (blockDistance(middle + vec2(0.0, stride.y)) - here) / stride.y
        );
        vec2 away = slope / max(length(slope), 1.0);
        // Off to one side a little, each its own way, so they scatter instead of lining up along the outline.
        float turn = (hash(vec3(cell.yx, uDisperse.y * 3.0 + size + 0.5)) - 0.5) * 0.9;
        away = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * away;
        vec2 back = away * flight * vec2(1.0 / uAspect, 1.0);
        if (blockDistance(middle - back) < 0.0) {
          found = vec4(texture2D(uPicture, uv - back).rgb, 1.0 - smoothstep(0.6, 1.0, here / uDisperse.w));
        }
      }
      side *= 0.5;
    }
    return found;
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
    if (uDisperse.x > 0.0) {
      vec4 thrown = fragmentAt(uv);
      color = mix(color, thrown.rgb, thrown.a);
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
