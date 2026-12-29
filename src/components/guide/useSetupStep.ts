import { tour, type TourSnapshot } from '../../tour'
import { setupOffer } from '../../tour/setupStep'
import { useMobileShell } from '../../utils/useMobileShell'
import { openConfigWindow } from '../config/configWindowBus'
import { closeSidebar } from '../sidebar/sidebarBus'
import type { SpeechBubbleProps } from './SpeechBubble'

/** In the click itself, or the browser blocks the window. Blocked all the same, the step is still done. */
const popOut = (): void => {
  openConfigWindow()
  closeSidebar()
  tour.next()
}

/** Step 9's line and buttons, or null on any other step. */
export const useSetupStep = ({ status, step }: TourSnapshot): Partial<SpeechBubbleProps> | null => {
  const isPhone = useMobileShell()
  if (status !== 'active' || step.id !== 'setup') return null
  const { line, canPopOut, goOn } = setupOffer({ isPhone, isExtended: window.screen.isExtended })
  const goOnButton = { label: goOn, onClick: tour.next }
  return {
    line,
    primary: canPopOut ? { label: 'Pop out the menu', onClick: popOut } : goOnButton,
    secondary: canPopOut ? goOnButton : undefined,
  }
}
