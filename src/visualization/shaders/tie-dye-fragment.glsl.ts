import { BUBBLE_DEFAULT_VIEW, BUBBLE_START_RADIUS, BUBBLE_VIEW_POWER } from '../fractal-families/bubbles-math'
import {
  BLACK_FULL, CRUMPLE_ROW, DEEP_SATURATION, DEEP_SHADE, DYED_FROM, JAGGED_FROM, NOISE_AROUND, NOISE_DEEP, NOISE_OCTAVES, STREAKS, TIE_DYE_PATTERNS, TIE_DYE_ZOOM, UNDYED_BELOW,
  type TieDyePattern,
} from '../fractal-families/tie-dye-math'
import { FRAME_FINISH, FRAME_POINT } from './julia-fragment.glsl'

// The Tie Dye shader: the same steps as tieDyePixel in fractal-families/tie-dye-math.ts, per pixel (see there for the math). It reads
// the fractal layer's uniforms like the escape-time shader: uC is the shape (the look, tieDyeLook; and the pattern row), uIterOffset the
// loop's progress in periods (every whole period is the same picture), uWStart the Scale's radius.

const glslFloat = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value))

// How fast log r in periods moves against the angle as a share of a turn.
const OUTWARD = (2 * Math.PI) / Math.log(TIE_DYE_ZOOM)

// A GLSL expression picking the banded pattern's value by row (Crumple, the last row, has its own branch).
const BANDED = TIE_DYE_PATTERNS.slice(0, CRUMPLE_ROW)
const perPattern = (pick: (pattern: TieDyePattern) => number): string =>
  BANDED.slice(0, -1).reduceRight((rest, pattern, i) => `(row < ${i}.5 ? ${glslFloat(pick(pattern))} : ${rest})`, glslFloat(pick(BANDED[BANDED.length - 1]!)))

