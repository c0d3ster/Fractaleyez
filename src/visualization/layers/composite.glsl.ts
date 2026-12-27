import { BlendMode, LayerRegion } from '../../config/configDefaults'
import { layerConfig } from '../../config/layers.config'
import { PERSON_EDGE } from '../person-mask/person-mask-source'

export const MAX_COMPOSITE_LAYERS = layerConfig.COMPOSITE_SLOTS

/** The value each layer's `uBlend` slot carries for its blend mode; the shader branches on these. */
export const BLEND_CODES: Record<BlendMode, number> = { mask: 0, screen: 1, over: 2, difference: 3 }

/**
 * What each layer's `uRegion` slot carries: its weight at a pixel is `base + perPerson * person`, where `person` is the mask there (1 on a
 * person, 0 off them). Everywhere comes out as exactly 1, so it changes nothing.
 */
export const REGION_WEIGHTS: Record<LayerRegion, readonly [base: number, perPerson: number]> = {
  everywhere: [1, 0],
  people: [0, 1],
  background: [1, -1],
}

/** The weights to draw a layer with: its region's, or Everywhere's while there is no mask. */
export const regionWeights = (region: LayerRegion, hasMask: boolean): readonly [base: number, perPerson: number] =>
  REGION_WEIGHTS[hasMask ? region : 'everywhere']

export const compositeVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

/**
 * Where the people's mask is read for the screen's own `vUv`: flipped top to bottom, since its first row is the top, and side to side for the
 * camera, which is drawn mirrored, and only the part of it that the picture is cropped to (`uMaskCrop`, a Crop). Anything else that lies as the mask does (the distance from the outline) is read at the same place, so
 * it lines up with the people on the camera and on a clip. Needs `uMaskMirrored` and `uMaskCrop`.
 */
export const MASK_UV = '(uMaskCrop.xy + uMaskCrop.zw * vec2(uMaskMirrored ? 1.0 - vUv.x : vUv.x, 1.0 - vUv.y))'

/**
 * The sharpened mask at this pixel times how far everyone is faded in: 0 is off a person, 1 is on one. For a shader that draws on the screen's
 * own `vUv` and declares `uPersonMask`, `uPersonStrength`, `uMaskMirrored` and `uMaskCrop`.
 */
export const personAtGlsl = /* glsl */ `
  float personAt() {
    return smoothstep(${PERSON_EDGE[0].toFixed(2)}, ${PERSON_EDGE[1].toFixed(2)}, texture2D(uPersonMask, ${MASK_UV}).r) * uPersonStrength;
  }
`

