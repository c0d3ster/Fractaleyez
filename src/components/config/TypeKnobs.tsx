import React from 'react'

import { getFractalFamily } from '../../visualization/fractal-families'
import { getOrbitType } from '../../visualization/orbit-types'
import { OptionKnobs } from '../upgrade/OptionKnobs'
import { useConfigSelector } from './context/useConfigSelector'

type TypeKnobsProps = { children: React.ReactNode }

/** Controls that shape the fractal's Type (its Tour and the Shape pad, both on that Type's own map): locked with one the plan doesn't include. */
export const FractalTypeKnobs = ({ children }: TypeKnobsProps): React.ReactElement => {
  const family = useConfigSelector((config) => config.fractal.family.value)
  return <OptionKnobs group='fractalType' option={family} name={getFractalFamily(family).label}>{children}</OptionKnobs>
}

/** The orbit's five knobs, which each Type reads its own way: locked with one the plan doesn't include. */
export const OrbitTypeKnobs = ({ children }: TypeKnobsProps): React.ReactElement => {
  const kind = useConfigSelector((config) => config.orbit.kind.value)
  return <OptionKnobs group='orbitType' option={kind} name={getOrbitType(kind).label}>{children}</OptionKnobs>
}
