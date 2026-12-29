// Usage: node people-shots.js [--out=<dir>] [--only=smear,echoes] [--settle=5000] [url]
// Screenshots of the Video layer's people effects (docs/prd/people-effects.md) with the fake mask in the model's place (`?fakeMask=1`):
// one outline walks from side to side over whatever Video shows, so the trails have something to follow on a machine with no model, no
// WebGPU and no camera. Each shot sets up a look through the same hooks the hotkeys and bench scripts use, lets it run for `--settle` ms
// and saves the page. The camera shots use Chrome's fake camera. Software GL is fine. Needs the app on BENCH_URL (default
// http://localhost:3000), as a development build or with the `peopleEffects` flag on.
const path = require('path')
const fs = require('fs')
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const { seedOnboarding } = require('./seed-onboarding')
const EXTRA_ARGS = (process.env.BENCH_CHROME_ARGS || '').split(' ').filter(Boolean)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const args = process.argv.slice(2)
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]
const url = args.find((a) => !a.startsWith('--')) || process.env.BENCH_URL || 'http://localhost:3000'
const outDir = flag('out') || path.join(process.env.BENCH_DIR || path.join(__dirname, 'out'), 'people')
const settleMs = Number(flag('settle') || 5000)
const wanted = flag('only')?.split(',')

const set = (section, item, value) => `window.updateConfigItem(${JSON.stringify(section)}, ${JSON.stringify(item)}, ${JSON.stringify(value)})`
// Video alone, with nothing over it, so the trail is all there is to see.
const VIDEO_ONLY = ['fractal', 'orbit', 'logo'].map((key) => `window.setLayerEnabled('${key}', false)`).join(';')
const PLAIN = [VIDEO_ONLY, set('effects', 'glow', false), set('effects', 'kaleidoscope', false), set('effects', 'shockwave', false)].join(';')
// The outline effects that are on, by name, with the Out / In switch and the Reach.
const outline = (on, { direction = 'out', reach = 25 } = {}) =>
  [...['contours', 'shockwave', 'glow', 'disperse'].map((key) => set('people', key, on.includes(key))), set('people', 'contoursDirection', direction), set('people', 'reach', reach)].join(';')
// The Follow effects that are on, by name.
const follow = (on) => ['thirdEye', 'tunnel', 'lean'].map((key) => set('people', key, on.includes(key))).join(';')
// Video on the people only, over the Orbit alone, with nothing spinning or drifting but what follows the person.
const ORBIT_BEHIND = [
  ...['fractal', 'logo'].map((key) => `window.setLayerEnabled('${key}', false)`),
  `window.setLayerRegion('video', 'people')`,
  set('effects', 'glow', false), set('effects', 'kaleidoscope', false), set('effects', 'shockwave', false), set('user', 'rotationSpeed', 0),
].join(';')
// Video on the people only with the logo over it, stored off to one side and spinning, so where the Third eye puts it shows.
const LOGO_OVER = [
  ...['fractal', 'orbit'].map((key) => `window.setLayerEnabled('${key}', false)`),
  `window.setLayerEnabled('logo', true)`, `window.setLayerRegion('video', 'people')`,
  set('effects', 'glow', false), set('effects', 'kaleidoscope', false), set('effects', 'shockwave', false),
  set('logo', 'positionX', 0.85), set('logo', 'positionY', 0.8), set('logo', 'size', 1),
].join(';')
// The logo alone on black, large and in the middle, with the outline effects that are on, by name.
const logoOutline = (on, { reach = 25, type = 'single', size = 1.6 } = {}) => [
  ...['fractal', 'orbit', 'video'].map((key) => `window.setLayerEnabled('${key}', false)`), `window.setLayerEnabled('logo', true)`,
  set('effects', 'glow', false), set('effects', 'kaleidoscope', false), set('effects', 'shockwave', false),
  set('logo', 'type', type), set('logo', 'positionX', 0.5), set('logo', 'positionY', 0.5), set('logo', 'size', size), set('logo', 'spinSpeed', 0),
  ...['contours', 'shockwave', 'glow', 'disperse'].map((key) => set('logo', key, on.includes(key))), set('logo', 'reach', reach),
].join(';')
const trail = (kind, length = 1) => `${set('people', 'trail', kind)};${set('people', 'trailLength', length)}`