// Sampler arrays can't be indexed dynamically in GLSL ES 3.00, so each slot is unrolled with a literal index.
const slots = (hasSpill: boolean): string => Array.from({ length: MAX_COMPOSITE_LAYERS }, (_, i) => /* glsl */ `
    if (uCount > ${i}) {
      vec4 texel = texture2D(uLayer${i}, vUv);
      vec3 color = texel.rgb * uOpacity[${i}];
      float weight = uRegion[${i}].x + uRegion[${i}].y * person;${hasSpill ? `
      float spillShown = (uSpillSlot == ${i} ? uSpillCutOut : uSpillMasks) ? uRegion[${i}].x + uRegion[${i}].y : (uSpillSlot == ${i} ? 1.0 : weight);
      float spillWeight = mix(weight, spillShown, spill);
      if (uSpillSlot == ${i}) { color = (spillColor * spillShown + max(texel.rgb - spillColor, 0.0) * weight) * uOpacity[${i}] / max(spillWeight, 0.0001); }
      weight = spillWeight; // of the spill's layer and every other` : ''}
      float blendCode = uBlend[${i}];
      if (blendCode > ${BLEND_CODES.over + 0.5}) {
        differenced = abs(differenced - color * visible * weight);
      } else if (blendCode > ${BLEND_CODES.mask + 0.5} && blendCode < ${BLEND_CODES.screen + 0.5}) {
        screened = 1.0 - (1.0 - screened) * (1.0 - color * visible * weight);
      } else {
        float alpha = blendCode > ${BLEND_CODES.screen + 0.5} ? texel.a * uOpacity[${i}] : 0.0;
        float covered = cover + (1.0 - cover) * alpha;
        vec3 inFull = masked + color * visible;
        float visibleBehind = (1.0 - covered) * (1.0 - smoothstep(0.0, MASK_EDGE, max(inFull.r, max(inFull.g, inFull.b))));
        masked += color * visible * weight;
        cover = cover * (1.0 - weight) + covered * weight;
        visible = visible * (1.0 - weight) + visibleBehind * weight;
      }
    }`).join('')

const samplers = Array.from({ length: MAX_COMPOSITE_LAYERS }, (_, i) => `uniform sampler2D uLayer${i};`).join('\n  ')

/**
 * Four blends, walked front to back. `mask`: each layer shows only where the layers in front of it are dark (a
 * luminance key), the same rule Julia's shader used to fill its black areas with the video; the front layer
 * adds in full. `over`: like mask, but the layer also covers what is behind it by its own alpha (its target is cleared
 * transparent, colors premultiplied by that alpha), so a dark logo still hides the layers behind it. `screen`:
 * `1-(1-a)(1-b)` over the result. Screen layers never feed the key or the coverage, so they don't knock out what is
 * behind them (Orbit particles keep the fractal glowing through their soft edges, as the old canvas blend did).
 * `difference`: `|a-b|` against the finished result, so bright over bright goes dark and colors invert where layers
 * cross. Difference layers are first combined among themselves the same way, and like screen they stay out of the key
 * and coverage. Both only reach what the `mask` and `over` layers in front of them leave visible, so a layer in front
 * stays in front.
 *
 * A layer's region (uRegion, see REGION_WEIGHTS) scales its color and how much it hides of what is behind it, coverage and key alike, so
 * off its region a layer is simply not there. On a soft edge of the mask the picture on a person and the one off them are each composited
 * whole and then mixed, so it fades straight from one to the other (mixing the key's state layer by layer instead would let a black layer
 * darken the edge). The mask is only read with uHasMask, so nothing pays for it while no region is in use. The person mask lies
 * in the camera frame's own space, first row at the top (see PersonMaskSource), while the camera picture is drawn mirrored and filling the
 * screen (VideoLayer), so it is read flipped both ways to land on the picture. It is much coarser than the screen, so its edge is sharpened
 * here, after the texture's own smoothing. uPersonStrength fades everyone in and out (see PeopleView).
 *
 * With `hasSpill` one layer (uSpillSlot) has something of the people drawn off them: what it leaves behind them (the Video layer's trails,
 * Layer.getRegionSpill), where uSpill's alpha says, except on a person. In its own layer it shows whatever the region, in uSpill's own
 * premultiplied color with none of a clipped background around it; with uSpillCutOut (a trail that is a silhouette) it goes by the region as
 * the people do, so on Background, where they are cut out, it is cut out too and what is behind the layer shows through. With uSpillMasks
 * (Mask Layers) it counts as the people for the regions of all the other layers: one on Background stays out of it and one on People shows
 * in it, as far as it has faded. Without, those go by the people alone. The layer's own picture has the spill
 * blended over it, so its background there is the picture less uSpill's color. That is a program of its own, so the one without it is
 * unchanged.
 */
const fragmentShader = (hasSpill: boolean): string => /* glsl */ `
  precision highp float;

  ${samplers}
  uniform float uOpacity[${MAX_COMPOSITE_LAYERS}];
  uniform float uBlend[${MAX_COMPOSITE_LAYERS}];
  uniform vec2 uRegion[${MAX_COMPOSITE_LAYERS}];
  uniform sampler2D uPersonMask;
  uniform float uPersonStrength;
  uniform bool uHasMask;
  uniform bool uMaskMirrored;
  uniform vec4 uMaskCrop;
  uniform int uCount;${hasSpill ? `
  uniform sampler2D uSpill;
  uniform int uSpillSlot;
  uniform bool uSpillCutOut;
  uniform bool uSpillMasks;` : ''}

  varying vec2 vUv;

  const float MASK_EDGE = ${layerConfig.MASK_EDGE.toFixed(2)};

  // The finished picture for a pixel that is on a person (1) or off them (0).
  vec3 composite(float person) {
    vec3 masked = vec3(0.0);
    vec3 screened = vec3(0.0);
    vec3 differenced = vec3(0.0);
    float cover = 0.0;
    float visible = 1.0;${hasSpill ? `
    vec4 spillTexel = texture2D(uSpill, vUv) * (1.0 - person);
    vec3 spillColor = spillTexel.rgb;
    float spill = spillTexel.a;` : ''}
    ${slots(hasSpill)}
    vec3 base = min(masked, vec3(1.0));
    vec3 lit = 1.0 - (1.0 - base) * (1.0 - screened);
    return abs(lit - differenced);
  }

  ${personAtGlsl}

  void main() {
    float person = uHasMask ? personAt() : 0.0;
    vec3 color = person > 0.0 && person < 1.0 ? mix(composite(0.0), composite(1.0), person) : composite(person);
    gl_FragColor = vec4(color, 1.0);
  }
`

export const compositeFragmentShader = fragmentShader(false)

/** The composite with one layer's spill (see fragmentShader). */
export const compositeSpillFragmentShader = fragmentShader(true)
