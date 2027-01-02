import type { OptionGroup } from '../../config/freeOptions.config'
import { PREMIUM_PREVIEW_MESSAGE, premiumOptionReason } from '../../config/plans.config'
import type { PreviewLock } from '../presets/previewLock'
import { optionPreviewKey } from '../presets/previewRecord'
import type { PreviewTrial } from '../presets/previewTrial'
import { optionAccess, type OptionAccessInput } from './optionAccess'
import type { UpgradeContextValue } from './UpgradeProvider'

/** A click on one option of a picker (one at a time) or of a set of chips (`combines`: each is a switch). */
export type OptionPick<Config> = {
  group: OptionGroup
  /** As presets store it, the way FREE_OPTIONS lists it. */
  option: number | string
  /** What the prompts call it. */
  name: string
  /** The options are switches that combine, so a click on one that is on turns it off. */
  combines?: boolean
  isOn: (config: Config) => boolean
  /** Does what the click does, on the config as it is by then. */
  apply: () => void
  /** For an option that takes a while to show once it is on: a preview's time starts when this resolves. False when it can't show. */
  whenShown?: () => Promise<boolean>
  /** False while nothing would show the option (its layer is off): the upgrade prompt opens then, and no preview is used. */
  hasLayer?: boolean
}

type OptionPickDeps<Config, Look extends { config: Config }> = {
  access: OptionAccessInput
  getConfig: () => Config
  trial: Pick<PreviewTrial<Look>, 'start' | 'dismiss' | 'getLook'>
  lock: Pick<PreviewLock, 'isLocked' | 'getOpenPicker'>
  requestUpgrade: UpgradeContextValue['requestUpgrade']
}

/**
 * Applies the pick when the plan or a tour has the option open or it is already in the look, and otherwise previews it, or opens the upgrade prompt
 * when it was previewed today. While a preview runs, only its own picker takes picks: another premium option previews next, and anything
 * else puts the look from before the preview back first.
 */
export const pickOption = <Config, Look extends { config: Config }>(pick: OptionPick<Config>, deps: OptionPickDeps<Config, Look>): void => {
  const { group, option, name, combines = false, isOn, apply, whenShown, hasLayer = true } = pick
  const { access, getConfig, trial, lock, requestUpgrade } = deps
  const before = trial.getLook()
  if (lock.isLocked() && (before === null || lock.getOpenPicker() !== group)) {
    requestUpgrade(PREMIUM_PREVIEW_MESSAGE, 'preview lock')
    return
  }

  const wasOn = isOn(getConfig())
  const isPreview = optionAccess(group, option, access) === 'locked' && !wasOn && !(before && isOn(before.config))
  if (isPreview) {
    const show = (): Promise<boolean> | undefined => {
      apply()
      return whenShown?.()
    }
    const isStarted = hasLayer && trial.start({ key: optionPreviewKey(group, option), name, show, openPicker: group })
    if (!isStarted) requestUpgrade(premiumOptionReason(name), 'premium option')
    return
  }
  if (!before) {
    apply()
    return
  }
  if (wasOn && !combines) return
  trial.dismiss()
  // Going back can be all the click asked for: the type from before the preview, or the previewed chip turned off.
  if (isOn(getConfig()) === wasOn) apply()
}
