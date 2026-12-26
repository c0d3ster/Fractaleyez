import {
  BUBBLE_CELLS, BUBBLE_DEFAULT_VIEW, BUBBLE_START_RADIUS, BUBBLE_VIEW_POWER, FOLD_STEPS, HOLE_POWER, LACE_LOG_PX, MAX_INVERSIONS, ringScale,
  type BubbleCell,
} from '../fractal-families/bubbles-math'
import { FRAME_FINISH, FRAME_POINT } from './julia-fragment.glsl'

// The Bubbles shader: the same steps as bubblePixel in fractal-families/bubbles-math.ts, per pixel (see there for the math). It reads
// the fractal layer's uniforms like the escape-time shader: uC is the shape (bubble size, cell row), uIterOffset the loop's progress in
// periods (every whole period is the same picture), uWStart the Scale's radius.

const glslFloat = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value))

// A GLSL expression picking the cell's value by index (GLSL ES 1.0 has no constant arrays of structs).
const perCell = (pick: (cell: BubbleCell) => number): string =>
  BUBBLE_CELLS.slice(0, -1).reduceRight((rest, cell, i) => `(cell < ${i}.5 ? ${glslFloat(pick(cell))} : ${rest})`, glslFloat(pick(BUBBLE_CELLS[BUBBLE_CELLS.length - 1]!)))

export const bubblesFragmentShader = /* glsl */ `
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

  vec3 palette(float t) {
    return texture2D(uPalette, vec2(fract(t * uPaletteCycles + uHuePhase + uPalettePhase), 0.5)).rgb;
  }

  // Folds a point into the kaleidoscope's triangle: the wedge [0, wedge] with x at most 1.
  vec2 foldTriangle(vec2 z, float wedge) {
    for (int i = 0; i < ${FOLD_STEPS}; i++) {
      float radius = length(z);
      float angle = atan(z.y, z.x);
      angle = mod(angle, 2.0 * wedge);
      if (angle > wedge) angle = 2.0 * wedge - angle;
      z = radius * vec2(cos(angle), sin(angle));
      if (z.x <= 1.0) break;
      z.x = 2.0 - z.x;
    }
    return z;
  }

  // One cell's color at frame point z (view units, 0 the center) with a pixel this big; alpha is 0 in the black.
  vec4 cellColor(float cell, float size, vec2 z, float pixel) {
    float wedge = ${perCell((c) => c.wedge)};
    float boxRe = ${perCell((c) => c.boxRe)};
    float boxIm = ${perCell((c) => c.boxIm)};
    float maxTheta = ${perCell((c) => c.maxTheta)};
    float s = ${perCell(ringScale)};
    float shift = ${perCell((c) => c.periodShift)};
    float hole = ${perCell((c) => c.hole)};

    float logR = 0.5 * log(dot(z, z));
    float theta = atan(z.y, z.x);
    // zeta = s log z - shift * phase + hole / z^${HOLE_POWER}: rings of cells streaming out of a hole that stays put.
    float holeMag = hole * exp(-${glslFloat(HOLE_POWER)} * logR);
    vec2 zeta = vec2(s * logR - shift * uIterOffset, s * theta) + holeMag * vec2(cos(-${glslFloat(HOLE_POWER)} * theta), sin(-${glslFloat(HOLE_POWER)} * theta));
    // How much of zeta one pixel covers: |dzeta/dz| = |s / z - ${HOLE_POWER} hole / z^${HOLE_POWER + 1}|.
    float r = exp(logR);
    vec2 slope = (s / r) * vec2(cos(-theta), sin(-theta)) - (${glslFloat(HOLE_POWER)} * holeMag / r) * vec2(cos(-${glslFloat(HOLE_POWER + 1)} * theta), sin(-${glslFloat(HOLE_POWER + 1)} * theta));
    float sizePx = -log(pixel * length(slope));
    if (sizePx < ${glslFloat(LACE_LOG_PX)}) return vec4(0.0);

    vec2 w = vec2(mod(zeta.x, boxRe), mod(zeta.y, boxIm));
    float circle = 1.0 / cos(sqrt(clamp(size, 0.0, 1.0)) * maxTheta);
    float circle2 = circle * circle;
    for (int i = 0; i < ${MAX_INVERSIONS}; i++) {
      w = foldTriangle(w, wedge);
      float d2 = dot(w, w);
      if (d2 >= circle2) {
        // Outside the circle: a bubble. Its color rides with it (half a palette cycle per period) and its lacework edge stays crisp.
        float light = clamp((sizePx - ${glslFloat(LACE_LOG_PX)}) / ${glslFloat(LACE_LOG_PX)}, 0.0, 1.0);
        float t = 0.5 * (uIterOffset - s * logR / shift);
        return vec4(palette(t) * light, light) * (1.0 + uGlow * (0.3 + 0.7 * exp(-0.5 * max(sizePx, 0.0))));
      }
      sizePx -= log(circle2 / d2);
      w *= circle2 / d2;
      if (sizePx < ${glslFloat(LACE_LOG_PX)}) return vec4(0.0);
    }
    return vec4(0.0);
  }

  void main() {
${FRAME_POINT}
    // The Scale slider's radius, taken to a power (the tunnel needs far less range than a Julia set's zoom; see bubbleView).
    float view = ${glslFloat(BUBBLE_DEFAULT_VIEW)} * pow(uWStart / ${glslFloat(BUBBLE_START_RADIUS)}, ${glslFloat(BUBBLE_VIEW_POWER)});
    vec2 z = rotated * view;
    float pixel = length(vec2(dFdx(p.x), dFdy(p.y))) * 0.7071 * view;

    // Between two rows of the shape pad (a tour glide from one cell shape to the next) both cells are drawn and mixed.
    float row = clamp(uC.y, 0.0, ${glslFloat(BUBBLE_CELLS.length - 1)});
    float lower = floor(row);
    float mixUpper = smoothstep(0.0, 1.0, row - lower);
    vec3 color = vec3(0.0);
    if (mixUpper < 0.999) color += (1.0 - mixUpper) * cellColor(lower, uC.x, z, pixel).rgb;
    if (mixUpper > 0.001) color += mixUpper * cellColor(lower + 1.0, uC.x, z, pixel).rgb;

${FRAME_FINISH}  }
`
