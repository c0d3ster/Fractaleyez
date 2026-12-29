import React, { Suspense, lazy, useState, useCallback, useEffect } from 'react'
import '../styles/base.css'
import '../styles/tailwind.css'
import '../styles/App.css'

import { afterStartup } from '../utils/afterStartup'
import { subscribeOpenConfigWindow } from './config/configWindowBus'
import { Sidebar } from './sidebar/Sidebar'
import { PeopleStatus } from './PeopleStatus'
import { SoundHint } from './SoundHint'
import { PendingPresetOffer, TourGuide, TourNudge, TourWelcome } from './guide'
import { TopBar } from './topbar/TopBar'
import { OptionPreviewProvider } from './upgrade/OptionPreviewProvider'
import { UpgradeProvider } from './upgrade/UpgradeProvider'
import { MobileShell } from './mobile'
import { useMobileShell } from '../utils/useMobileShell'
import { startupTimeline } from '../visualization/perf/startup'

// The expanded config window is a chunk of its own, fetched in idle time after startup so it opens without a wait.
const loadConfigWindow = (): Promise<{ default: typeof import('./config/ConfigWindow').ConfigWindow }> =>
  import(/* webpackChunkName: "config-window" */ './config/ConfigWindow').then((module) => ({ default: module.ConfigWindow }))
const ConfigWindow = lazy(loadConfigWindow)
void afterStartup().then(loadConfigWindow)

const AppInner = (): React.ReactElement => {
  const [configWindowVisible, setConfigWindowVisible] = useState(false)
  const [configWindowRendered, setConfigWindowRendered] = useState(false)
  const mobileShell = useMobileShell()

  // The UI's first commit, for the startup timeline.
  useEffect(() => startupTimeline.mark('ui'), [])

  const toggleConfigWindow = useCallback(() => {
    setConfigWindowVisible((prev) => !prev)
  }, [])
  const closeConfigWindow = useCallback(() => setConfigWindowVisible(false), [])
  useEffect(() => subscribeOpenConfigWindow(() => setConfigWindowVisible(true)), [])

  return (
    <UpgradeProvider>
      <OptionPreviewProvider>
        <div>
          {/* On a phone the shell's bar and badge replace the sidebar and the top bar, and the pop-out window is not offered. */}
          {mobileShell ? <MobileShell /> : (
            <>
              {configWindowVisible && <Suspense fallback={null}><ConfigWindow onClose={closeConfigWindow} onRenderedChange={setConfigWindowRendered} /></Suspense>}
              <Sidebar
                setConfigWindow={toggleConfigWindow}
                configWindowVisible={configWindowVisible} />
              <TopBar />
            </>
          )}
          <SoundHint />
          <TourWelcome />
          <TourNudge />
          <TourGuide />
          <PendingPresetOffer />
          {/* The expanded config window shows its own, so the visual stays clear once that is on screen. Until then this one stays. */}
          {(mobileShell || !configWindowRendered) && <PeopleStatus />}
        </div>
      </OptionPreviewProvider>
    </UpgradeProvider>
  )
}

export const App = AppInner
