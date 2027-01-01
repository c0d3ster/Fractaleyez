// The entry: the visuals start as this bundle loads (main.ts). The UI is a chunk of its own, fetched and mounted once the look is complete
// (the layers join one by one, the video last), so neither its download nor mounting it, which holds the main thread for a moment,
// competes with the visuals for the network or the main thread. It does not wait longer than UI_WAIT_MS (a slow clip, no WebGL), or for the
// landing's title on a first visit, which would stutter.
import './main'
import { bootLoader } from './loader'
import { nextIdle } from './utils/afterStartup'
import { startupTimeline } from './visualization/perf/startup'

const UI_WAIT_MS = 4000

const lookComplete = Promise.race([
  startupTimeline.reached('meaningful'),
  new Promise<void>((resolve) => window.setTimeout(resolve, UI_WAIT_MS)),
])

// Each step in an idle period of its own: evaluating React DOM, evaluating the UI's modules (which injects its CSS), then rendering,
// so no single frame of the visuals pays for all of it.
void lookComplete
  .then(bootLoader.whenTitleIn)
  .then(nextIdle)
  .then(() => import(/* webpackChunkName: "react-dom" */ 'react-dom/client'))
  .then(nextIdle)
  .then(() => import(/* webpackChunkName: "ui" */ './ui'))
  .then(async ({ mountUi }) => {
    await nextIdle()
    mountUi()
  })
