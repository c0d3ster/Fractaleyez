import { useSyncExternalStore } from 'react'

/** Every sheet and modal of the app has the role. Clerk's are found by the backdrop too, which is up before their content. */
const DIALOG = '[role=\'dialog\'], [role=\'alertdialog\'], .cl-modalBackdrop'

const isDialogOpen = (): boolean => document.querySelector(DIALOG) !== null

const subscribe = (listener: () => void): (() => void) => {
  const mutations = new MutationObserver(listener)
  mutations.observe(document.body, { childList: true, subtree: true })
  return () => mutations.disconnect()
}

/** Whether a sheet or a modal is open on the page, Clerk's included. Watches the whole page, so mount it only while the answer matters. */
export const useDialogOpen = (): boolean => useSyncExternalStore(subscribe, isDialogOpen)
