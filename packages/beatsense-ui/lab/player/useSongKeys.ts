import { useEffect } from 'react'

import { actionForKey, isTyping, isUndoKey, isUndoShortcut, type KeyPress } from '../recording/hotkeys'
import { FRAME_MS } from '../recording/labelEdits'
import type { LabelAction } from '../recording/labels'
import type { LocalPlayer } from './localPlayer'

// Shift and an arrow key's jump; an arrow alone steps a frame.
const JUMP_MS = 10000

type SongKeys = {
  player: LocalPlayer | null
  /** A label key, with where the song is. */
  onAdd: (action: LabelAction, songMs: number) => void
  /** Whether the arrows move through the song (with a label selected they nudge it instead, which the page does). */
  arrowsSeek: boolean
  /** Ctrl+Z, and Backspace while no label is selected (with one, the page deletes it). */
  onUndo?: () => void
}

/** The keys for labelling a song anywhere in it: Space plays and pauses, the arrows step a frame (Shift: jump 10 s), the label keys label where the song is. */
export const useSongKeys = ({ player, onAdd, arrowsSeek, onUndo }: SongKeys): void => {
  useEffect(() => {
    if (!player) return undefined
    const handleKey = (event: KeyboardEvent): void => {
      const { key, ctrlKey, metaKey, altKey, repeat, shiftKey, target } = event
      const press: KeyPress = {
        key, ctrlKey, metaKey, altKey, repeat,
        targetTag: target instanceof HTMLElement ? target.tagName : undefined,
        targetType: target instanceof HTMLInputElement ? target.type : undefined,
      }
      if (onUndo && isUndoShortcut(press)) {
        event.preventDefault()
        onUndo()
        return
      }
      if (ctrlKey || metaKey || altKey || isTyping(press)) return
      if (key === ' ') {
        event.preventDefault()
        if (!repeat) player.toggle()
      } else if (arrowsSeek && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        event.preventDefault()
        // A frame step is for finding a spot, so it stops the song there; a jump plays on.
        if (!shiftKey) player.pause()
        player.seek(player.positionMs() + (key === 'ArrowLeft' ? -1 : 1) * (shiftKey ? JUMP_MS : FRAME_MS))
      } else if (onUndo && arrowsSeek && isUndoKey(press)) {
        event.preventDefault()
        onUndo()
      } else {
        const action = actionForKey(press)
        if (action) onAdd(action, player.positionMs())
      }
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [player, onAdd, arrowsSeek, onUndo])
}
