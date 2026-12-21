import type { LayerType } from '../../../config/configDefaults'

// What the info strip is showing, and how it changes. `session` counts hovers, so the strip can tell a new control (which it
// fades to) from the same control's text changing (which it swaps in place). `layers` are icons shown before the text (a preset's
// layers); a control's text and lead decide them, so two hovers with the same text and lead show the same icons.
// `lead` is a name shown in bold before the text (a preset's), and `detail` a second line under it in italics (its feel).
export type InfoState = { text: string | null; session: number; layers?: readonly LayerType[]; lead?: string; detail?: string }

/** What a control shows besides its text. */
export type InfoExtras = { layers?: readonly LayerType[]; lead?: string; detail?: string }

const sameLayers = (a: readonly LayerType[] = [], b: readonly LayerType[] = []): boolean =>
  a.length === b.length && a.every((layer, index) => layer === b[index])

const sameExtras = (previous: InfoState, extras: InfoExtras): boolean =>
  previous.lead === extras.lead && previous.detail === extras.detail && sameLayers(previous.layers, extras.layers)

export const IDLE_INFO: InfoState = { text: null, session: 0 }

/** A pointer or focus arrived on a control. Focus follows the pointer onto a clicked control with the same text, which is not a new hover. */
export const enterInfo = (previous: InfoState, text: string, extras: InfoExtras = {}): InfoState =>
  previous.text === text && sameExtras(previous, extras) ? previous : { text, session: previous.session + 1, ...extras }

/** The pointer moved over the control it is already on, whose text may have changed (the live numbers in the Performance panel). */
export const updateInfo = (previous: InfoState, text: string, extras: InfoExtras = {}): InfoState =>
  previous.text === null || (previous.text === text && sameExtras(previous, extras)) ? previous : { text, session: previous.session, ...extras }

/** The pointer or focus left the control. */
export const hideInfo = (previous: InfoState): InfoState =>
  previous.text === null ? previous : { text: null, session: previous.session + 1 }
