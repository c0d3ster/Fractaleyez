import React, { useCallback, useContext, useEffect, useMemo } from 'react'
import './premiumOutline.css'
import type { AppConfig } from '../../config/configDefaults'
import type { OptionGroup } from '../../config/freeOptions.config'
import { premiumOptionReason } from '../../config/plans.config'
import { presetLoadCount } from '../../config/presetLoads'
import { useTourUnlocked } from '../../tour/tourUnlock'
import { useConfigContext } from '../config/context/ConfigProvider'
import { OPTION_PICKER_ATTRIBUTE } from '../presets/lockAround'
import { PremiumTrialModal } from '../presets/PremiumTrialModal'
import { previewLock } from '../presets/previewLock'
import { usePremiumTrial } from '../presets/usePremiumTrial'
import { optionAccess, type OptionAccessInput } from './optionAccess'
import { type OptionPick, pickOption } from './optionPick'
import { TourMark } from './TourMark'
import { useUpgrade } from './UpgradeProvider'

export type OptionPreviewContextValue = {
  pick: (pick: OptionPick<AppConfig>) => void
  /** The previewed option's name once its time is up, until the prompt is answered. */
  promptFor: string | null
  dismiss: () => void
}

/** Outside a provider (a test) a pick just applies; the server still refuses the save. */
const OptionPreviewContext = React.createContext<OptionPreviewContextValue>({
  pick: ({ apply }) => apply(),
  promptFor: null,
  dismiss: () => undefined,
})

export const useOptionPreview = (): OptionPreviewContextValue => useContext(OptionPreviewContext)

/** The prompt at the end of an option's preview. In the page and in the pop-out, since the option may have been picked in either. */
const OptionPreviewPrompt = (): React.ReactElement | null => {
  const { promptFor, dismiss } = useOptionPreview()
  const { requestUpgrade } = useUpgrade()
  if (promptFor === null) return null
  return (
    <PremiumTrialModal
      name={promptFor}
      perk='keep it, along with every other option and built-in premium pack'
      onDismiss={dismiss}
      onSubscribe={() => {
        dismiss()
        requestUpgrade(premiumOptionReason(promptFor), 'preview end')
      }}
    />
  )
}

/** Hands the main window's option preview to the pop-out config window, which has a React root of its own. */
export const OptionPreviewBridge = ({ value, children }: { value: OptionPreviewContextValue; children: React.ReactNode }): React.ReactElement => (
  <OptionPreviewContext.Provider value={value}>
    {children}
    <OptionPreviewPrompt />
  </OptionPreviewContext.Provider>
)

const useAccessInput = (): OptionAccessInput => {
  const { entitlements, isMaybeSignedIn } = useConfigContext()
  const tourUnlocked = useTourUnlocked()
  return useMemo(() => ({ entitlements, tourUnlocked, isSignedIn: isMaybeSignedIn }), [entitlements, tourUnlocked, isMaybeSignedIn])
}

/** Runs the previews of premium options (types and people effects, later elements) for every picker. */
export const OptionPreviewProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { snapshotConfig, revertConfig } = useConfigContext()
  const { requestUpgrade } = useUpgrade()
  const access = useAccessInput()
  const hasAll = access.entitlements?.features.allOptions === true
  const { trial, modalVisible, name } = usePremiumTrial({ of: 'option', snapshotConfig, revertConfig, loadCount: presetLoadCount })

  // The plan arrived (or was upgraded) during a preview: the option is theirs, so it stays.
  useEffect(() => {
    if (hasAll && trial.getLook() !== null) trial.cancel()
  }, [hasAll, trial])

  const pick = useCallback((picked: OptionPick<AppConfig>): void => {
    pickOption(picked, { access, getConfig: () => window.config, trial, lock: previewLock, requestUpgrade })
  }, [access, trial, requestUpgrade])

  const promptFor = modalVisible ? name : null
  const value = useMemo(() => ({ pick, promptFor, dismiss: trial.dismiss }), [pick, promptFor, trial])
  return <OptionPreviewBridge value={value}>{children}</OptionPreviewBridge>
}

export type OptionLock = {
  /** Neither the plan nor a tour has the option open. */
  isLocked: (option: number | string) => boolean
  /** The rainbow outline for a locked option's button, to append to its class. Size it with premiumOutline.css's variables. */
  lockClass: (option: number | string) => string
  /** The third eye for an option a tour has open, to put in its button (which needs a position). Null for any other. */
  mark: (option: number | string) => React.ReactElement | null
  /** The option's description, saying so when it is locked. */
  describe: (option: number | string, text: string) => string
  pick: (pick: Omit<OptionPick<AppConfig>, 'group'>) => void
  /** Spread on the picker's root, so it stays usable while one of its options is previewed. */
  pickerProps: { [OPTION_PICKER_ATTRIBUTE]: OptionGroup }
}

/** What a picker or a set of chips needs to lock the options of `group` that the plan doesn't include. */
export const useOptionLock = (group: OptionGroup): OptionLock => {
  const access = useAccessInput()
  const { pick } = useOptionPreview()
  return useMemo(() => {
    const isLocked = (option: number | string): boolean => optionAccess(group, option, access) === 'locked'
    return {
      isLocked,
      lockClass: (option) => (isLocked(option) ? ' premium-outline' : ''),
      mark: (option) => (optionAccess(group, option, access) === 'marked' ? <TourMark /> : null),
      describe: (option, text) => (isLocked(option) ? `${text} ✦ Comes with Lucid and Third Eye; pick it for a preview.` : text),
      pick: (picked) => pick({ ...picked, group }),
      pickerProps: { [OPTION_PICKER_ATTRIBUTE]: group },
    }
  }, [access, group, pick])
}
