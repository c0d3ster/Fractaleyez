import React, { useCallback, useContext, useMemo, useState } from 'react'
import { useUser } from '@clerk/clerk-react'
import { trackEvent, type UpgradeSource } from '../../analytics'
import { UpgradeModal } from './UpgradeModal'

export type UpgradeContextValue = {
  /** Opens the upgrade prompt: the plan tiers with their Checkout buttons, or a sign-in for a guest. `reason` says what was locked, `from` is for the analytics. */
  requestUpgrade: (reason: string, from: UpgradeSource) => void
}

const UpgradeContext = React.createContext<UpgradeContextValue | undefined>(undefined)

/** Outside a provider (a test, or a tree without one) the request is a no-op, so a lock never throws. */
export const useUpgrade = (): UpgradeContextValue => useContext(UpgradeContext) ?? { requestUpgrade: (): void => undefined }

/** Hands the main window's upgrade prompt to a tree rendered by its own root (the pop-out config window), which no provider reaches. */
export const UpgradeBridge = ({ value, children }: { value: UpgradeContextValue; children: React.ReactNode }): React.ReactElement => (
  <UpgradeContext.Provider value={value}>{children}</UpgradeContext.Provider>
)

export const UpgradeProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { isSignedIn } = useUser()
  // undefined is closed; a string is open with that reason.
  const [reason, setReason] = useState<string | undefined>(undefined)

  const requestUpgrade = useCallback((why: string, from: UpgradeSource): void => {
    setReason(why)
    trackEvent({ name: 'Upgrade prompt shown', from, viewer: isSignedIn ? 'signed in' : 'guest' })
    // The prompt draws in the main window, so a request from the popped-out config window brings it forward.
    window.focus()
  }, [isSignedIn])
  const close = useCallback((): void => setReason(undefined), [])
  const value = useMemo(() => ({ requestUpgrade }), [requestUpgrade])

  return (
    <UpgradeContext.Provider value={value}>
      {children}
      {reason !== undefined ? <UpgradeModal reason={reason} onClose={close} /> : null}
    </UpgradeContext.Provider>
  )
}
