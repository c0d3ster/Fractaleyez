import { FRACTAL_MAX_ITERATIONS } from '../../config/quality.config'
import type { FractalFamily } from '../fractal-families'

// The longest chain of copies the shader can follow (see zoom-transit.ts).
export const CHAIN_MAX = 12
// A chain offset past this has grown big enough to carry on in plain coordinates without losing precision.
const CHAIN_EXIT = 0.01
// With slowEscapeFade, points fade toward black from this fraction of the iteration cap up to the cap.
const SLOW_ESCAPE_FADE_FROM = 0.3

// Uniforms and helpers for flying into a copy of a zoom point (families with a perturb step only).
const chainDeclarations = (perturb: string | undefined): string => (perturb === undefined ? '' : /* glsl */ `
  uniform float uChainLen;
  uniform vec2 uChainPoints[${CHAIN_MAX + 1}];
  uniform vec2 uChainOffset;
  uniform float uSeriesWeight;

  vec2 familyPerturb(vec2 next, vec2 d) {
    ${perturb}
  }
`)

// While uChainLen is set, the view is around chain point 0 (a tiny copy of the last point), drawn as an offset that steps along
// the chain exactly until it is big enough for plain coordinates; the count then carries on from there, k steps in.
const chainBranch = (perturb: string | undefined): string => (perturb === undefined ? '' : /* glsl */ `
    if (uChainLen > 0.5) {
      vec2 d = uChainOffset + w + uSeriesWeight * series;
      vec2 base = uChainPoints[0];
      float steps = 0.0;
      for (int i = 0; i < ${CHAIN_MAX}; i++) {
        if (float(i) >= uChainLen || length(d) > ${CHAIN_EXIT}) break;
        d = familyPerturb(uChainPoints[i + 1], d);
        base = uChainPoints[i + 1];
        steps += 1.0;
      }
      nu = juliaSmoothIter(base + d, uC, steps);
      if (nu >= 0.0) nu += steps;
    } else`)


// The start of every fractal shader's main(): the frame point p (steered, bent by the shockwave), its distance r from the center, and
// `rotated`, p turned by the view's orientation, spin, the user's Rotation and the Cyclone twist. Uses uCenterOffset, uAspect,
// uShockStrength, uShockRadius, uOrient, uSpin, uRotation, uCyclone and uLean.
export const FRAME_POINT = /* glsl */ `    // The fixed point sits at screen center until the sway offset moves it. Shifting in normalized
    // frame space keeps the zoom loop self-similar.
    vec2 p = (vUv - (vec2(0.5, 0.5) + uCenterOffset)) * vec2(uAspect, 1.0) * 2.0;
    float r = length(p);

    // Shockwave: a ring of lens distortion expanding from the fixed point, so it stays centered on the visual as the
    // steering moves it. It only bends the frame coordinates, so it can't disturb the zoom loop's self-similarity.
    if (uShockStrength > 0.0 && r > 0.0001) {
      float ring = uShockStrength * exp(-pow((r - uShockRadius) / 0.3, 2.0));
      p -= (p / r) * ring * 0.35;
    }

    // Cyclone: a bounded counter-rotating twist that varies with distance from the center.
    // uOrient turns each shape so the direction from the zoom point toward the origin (into the black
    // region) faces down; uSpin is the zoom's own spiral turn, uRotation is the user's Rotation.
    // Turning the sampling coordinates by +angle turns the picture by -angle, so a positive Rotation (slider to
    // the right) spins the picture clockwise, matching Hopalong. uLean tilts the whole picture and stays out of the Cyclone twist.
    float angle = uOrient + uSpin + uRotation + uCyclone * 0.7 * sin(uRotation) * cos(r * 2.5) + uLean;
    float ca = cos(angle);
    float sa = sin(angle);
    vec2 rotated = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
`

// The end of every fractal shader's main(): Saturation, then the output with the Type fade's opacity.
export const FRAME_FINISH = /* glsl */ `    // Saturation blends between the color's luma (grayscale) and the full palette color.
    color = mix(vec3(dot(color, vec3(0.299, 0.587, 0.114))), color, uSaturation);

    color = min(color, vec3(1.0));
    gl_FragColor = vec4(color, uOpacity);
`

export const juliaVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

// The fragment shader for one fractal family: its own when it has one (Bubbles), otherwise the escape-time shader with the family's map,
// escape test and smooth count spliced in (see FamilyGlsl).
const glslFloat = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value))

