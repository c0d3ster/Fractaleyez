import type { LayerId, LayersConfigSection, LayerType } from '../config/configDefaults'
import { isLayerOn } from '../config/layerStack'
import type { TourSnapshot } from './tourController'
import type { TourDimming } from './tourDimming'
import type { TourEvents } from './tourEvents'

/** The layer the tour starts with: its pulse is the clearest sign that the beat is heard. */
const FIRST_LAYER: LayerType = 'logo'

/** Asked for by the save step's Not now: the end that follows gives the look back, as a skip does. */
export const lookBack = {
  isAsked: false,
  ask: (): void => {
    lookBack.isAsked = true
  },
  take: (): boolean => {
    const { isAsked } = lookBack
    lookBack.isAsked = false
    return isAsked
  },
}

export type TourLayersHost<Look> = {
  getLayers: () => LayersConfigSection
  setLayerEnabled: (id: LayerId, enabled: boolean) => void
  /** The look to come back to when the tour is skipped or left unsaved, or null when the visitor keeps what they made. */
  saveLook: () => Look | null
  restoreLook: (look: Look) => void
  /** Whether the tour switches a step's layer on itself: on a phone, where the press that would is a long one that opens its page. */
  turnsLayersOn: () => boolean
  /** Switches every effect off, in the live config like the layers. */
  clearEffects: () => void
  /** Leaves only Wob Wob on: the layers move with the beat, and nothing hides the shapes being picked. */
  calmEffects: () => void
  /** Puts on the clip with somebody in it, for the people's effects. */
  showPerson: () => void
  /** Turns Sway all the way up, so steering is easy to see. Part of the look from then on, and of what a skip gives back. */
  raiseSway: () => void
  /** Runs `then` now, or once a premium preview has put back its own look, which would undo anything written before that. */
  afterPreview: (then: () => void) => void
}

/** What the tour does to the layers, following its snapshot: switches in the live config, so every control stays truthful, and the dimming in the picture only. */
export class TourLayers<Look> {
  private run = 0
  private stepIndex = 0
  private isActive = false
  private look: Look | null = null

  constructor(
    private readonly host: TourLayersHost<Look>,
    private readonly dimming: Pick<TourDimming, 'setFocus'>,
    private readonly events: Pick<TourEvents, 'mute'>,
  ) {}

  follow = ({ status, run, stepIndex, step, isResumed }: TourSnapshot): void => {
    this.dimming.setFocus(status === 'active' ? step.layer ?? null : null)
    this.isActive = status === 'active'
    if (!this.isActive) {
      const { look } = this
      this.look = null
      const isAsked = lookBack.take()
      if ((status === 'skipped' || isAsked) && look !== null) this.host.restoreLook(look)
      return
    }
    const isStart = run !== this.run
    if (!isStart && stepIndex === this.stepIndex) return
    this.run = run
    this.stepIndex = stepIndex
    if (isStart) {
      // Started over halfway, the look to come back to is still the one from before the tour.
      this.look ??= this.host.saveLook()
      // Picked up after a reload, the page is already on what the visitor had made of these.
      if (!isResumed) {
        this.showOnly(FIRST_LAYER)
        // After the layers: a change of theirs would drop it while it is still queued.
        this.events.mute(this.host.raiseSway)
        this.events.mute(this.host.calmEffects)
      }
    }
    const { layer, clearsEffects, showsPerson } = step
    const turnsOn = layer !== undefined && this.host.turnsLayersOn() ? layer : null
    if (!clearsEffects && !showsPerson && turnsOn === null) return
    this.host.afterPreview(() => {
      // The tour may have gone on while the preview ran.
      if (!this.isActive || run !== this.run || stepIndex !== this.stepIndex) return
      if (clearsEffects) this.events.mute(this.host.clearEffects)
      if (showsPerson) this.events.mute(this.host.showPerson)
      if (turnsOn !== null) this.switchTo(turnsOn, true)
    })
  }

  private showOnly = (layer: LayerType): void => {
    this.host.getLayers().order.forEach((id) => this.switchTo(id, id === layer))
    this.switchTo(layer, true)
  }

  private switchTo = (id: LayerId, enabled: boolean): void => {
    if (isLayerOn(this.host.getLayers(), id) === enabled) return
    this.events.mute(() => this.host.setLayerEnabled(id, enabled))
  }
}
