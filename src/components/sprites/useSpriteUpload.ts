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

type UseSpriteUploadOptions = {
  isSignedIn: boolean
  getToken: () => Promise<string | null>
  // Why the picker cannot accept another image (e.g. multi-select at its cap), shown as the error. Undefined when it can.
  blockedReason?: string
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
      const refusal = refuseSpriteFile({ file, isSignedIn, entitlements, usage, blockedReason })
      if (refusal) {
        showUploadError(refusal.message)
        if (refusal.promptUpgrade) requestUpgrade(refusal.message)
        return
      }

      const reader = new FileReader()
      reader.onload = () => {
        const raw = typeof reader.result === 'string' ? reader.result : ''
        if (!raw) return
        void (async () => {
          try {
            const processed = await prepareSprite(raw, SPRITE_MAX_SIDE_PX)
            const blob = await dataUrlToBlob(processed)
            if (blob.size > MAX_DATA_URL_BYTES) {
              showUploadError(
                `After scaling, the image is still over ${MAX_DATA_URL_BYTES / (1024 * 1024)} MB. Try a smaller or simpler image.`,
              )
              return
            }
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
            const body = axios.isAxiosError(err) ? err.response?.data : undefined
            if (isQuotaExceeded(body)) {
              showUploadError(quotaMessage(body))
              requestUpgrade(quotaMessage(body))
              refreshAccount()
              return
            }
            showUploadError(UPLOAD_FAILED_MESSAGE)
          }
        })()
      }
      reader.readAsDataURL(file)
    },
    [blockedReason, isSignedIn, getToken, showUploadError, onUploaded, entitlements, usage, refreshAccount, requestUpgrade],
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
