import React, { useEffect, useState } from 'react'
import { useInfo } from './info/info'

import { usePreviewLocked } from '../presets/previewLock'
import { copyConfig, onConfigCopied } from './copyConfig'

const COPIED_MS = 1500

/** Copies the current config, the same as Ctrl+C. The icon is a check for a moment once it is on the clipboard, whichever way it was copied. */
export const CopyConfigButton = (): React.ReactElement => {
  const info = useInfo()
  // As Ctrl+C, which a premium preview also turns off.
  const locked = usePreviewLocked()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let timer: number | undefined
    const stop = onConfigCopied(() => {
      setCopied(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setCopied(false), COPIED_MS)
    })
    return () => {
      stop()
      window.clearTimeout(timer)
    }
  }, [])

  return (
    <button
      type='button'
      className='save-preset-btn'
      disabled={locked}
      aria-label={copied ? 'Config copied' : 'Copy config'}
      {...info('Copy the current config (slim preset JSON) and log it to the console (Ctrl+C)')}
      onClick={(event) => copyConfig(event.currentTarget.ownerDocument)}
    >
      <svg className='block' viewBox='0 0 24 24' width={16} height={16} fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' aria-hidden>
        {copied ? <path d='M20 6 9 17l-5-5' /> : (
          <>
            <rect x='9' y='9' width='13' height='13' rx='2' />
            <path d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' />
          </>
        )}
      </svg>
    </button>
  )
}
