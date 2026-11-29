import type { RollLevel, SectionState } from 'beatsense'
import { AUTO_AREAS, type AutoArea } from '../config/configDefaults'
import { ghostKey, ghostStore, type GhostStore } from '../utils/ghostStore'
import { KaleidoscopeAuto, type KaleidoscopeFold } from './kaleidoscope-target'

const KALEIDOSCOPE_GHOST = ghostKey('effects', 'kaleidoscope')
const KALEIDOSCOPE_COUNT_GHOST = ghostKey('effects', 'kaleidoscopeCount')

/** Every area on: what Auto is before the config has said anything, and the default for a preset that stores no `auto`. */
const allAreas = (on: boolean): Record<AutoArea, boolean> =>
  Object.fromEntries(AUTO_AREAS.map((area) => [area, on])) as Record<AutoArea, boolean>

/**
 * Auto mode: the visualizer follows the song on its own, area by area, until the user takes an area over. Which areas are on lives in the
 * config (`config.auto`, saved with presets), and ConfigProvider passes it here with `setAreas`; this class never decides that itself. It
 * only supplies targets that the renderer reads in place of the stored values; it never writes the config's other values, so an area
 * turning off puts the preset's values back. The first target is the kaleidoscope, in the Effects area (see
 * docs/implementation-plans/auto-mode.md).
 */
export class AutoMode {
  private areas: Record<AutoArea, boolean> = allAreas(true)
  private readonly listeners = new Set<() => void>()
  private readonly kaleidoscopeAuto = new KaleidoscopeAuto()

  /** `ghosts` is where Auto shows what it is doing, so the config can draw it beside the stored values (see ghostStore). */
  constructor(private readonly ghosts: GhostStore = ghostStore) {}

  isAreaOn = (area: AutoArea): boolean => this.areas[area]

  /** Follows the config's `auto` section. Listeners hear about it only when an area actually changes. */
  setAreas = (areas: Record<AutoArea, boolean>): void => {
    const changed = AUTO_AREAS.filter((area) => areas[area] !== this.areas[area])
    if (changed.length === 0) return
    this.areas = { ...areas }
    changed.forEach((area) => {
      // Coming back starts from the song as it is, not from where it left off.
      if (areas[area]) this.restart(area)
      // Off, there is nothing to show: the stored settings are what is drawn again.
      else this.ghosts.clear(`${area}.`)
    })
    this.listeners.forEach((listener) => listener())
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private restart = (area: AutoArea): void => {
    if (area === 'effects') this.kaleidoscopeAuto.reset()
  }

  /** The fold to draw instead of the stored kaleidoscope settings, or null when the Effects area is off. Called every frame; `beat` is true on the frame a beat is detected, which is when a decided change shows. */
  kaleidoscope = (state: SectionState, nowMs: number, beat: boolean, roll: RollLevel | null = null): KaleidoscopeFold | null => {
    if (!this.areas.effects) return null
    const fold = this.kaleidoscopeAuto.step(state, nowMs, beat, roll)
    // The config shows this beside the stored switch and count. A count only means something while the fold is on.
    this.ghosts.set(KALEIDOSCOPE_GHOST, fold.on)
    this.ghosts.set(KALEIDOSCOPE_COUNT_GHOST, fold.on ? fold.count : null)
    return fold
  }

  /**
   * True on the frame the drop's big fold first shows (read after `kaleidoscope`): one shockwave marks the jump to it. Only that one, not
   * the Shockwave effect, which would fire on every beat, and never while the Effects area is off.
   */
  dropShockwave = (): boolean => this.areas.effects && this.kaleidoscopeAuto.landedDrop()
}

export const autoMode = new AutoMode()

// The items each area steers: for Effects, the fold's switch and its wedge count. The mirror direction (radial, horizontal, vertical) and the
// source strip stay the user's, so changing them keeps Auto on. Auto may later move between the directions too (a drop going from radial to a
// horizontal mirror, say), but not yet: until then they are not its items.
const AUTOMATED_ITEMS: Record<AutoArea, ReadonlySet<string>> = {
  effects: new Set(['kaleidoscope', 'kaleidoscopeCount']),
}

/** The area that steers an item, or null when no area does: touching an item an area steers is taking that area over. */
export const autoAreaOf = (category: string, item: string): AutoArea | null =>
  AUTO_AREAS.find((area) => area === category && AUTOMATED_ITEMS[area].has(item)) ?? null
