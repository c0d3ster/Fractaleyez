import { personAtGlsl } from './composite.glsl'

// The passes of the people trails (person-trail.ts). Everything they keep is premultiplied by its alpha, and covers the whole
// picture, the camera's already mirrored. Only what is drawn from it (trailLayerShader) is the part on the screen.

export const trailVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const maskUniforms = /* glsl */ `
  uniform sampler2D uPersonMask;
  uniform float uPersonStrength;
  uniform bool uMaskMirrored;
  uniform vec4 uMaskCrop;
`

/** The person cut out of the picture their mask was made from. */
export const trailCutoutShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uPicture;
  ${maskUniforms}

  varying vec2 vUv;

  ${personAtGlsl}

  void main() {
    float person = personAt();
    vec3 picture = texture2D(uPicture, vec2(uMaskMirrored ? 1.0 - vUv.x : vUv.x, vUv.y)).rgb;
    gl_FragColor = vec4(picture * person, person);
  }
`

/** One step of the smear: what was there loses `uDrop` of full strength, and the newest cutout goes over it. */
export const trailSmearShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uPrevious;
  uniform sampler2D uStamp;
  uniform bool uHasStamp;
  uniform float uDrop;

  varying vec2 vUv;

  void main() {
    vec4 previous = texture2D(uPrevious, vUv);
    float alpha = max(previous.a - uDrop, 0.0);
    previous = previous.a > 0.0 ? previous * (alpha / previous.a) : vec4(0.0);
    vec4 stamp = uHasStamp ? texture2D(uStamp, vUv) : vec4(0.0);
    gl_FragColor = stamp + previous * (1.0 - stamp.a);
  }
`

/** One picture of the trail, drawn over the ones before it at `uAlpha`. `uTint.a` is how far its colors go to its brightness times the tint. With
 * `uIsFlat` it is only its shape, in the tint, which is black without one. */
export const trailLayerShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform float uAlpha;
  uniform vec4 uTint;
  uniform bool uIsFlat;
  // The part of the picture on the screen, from its left and its middle: the crop as it lies mirrored.
  uniform vec4 uPart;

  varying vec2 vUv;

  void main() {
    vec4 texel = texture2D(uMap, uPart.xy + uPart.zw * vUv);
    float brightness = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
    vec3 picture = mix(texel.rgb, uTint.rgb * brightness, uTint.a);
    gl_FragColor = vec4(uIsFlat ? min(uTint.rgb, 1.0) * texel.a : picture, texel.a) * uAlpha;
  }
`

/** The finished trail over the Video layer's picture, behind the people who are in it now. */
export const trailOverShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uTrail;
  uniform bool uHasMask;
  ${maskUniforms}

  varying vec2 vUv;

  ${personAtGlsl}

  void main() {
    float behind = 1.0 - (uHasMask ? personAt() : 0.0);
    gl_FragColor = texture2D(uTrail, vUv) * behind;
  }
`