export const tieDyeFragmentShader = /* glsl */ `
  precision highp float;

  uniform vec2 uC;
  uniform float uOrient;
  uniform float uSpin;
  uniform float uWStart;
  uniform float uAspect;
  uniform float uHuePhase;
  uniform float uPaletteCycles;
  uniform float uPalettePhase;
  uniform sampler2D uPalette;
  uniform float uSaturation;
  uniform vec2 uCenterOffset;
  uniform float uIterOffset;
  uniform float uRotation;
  uniform float uLean;
  uniform float uCyclone;
  uniform float uGlow;
  uniform float uShockRadius;
  uniform float uShockStrength;
  uniform float uOpacity;

  varying vec2 vUv;

  const float PI = 3.141592653589793;

  float triangle(float value) {
    return abs(2.0 * (value - floor(value + 0.5)));
  }

  // A lattice point to 0..1, with no sine in it (the CPU copy has the same steps).
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // All of a pattern below one repeat in six pixels, none of it at one in two.
  float keep(float repeatsPerPixel) {
    return clamp(1.5 - 3.0 * repeatsPerPixel, 0.0, 1.0);
  }

  // Smooth noise that repeats once around the circle and once per period; an octave too fine to draw fades to its mean.
  float wrappedNoise(vec2 at, float scale, float seed, float perPixel) {
    float total = 0.0;
    float weight = 0.0;
    float amplitude = 1.0;
    vec2 cells = vec2(${glslFloat(NOISE_AROUND)}, ${glslFloat(NOISE_DEEP)}) * scale;
    for (int octave = 0; octave < ${NOISE_OCTAVES}; octave++) {
      vec2 point = at * cells;
      vec2 corner = floor(point);
      vec2 f = point - corner;
      vec2 s = f * f * (3.0 - 2.0 * f);
      float offset = 37.0 * (seed + float(octave));
      vec2 shift = vec2(offset, 2.0 * offset);
      float a = hash(mod(corner, cells) + shift);
      float b = hash(mod(corner + vec2(1.0, 0.0), cells) + shift);
      float c = hash(mod(corner + vec2(0.0, 1.0), cells) + shift);
      float d = hash(mod(corner + vec2(1.0, 1.0), cells) + shift);
      float value = mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
      total += amplitude * (0.5 + (value - 0.5) * keep(perPixel * cells.x));
      weight += amplitude;
      amplitude *= 0.55;
      cells *= 2.0;
    }
    return total / weight;
  }

  // One pattern at a point: x is the palette position (in palette passes), y the dye's depth (0 none, 1 dark).
  vec2 tieDye(float row, float across, vec2 at, float perPixel) {
    // The look (tieDyeLook): left of the middle the pleats sharpen with no black; right of it the black comes in first, then the pleats.
    float jagged = across <= 0.0 ? min(1.0, -across) : smoothstep(${glslFloat(JAGGED_FROM)}, 1.0, across);
    float black = smoothstep(0.0, ${glslFloat(BLACK_FULL)}, across);
    float arms = ${perPattern((p) => p.arms)};
    float turns = ${perPattern((p) => p.turns)};
    float coarse = ${perPattern((p) => p.pleats[0])};
    float fine = ${perPattern((p) => p.pleats[1])};
    float outwardPleats = ${perPattern((p) => (p.pleatsRun === 'outward' ? 1 : 0))};
    float mirror = ${perPattern((p) => p.mirror)};
    float lift = ${perPattern((p) => p.lift)};
    float zigzag = ${perPattern((p) => p.zigzag)};
    bool crumpled = row > ${glslFloat(CRUMPLE_ROW - 0.5)};
    if (crumpled) mirror = 0.0;

    // A mirrored pattern folds the angle back and forth, and reads its noise along the fold, so every wedge is its neighbor's mirror.
    float folded = mirror > 0.5 ? triangle(mirror * at.x) : at.x;
    vec2 noiseAt = vec2(mirror > 0.5 ? folded / (2.0 * mirror) : at.x, at.y);
    float wander = wrappedNoise(noiseAt, 1.0, 1.0, perPixel);
    float blotch = wrappedNoise(noiseAt, 2.0, 2.0, perPixel);
    float grain = wrappedNoise(noiseAt, 8.0, 3.0, perPixel);
    float cloud = wrappedNoise(noiseAt, 4.0, 4.0, perPixel);
    float contrast = mix(0.45, 1.0, black);
    float tone = 0.3 * (grain - 0.5) + 0.18 * (cloud - 0.5);

    if (crumpled) {
      // Crumple: blotches of dye, undyed along the creases of the scrunched cloth.
      float position = 2.2 * wrappedNoise(at, 1.0, 5.0, perPixel) + 0.5 * blotch;
      float folds = mix(2.0, 4.0, jagged);
      float crease = min(triangle(folds * wrappedNoise(at, 2.0, 6.0, perPixel)), triangle(folds * wrappedNoise(at, 2.0, 7.0, perPixel) + 0.3));
      float raw = 0.1 + 0.9 * smoothstep(0.0, 0.75, crease) + tone;
      return vec2(position, clamp(0.5 + (raw - 0.5) * contrast, 0.0, 1.0));
    }

    // The pleats: two folds, each fading out where it gets too fine to draw. The rate is how fast their coordinate moves against the angle.
    float foldRate = mirror > 0.5 ? 2.0 * mirror : 1.0;
    float along = outwardPleats > 0.5 ? at.y : folded;
    float rate = outwardPleats > 0.5 ? ${glslFloat(OUTWARD)} : foldRate;
    float zig = (0.5 + (triangle(coarse * along + 1.2 * (wander - 0.5)) - 0.5) * keep(perPixel * coarse * rate)
      + 0.45 * (0.5 + (triangle(fine * along + 2.0 * (blotch - 0.5)) - 0.5) * keep(perPixel * fine * rate))) / 1.45;
    // The lift follows a quarter sine across a wedge, so each wedge is a round petal with a cusp between it and the next.
    float band = arms * at.x + turns * at.y + lift * sin(0.5 * PI * folded);
    float position = band + zigzag * mix(0.035, 0.15, jagged) * (zig - 0.5) + mix(0.1, 0.05, jagged) * (blotch - 0.5);

    // Streaks along the bands: undyed where a fold kept the dye out, dark where it pooled in a pleat's valley.
    float streakKeep = keep(perPixel * ${glslFloat(STREAKS)} * length(vec2(arms + (mirror > 0.5 ? abs(lift) * foldRate * 0.5 * PI : 0.0), turns * ${glslFloat(OUTWARD)})));
    float streak = 0.5 + (triangle(${glslFloat(STREAKS)} * position + 0.5 * (cloud - 0.5)) - 0.5) * streakKeep;
    float reach = 0.1 + 0.4 * smoothstep(0.35, 0.75, blotch) * (0.35 + 0.65 * zig);
    float soft = 0.25 * (1.0 - black);
    float light = smoothstep(reach - 0.08 - soft, reach + 0.3 + soft, streak);
    float pool = smoothstep(0.55, 1.0, streak) * smoothstep(0.3, 0.8, 1.0 - zig);
    float raw = 0.12 + 0.5 * light + 0.38 * pool + tone;
    return vec2(position, clamp(0.5 + (raw - 0.5) * contrast, 0.0, 1.0));
  }

  // The cloth's color for a palette position and a dye depth: black where no dye reached (so the layers behind show through under the
  // mask blend), dark and saturated where it sat longest.
  vec3 dyed(float row, vec2 dyeAt) {
    // A banded pattern wraps the palette around the circle, so it takes whole palette passes only (Cycles rounded, at least 1).
    float passes = row > ${glslFloat(CRUMPLE_ROW - 0.5)} ? uPaletteCycles : max(1.0, floor(uPaletteCycles + 0.5));
    vec3 dye = texture2D(uPalette, vec2(fract(dyeAt.x * passes + uHuePhase + uPalettePhase), 0.5)).rgb;
    float gray = dot(dye, vec3(1.0 / 3.0));
    vec3 deep = clamp(vec3(gray) + (dye - vec3(gray)) * ${glslFloat(DEEP_SATURATION)}, 0.0, 1.0) * ${glslFloat(DEEP_SHADE)};
    return mix(dye * smoothstep(${glslFloat(UNDYED_BELOW)}, ${glslFloat(DYED_FROM)}, dyeAt.y), deep, clamp(dyeAt.y * 2.0 - 1.0, 0.0, 1.0));
  }

  void main() {
${FRAME_POINT}
    // The Scale slider's radius, taken to the same power as Bubbles' (see bubbleView). The picture looks the same at every size, so
    // Scale zooms it while it moves and settles on the same kind of picture.
    float view = ${glslFloat(BUBBLE_DEFAULT_VIEW)} * pow(uWStart / ${glslFloat(BUBBLE_START_RADIUS)}, ${glslFloat(BUBBLE_VIEW_POWER)});
    vec2 z = rotated * view;
    float pixel = length(vec2(dFdx(p.x), dFdy(p.y))) * 0.7071 * view;
    float radius = max(length(z), 1e-6);
    vec2 at = vec2(atan(z.y, z.x) / (2.0 * PI) + 0.5, log(radius) / ${glslFloat(Math.log(TIE_DYE_ZOOM))} - uIterOffset);
    float perPixel = pixel / (2.0 * PI * radius);

    // Between two rows of the shape pad (a tour glide from one pattern to the next) both are drawn and mixed.
    float row = clamp(uC.y, 0.0, ${glslFloat(TIE_DYE_PATTERNS.length - 1)});
    float lower = floor(row);
    float mixUpper = smoothstep(0.0, 1.0, row - lower);
    vec3 color = vec3(0.0);
    if (mixUpper < 0.999) color += (1.0 - mixUpper) * dyed(lower, tieDye(lower, uC.x, at, perPixel));
    if (mixUpper > 0.001) color += mixUpper * dyed(lower + 1.0, tieDye(lower + 1.0, uC.x, at, perPixel));
    color *= 1.0 + 0.1 * uGlow;

${FRAME_FINISH}  }
`
