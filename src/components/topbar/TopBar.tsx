import React, { useState, useCallback, useEffect, useRef } from 'react'
import classNames from 'classnames'
import { SignInButton, UserButton, useUser } from '@clerk/clerk-react'
import './TopBar.css'

import { startTour } from '../../tour'
import { tourTarget } from '../../tour/tourTargets'
import { useCanTakeTour } from '../guide'
import { TourIcon } from './TourIcon'
import { PROFILE_PAGES } from '../settings/profilePages'

const TRIGGER_Y_PX = 100
const HIDE_AFTER_Y_PX = 120
/** Wide enough for every button in the bar: a guest has two. */
const TRIGGER_X_FROM_RIGHT_PX = 320

export const TopBar = (): React.ReactElement => {
  const { isSignedIn, isLoaded } = useUser()
  const canTakeTour = useCanTakeTour()
  const [visible, setVisible] = useState(false)
  const hideTimerRef = useRef<number | null>(null)

  const show = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
    setVisible(true)
  }, [])

  const hideDelayed = useCallback(() => {
    if (!hideTimerRef.current) {
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false)
        hideTimerRef.current = null
      }, 800)
    }
  }, [])

  useEffect(() => {
    const onMouseMove = (e: MouseEvent): void => {
      const nearRight = e.clientX >= window.innerWidth - TRIGGER_X_FROM_RIGHT_PX
      if (e.clientY <= TRIGGER_Y_PX && nearRight) {
        show()
      } else if (e.clientY > HIDE_AFTER_Y_PX || !nearRight) {
        hideDelayed()
      }
    }
    document.addEventListener('mousemove', onMouseMove)
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current)
        hideTimerRef.current = null
      }
    }
  }, [show, hideDelayed])

  const contentClasses = classNames('topbar-content', {
    'topbar-fade-in': visible,
    'topbar-fade-out': !visible,
  })

  return (
    <div className='topbar-container'>
      <div className={contentClasses}>
        {isLoaded && (
          isSignedIn
            ? (
              <div {...tourTarget('account')}>
                <UserButton appearance={{ elements: { avatarBox: { width: 56, height: 56 } } }}>
                  {PROFILE_PAGES.map(({ label, url, Icon, Page }) => (
                    <UserButton.UserProfilePage key={url} label={label} url={url} labelIcon={<Icon />}>
                      <Page />
                    </UserButton.UserProfilePage>
                  ))}
                  {canTakeTour && (
                    <UserButton.MenuItems>
                      <UserButton.Action label='Take the tour' labelIcon={<TourIcon />} onClick={startTour} />
                    </UserButton.MenuItems>
                  )}
                </UserButton>
              </div>
            )
            : (
              <>
                {canTakeTour && <button type='button' className='topbar-signin-btn' onClick={startTour}>Take the tour</button>}
                <SignInButton mode='modal'>
                  <button className='topbar-signin-btn' {...tourTarget('account')}>Sign In</button>
                </SignInButton>
              </>
            )
        )}
      </div>
    </div>
  )
}
