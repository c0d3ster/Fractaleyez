import { MASK_UV } from './composite.glsl'
import { MAX_CONTOURS } from './outline-motion'

/** The Disperse's pieces come in this many sizes, each half the one before. The largest are this far apart, in screen heights (30 pixels at 1080p). */
export const DISPERSE_SIZES = 3
export const DISPERSE_LARGEST = 0.028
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
 * Disperse next: the screen is cut into irregular cells (a Voronoi pattern, another for each burst) at DISPERSE_SIZES sizes, and each
 * cell is one piece, judged at its middle. On the outer part of a person, `uDisperse.z` deep (more for a heavier hit), a piece has left
 * or not by chance, more often near the outline, and where one has left the pixel shows `uBehind`, the stack as it is off a person. A
 * piece that left has been thrown out the way the distance grows, each its own distance up to `uDisperse.x` and a little off to one side,
 * the small ones furthest: a cell that one has landed in shows the picture from that far back, moved whole, so each piece is a sharp bit
 * of the person, and fewer land the further out. At a long Reach (`uDisperse.w`) the cells are long shards pointing away from the
 * outline, thrown further than the Reach and some spots much further than their neighbors (spikeAt). Where a piece has left and nothing
 * else is behind the person (`uBehind` shows them too), the hole shows what is just outside the outline. Glow then adds its color, falling off away from the outline and much faster into the person, so it is a rim of light around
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
  // How far the people's pieces fly past the outline at most (x), which pattern the burst has (y), how deep into a person they come from (z) and how jagged their reach is, 0 to 1 (w). None at an x of 0.
  uniform vec4 uDisperse;
  // The stack as it is off a person, for what shows where a piece of a person has left. The picture itself where there is no such thing.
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

  // Two numbers, 0 to 1, for a cell. Others for another \`salt\`, and for each burst.
  vec2 hash2(vec2 p, float salt) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + (salt + uDisperse.y * 7.0) * 0.1371);
    q += dot(q, q.yzx + 33.33);
    return fract((q.xx + q.yz) * q.zy);
  }

  // The distance from the outline at a place on the screen, given in screen heights. Without the smoothing: a piece has no line to kink.
  float fieldAt(vec2 screen) {
    vec2 uv = screen / vec2(uAspect, 1.0);
    return texture2D(uDistance, ${MASK_AT}).r / uMaskCrop.w;
  }

  // How likely a piece this deep in a person (a distance below 0) has left, at one size: none at the full depth, most at the outline.
  // Three sizes together leave little standing there.
  float leaves(float dist) {
    return 1.0 - pow(1.0 - 0.9 * pow(smoothstep(-uDisperse.z, 0.0, dist), 0.8), ${(1 / 3).toFixed(4)});
  }

  // How far the pieces straight out from one spot on the outline get, as a share of the whole way: fine noise along the outline, so at a
  // long Reach (uDisperse.w) they reach out in thin jagged spikes. All the pieces of one spike share its spot, a few pixels wide.
  float spikeAt(vec2 foot) {
    vec2 p = foot / (uPixel * 5.0);
    vec2 corner = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n = mix(
      mix(hash2(corner, 91.0).x, hash2(corner + vec2(1.0, 0.0), 91.0).x, f.x),
      mix(hash2(corner + vec2(0.0, 1.0), 91.0).x, hash2(corner + vec2(1.0, 1.0), 91.0).x, f.x),
      f.y
    );
    return mix(1.0, 0.15 + 0.85 * n, uDisperse.w);
  }

  // The furthest a piece flies: the whole \`uDisperse.x\`, and at a long Reach well past it.
  float farthest() {
    return uDisperse.x * (1.0 + 0.8 * uDisperse.w);
  }

  // \`away\` is the way the distance grows at this pixel, \`reach\` its distance from the outline.
  vec3 dispersed(vec2 uv, vec3 color, float reach, vec2 away) {
    vec2 screen = vUv * vec2(uAspect, 1.0);
    float farMost = farthest();
    // At a long Reach the pieces are shards, up to four times as long as they are wide and pointing away from the outline: the cells are
    // cut on a screen squeezed that much along the way out.
    float stretch = 1.0 + 3.0 * uDisperse.w;
    vec2 squeezed = screen - away * reach * (1.0 - 1.0 / stretch);
    bool isHole = false;
    vec4 piece = vec4(0.0);
    float pitch = ${DISPERSE_LARGEST.toFixed(4)};
    // Largest first, so the small pieces lie over the large.
    for (int size = 0; size < ${DISPERSE_SIZES}; size++) {
      float salt = float(size) * 11.0;
      vec2 here = squeezed / pitch;
      vec2 corner = floor(here);
      float nearest = 8.0;
      vec2 site = here;
      vec2 cell = corner;
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 other = corner + vec2(float(x), float(y));
          vec2 middle = other + hash2(other, salt);
          vec2 to = middle - here;
          if (dot(to, to) < nearest) {
            nearest = dot(to, to);
            site = middle;
            cell = other;
          }
        }
      }
      // The cell's middle back on the screen as it is: what lies along the way outward is that much further.
      vec2 to = (site - here) * pitch;
      site = screen + to + away * dot(to, away) * (stretch - 1.0);
      float dist = fieldAt(site);
      if (dist > -uDisperse.z && dist < farMost) {
        vec2 chance = hash2(cell, salt + 3.0);
        if (dist < 0.0 && chance.x < leaves(dist)) isHole = true;
        float span = 0.012;
        vec2 slope = vec2(fieldAt(site + vec2(span, 0.0)) - dist, fieldAt(site + vec2(0.0, span)) - dist) / span;
        vec2 outward = slope / max(length(slope), 0.5);
        vec2 thrown = hash2(cell, salt + 5.0);
        // Each piece its own distance, anywhere from none to the whole way (further ones more often at a long Reach), the small ones
        // furthest, and up to half a radian off to one side: thrown out, not slid out together.
        float flight = farMost * spikeAt(site - outward * dist) * (0.5 + 0.25 * float(size)) * pow(thrown.x, mix(1.0, 0.6, uDisperse.w));
        float turn = thrown.y - 0.5;
        outward = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * outward;
        float from = dist - flight * cos(turn);
        // Fewer land the further out, so they thin from a cloud at the outline to single pieces.
        float lands = leaves(from) * (1.0 - 0.65 * clamp(dist / farMost, 0.0, 1.0));
        if (from > -uDisperse.z && from < 0.0 && chance.y < lands) {
          piece = vec4(texture2D(uPicture, uv - outward * flight * vec2(1.0 / uAspect, 1.0)).rgb, 1.0);
        }
      }
      pitch *= 0.5;
    }
    if (isHole) {
      vec3 behind = texture2D(uBehind, uv).rgb;
      // Nothing else is behind them (no layer has a region, as with the camera on its own): the hole shows what is just outside the
      // outline straight out from it, so the room closes over where the piece was.
      if (all(lessThan(abs(behind - color), vec3(0.02)))) behind = texture2D(uPicture, uv + away * (0.015 - reach) * vec2(1.0 / uAspect, 1.0)).rgb;
      color = behind;
    }
    // A piece shows where the person has gone or never was, not over a part of them that stayed.
    return piece.a > 0.0 && (isHole || reach > 0.0) ? piece.rgb : color;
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
    // A piece's middle can lie up to a largest cell from the pixel it covers, or four of them along a shard.
    if (uDisperse.x > 0.0 && reach > -uDisperse.z - ${(DISPERSE_LARGEST * 1.5).toFixed(4)} && reach < farthest() + ${(DISPERSE_LARGEST * 6).toFixed(4)}) color = dispersed(uv, color, reach, away);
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
