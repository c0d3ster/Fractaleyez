import React, { useCallback, useContext, useEffect, useMemo } from 'react'
import './premiumOutline.css'
import type { AppConfig } from '../../config/configDefaults'
import { isFreeOption, type OptionGroup } from '../../config/freeOptions.config'
import { premiumOptionReason } from '../../config/plans.config'
import { presetLoadCount } from '../../config/presetLoads'
import { useConfigContext } from '../config/context/ConfigProvider'
import { OPTION_PICKER_ATTRIBUTE } from '../presets/lockAround'
import { PremiumTrialModal } from '../presets/PremiumTrialModal'
import { previewLock } from '../presets/previewLock'
import { usePremiumTrial } from '../presets/usePremiumTrial'
import { type OptionPick, pickOption } from './optionPick'
import { useUpgrade } from './UpgradeProvider'

export type OptionPreviewContextValue = {
  pick: (pick: OptionPick<AppConfig>) => void
  /** The previewed option's name once its time is up, until the prompt is answered. */
  promptFor: string | null
  dismiss: () => void
}

/** Outside a provider (a test) a pick just applies; the server still refuses the save. */
const OptionPreviewContext = React.createContext<OptionPreviewContextValue>({
  pick: ({ apply }) => { void apply() },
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
        requestUpgrade(premiumOptionReason(promptFor))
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

const useHasAllOptions = (): boolean => useConfigContext().entitlements?.features.allOptions === true

/** Runs the previews of premium options (types, later elements and effects) for every picker. */
export const OptionPreviewProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { snapshotConfig, revertConfig } = useConfigContext()
  const { requestUpgrade } = useUpgrade()
  const hasAll = useHasAllOptions()
  const { trial, modalVisible, name } = usePremiumTrial({ snapshotConfig, revertConfig, loadCount: presetLoadCount })

  // The plan arrived (or was upgraded) during a preview: the option is theirs, so it stays.
  useEffect(() => {
    if (hasAll && trial.getLook() !== null) trial.cancel()
  }, [hasAll, trial])

  const pick = useCallback((picked: OptionPick<AppConfig>): void => {
    pickOption(picked, { hasAll, getConfig: () => window.config, trial, lock: previewLock, requestUpgrade })
  }, [hasAll, trial, requestUpgrade])

  const promptFor = modalVisible ? name : null
  const value = useMemo(() => ({ pick, promptFor, dismiss: trial.dismiss }), [pick, promptFor, trial])
  return <OptionPreviewBridge value={value}>{children}</OptionPreviewBridge>
}

export type OptionLock = {
  /** The plan doesn't include the option. */
  isLocked: (option: number | string) => boolean
  /** The rainbow outline for a locked option's button, to append to its class. Size it with premiumOutline.css's variables. */
  lockClass: (option: number | string) => string
  /** The option's description, saying so when it is locked. */
  describe: (option: number | string, text: string) => string
  pick: (pick: Omit<OptionPick<AppConfig>, 'group'>) => void
  /** Spread on the picker's root, so it stays usable while one of its options is previewed. */
  pickerProps: { [OPTION_PICKER_ATTRIBUTE]: OptionGroup }
}

/** What a picker or a set of chips needs to lock the options of `group` that the plan doesn't include. */
export const useOptionLock = (group: OptionGroup): OptionLock => {
  const hasAll = useHasAllOptions()
  const { pick } = useOptionPreview()
  return useMemo(() => {
    const isLocked = (option: number | string): boolean => !hasAll && !isFreeOption(group, option)
    return {
      isLocked,
      lockClass: (option) => (isLocked(option) ? ' premium-outline' : ''),
      describe: (option, text) => (isLocked(option) ? `${text} ✦ Comes with Lucid and Third Eye; pick it for a preview.` : text),
      pick: (picked) => pick({ ...picked, group }),
      pickerProps: { [OPTION_PICKER_ATTRIBUTE]: group },
    }
  }, [hasAll, group, pick])
}
