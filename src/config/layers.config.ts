export const layerConfig = {
  ORDER_DEFAULT: ['video', 'fractal', 'orbit', 'logo'],

  OPACITY_MIN: 0,
  OPACITY_MAX: 1,
  OPACITY_DEFAULT: 1,
  OPACITY_STEP_SIZE: 0.01,

  // How many layers the composite shader can draw at once: a shader size, not a limit on the stack. At least one per layer type (layers.test.ts).
  COMPOSITE_SLOTS: 5,

  // Luminance-key edge for the `mask` blend: a lower layer is fully hidden once the layers in front reach this
  // brightness.
  MASK_EDGE: 0.22,
} as const