const buildEscapeTimeShader = ({ glsl, wholeSetCenter, slowEscapeFade }: FractalFamily): string => /* glsl */ `
  precision highp float;

  uniform vec2 uC;
  uniform vec2 uFixedPoint;
  uniform float uOrient;
  uniform float uSpin;
  uniform float uLogZoom;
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
  uniform vec2 uKoenigs2;
  uniform vec2 uKoenigs3;
  uniform float uCyclone;
  uniform float uGlow;
  uniform float uShockRadius;
  uniform float uShockStrength;
  uniform float uMaxIter;
  // Below 1 only while this type fades in over the previous one after a Type change.
  uniform float uOpacity;

  varying vec2 vUv;

  // The loop bound is the most any quality tier asks for (FRACTAL_MAX_ITERATIONS); uMaxIter ends it early.
  const int MAX_ITER = ${FRACTAL_MAX_ITERATIONS};
  const float WIDE_START = 0.25;
  const float WIDE_END = 0.8;
  const vec2 WIDE_CENTER = vec2(${glslFloat(wholeSetCenter.re)}, ${glslFloat(wholeSetCenter.im)});

  vec2 complexMul(vec2 a, vec2 b) {
    return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
  }

  vec2 complexSquare(vec2 z) {
    return vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y);
  }

  vec2 familyStep(vec2 z, vec2 c) {
    ${glsl.step}
  }

  bool familyEscaped(vec2 z) {
    ${glsl.escaped}
  }

  float familySmooth(vec2 z, float n) {
    ${glsl.smooth}
  }
${chainDeclarations(glsl.perturb)}
  // Continuous/smooth escape-time count. Returns -1.0 for points that never escape (inside the set).
  // \`done\` steps were already taken elsewhere and count against the cap.
  float juliaSmoothIter(vec2 z, vec2 c, float done) {
    float n = float(MAX_ITER);
    bool escaped = false;

    for (int i = 0; i < MAX_ITER; i++) {
      if (float(i) + done >= uMaxIter) break;
      z = familyStep(z, c);
      if (familyEscaped(z)) {
        n = float(i);
        escaped = true;
        break;
      }
    }

    if (!escaped) return -1.0;

    return familySmooth(z, n);
  }

  // The Color config's palette is read from a lookup texture. Its cycles set how fast the escape count runs through it,
  // and the hue phase keeps drifting it along.
  vec3 palette(float t) {
    return texture2D(uPalette, vec2(fract(t * uPaletteCycles + uHuePhase + uPalettePhase), 0.5)).rgb;
  }

  void main() {
${FRAME_POINT}
    float radius = uWStart * exp(uLogZoom);
    // Inverse Koenigs coordinate to third order, so wider views stay self-similar at the loop wrap.
    // The series only holds up to about WIDE_START; past that the view eases into plain complex-plane
    // coordinates centered on the family's whole-set center, so the widest views show the whole Julia set (the zoom then
    // breathes instead of looping, see JuliaVisualizer).
    float wide = smoothstep(WIDE_START, WIDE_END, radius);
    vec2 w = rotated * radius;
    vec2 w2 = complexMul(w, w);
    vec2 series = complexMul(uKoenigs2, w2) + complexMul(uKoenigs3, complexMul(w2, w));
    float nu;
${chainBranch(glsl.perturb)}    {
      vec2 z0 = mix(uFixedPoint, WIDE_CENTER, wide) + w + (1.0 - wide) * series;
      nu = juliaSmoothIter(z0, uC, 0.0);
    }

    // Zooming one self-similarity period deeper adds exactly one escape iteration, so without this
    // the palette jumps by (periods * 0.05) of a color cycle at every loop wrap.
    vec3 color = nu < 0.0 ? vec3(0.0) : palette((nu - uIterOffset * (1.0 - wide)) * 0.05);
${slowEscapeFade ? `
    // Points that escape late fade toward black (counted past the loop's offset, so a wrap does not shift the fade).
    color *= 1.0 - smoothstep(uMaxIter * ${SLOW_ESCAPE_FADE_FROM}, uMaxIter, nu - uIterOffset * (1.0 - wide));
` : ''}
    // Glow: brighten on beats, strongest near the set's edge (points that escape late).
    float edge = nu < 0.0 ? 0.0 : exp(-nu * 0.1);
    color += color * uGlow * (0.3 + 1.0 * edge);

${FRAME_FINISH}  }
`

export const buildJuliaFragmentShader = (family: FractalFamily): string => family.fragmentShader ?? buildEscapeTimeShader(family)
