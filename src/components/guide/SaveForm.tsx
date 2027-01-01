import React, { useId, useState } from 'react'

import { normalizePresetName } from '../../utils/presetLabel'
import './SaveForm.css'

type SaveFormProps = {
  initialName: string
  saveLabel: string
  leaveLabel: string
  isSaving: boolean
  /** Why it isn't saved. */
  problem?: string
  onSave: (name: string) => void
  onLeave: (name: string) => void
  /** Leads to the plans. Without one there is no link. */
  onThirdEye?: (name: string) => void
}

/** Names the look from the tour and saves it: in the eye's bubble, or in a sheet on a phone. */
export const SaveForm = ({ initialName, saveLabel, leaveLabel, isSaving, problem, onSave, onLeave, onThirdEye }: SaveFormProps): React.ReactElement => {
  const [name, setName] = useState(initialName)
  const problemId = useId()
  const savedName = normalizePresetName(name)

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (savedName && !isSaving) onSave(savedName)
  }

  return (
    <form className='save-form' onSubmit={handleSubmit}>
      <input
        className='save-form__name'
        type='text'
        aria-label='Name'
        placeholder='Name your visual'
        autoComplete='off'
        value={name}
        disabled={isSaving}
        aria-describedby={problem ? problemId : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      {problem && <p id={problemId} className='save-form__problem' role='alert'>{problem}</p>}
      <div className='save-form__buttons'>
        <button type='button' className='speech-bubble__skip' disabled={isSaving} onClick={() => onLeave(savedName || initialName)}>{leaveLabel}</button>
        <button type='submit' className='speech-bubble__primary' disabled={isSaving || !savedName}>{isSaving ? 'Saving...' : saveLabel}</button>
      </div>
      {onThirdEye && (
        <button type='button' className='save-form__third-eye' disabled={isSaving} onClick={() => onThirdEye(savedName || initialName)}>
          Want to keep your third eye open?
        </button>
      )}
    </form>
  )
}
