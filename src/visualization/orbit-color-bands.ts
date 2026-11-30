/**
 * Which color band particle `index` of a layer of `count` particles falls in at `cycles` (the Color config's Cycles). The layer is cut along
 * its particles into `cycles` runs: at 1 (or less) everything is band 0, the layer's one color as the orbit always was; at 2 there are two
 * bands, at 8 eight. Each band takes the palette 1 / cycles further round from the layer's spot, so higher Cycles means more colors per layer.
 */
export const orbitColorBand = (index: number, count: number, cycles: number): number => {
  if (cycles <= 1) return 0
  return Math.min(Math.ceil(cycles) - 1, Math.floor((index / Math.max(1, count)) * cycles))
}
