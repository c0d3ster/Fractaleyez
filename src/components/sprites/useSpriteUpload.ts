import React, { useCallback, useState } from 'react'
import axios from 'axios'
import { prepareSprite } from 'sprite-strip'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import { Entitlements, Usage, isQuotaExceeded, quotaMessage } from '../../config/plans.config'
import { MAX_DATA_URL_BYTES, SIGN_IN_MESSAGE, UPLOAD_FAILED_MESSAGE, refuseSpriteFile } from './spriteFileCheck'

// Mirrors the server's MAX_DECODED_DIMENSION_PX in uploadParticleHandler.ts, which enforces its own limit independently.
export const SPRITE_MAX_SIDE_PX = 512
const UPLOAD_ERROR_DISPLAY_MS = 4000

const dataUrlToBlob = async (dataUrl: string): Promise<Blob> => {
  const res = await fetch(dataUrl)
  return res.blob()
}

class SpriteTooLargeError extends Error {}

/** The usual conversion of an upload: background stripped, padded square, scaled down. Throws when the result is still too big. */
const convertSprite = async (raw: string): Promise<Blob> => {
  const blob = await dataUrlToBlob(await prepareSprite(raw, SPRITE_MAX_SIDE_PX))
  if (blob.size > MAX_DATA_URL_BYTES) {
    throw new SpriteTooLargeError(`After scaling, the image is still over ${MAX_DATA_URL_BYTES / (1024 * 1024)} MB. Try a smaller or simpler image.`)
  }
  return blob
}

type UseSpriteUploadOptions = {
  isSignedIn: boolean
  getToken: () => Promise<string | null>
  // Why the picker cannot accept another image (e.g. multi-select at its cap), shown as the error. Undefined when it can.
  blockedReason?: string
  /** Set while an image is taken without an account: keeps the converted image on this device and returns its address. */
  keepForGuest?: (convert: () => Promise<Blob>) => Promise<string>
  // Called with the uploaded sprite URL. The caller decides whether to add it to an array or replace a value.
  onUploaded: (url: string) => void
  // The plan's upload quota and usage, from the config context. A user at the limit gets the upgrade prompt instead of an upload.
  entitlements: Entitlements | null
  usage: Usage | null
  // Re-reads usage after an upload or a refusal.
  refreshAccount: () => void
}

type UseSpriteUpload = {
  /** For the file input's onChange. */
  onFiles: (e: React.ChangeEvent<HTMLInputElement>) => void
  /** Uploads one file (a dropped one) with the same checks and errors as the file input. */
  uploadFile: (file: File) => void
  uploadError: string | null
}

export const useSpriteUpload = ({
  isSignedIn,
  getToken,
  blockedReason,
  keepForGuest,
  onUploaded,
  entitlements,
  usage,
  refreshAccount,
}: UseSpriteUploadOptions): UseSpriteUpload => {
  const [uploadError, setUploadError] = useState<string | null>(null)
  const { requestUpgrade } = useUpgrade()

  const showUploadError = useCallback((message: string): void => {
    setUploadError(message)
    setTimeout(() => setUploadError(null), UPLOAD_ERROR_DISPLAY_MS)
  }, [])

  const uploadFile = useCallback(
    (file: File): void => {
      const refusal = refuseSpriteFile({ file, isSignedIn, isGuestAllowed: keepForGuest !== undefined, entitlements, usage, blockedReason })
      if (refusal) {
        showUploadError(refusal.message)
        if (refusal.promptUpgrade) requestUpgrade(refusal.message, isSignedIn ? 'quota' : 'sign in')
        return
      }

      const reader = new FileReader()
      reader.onload = () => {
        const raw = typeof reader.result === 'string' ? reader.result : ''
        if (!raw) return
        void (async () => {
          try {
            if (!isSignedIn && keepForGuest) {
              onUploaded(await keepForGuest(() => convertSprite(raw)))
              return
            }
            const blob = await convertSprite(raw)
            const token = await getToken()
            if (!token) {
              showUploadError(SIGN_IN_MESSAGE)
              return
            }
            const { data } = await axios.post<{ url: string }>('/api/uploadParticle', blob, {
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': blob.type || 'image/png' },
            })
            onUploaded(data.url)
            refreshAccount()
          } catch (err) {
            if (err instanceof SpriteTooLargeError) {
              showUploadError(err.message)
              return
            }
            const body = axios.isAxiosError(err) ? err.response?.data : undefined
            if (isQuotaExceeded(body)) {
              showUploadError(quotaMessage(body))
              requestUpgrade(quotaMessage(body), 'quota')
              refreshAccount()
              return
            }
            showUploadError(UPLOAD_FAILED_MESSAGE)
          }
        })()
      }
      reader.readAsDataURL(file)
    },
    [blockedReason, isSignedIn, keepForGuest, getToken, showUploadError, onUploaded, entitlements, usage, refreshAccount, requestUpgrade],
  )

  const onFiles = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      const file = e.target.files?.[0]
      if (file) uploadFile(file)
      // Cleared so picking the same file again fires another change.
      e.target.value = ''
    },
    [uploadFile],
  )

  return { onFiles, uploadFile, uploadError }
}
