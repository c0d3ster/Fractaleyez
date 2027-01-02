import React, { useState, useContext, useCallback, useEffect, useMemo, useRef } from 'react'
import { reportProblem } from '../../analytics'
import { useInfo } from '../config/info/info'
import { ConfigContext } from '../config/context/ConfigProvider'
import { PresetSelection } from './Presets'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import { includesGroup, lockedGroupsIn, lockedOptionsMessage } from '../../config/freeOptions.config'
import { PREMIUM_PREVIEW_MESSAGE, hasRoomFor, isPremiumOptionRefusal, isPremiumPreviewRefusal, isQuotaExceeded, quotaMessage } from '../../config/plans.config'
import { currentStart } from '../../config/presetStart'
import { toStoredConfig } from '../../config/storedConfig'
import { isNameConflict, normalizePresetName } from '../../utils/presetLabel'
import { tourTarget } from '../../tour/tourTargets'
import { freeName } from './freeName'
import { previewLock, previewLockMessage } from './previewLock'

type SavePresetProps = {
  prefill?: PresetSelection | null
  onSaved?: () => void
}

export const SavePreset = ({ prefill, onSaved }: SavePresetProps): React.ReactElement | null => {
  const info = useInfo()
  const context = useContext(ConfigContext)
  const { requestUpgrade } = useUpgrade()
  const packInputRef = useRef<HTMLInputElement>(null)
  const presetsRef = useRef(context?.presets ?? [])
  presetsRef.current = context?.presets ?? []
  const [name, setName] = useState('')
  const [pack, setPack] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'confirm' | 'saved' | 'error'>('idle')
  const [errorMessage, setErrorMessage] = useState('')

  const isAdmin = context?.isAdmin ?? false
  // Read through a ref so /api/me arriving late does not reset a form the user is already filling in.
  const isAdminRef = useRef(isAdmin)
  isAdminRef.current = isAdmin

  useEffect(() => {
    if (prefill) {
      // A preset the viewer can overwrite (their own, or a built-in one for an admin) is filled in under its stored name: its label can
      // differ, and would be refused as a conflict.
      // Any other is a copy, which needs a name no visible preset reads as, so the suggestion is numbered.
      setName(prefill.isOwn || (isAdminRef.current && prefill.isBuiltIn) || !(prefill.label || prefill.name) ? prefill.name : freeName(prefill.label || prefill.name, presetsRef.current))
      setPack(prefill.pack)
      setStatus('idle')
      setErrorMessage('')
    }
  }, [prefill])

  const systemPacks = useMemo(
    () =>
      new Set(
        context?.presets.filter(p => !p.isOwn).map(p => p.pack).filter(Boolean) ?? []
      ),
    [context?.presets]
  )

  const packTrimmed = pack.trim()
  // An admin saves into built-in packs (and over their presets) like their own, so nothing is reserved for them.
  const packReserved = !isAdmin && packTrimmed.length > 0 && systemPacks.has(packTrimmed)

  // Overwriting one of the viewer's own presets is always allowed (the server agrees); only a new name needs room in the plan.
  const savedName = normalizePresetName(name)
  const isOverwrite = useMemo(
    () => !!savedName && (context?.presets.some(p => p.isOwn && normalizePresetName(p.name) === savedName) ?? false),
    [context?.presets, savedName],
  )
  const entitlements = context?.entitlements ?? null
  const usage = context?.usage ?? null
  const atLimit = !isOverwrite && !hasRoomFor(entitlements, usage, 'savedPresets')
  const limitMessage = atLimit && entitlements
    ? quotaMessage({ quota: 'savedPresets', limit: entitlements.quotas.savedPresets ?? 0, plan: entitlements.plan })
    : ''

  const selectReservedPackText = useCallback((el: HTMLInputElement): void => {
    if (!packReserved) return
    requestAnimationFrame(() => {
      el.select()
    })
  }, [packReserved])

  const handleSave = useCallback(async (force = false) => {
    if (!savedName || !context) return
    if (packReserved) {
      return
    }
    if (atLimit) {
      requestUpgrade(limitMessage, 'quota')
      return
    }
    // The server would refuse these (premium_preview, premium_option); no need to ask.
    if (previewLock.isLocked()) {
      requestUpgrade(previewLockMessage(), 'preview lock')
      return
    }
    // An overwrite is left to the server: a preset keeps the premium options it already uses.
    // As it would be stored: a hand-picked fractal shape is not in the live config.
    const lockedGroups = !isOverwrite && entitlements
      ? lockedGroupsIn(toStoredConfig(window.config, currentStart(window.config))).filter((group) => !includesGroup(entitlements.features, group))
      : []
    if (lockedGroups.length > 0) {
      requestUpgrade(lockedOptionsMessage(lockedGroups), 'premium option')
      return
    }
    setStatus('saving')
    try {
      await context.savePreset(savedName, pack.trim(), force)
      setStatus('saved')
      onSaved?.()
      setTimeout(() => setStatus('idle'), 2000)
    } catch (err: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const e = err as any
      const httpStatus = e?.response?.status
      console.error('savePreset failed', httpStatus, err)
      if (httpStatus === 409 && !isNameConflict(e?.response?.data)) {
        setStatus('confirm')
      } else if (httpStatus === 403 && isQuotaExceeded(e?.response?.data)) {
        // The plan changed elsewhere, or the count was stale: re-read it and offer the upgrade.
        setStatus('idle')
        context.refreshAccount()
        requestUpgrade(quotaMessage(e.response.data), 'quota')
      } else if (httpStatus === 403 && isPremiumPreviewRefusal(e?.response?.data)) {
        setStatus('idle')
        requestUpgrade(PREMIUM_PREVIEW_MESSAGE, 'preview lock')
      } else if (httpStatus === 403 && isPremiumOptionRefusal(e?.response?.data)) {
        setStatus('idle')
        requestUpgrade(e.response.data.error, 'premium option')
      } else {
        // A refused name is the visitor's to fix; no answer or a server error is ours.
        if (httpStatus === undefined || httpStatus >= 500) reportProblem('preset not saved')
        const msg = e?.response?.data?.error ?? `Error (${httpStatus ?? 'network'})`
        setErrorMessage(msg)
        setStatus('error')
        setTimeout(() => setStatus('idle'), 3000)
      }
    }
  }, [savedName, pack, context, onSaved, packReserved, atLimit, limitMessage, requestUpgrade, entitlements, isOverwrite])

  if (!context?.isSignedIn) return null

  const statusMessage = status === 'saved' ? 'Saved!' : status === 'error' ? errorMessage : ''

  return (
    <div className='save-preset-wrapper' {...tourTarget('save')}>
      <div className='save-preset'>
        <input
          ref={packInputRef}
          className={`save-preset-input save-preset-input--pack${packReserved ? ' save-preset-input--pack-reserved' : ''}`}
          type='text'
          placeholder='Pack'
          value={pack}
          onChange={(e) => setPack(e.target.value)}
          {...info(packReserved ? 'Built-in presets use this pack name — choose another' : undefined)}
          onFocus={(e) => selectReservedPackText(e.currentTarget)}
          onClick={(e) => selectReservedPackText(e.currentTarget)}
          disabled={status === 'saving'}
          aria-invalid={packReserved}
          autoComplete='off'
        />
        <input
          className='save-preset-input save-preset-input--name'
          type='text'
          placeholder='Preset Name'
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !packReserved && handleSave(false)}
          disabled={status === 'saving'}
        />
        <div className='save-preset-actions'>
          {status === 'confirm' ? (
            <div className='save-preset-btn-wrap save-preset-btn-wrap--confirm'>
              <button
                type='button'
                className='ui-dismiss-bubble'
                aria-label='Cancel overwrite'
                onClick={() => setStatus('idle')}
              >
                ×
              </button>
              <button
                type='button'
                className='save-preset-btn save-preset-btn--confirm'
                onClick={() => handleSave(true)}
                disabled={packReserved}
              >
                Overwrite
              </button>
            </div>
          ) : (
            <button
              type='button'
              className='save-preset-btn'
              onClick={() => handleSave(false)}
              disabled={!savedName || status === 'saving' || packReserved}
            >
              {status === 'saving' ? '...' : 'Save'}
            </button>
          )}
        </div>
        <div className='save-preset-bottom-row'>
          {atLimit && !packReserved ? (
            <p className='save-preset-pack-hint save-preset-pack-hint--action' role='status'>
              {limitMessage}{' '}
              <button type='button' className='upgrade-link' onClick={() => requestUpgrade(limitMessage, 'quota')}>Upgrade</button>
            </p>
          ) : (
            <p
              className={`save-preset-pack-hint${packReserved ? ' save-preset-pack-hint--action' : ' save-preset-pack-hint--inactive'}`}
              role={packReserved ? 'status' : undefined}
              aria-hidden={!packReserved}
              onClick={packReserved ? () => {
                const el = packInputRef.current
                if (!el) return
                el.focus()
                selectReservedPackText(el)
              } : undefined}
            >
              {packReserved ? 'Reserved pack. Use a new pack name.' : '\u00a0'}
            </p>
          )}
          <span className={`save-preset-status save-preset-status--${status}`}>{statusMessage}</span>
        </div>
      </div>
    </div>
  )
}
