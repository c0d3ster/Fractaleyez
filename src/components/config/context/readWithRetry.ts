import axios from 'axios'

import { API_REQUEST_TIMEOUT_MS, UserSettings } from '../../../config/userSettings.config'

// A read that fails (a timeout, a dropped connection, a 5xx) is tried again after each delay, so a slow API still fills the UI once it answers.
// `onFirstFailure` runs once, right away, for the fallback; a later success replaces it through `apply`.
export const READ_RETRY_DELAYS_MS = [2000, 6000, 15000]

// The first attempt gets 5s, which leaves room for a Vercel cold start; each retry waits longer (10s, 15s, 20s), so an API that always answers in 6-9s still loads.
export const timeoutForAttempt = (attempt: number): number => API_REQUEST_TIMEOUT_MS * (attempt + 1)

// A 4xx answer will not change on a retry; no response at all (timeout, network) or a 5xx might.
export const isRetryable = (err: unknown): boolean =>
  axios.isAxiosError(err) && (!err.response || err.response.status >= 500)

// The server answered that these values are invalid (400, 403, 413, 422), so resending them will not help. Other 4xx (401, 408, 429, ...)
// say nothing about the values, so the edit stays unconfirmed.
export const isPermanentRejection = (err: unknown): boolean => {
  if (!axios.isAxiosError(err)) return false
  const status = err.response?.status
  return status === 400 || status === 403 || status === 413 || status === 422
}

export const readWithRetry = async <T,>(
  read: (attempt: number) => Promise<T>,
  apply: (data: T, attempt: number) => void,
  onFirstFailure: (err: unknown) => void,
  isCancelled: () => boolean,
): Promise<void> => {
  for (let attempt = 0; attempt <= READ_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const data = await read(attempt)
      if (isCancelled()) return
      apply(data, attempt)
      return
    } catch (err) {
      if (isCancelled()) return
      if (attempt === 0) onFirstFailure(err)
      if (!isRetryable(err)) return
      const delay = READ_RETRY_DELAYS_MS[attempt]
      if (delay === undefined) return
      await new Promise<void>(resolve => { window.setTimeout(resolve, delay) })
      if (isCancelled()) return
    }
  }
}

// Server settings with the viewer's edits that the server has not confirmed yet laid over them.
export const withUnconfirmedSettings = (server: UserSettings, unconfirmed: Partial<UserSettings>): UserSettings => ({
  ...server,
  ...unconfirmed,
  hud: unconfirmed.hud ? { ...server.hud, ...unconfirmed.hud } : server.hud,
})

// Drops from `unconfirmed` what a successful PATCH of `saved` covered. A value edited again while the PATCH was out differs from
// what was saved, so it stays unconfirmed.
export const dropConfirmedSettings = (unconfirmed: Partial<UserSettings>, saved: Partial<UserSettings>): Partial<UserSettings> => {
  const { hud: unconfirmedHud, ...unconfirmedRest } = unconfirmed
  const { hud: savedHud, ...savedRest } = saved
  const rest: Record<string, unknown> = { ...unconfirmedRest }
  Object.entries(savedRest).forEach(([key, value]) => {
    if (rest[key] === value) delete rest[key]
  })
  const next: Partial<UserSettings> = rest
  if (!unconfirmedHud) return next
  const hud: Record<string, unknown> = { ...unconfirmedHud }
  Object.entries(savedHud ?? {}).forEach(([key, value]) => {
    if (hud[key] === value) delete hud[key]
  })
  return Object.keys(hud).length > 0 ? { ...next, hud } : next
}
