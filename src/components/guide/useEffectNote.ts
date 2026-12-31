import { useEffect, useState } from 'react'

import type { TourSnapshot } from '../../tour'
import { useMobileShell } from '../../utils/useMobileShell'
import { DESCRIPTIONS } from '../config/effectDescriptions'
import { READ_EFFECT_MS } from './useStepPart'

type EffectNote = {
  text: string
  /** Switched a moment ago, so it is still being read. */
  isFresh: boolean
}

/** On a phone, where an effect is only an icon: the name and description of the one just tapped during the effects step. */
export const useEffectNote = ({ status, step, progress: { lastEffect } }: TourSnapshot): EffectNote | null => {
  const isPhone = useMobileShell()
  const [readEffect, setReadEffect] = useState<TourSnapshot['progress']['lastEffect']>(null)
  useEffect(() => {
    if (!lastEffect) return undefined
    const timer = window.setTimeout(() => setReadEffect(lastEffect), READ_EFFECT_MS)
    return () => window.clearTimeout(timer)
  }, [lastEffect])

  if (!isPhone || status !== 'active' || step.id !== 'effects' || !lastEffect) return null
  const { effect } = lastEffect
  return { text: `${window.config.effects[effect].name}: ${DESCRIPTIONS[effect]}`, isFresh: readEffect !== lastEffect }
}
