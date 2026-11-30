import { orbitConfig } from '../../config/orbit.config'
import type { OrbitType } from './orbit-type'

/**
 * Barry Martin's Hopalong attractor, the orbit layer's original look (the algorithm in Iacopo Sassarini's version, with a fourth-root
 * term): one point hops around the plane and every hop is a particle. Each layer starts from its own slightly random seed.
 */
export const hopalongType: OrbitType = {
  key: 'hopalong',
  label: 'Hopalong',
  description: 'Barry Martin’s Hopalong attractor: one point hopping around the plane, leaving arms and petals behind it.',
  knobs: {},
  defaults: { a: orbitConfig.A_DEFAULT, b: orbitConfig.B_DEFAULT, c: orbitConfig.C_DEFAULT, d: orbitConfig.D_DEFAULT, e: orbitConfig.E_DEFAULT },
  generate: ({ a, b, c, d, e }, layers, particlesPerLayer, write) => {
    let x1 = 0
    for (let s = 0; s < layers; s++) {
      let x = s * 0.005 * (1 - Math.random())
      let y = s * 0.005 * (1 - Math.random())
      for (let i = 0; i < particlesPerLayer; i++) {
        const z = d + Math.sqrt(Math.sqrt(Math.abs(b * x - c)))
        if (x > 0) x1 = y - z
        else if (x === 0) x1 = y
        else x1 = y + z
        y = a - x
        x = x1 + e
        write(s, i, x, y)
      }
    }
  },
}
