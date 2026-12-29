import { expect, it } from 'vitest'

import { UndoHistory } from '../../lab/recording/undoHistory'

it('undoes one change at a time, a drag as one', () => {
  let now = 0
  const history = new UndoHistory<string>(() => now)
  history.push('empty')
  history.push('added', 'move 1')
  now = 500
  history.push('moved a bit', 'move 1')
  history.push('moved', 'move 2')
  now = 5000
  history.push('moved the other', 'move 2')
  expect([history.undo(), history.undo(), history.undo(), history.undo(), history.undo()]).toEqual(['moved the other', 'moved', 'added', 'empty', undefined])
})
