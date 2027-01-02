import React, { useCallback, useRef } from 'react'
import './premiumOutline.css'
import './OptionKnobs.css'
import type { OptionGroup } from '../../config/freeOptions.config'
import { premiumOptionReason } from '../../config/plans.config'
import { useInert } from '../../utils/useInert'
import { usePreviewLocked } from '../presets/previewLock'
import { useOptionLock } from './OptionPreviewProvider'
import { useUpgrade } from './UpgradeProvider'

type OptionKnobsProps = {
  group: OptionGroup
  /** The option in use that these controls belong to. Null with none in use, which leaves them open. */
  option: number | string | null
  /** What the prompt calls it. */
  name: string
  children: React.ReactNode
}

/**
 * An option's own controls. They lock when a preset uses an option the plan doesn't include (the look still plays, with no time limit); a
 * click on them opens the upgrade prompt. During a preview the whole config is locked already, so this stands back.
 */
export const OptionKnobs = ({ group, option, name, children }: OptionKnobsProps): React.ReactElement => {
  const { isLocked } = useOptionLock(group)
  const isPreviewing = usePreviewLocked()
  const { requestUpgrade } = useUpgrade()
  const locked = option !== null && isLocked(option) && !isPreviewing
  const bodyRef = useRef<HTMLDivElement>(null)
  useInert(bodyRef, locked)
  const handleClick = useCallback((): void => requestUpgrade(premiumOptionReason(name), 'premium option'), [requestUpgrade, name])
  return (
    <div className={`option-knobs${locked ? ' option-knobs--locked premium-outline' : ''}`} onClick={locked ? handleClick : undefined}>
      <div ref={bodyRef} className='option-knobs__body'>{children}</div>
    </div>
  )
}