// Each shot: the page code that sets the look up, and the address's fakeMask value (`slow` pretends to download the model first).
const SHOTS = {
  // Video shows only on the people, so on a still clip the trail is plain to see: it is the one thing outside the outline.
  'trail-off': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('off')}` },
  smear: { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('smear')}` },
  echoes: { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('echoes')}` },
  color: { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('color')}` },
  'echoes-short': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('echoes', 0.3)}` },
  'echoes-long': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('echoes', 2)}` },
  'smear-short': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('smear', 0.3)}` },
  'smear-long': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('smear', 2)}` },
  // Video everywhere: the trail sits over its picture, behind the person.
  'everywhere-color': { setup: `${PLAIN};${trail('color')}` },
  // Video behind the fractal: the trail is part of the Video layer, so it shows where Video does, in the fractal's dark areas.
  'behind-fractal': { setup: `${set('effects', 'glow', false)};window.setLayerEnabled('orbit', false);window.setLayerEnabled('logo', false);window.setLayerRegion('video', 'people');${trail('color')}` },
  // Silhouettes with Video and the fractal on Background: holes neither draws in. Then with Mask Layers off, so the fractal draws in them.
  silhouette: { setup: `${set('effects', 'glow', false)};window.setLayerEnabled('orbit', false);window.setLayerEnabled('logo', false);window.setLayerRegion('video', 'background');window.setLayerRegion('fractal', 'background');${trail('echoes')};${set('people', 'trailSilhouette', true)}` },
  'silhouette-unmasked': { setup: `${set('effects', 'glow', false)};window.setLayerEnabled('orbit', false);window.setLayerEnabled('logo', false);window.setLayerRegion('video', 'background');window.setLayerRegion('fractal', 'background');${trail('echoes')};${set('people', 'trailSilhouette', true)};${set('people', 'trailMask', false)}` },
  // Video and the fractal both on the person, the fractal over the picture: only the person has the fractal, and leaves flat shapes behind.
  'silhouette-ghost': { setup: `${set('effects', 'glow', false)};window.setLayerEnabled('orbit', false);window.setLayerEnabled('logo', false);window.setLayerRegion('video', 'people');window.setLayerRegion('fractal', 'people');window.setLayerBlendMode?.('fractal', 'over');${trail('color')};${set('people', 'trailSilhouette', true)};${set('people', 'trailMask', false)}` },
  // The fractal on Background and Mask Layers off: the trail shows only through the fractal's black areas.
  'trail-behind': { setup: `${set('effects', 'glow', false)};window.setLayerEnabled('orbit', false);window.setLayerEnabled('logo', false);window.setLayerRegion('video', 'people');window.setLayerRegion('fractal', 'background');${trail('smear')};${set('people', 'trailMask', false)}` },
  // The live camera (Chrome's fake one) in place of the clips. It takes longer: the clip fades out and the camera brightens first.
  'camera-smear': { setup: `${PLAIN};window.toggleLiveVideo();window.setLayerRegion('video', 'people');${trail('smear')}`, settle: 10000 },
  'camera-echoes': { setup: `${PLAIN};window.toggleLiveVideo();window.setLayerRegion('video', 'people');${trail('echoes')}`, settle: 10000 },
  'camera-color': { setup: `${PLAIN};window.toggleLiveVideo();window.setLayerRegion('video', 'people');${trail('color')}`, settle: 10000 },
  // The outline effects, over Video alone. They need beats: Chrome's fake microphone beeps once a second, which the beat detector hears.
  'outline-contours': { setup: `${PLAIN};${outline(['contours'])}`, settle: 9000 },
  'outline-contours-in': { setup: `${PLAIN};${outline(['contours'], { direction: 'in' })}`, settle: 9000 },
  'outline-glow': { setup: `${PLAIN};${outline(['glow'])}` },
  'outline-shockwave': { setup: `${PLAIN};${outline(['shockwave'], { reach: 50 })}`, settle: 9000, onBeat: true },
  // The Out / In switch turns the Shockwave as it does Contours.
  'outline-shockwave-in': { setup: `${PLAIN};${outline(['shockwave'], { direction: 'in', reach: 50 })}`, settle: 9000, onBeat: true },
  // The Shockwave in Effects on the same picture, to compare how the two refract.
  'effects-shockwave': { setup: `${PLAIN};${set('effects', 'shockwave', true)}`, settle: 9000, onBeat: true },
  // The person is spread out for under half a second after a beat.
  'outline-disperse': { setup: `${PLAIN};${outline(['disperse'], { reach: 50 })}`, settle: 9000, onBeat: true },
  'outline-disperse-region': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${outline(['disperse', 'glow'])}`, settle: 9000, onBeat: true },
  // Over the Orbit, which shows through where the person has broken up.
  'outline-disperse-orbit': { setup: `${ORBIT_BEHIND};${outline(['disperse'])}`, settle: 9000, onBeat: true },
  // The longest Reach, where the pieces reach out in jagged spikes.
  'outline-disperse-long': { setup: `${ORBIT_BEHIND};${outline(['disperse'], { reach: 50 })}`, settle: 9000, onBeat: true },
  // The same effects around the logo's shape, which is read back from its own picture.
  'logo-glow': { setup: logoOutline(['glow', 'contours']), settle: 9000 },
  'logo-disperse': { setup: logoOutline(['disperse']), settle: 9000, onBeat: true },
  'logo-disperse-orbit': { setup: `${logoOutline(['disperse', 'glow'])};window.setLayerEnabled('orbit', true)`, settle: 9000, onBeat: true },
  // Zoom: the chain of copies, the large ones fading out as they pass.
  'logo-zoom': { setup: logoOutline(['glow', 'contours'], { type: 'zoom', size: 0.5 }), settle: 9000 },
  'logo-zoom-disperse': { setup: logoOutline(['disperse', 'glow'], { type: 'zoom', size: 0.5 }), settle: 9000, onBeat: true },
  'logo-zoom-later': { setup: logoOutline(['glow', 'contours'], { type: 'zoom', size: 0.5 }), settle: 10300 },
  'logo-spiral': { setup: logoOutline(['glow', 'contours'], { type: 'spiral' }), settle: 9000 },
  'outline-all': { setup: `${PLAIN};${outline(['contours', 'shockwave', 'glow', 'disperse'])}`, settle: 9000 },
  // With a trail and a region: Video only on the people, a Color trail behind them and the outlines over both.
  'outline-trail-region': { setup: `${PLAIN};window.setLayerRegion('video', 'people');${trail('color')};${outline(['contours', 'glow'])}`, settle: 9000 },
  // Video at 0%: no picture, only the outlines.
  'outline-video-0': { setup: `${PLAIN};window.setLayerOpacity('video', 0);${outline(['contours', 'glow'])}`, settle: 9000 },
  // Under the kaleidoscope, which mirrors the outlines with the rest of the picture.
  'outline-kaleidoscope': { setup: `${PLAIN};${set('effects', 'kaleidoscope', true)};${outline(['contours', 'glow'])}`, settle: 9000 },
  // Over the whole default stack, since they are drawn on the finished picture.
  'outline-stack': { setup: `${set('effects', 'glow', false)};${outline(['contours', 'glow'])}`, settle: 9000 },
  // The fake camera, which is drawn mirrored: the outline still sits on the fake person.
  'outline-camera': { setup: `${PLAIN};window.toggleLiveVideo();window.setLayerRegion('video', 'people');${outline(['contours', 'glow'])}`, settle: 12000 },
  'tab-outline': { setup: PLAIN, tab: true, clickOutline: ['contours', 'glow'], settle: 6000 },
  // The Follow effects, which follow the fake person's head as it walks and sways. Video on the people only, so the Orbit behind shows.
  // Tunnel: the far end of the Orbit tunnel sits behind the head. `follow-off` is the same look without it, to compare.
  'follow-off': { setup: `${ORBIT_BEHIND};${follow([])}`, settle: 9000 },
  'follow-tunnel': { setup: `${ORBIT_BEHIND};${follow(['tunnel'])}`, settle: 9000 },
  // The fractal alone: its center is behind the head.
  'follow-fractal': { setup: `${ORBIT_BEHIND};window.setLayerEnabled('orbit', false);window.setLayerEnabled('fractal', true);${follow(['tunnel'])}`, settle: 9000 },
  // Lean: the Orbit tilts with the body. Rotation is at 0, so the tilt is all that turns it (the report has the angle).
  'follow-lean': { setup: `${ORBIT_BEHIND};${follow(['lean'])}`, settle: 9000 },
  'follow-both': { setup: `${ORBIT_BEHIND};${follow(['tunnel', 'lean'])}`, settle: 9000 },
  // The fake camera, which is drawn mirrored: the far end is still behind the head.
  'follow-camera': { setup: `${ORBIT_BEHIND};window.toggleLiveVideo();${follow(['tunnel', 'lean'])}`, settle: 12000 },
  // The Follow chips, with Orbit off: Tunnel and Lean still have the fractal.
  'tab-follow': { setup: `${PLAIN};window.setLayerEnabled('fractal', true)`, tab: true, clickFollow: ['tunnel', 'lean'], settle: 4000 },
  // The Third eye: the logo on the fake person's forehead, sized to the head and tilted with it. `eye-off` is the same look without it,
  // with the logo where it is stored.
  'eye-off': { setup: `${LOGO_OVER};${follow([])}`, settle: 9000 },
  'eye-clip': { setup: `${LOGO_OVER};${follow(['thirdEye'])}`, settle: 9000 },
  // The fake camera, which is drawn mirrored: the logo is still on the head.
  'eye-camera': { setup: `${LOGO_OVER};window.toggleLiveVideo();${follow(['thirdEye'])}`, settle: 12000 },
  // A click on the logo leaves the Third eye on. A drag turns it off and stores the logo where it is dropped (`stored` in the report).
  'eye-click': { setup: `${LOGO_OVER};${follow(['thirdEye'])}`, settle: 9000, pressLogo: 0 },
  'eye-drag': { setup: `${LOGO_OVER};${follow(['thirdEye'])}`, settle: 9000, pressLogo: 160 },
  // The same on the Logo Pad, which says the logo is following someone: a press on an empty spot moves nothing, and a drag turns it off and moves the logo.
  'eye-pad': { setup: `${LOGO_OVER};${follow(['thirdEye'])}`, logoPad: true, settle: 6000 },
  'eye-pad-click': { setup: `${LOGO_OVER};${follow(['thirdEye'])}`, logoPad: true, settle: 6000, pressPad: 0 },
  'eye-pad-drag': { setup: `${LOGO_OVER};${follow(['thirdEye'])}`, logoPad: true, settle: 6000, pressPad: 60 },
  // The Follow chips with the Logo layer off: Third eye is dimmed, and switching it on does not bring the Logo layer in.
  'tab-eye': { setup: `${PLAIN};window.setLayerEnabled('orbit', true)`, tab: true, clickFollow: ['thirdEye'], settle: 4000 },
  // The People tab while the model downloads: the chip that was clicked shows how far it is.
  'tab-downloading': { mask: 'slow', setup: PLAIN, tab: true, click: 'color', settle: 2500 },
  'tab-on': { setup: PLAIN, tab: true, click: 'echoes' },
  // The same tab worked by keyboard alone, in the sidebar and in the expanded view (M): Enter on People, Tab to the chips, Space on
  // Echoes, Tab on to Length and an arrow key to lengthen it.
  'tab-keyboard': { setup: PLAIN, tab: true, keyboard: true },
  'expanded-keyboard': { setup: PLAIN, expanded: true, keyboard: true },
}

// Opens the sidebar's Video row on its People tab. The sidebar itself is opened with its hotkey first.
const OPEN_TAB = `(() => {
  const video = document.querySelector('.category-container--video')
  if (!video) return 'no Video row'
  const tab = [...video.querySelectorAll('[role=tab]')].find((el) => el.textContent === 'People')
  if (!tab) return 'no People tab'
  tab.click()
  return 'ok'
})()`

const run = async () => {
  fs.mkdirSync(outDir, { recursive: true })
  const names = (wanted || Object.keys(SHOTS)).filter((name) => SHOTS[name])
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...EXTRA_ARGS,
    ],
  })
  const report = {}
  for (const name of names) {
    const shot = SHOTS[name]
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera', 'microphone'] })
    await seedOnboarding(context)
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log(name, 'pageerror', e.message.slice(0, 200)))
    await page.goto(`${url}/?fakeMask=${shot.mask || 1}&flags=peopleEffects`, { waitUntil: 'load' })
    await page.waitForFunction(() => typeof window.updateConfigItem === 'function' && typeof window.setLayerRegion === 'function', null, { timeout: 60000 })
    // Long enough for what the app fetches on start to settle (the preset lists, which put the default look back when they land).
    await sleep(5000)
    await page.evaluate(`window.setQuality('quality'); ${shot.setup}`)
    // The surface with the config on it: the page's sidebar, or the expanded view's own window.
    let surface = page
    if (shot.expanded) {
      const opened = context.waitForEvent('page', { timeout: 30000 })
      await page.keyboard.press('m')
      surface = await opened
      await surface.waitForSelector('.category-container--video', { timeout: 30000 })
      await sleep(1000)
    }
    if (shot.logoPad) {
      // The Logo row of the sidebar, whose first tab has the pad.
      await page.keyboard.press('n')
      await page.waitForSelector('.category-container--video', { timeout: 30000 })
      await sleep(500)
      const row = page.locator('.category-container', { has: page.locator('.layer-header__title', { hasText: 'Logo' }) })
      if (await row.locator('.hide-content').count()) await row.locator('.layer-header__title').click()
      await row.locator('.pad').scrollIntoViewIfNeeded()
      await sleep(500)
    }
    if (shot.tab) {
      await page.keyboard.press('n')
      await page.waitForSelector('.category-container--video', { timeout: 30000 })
      await sleep(500)
      // A real click: the row's header is also its opacity slider, and tells a click from a drag by the pointer.
      if (await page.$('.category-container--video .hide-content')) await page.click('.category-container--video .layer-header__title')
      await sleep(500)
    }
    if (shot.keyboard) {
      const focused = () => surface.evaluate(() => {
        const el = document.activeElement
        return el?.dataset.peopleTrail ?? (el?.getAttribute('type') === 'range' ? `range:${el.getAttribute('name')}` : el?.textContent ?? null)
      })
      await surface.evaluate(() => [...document.querySelectorAll('.category-container--video [role=tab]')].find((el) => el.textContent === 'People')?.focus())
      const steps = [await focused()]
      await surface.keyboard.press('Enter')
      for (const key of ['Tab', 'Tab', 'Tab', 'Space', 'Tab', 'Tab', 'ArrowRight']) {
        await surface.keyboard.press(key)
        steps.push(`${key}: ${await focused()}`)
      }
      report[name] = { keyboard: steps }
    } else if (shot.tab) {
      report[name] = { tab: await page.evaluate(OPEN_TAB) }
      await sleep(300)
      if (shot.click) await page.click(`[data-people-trail="${shot.click}"]`)
      for (const key of shot.clickOutline || []) await page.click(`[data-people-outline="${key}"]`)
      for (const key of shot.clickFollow || []) await page.click(`[data-people-follow="${key}"]`)
    }
    await sleep(shot.settle || settleMs)
    const stored = () => page.evaluate(() => [...['positionX', 'positionY', 'size'].map((key) => window.config.logo[key].value), window.config.people.thirdEye.value])
    // A press on the logo as drawn, moved `pressLogo` pixels to the side in steps before it is let go (0 is a click).
    if (shot.pressLogo !== undefined) {
      const before = await stored()
      const middle = () => page.evaluate(() => {
        const outline = window.getLogoOutline?.()
        if (!outline) return null
        const mid = (key) => outline.reduce((sum, corner) => sum + corner[key], 0) / outline.length
        return { x: mid('x') * window.innerWidth, y: mid('y') * window.innerHeight }
      })
      // The fake person walks, and the logo with it, so the picture is held still for the press: the frames asked for meanwhile are kept
      // and run once it is over. The config and the timers go on.
      await page.evaluate(() => {
        const ask = window.requestAnimationFrame
        const kept = []
        window.requestAnimationFrame = (callback) => kept.push(callback)
        window.resumeFrames = () => {
          window.requestAnimationFrame = ask
          kept.forEach((callback) => ask(callback))
        }
      })
      await sleep(200)
      const at = await middle()
      let grabbed = false
      if (at) {
        await page.mouse.move(at.x, at.y)
        await page.mouse.down()
        for (let moved = 20; moved <= shot.pressLogo; moved += 20) {
          await page.mouse.move(at.x + moved, at.y)
          await sleep(30)
        }
        await sleep(shot.pressLogo ? 400 : 50)
        // Grabbing only while the logo is held: a click on it, or a press that missed it, leaves the cursor alone.
        grabbed = await page.evaluate(() => document.querySelector('canvas').style.cursor === 'grabbing')
        await page.mouse.up()
      }
      await page.evaluate(() => window.resumeFrames())
      await sleep(1500)
      report[name] = { pressedAt: at && [Math.round(at.x), Math.round(at.y)], grabbed, stored: { before, after: await stored() } }
    }
    // A press on an empty corner of the Logo Pad, moved `pressPad` pixels before it is let go.
    if (shot.pressPad !== undefined) {
      const before = await stored()
      const box = await page.locator('.category-container', { has: page.locator('.layer-header__title', { hasText: 'Logo' }) }).locator('.pad').boundingBox()
      const at = { x: box.x + box.width * 0.15, y: box.y + box.height * 0.2 }
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      for (let moved = 10; moved <= shot.pressPad; moved += 10) {
        await page.mouse.move(at.x + moved, at.y)
        await sleep(30)
      }
      await page.mouse.up()
      await sleep(1500)
      report[name] = { stored: { before, after: await stored() } }
    }
    // A wave is only out for a moment after a beat, so the shot is taken a few frames after the next one.
    if (shot.onBeat) {
      await page.evaluate(() => new Promise((resolve) => {
        const stop = window.subscribeBeat?.(() => {
          stop?.()
          setTimeout(resolve, 120)
        })
        setTimeout(resolve, 5000)
      }))
    }
    const state = await page.evaluate(() => ({
      trail: window.config.people.trail.value,
      outline: ['contours', 'shockwave', 'glow', 'disperse'].filter((key) => window.config.people[key].value).join('+') || null,
      direction: window.config.people.contoursDirection.value,
      reach: window.config.people.reach.value,
      videoOpacity: window.config.layers.meta.video.opacity.value,
      length: window.config.people.trailLength.value,
      clips: window.config.video.clips,
      status: document.querySelector('.people-status')?.textContent ?? null,
      follow: ['thirdEye', 'tunnel', 'lean'].filter((key) => window.config.people[key].value).join('+') || null,
      // What the Follow effects give on this frame: where the far end of the tunnel goes, the tilt in degrees, and the head on the screen.
      // What the Logo Pad says while the logo follows someone, and where the logo is drawn: the middle of its outline and its height, as shares of the screen.
      pad: document.querySelector('[data-logo-following]')?.textContent ?? null,
      logo: ((outline) => {
        if (!outline) return null
        const of = (key) => outline.map((corner) => corner[key])
        return [(Math.min(...of('x')) + Math.max(...of('x'))) / 2, (Math.min(...of('y')) + Math.max(...of('y'))) / 2, Math.max(...of('y')) - Math.min(...of('y'))].map((value) => Number(value.toFixed(3)))
      })(window.getLogoOutline?.() ?? null),
      followed: (({ tunnel, lean, eye = 0, head } = { tunnel: { x: 0, y: 0 }, lean: 0, eye: 0, head: null }) => ({
        eye: Number(eye.toFixed(3)),
        tiltDegrees: head && Number(((head.tilt * 180) / Math.PI).toFixed(1)),
        tunnel: [tunnel.x, tunnel.y].map((value) => Number(value.toFixed(3))),
        leanDegrees: Number(((lean * 180) / Math.PI).toFixed(1)),
        head: head && [head.x, head.y, head.width].map((value) => Number(value.toFixed(3))),
      }))(window.getPeopleFollow?.() ?? undefined),
    }))
    const chips = await surface.evaluate(() => [...document.querySelectorAll('[data-people-trail], [data-people-outline], [data-people-direction-option], [data-people-follow]')].map((el) => `${el.textContent}${el.getAttribute('aria-pressed') === 'true' ? '*' : ''}`))
    const dimmed = await surface.evaluate(() => [
      ...['length', 'direction', 'reach'].filter((key) => document.querySelector(`[data-people-${key}]`)?.classList.contains('people-dimmed')),
      ...['thirdEye', 'tunnel', 'lean'].filter((key) => document.querySelector(`[data-people-follow="${key}"]`)?.classList.contains('people-dimmed')),
    ])
    report[name] = { ...report[name], ...state, chips, dimmed }
    await surface.screenshot({ path: path.join(outDir, `${name}.png`) })
    console.log(name, JSON.stringify(report[name]))
    await context.close()
  }
  await browser.close()
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2))
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
