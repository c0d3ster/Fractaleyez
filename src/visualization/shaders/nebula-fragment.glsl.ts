import { BUBBLE_START_RADIUS, BUBBLE_VIEW_POWER } from '../fractal-families/bubbles-math'
import {
  CAMERA_DISTANCE, CAMERA_LENS, CAMERA_SWING, COLOR_PER_DISTANCE, COLOR_PER_FOLD, EXPOSURE, EXPOSURE_BEAT, FOLD_GROW, FOLD_MAX, FOLD_NUDGE, FOLD_SHIFT, FOLD_SPHERE, GLOW_FAR, GLOW_NEAR,
  NEBULA_FOLDS, SHAPE_RADIUS, STEP_MAX, STEP_MIN, STEP_SHARE,
} from '../fractal-families/nebula-math'
import { NEBULA_MAX_STEPS, NEBULA_MIN_STEPS, STEPS_PER_ITERATION } from '../fractal-families/nebula-steps'
import { FRAME_FINISH, FRAME_POINT } from './julia-fragment.glsl'

// The Nebula shader: the same steps as nebulaPixel in fractal-families/nebula-math.ts, per pixel (see there for the math), colored from
// the palette at every step. It reads the fractal layer's uniforms like the escape-time shader: uC is the shape (the two fold angles),
// uIterOffset the loop's progress in periods (half a turn of the camera each, which is the same picture), uWStart the Scale's radius
// (the camera's distance), uMaxIter the tier's iteration count (the ray steps).

const glslFloat = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value))
const glslVec3 = (value: readonly [number, number, number]): string => `vec3(${value.map(glslFloat).join(', ')})`

export const nebulaFragmentShader = /* glsl */ `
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
  uniform float uMaxIter;

  varying vec2 vUv;

  const float PI = 3.141592653589793;

  mat2 turn(float angle) {
    float c = cos(angle), s = sin(angle);
    return mat2(c, -s, s, c);
  }

  // x: the distance to the shape (negative inside). y: how near the folds brought the point to the y axis.
  vec2 scene(vec3 point, mat2 turnXY, mat2 turnYZ) {
    float scale = 1.0;
    float nearAxis = 1e3;
    for (int i = 0; i < ${NEBULA_FOLDS}; i++) {
      point = abs(point) - ${glslVec3(FOLD_SHIFT)};
      point.xy *= turnXY;
      point.yz *= turnYZ;
      float fold = clamp(${glslFloat(FOLD_SPHERE)} / dot(point, point), 1.0, ${glslFloat(FOLD_MAX)}) * ${glslFloat(FOLD_GROW)};
      point = point * fold + ${glslVec3(FOLD_NUDGE)};
      scale *= fold;
      nearAxis = min(nearAxis, length(point.xz));
    }
    return vec2((length(point) - ${glslFloat(SHAPE_RADIUS)}) / scale, nearAxis);
  }

  void main() {
${FRAME_POINT}
    // The camera's distance follows the Scale (the same power of its radius as Bubbles' view) and swings in and out once a period.
    float reach = ${glslFloat(CAMERA_DISTANCE)} * pow(uWStart / ${glslFloat(BUBBLE_START_RADIUS)}, ${glslFloat(BUBBLE_VIEW_POWER)})
      * (1.0 - ${glslFloat(CAMERA_SWING)} * cos(2.0 * PI * uIterOffset));
    // Half a turn per period: the shape is mirrored in x and z, so that is the same picture and the loop wraps with no seam.
    mat2 yaw = turn(PI * uIterOffset);
    vec3 origin = vec3(0.0, 0.0, -reach);
    // The frame's coordinates have the half height as 1; the lens is set for a half height of 0.5.
    vec3 ray = normalize(vec3(0.5 * rotated, ${glslFloat(CAMERA_LENS)}));
    ray.xz *= yaw;
    origin.xz *= yaw;
    mat2 turnXY = turn(uC.x);
    mat2 turnYZ = turn(uC.y);

    // The tier's iteration count sets the ray steps. Few steps is the point: the light never resolves into a surface and stays cloud.
    float steps = clamp(floor(uMaxIter * ${glslFloat(STEPS_PER_ITERATION)}), ${glslFloat(NEBULA_MIN_STEPS)}, ${glslFloat(NEBULA_MAX_STEPS)});
    float travelled = 0.0;
    float surface = 0.0;
    vec3 glow = vec3(0.0);
    for (int i = 0; i < ${NEBULA_MAX_STEPS}; i++) {
      if (float(i) >= steps) break;
      vec2 hit = scene(origin + ray * travelled, turnXY, turnYZ);
      float near = abs(hit.x);
      travelled += clamp(near * ${glslFloat(STEP_SHARE)}, ${glslFloat(STEP_MIN)}, ${glslFloat(STEP_MAX)});
      surface += near < ${glslFloat(STEP_MIN)} ? 1.0 : 0.0;
      float at = (hit.y * ${glslFloat(COLOR_PER_FOLD)} + travelled * ${glslFloat(COLOR_PER_DISTANCE)}) / (2.0 * PI);
      glow += texture2D(uPalette, vec2(fract(at * uPaletteCycles + uHuePhase + uPalettePhase), 0.5)).rgb
        * exp(-near * ${glslFloat(GLOW_NEAR)} - travelled * ${glslFloat(GLOW_FAR)});
    }
    float shade = 1.0 - surface / steps;
    // A beat brightens the cloud.
    vec3 color = pow(1.0 - exp(-glow * shade * (${glslFloat(EXPOSURE)} + ${glslFloat(EXPOSURE_BEAT)} * uGlow) / steps), vec3(1.5));

${FRAME_FINISH}  }
`
