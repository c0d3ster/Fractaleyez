// Usage: node mobile-check.js [--scenarios=steer,speed|all] [--out=<dir>] [url]
// Runs named touch scenarios against the app in iPhone emulation (Playwright's iPhone profile: isMobile and hasTouch, so the
// mobile shell's `(pointer: coarse)` matches), through CDP touch events (Input.dispatchTouchEvent, two touch points for the
// two-finger gestures). After each step it saves a screenshot and the settings the gestures drive, and checks that the step
// moved only what it should. Every mobile issue adds its own scenarios here. Software GL is fine.
const path = require('path')
const fs = require('fs')
const { chromium, devices } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const { seedOnboarding } = require('./seed-onboarding')
const EXTRA_ARGS = (process.env.BENCH_CHROME_ARGS || '').split(' ').filter(Boolean)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const args = process.argv.slice(2)
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]
const url = args.find((a) => !a.startsWith('--')) || process.env.BENCH_URL || 'http://localhost:3000'
const outDir = flag('out') || path.join(process.env.BENCH_DIR || path.join(__dirname, 'out'), 'mobile')
const DEVICE = devices['iPhone 13']

// Runs in the page: what the gestures drive.
const READ = `(() => ({
  speed: window.config.user.speed.value,
  scaleFactor: window.config.user.scaleFactor.value,
  rotationSpeed: window.config.user.rotationSpeed.value,
  camera: window.getVirtualCameraPosition ? window.getVirtualCameraPosition() : null,
  gesture: window.getGesture ? window.getGesture() : null,
  logo: { x: window.config.logo.positionX.value, y: window.config.logo.positionY.value },
  shell: document.documentElement.classList.contains('mobile-shell'),
  menuOpens: window.__menuOpens ?? 0,
  controlsMode: window.getControlsMode ? window.getControlsMode() : null,
  readout: (() => {
    const el = document.querySelector('[data-gesture-readout]')
    if (!el) return null
    const r = el.getBoundingClientRect()
    // Which desktop control it holds: the camera pad, the spin dial, the speed or scale bar, or the reset note.
    const control = el.querySelector('.pad') ? 'pad' : el.querySelector('.spin-dial') ? 'dial' : el.querySelector('.gesture-panel__vbar') ? 'vbar'
      : el.querySelector('.gesture-panel__hbar') ? 'hbar' : el.querySelector('.gesture-panel__reset-icon') ? 'reset' : null
    return { style: el.dataset.gestureReadout, kind: el.dataset.kind, visible: el.dataset.visible === 'on', text: el.textContent, control,
      box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } }
  })(),
  info: (() => {
    const el = document.querySelector('[data-gesture-info="on"]')
    return el ? el.textContent : null
  })(),
  menuPage: window.__menuPage ?? null,
  accountOpens: window.__accountOpens ?? 0,
  ui: (() => {
    const bar = document.querySelector('[data-mobile-bar]')
    const badge = document.querySelector('[data-mobile-badge]')
    const pressed = (selector, attr) => Object.fromEntries([...document.querySelectorAll(selector)].map((el) => [el.dataset[attr], el.getAttribute('aria-pressed') === 'true']))
    return {
      sidebar: !!document.querySelector('.sidebar-container'),
      topbar: !!document.querySelector('.topbar-container'),
      bar: bar ? bar.dataset.mobileBar : null,
      badge: badge ? badge.dataset.mobileBadge : null,
      signedIn: badge ? badge.dataset.signedIn : null,
      layerButtons: pressed('[data-layer]', 'layer'),
      effectButtons: pressed('[data-effect]', 'effect'),
      layers: Object.fromEntries(Object.entries(window.config.layers.meta).map(([key, meta]) => [key, meta.enabled.value])),
      effects: Object.fromEntries(['cyclone', 'wobWob', 'switcheroo', 'colorShift', 'glow', 'shockwave', 'kaleidoscope'].map((key) => [key, window.config.effects[key].value])),
      shaking: [...document.querySelectorAll('.mobile-bar__button--shake')].map((el) => el.dataset.layer),
    }
  })(),
  sheet: (() => {
    const el = document.querySelector('[data-bottom-sheet]')
    if (!el) return null
    const row = el.querySelector('.sheet-pills')
    const pill = el.querySelector('.sheet-pill[aria-selected="true"]')
    const box = (node) => node.getBoundingClientRect()
    // The tab row's edge fades: on or off by the frame's data attributes, and shown when the pseudo-element is drawn.
    const frame = row?.closest('.scroll-fades')
    const fade = (side) => {
      if (!frame) return null
      const style = getComputedStyle(frame, side === 'left' ? '::before' : '::after')
      return { on: frame.dataset[side === 'left' ? 'fadeLeft' : 'fadeRight'] === 'on', opacity: Number(style.opacity), width: parseFloat(style.width), pointerEvents: style.pointerEvents }
    }
    const fades = frame ? { left: fade('left'), right: fade('right') } : null
    // In view means inside the row and clear of any fade that is on.
    const inView = (node) => {
      const r = box(row)
      const b = box(node)
      const leftEdge = r.left + (fades.left.on ? fades.left.width : 0)
      const rightEdge = r.right - (fades.right.on ? fades.right.width : 0)
      return b.left >= leftEdge - 1 && b.right <= rightEdge + 1
    }
    return {
      state: el.dataset.bottomSheet,
      page: el.querySelector('[data-menu-page]')?.dataset.menuPage ?? null,
      tab: pill ? pill.dataset.menuTab : null,
      pillInView: row && pill && fades ? inView(pill) : null,
      fades,
      pillRow: row ? { scrollLeft: row.scrollLeft, maxScroll: row.scrollWidth - row.clientWidth, inside: box(row).left >= box(el).left && box(row).right <= box(el).right - 15 } : null,
      height: Math.round(box(el).height),
      bottom: Math.round(box(el).bottom),
      rows: [...el.querySelectorAll('[data-menu-layer]')].map((node) => node.dataset.menuLayer),
      back: !!el.querySelector('.sheet-back'),
      // The layer page (#365): its sub-tabs, the one-slider section and what the controls show.
      layerPage: (() => {
        const pageEl = el.querySelector('[data-layer-page]')
        if (!pageEl) return null
        const body = el.querySelector('.bottom-sheet__body')
        const slider = pageEl.querySelector('.sheet-slider')
        const grid = pageEl.querySelector('.sprite-picker__grid')
        const pad = pageEl.querySelector('.pad')
        return {
          layer: pageEl.dataset.layerPage,
          subTab: pageEl.dataset.layerSubtabPage,
          segments: [...el.querySelectorAll('[data-layer-subtab]')].map((node) => node.dataset.layerSubtab),
          segment: el.querySelector('[data-layer-subtab][aria-selected="true"]')?.dataset.layerSubtab ?? null,
          title: el.querySelector('.sheet-page-title')?.textContent ?? null,
          headerRow: !!pageEl.querySelector('[data-menu-layer-page-row] .layer-header'),
          buttons: [...pageEl.querySelectorAll('[data-one-slider-item]')].map((node) => node.dataset.oneSliderItem),
          selected: pageEl.querySelector('[data-one-slider-item][aria-selected="true"]')?.dataset.oneSliderItem ?? null,
          buttonValue: pageEl.querySelector('[data-one-slider-item][aria-selected="true"] .one-slider__value')?.textContent ?? null,
          sliderName: slider?.querySelector('.slider-name')?.textContent.trim().replace(/:$/, '') ?? null,
          sliderValue: slider?.querySelector('.slider-value')?.textContent ?? null,
          sliderZoned: !!slider?.querySelector('.slider-input')?.style.background.includes('gradient'),
          dials: pageEl.querySelectorAll('.spin-dial').length,
          types: pageEl.querySelectorAll('.fractal-type').length,
          typeColumns: (() => { const row = pageEl.querySelector('.fractal-types__row'); return row ? getComputedStyle(row).gridTemplateColumns.split(' ').length : null })(),
          chips: pageEl.querySelectorAll('.shape-pad-chip').length,
          chipColumns: (() => { const chips = pageEl.querySelector('.shape-pad-compact .shape-pad-chips'); return chips ? getComputedStyle(chips).gridTemplateColumns.split(' ').length : null })(),
          padWidth: pad ? Math.round(pad.getBoundingClientRect().width) : null,
          spriteColumns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
          spriteTile: grid?.querySelector('.sprite-picker__cell') ? Math.round(grid.querySelector('.sprite-picker__cell').getBoundingClientRect().width) : null,
          pills: [...pageEl.querySelectorAll('.config-checkbox-row input')].map((node) => node.name),
          camera: pageEl.querySelector('.video-camera')?.dataset.camera ?? null,
          cameraInfo: pageEl.querySelector('.video-camera__info')?.textContent ?? null,
          clips: pageEl.querySelectorAll('.video-clips .config-checkbox-container').length,
          scrolls: body ? body.scrollHeight > body.clientHeight + 1 : null,
        }
      })(),
      // The Effects, Color and Camera tabs (#366).
      menuTab: (() => {
        const box = (node) => node.getBoundingClientRect()
        // How tall a control is to the finger: its box plus what its ::before hit area adds above and below it.
        const hitHeight = (node) => {
          const before = getComputedStyle(node, '::before')
          const reach = (side) => (before.content !== 'none' && before.position === 'absolute' ? Math.max(0, -parseFloat(before[side]) || 0) : 0)
          return box(node).height + reach('top') + reach('bottom')
        }
        const pressedOf = (node) => node.getAttribute('aria-pressed') === 'true'
        const slider = (root) => root.querySelector('.sheet-slider')
        const sliderName = (root) => slider(root)?.querySelector('.slider-name')?.textContent.trim().replace(/:$/, '') ?? null
        const fx = el.querySelector('.mobile-effects')
        const color = el.querySelector('.mobile-color')
        const cam = el.querySelector('.mobile-camera')
        const effects = fx && (() => {
          const buttons = [...fx.querySelectorAll('[data-menu-effect]')]
          const grid = fx.querySelector('.mobile-effects__grid')
          const auto = fx.querySelector('.auto-switch-button')
          return {
            dial: Math.round(box(fx.querySelector('.kaleidoscope-dial')).width),
            dialChips: fx.querySelectorAll('.effect-chip').length,
            count: fx.querySelector('[data-kaleidoscope-count]')?.textContent ?? null,
            modes: [...fx.querySelectorAll('[data-kaleidoscope-mode]')].map(pressedOf),
            modeHeight: Math.round(Math.min(...[...fx.querySelectorAll('[data-kaleidoscope-mode]')].map((node) => box(node).height))),
            modeTarget: Math.round(Math.min(...[...fx.querySelectorAll('[data-kaleidoscope-mode]')].map(hitHeight))),
            buttons: buttons.map((node) => node.dataset.menuEffect),
            pressed: Object.fromEntries(buttons.map((node) => [node.dataset.menuEffect, pressedOf(node)])),
            looks: Object.fromEntries(buttons.map((node) => [node.dataset.menuEffect, node.dataset.look])),
            columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
            // offsetTop, not the box: a beat's pulse scales a button for a moment.
            rows: new Set(buttons.map((node) => node.offsetTop)).size,
            minTarget: Math.round(Math.min(...buttons.map((node) => Math.min(box(node).width, box(node).height)))),
            labelSize: getComputedStyle(fx.querySelector('.mobile-effect__name')).fontSize,
            labelsOneLine: [...fx.querySelectorAll('.mobile-effect__name')].every((node) => box(node).height <= 14),
            autoOn: auto ? pressedOf(auto) : null,
            autoWide: auto ? box(auto).width >= box(fx).width - 2 : null,
            autoHeight: auto ? Math.round(box(auto).height) : null,
            autoTarget: auto ? Math.round(hitHeight(auto)) : null,
            autoLast: auto ? box(auto).top > box(grid).bottom : null,
          }
        })()
        const colorTab = color && (() => {
          const row = color.querySelector('.palette-row')
          return {
            tiles: [...color.querySelectorAll('[data-palette]')].map((node) => node.dataset.palette),
            tile: color.querySelector('[data-palette][aria-pressed="true"]')?.dataset.palette ?? null,
            tileHeight: Math.round(box(color.querySelector('[data-palette]')).height),
            rowScrolls: row.scrollWidth > row.clientWidth,
            range: !!color.querySelector('.palette-range__track'),
            buttons: [...color.querySelectorAll('[data-one-slider-item]')].map((node) => node.dataset.oneSliderItem),
            selected: color.querySelector('[data-one-slider-item][aria-selected="true"]')?.dataset.oneSliderItem ?? null,
            sliderName: sliderName(color),
            pills: [...color.querySelectorAll('.mobile-color__pills input')].map((node) => node.name),
            pillHeight: Math.round(Math.min(...[...color.querySelectorAll('.mobile-color__pills label')].map((node) => box(node).height))),
            pillTarget: Math.round(Math.min(...[...color.querySelectorAll('.mobile-color__pills label')].map(hitHeight))),
            rangeHeight: Math.round(box(color.querySelector('.palette-range__track')).height),
            rangeTarget: Math.round(hitHeight(color.querySelector('.palette-range__track'))),
            order: [...color.children].map((node) => node.className.split(' ')[0]),
          }
        })()
        const camera = cam && (() => {
          const pad = cam.querySelector('.pad')
          return {
            sway: cam.dataset.sway,
            sliders: cam.querySelectorAll('.slider-input').length,
            sliderName: sliderName(cam),
            dials: cam.querySelectorAll('[class*="spin-dial"]').length,
            checkboxes: cam.querySelectorAll('input[type="checkbox"]').length,
            padWidth: pad ? Math.round(box(pad).width) : null,
            padOpacity: Number(getComputedStyle(cam.querySelector('.pad-wrapper')).opacity),
            infoOpacity: Number(getComputedStyle(cam.querySelector('.mobile-camera__info')).opacity),
          }
        })()
        return { effects, color: colorTab, camera }
      })(),
    }
  })(),
  // The account sheet (#367), read on its own: while one sheet slides away the other can already be up.
  account: (() => {
    const el = document.querySelector('.account-sheet')
    if (!el) return null
    const body = el.querySelector('[data-account-sheet]')
    const box = el.getBoundingClientRect()
    return {
      state: el.dataset.bottomSheet,
      account: body?.dataset.accountSheet ?? null,
      view: body?.dataset.accountView ?? null,
      height: Math.round(box.height),
      bottom: Math.round(box.bottom),
      rows: [...el.querySelectorAll('[data-account-row]')].map((node) => node.dataset.accountRow),
      controlsValue: el.querySelector('[data-account-row="controls"] .account-row__value')?.textContent ?? null,
      modes: Object.fromEntries([...el.querySelectorAll('[data-controls-mode]')].map((node) => [node.dataset.controlsMode, node.getAttribute('aria-checked') === 'true'])),
      signIn: !!el.querySelector('.account-signin'),
      title: el.querySelector('.sheet-page-title')?.textContent ?? null,
    }
  })(),
  menuSheet: document.querySelector('.menu-sheet')?.dataset.bottomSheet ?? null,
  storedMode: localStorage.getItem('onScreenControls'),
  config: {
    family: window.config.fractal.family.value,
    tour: window.config.fractal.tour.value,
    orbit: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((key) => [key, window.config.orbit[key].value])),
    particle: Object.fromEntries(['particlesPerLayer', 'particleSize', 'layers', 'levels'].map((key) => [key, window.config.particle[key].value])),
    sprites: window.config.particle.sprites.value.length,
    logo: Object.fromEntries(['threeD', 'lean', 'type', 'size', 'spinSpeed', 'shake'].map((key) => [key, window.config.logo[key].value])),
    clips: window.config.video.clips,
    kaleidoscopeCount: window.config.effects.kaleidoscopeCount.value,
    kaleidoscopeMode: window.config.effects.kaleidoscopeMode.value,
    palette: window.config.color.palette.value[0] ?? null,
    color: Object.fromEntries(['paletteCycles', 'palettePhase', 'saturation', 'paletteReverse', 'paletteHardEdge'].map((key) => [key, window.config.color[key].value])),
    sway: window.config.user.sway.value,
  },
}))()`

// Counts the menu requests (the long-press, the bar's buttons) and the account requests.
const countMenuOpens = (page) => page.evaluate(() => {
  window.__menuOpens = 0
  window.subscribeOpenMenu?.((menuPage) => { window.__menuOpens += 1; window.__menuPage = menuPage ?? null })
  window.__accountOpens = 0
  window.subscribeOpenAccount?.(() => { window.__accountOpens += 1 })
})

// A pointerdown on the dock in its strip (not the canvas, so nothing steers) brings the dock and badge back from their idle fade, or
// restarts the countdown while they show (only a touch on the dock or the badge does).
const wake = (page) => page.evaluate(() => (document.querySelector('.mobile-bar') ?? document)
  .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 20, clientY: window.innerHeight - 4 })))

// The center of the first element matching `selector`, for a touch on it.
const centerOf = (page, selector) => page.evaluate((sel) => {
  // The before screenshot can take longer than the idle fade under software GL, and a faded button takes no touches.
  ;(document.querySelector('.mobile-bar') ?? document).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 20, clientY: window.innerHeight - 4 }))
  const box = document.querySelector(sel).getBoundingClientRect()
  return [box.left + box.width / 2, box.top + box.height / 2]
}, selector)

// Each touch event carries its own timestamp on a clock the scenario advances, so the page sees the intended timing (a 60ms tap,
// 120ms between double-tap taps) even when software GL keeps its main thread busy and the events arrive late. The clock starts
// in the past (see main) so it never runs ahead of real time.
let clockMs = 0
const touch = (cdp, type, points, afterMs = 0) => {
  clockMs += afterMs
  return cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })),
    timestamp: clockMs / 1000,
  })
}

const tap = async (cdp, x, y, holdMs = 60) => {
  await touch(cdp, 'touchStart', [[x, y]])
  await sleep(holdMs)
  await touch(cdp, 'touchEnd', [], holdMs)
}

// Moves 1 or 2 fingers from `from` to `to` (arrays of [x, y]) in `steps` moves.
const drag = async (cdp, from, to, steps = 16, stepMs = 16) => {
  await touch(cdp, 'touchStart', from)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await touch(cdp, 'touchMove', from.map(([x, y], k) => [x + (to[k][0] - x) * t, y + (to[k][1] - y) * t]), stepMs)
    await sleep(stepMs)
  }
  await touch(cdp, 'touchEnd', [], stepMs)
}

const twist = async (cdp, center, radius, fromRad, toRad, steps = 16) => {
  const at = (rad) => [[center[0] - radius * Math.cos(rad), center[1] - radius * Math.sin(rad)], [center[0] + radius * Math.cos(rad), center[1] + radius * Math.sin(rad)]]
  await touch(cdp, 'touchStart', at(fromRad))
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', at(fromRad + (toRad - fromRad) * (i / steps)), 16)
    await sleep(16)
  }
  await touch(cdp, 'touchEnd', [], 16)
}

// Puts 1 or 2 fingers down and moves them from `from` to `to`, then leaves them on the glass (lift with `lift`).
const press = async (cdp, from, to, steps = 12, stepMs = 16) => {
  await touch(cdp, 'touchStart', from)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await touch(cdp, 'touchMove', from.map(([x, y], k) => [x + (to[k][0] - x) * t, y + (to[k][1] - y) * t]), stepMs)
    await sleep(stepMs)
  }
}
const lift = (cdp) => touch(cdp, 'touchEnd', [], 16)

// Reads the page and saves a screenshot while the gesture is still on (straight through CDP: a Playwright capture waits for a
// quiet frame, which software GL may not give before the readout fades).
const snap = async (cdp, page, name) => {
  await sleep(250)
  const mid = await page.evaluate(READ)
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(outDir, `${name}-mid.png`), Buffer.from(data, 'base64'))
  return mid
}

// Top frame only: an init script also runs in each same-origin iframe the page adds later, which would put the mode back.
const storedMode = (mode) => (ctx) => ctx.addInitScript((m) => { if (window === window.top) localStorage.setItem('onScreenControls', m) }, mode)

const W = DEVICE.viewport.width
const H = DEVICE.viewport.height
const C = [W / 2, H / 2]
// The default stack, front first, as the dock and the Layers tab list it.
const STACK = ['logo', 'orbit', 'fractal', 'video']

// Each scenario: what it does, and which of the read values it may change (the rest must stay put). `init(ctx)` runs before the
// page loads (an init script), `prepare(page)` after, and `run(cdp, page)` does the touches; whatever it returns is passed to
// `expect(before, after, mid)` as `mid` (the readout scenarios read the page while the fingers are still down).
const SCENARIOS = {
  steer: {
    changes: ['camera'],
    run: async (cdp) => { await tap(cdp, W * 0.2, H * 0.25) },
  },
  'steer-drag': {
    // Starts off the logo (which sits in the middle), so it steers; one that starts on it moves the logo (logo-drag).
    changes: ['camera'],
    run: async (cdp) => { await drag(cdp, [[W * 0.15, H * 0.85]], [[W * 0.85, H * 0.95]]) },
  },
  'long-press': {
    // A press held past a tap's length never steers, and opens the menu once.
    changes: [],
    prepare: countMenuOpens,
    run: async (cdp) => { await tap(cdp, W * 0.8, H * 0.2, 950) },
    expect: (before, after) => after.menuOpens === 1,
  },
  'long-press-ring': {
    // Screenshot mid-hold shows the ring partly filled around the finger (compare docs/mobile-design/NoneSwipe.html).
    changes: [],
    prepare: countMenuOpens,
    run: async (cdp, page) => {
      await touch(cdp, 'touchStart', [C])
      // Under software GL a capture takes longer than the hold, so the ring's animations are frozen half-filled and the frame is
      // captured straight through CDP, before the menu opens and the ring goes.
      await page.evaluate(() => document.getAnimations().forEach((a) => { if (a.animationName?.startsWith('long-press-ring')) { a.pause(); a.currentTime = 450 } }))
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(path.join(outDir, 'long-press-ring-mid.png'), Buffer.from(data, 'base64'))
      await sleep(600)
      await touch(cdp, 'touchEnd', [], 750)
    },
    expect: (before, after) => after.menuOpens === 1,
  },
  'long-press-moved': {
    // A hold that drags past the slop steers instead and never opens the menu.
    changes: ['camera'],
    prepare: countMenuOpens,
    // The first move is sent right behind the press (not awaited in between): software GL takes ~0.5s per event here, so an
    // awaited first move would land after the hold time even though the scenario's own clock says 20ms.
    run: async (cdp) => {
      const from = [W * 0.3, H * 0.3]
      const to = [W * 0.7, H * 0.6]
      await Promise.all([touch(cdp, 'touchStart', [from]), touch(cdp, 'touchMove', [[from[0] + 30, from[1] + 30]], 20)])
      for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [[from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]], 20)
      await touch(cdp, 'touchEnd', [], 20)
    },
    expect: (before, after) => after.menuOpens === 0,
  },
  'long-press-two-finger': {
    // A second finger cancels the long-press: a slow two-finger hold opens nothing and changes nothing.
    changes: [],
    prepare: countMenuOpens,
    // Both contacts are sent together (like long-press-moved): under software GL an awaited first touch can let the hold time pass
    // before the second finger arrives.
    run: async (cdp) => {
      await Promise.all([touch(cdp, 'touchStart', [[C[0] - 60, C[1]]]), touch(cdp, 'touchStart', [[C[0] - 60, C[1]], [C[0] + 60, C[1]]], 40)])
      await sleep(950)
      await touch(cdp, 'touchEnd', [], 950)
    },
    expect: (before, after) => after.menuOpens === 0,
  },
  'tap-no-menu': {
    changes: ['camera'],
    prepare: countMenuOpens,
    run: async (cdp) => { await tap(cdp, W * 0.2, H * 0.25) },
    expect: (before, after) => after.menuOpens === 0,
  },
  ...Object.fromEntries(['limited', 'none'].map((mode) => [`long-press-${mode}`, {
    // The mode comes from this browser's stored mode before sign-in resolves; the long-press works the same in it.
    changes: [],
    init: (ctx) => ctx.addInitScript((m) => localStorage.setItem('onScreenControls', m), mode),
    prepare: countMenuOpens,
    run: async (cdp) => { await tap(cdp, W * 0.5, H * 0.4, 950) },
    expect: (before, after) => before.controlsMode === mode && after.menuOpens === 1,
  }])),
  speed: {
    changes: ['speed'],
    run: async (cdp) => { await drag(cdp, [[C[0] - 60, H * 0.7], [C[0] + 60, H * 0.7]], [[C[0] - 60, H * 0.35], [C[0] + 60, H * 0.35]]) },
  },
  scale: {
    changes: ['scaleFactor'],
    run: async (cdp) => { await drag(cdp, [[C[0] - 40, C[1]], [C[0] + 40, C[1]]], [[C[0] - 140, C[1]], [C[0] + 140, C[1]]]) },
  },
  rotation: {
    changes: ['rotationSpeed'],
    run: async (cdp) => { await twist(cdp, C, 90, 0, 0.9) },
  },
  'logo-drag': {
    // A drag that starts on the logo moves it 1:1 with the finger and does not steer (input/logoDrag.ts). The logo sits at the
    // middle by default; the press lands on its center, wherever it is.
    changes: ['logo'],
    run: async (cdp, page, start) => { await drag(cdp, [[start.logo.x * W, start.logo.y * H]], [[start.logo.x * W + 60, start.logo.y * H + 80]]) },
    expect: (before, after) => Math.abs(after.logo.x - before.logo.x - 60 / W) < 0.01 && Math.abs(after.logo.y - before.logo.y - 80 / H) < 0.01,
  },
  'logo-long-press': {
    // A long-press on the logo, held still, opens the menu on the Logo page and leaves the logo where it was.
    changes: [],
    prepare: countMenuOpens,
    run: async (cdp, page, start) => {
      await tap(cdp, start.logo.x * W, start.logo.y * H, 950)
      await sleep(400)
      return page.evaluate(() => ({ menuOpens: window.__menuOpens, menuPage: window.__menuPage }))
    },
    expect: (before, after, mid) => mid.menuOpens === 1 && mid.menuPage === 'logo',
  },
  'logo-drag-hold': {
    // A slow drag on the logo, held well past the long-press time, moves it and never opens the menu (the drag cancels the
    // long-press when it takes the finger, since the finger's moves no longer reach the canvas).
    changes: ['logo'],
    prepare: countMenuOpens,
    run: async (cdp, page, start) => {
      const from = [start.logo.x * W, start.logo.y * H]
      await touch(cdp, 'touchStart', [from])
      await sleep(80)
      await touch(cdp, 'touchMove', [[from[0] + 30, from[1] + 30]], 80)
      await sleep(1400)
      await touch(cdp, 'touchMove', [[from[0] + 40, from[1] + 50]], 1400)
      await touch(cdp, 'touchEnd', [], 40)
      await sleep(300)
      return { menuOpens: await page.evaluate(() => window.__menuOpens) }
    },
    expect: (before, after, mid) => mid.menuOpens === 0 && after.logo.x > before.logo.x,
  },
  'double-tap': {
    // On the logo, which only takes a press that moves past a tap's slop, so taps on it still reach the gestures.
    // Speed and rotation go back to the preset (set off it first); scale and steering stay.
    changes: ['speed', 'rotationSpeed'],
    prepare: async (page) => { await page.evaluate(() => { window.updateConfigItem('user', 'speed', 9); window.updateConfigItem('user', 'rotationSpeed', -6) }) },
    run: async (cdp) => { await tap(cdp, C[0], C[1]); clockMs += 120; await tap(cdp, C[0], C[1]) },
    expect: (before, after) => after.speed !== 9 && after.rotationSpeed !== -6,
  },
  // Gesture readouts (`#362`): `run` returns the reading taken mid-gesture, and `expect` gets it as `mid`. Compare the `-mid.png`
  // screenshots with docs/mobile-design (Speed, Pinch, Spin, Steer, Reset for Full; LimitedSpeed, LimitedSpin for Limited).
  ...readoutScenarios(),
  // The shell's bar and badge (`#363`). Compare the screenshots with docs/mobile-design/TopC.html (at rest), EffectIcons.html (the
  // icons on and off) and TopCGesture.html (bar away, badge dimmed, mid-gesture).
  ...shellScenarios(),
  ...stackScenarios(),
  // The menu sheet (`#364`). Compare the screenshots with docs/mobile-design/MenuHalf.html (Layers tab) and MenuLimited.html
  // (opened in Limited, badge back). The Presets and Audio tabs have no design.
  ...sheetScenarios(),
  // The layer pages (`#365`). Compare the screenshots with docs/mobile-design/MenuLayerDetail.html (Fractal Type), FractalShape.html,
  // OrbitShape.html, OrbitParticles.html, OrbitSprites.html and LogoLook.html. Logo Motion, Logo Pad and Video have no design.
  ...layerPageScenarios(),
  // The Effects, Color and Camera tabs (`#366`). Compare the screenshots with docs/mobile-design/MenuFull.html (Effects),
  // ColorTab.html and CameraTab.html.
  ...menuTabScenarios(),
  // The account sheet (`#367`). Compare the screenshots with docs/mobile-design/AccountGuest.html (signed out),
  // AccountSheet.html (signed in, which needs a real Clerk key) and UIMode.html (the picker).
  ...accountScenarios(),
  // The sound hint (`#368`): with the microphone refused, the hint's text shows near the top, then the mute icon, on mobile as part of
  // the dock: a round button just above its top-left edge, only while the dock shows (not faded, not under a sheet). A real touch on
  // the icon reaches its button (a click on it, not swallowed by the shell's wake tap) and asks for the microphone again; a refusal
  // that fast reads as blocked and brings back the blocked text. Screenshots: `sound-icon-dock-mid.png` (the dock with the icon),
  // `sound-hint-text-mid.png` (the blocked text) and `sound-icon-menu-mid.png` (the menu open, no icon).
  'sound-icon-tap': {
    changes: [],
    init: async (ctx) => {
      await ctx.addInitScript(() => {
        window.__gum = 0
        navigator.mediaDevices.getUserMedia = () => {
          window.__gum += 1
          return Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
        }
      })
    },
    run: async (cdp, page) => {
      const soundState = () => page.evaluate(() => {
        const icon = document.querySelector('[data-sound-hint="icon"]')
        const text = document.querySelector('[data-sound-hint="text"]')
        const bar = document.querySelector('[data-mobile-bar]')
        const box = icon?.getBoundingClientRect()
        const hit = box ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('[data-sound-hint]') === icon : false
        const layer = document.querySelector('[data-layer]')?.getBoundingClientRect()
        return {
          gum: window.__gum, text: text?.textContent ?? null, icon: box ? { top: box.top, bottom: box.bottom, left: box.left, width: box.width, height: box.height } : null,
          hit, inDock: !!icon?.closest('.mobile-bar'), barTop: bar ? bar.getBoundingClientRect().top : null, layerWidth: layer?.width ?? null,
          iconClicks: window.__iconClicks ?? 0, bar: bar?.dataset.mobileBar ?? null,
          sheet: !!document.querySelector('[data-bottom-sheet="open"]'),
        }
      })
      // The load-time text may have shrunk already under software GL.
      const textShown = await soundState()
      await page.waitForFunction(() => !document.querySelector('[data-sound-hint="text"]'), null, { timeout: 10000 })
      await wake(page)
      await page.waitForSelector('[data-sound-hint="icon"]', { timeout: 10000 })
      await page.evaluate(() => {
        window.__iconClicks = 0
        document.querySelector('[data-sound-hint="icon"]')?.addEventListener('click', () => { window.__iconClicks += 1 })
      })
      const dock = await soundState()
      const dockShot = await snap(cdp, page, 'sound-icon-dock')
      if (dock.icon) await tap(cdp, dock.icon.left + dock.icon.width / 2, dock.icon.top + dock.icon.height / 2)
      await sleep(800)
      const pressed = await soundState()
      const hint = await snap(cdp, page, 'sound-hint-text')
      await wake(page)
      await openSheet(cdp, page)
      const menu = await snap(cdp, page, 'sound-icon-menu')
      const open = await soundState()
      return { hint, menu, dockShot, textShown, dock, pressed, open }
    },
    expect: (before, after, mid) => {
      console.log('  sound-icon-tap', JSON.stringify({ textShown: mid.textShown, dock: mid.dock, pressed: mid.pressed, open: mid.open }))
      const { textShown, dock, pressed, open } = mid
      return (textShown.text === null || textShown.text === 'Tap to start sound')
        && dock.bar === 'shown' && dock.icon !== null && dock.inDock && dock.hit && dock.icon.width >= 40 && dock.icon.width <= 44
        && dock.icon.bottom <= dock.barTop && dock.icon.left < 40 && dock.layerWidth >= 44
        && pressed.iconClicks === 1 && pressed.gum > dock.gum && (pressed.text ?? '').startsWith('Microphone blocked.')
        && open.sheet && open.icon === null
    },
  },
  // Blocked, then the site's setting reset to ask (the Permissions API's onchange, 'denied' to 'prompt'): the tap text comes back,
  // and a press on it asks for the microphone. A tap on the visual never asks.
  'sound-unblocked-hint': {
    changes: ['camera'],
    init: async (ctx) => {
      await ctx.addInitScript(() => {
        window.__gum = 0
        const status = { state: 'denied', onchange: null }
        window.__micPermission = status
        const query = navigator.permissions.query.bind(navigator.permissions)
        navigator.permissions.query = (descriptor) => (descriptor?.name === 'microphone' ? Promise.resolve(status) : query(descriptor))
        navigator.mediaDevices.getUserMedia = () => {
          window.__gum += 1
          return Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
        }
      })
    },
    run: async (cdp, page) => {
      const state = () => page.evaluate(() => ({ gum: window.__gum, text: document.querySelector('[data-sound-hint="text"]')?.textContent ?? null }))
      await page.waitForFunction(() => window.__gum > 0, null, { timeout: 10000 })
      await sleep(500)
      const blocked = await state()
      await tap(cdp, W * 0.2, H * 0.3)
      await sleep(500)
      const steered = await state()
      await page.evaluate(() => {
        window.__micPermission.state = 'prompt'
        window.__micPermission.onchange?.(new Event('change'))
      })
      await sleep(400)
      const reset = await state()
      const shot = await snap(cdp, page, 'sound-unblocked-hint')
      const box = await page.evaluate(() => {
        const r = document.querySelector('[data-sound-hint="text"]')?.getBoundingClientRect()
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
      })
      if (box) await tap(cdp, box.x, box.y)
      await sleep(600)
      return { blocked, steered, reset, shot, pressed: await state() }
    },
    expect: (before, after, mid) => {
      console.log('  sound-unblocked-hint', JSON.stringify({ blocked: mid.blocked, steered: mid.steered, reset: mid.reset, pressed: mid.pressed }))
      return mid.steered.gum === mid.blocked.gum && mid.reset.text === 'Tap to start sound' && mid.pressed.gum > mid.reset.gum
    },
  },
  // No screen of the menu or the account sheet scrolls on an iPhone 13 (the sheet is 374px): every tab, layer page, sub-tab and
  // one-slider setting, and the account views. A preset list may scroll (it shows a fade while more is below); nothing else may. The
  // Plan view, for a free, a Lucid, a Third Eye and a billing-less account, shows all three tiers at once, marks the current one, and
  // offers an upgrade on each tier above it (none for Third Eye or without billing) and Manage billing to a subscriber.
  'sheet-fit': {
    changes: [],
    init: async (ctx) => { await fakeClerk(true)(ctx); await mockApi(true)(ctx) },
    run: async (cdp, page) => ({ screens: await sheetFitScreens(page) }),
    expect: (before, after, mid) => sheetFits(mid.screens),
  },
  // Signed out: the account sheet's pitch, sign-in button and controls row.
  'sheet-fit-guest': {
    changes: [],
    init: async (ctx) => { await fakeClerk(false)(ctx); await mockApi(false)(ctx) },
    run: async (cdp, page) => ({ screens: await sheetFitScreens(page, { menu: false }) }),
    expect: (before, after, mid) => sheetFits(mid.screens) && 'account:guest' in mid.screens,
  },
}

// Opens the sheet with the bar's menu button and waits for it to slide in (and its tab row's fades to ease in), so a touch
// that follows lands where the sheet rests. Under software GL the first opening (on Presets, the heaviest tab to mount) can
// outlast a fixed wait, so it also waits for the sheet to sit on the screen's bottom edge.
const openSheet = async (cdp, page) => {
  const [x, y] = await centerOf(page, '[aria-label="Open menu"]')
  await tap(cdp, x, y)
  await sleep(500)
  await page.evaluate(() => {
    const sheet = document.querySelector('[data-bottom-sheet]')
    // Finite ones only: a looping spinner would never finish.
    const finite = sheet ? sheet.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity) : []
    return Promise.all(finite.map((a) => a.finished.catch(() => null)))
  })
  await page.waitForFunction(() => {
    const sheet = document.querySelector('[data-bottom-sheet="open"]')
    return sheet && Math.round(sheet.getBoundingClientRect().bottom) === window.innerHeight
  }, null, { timeout: 3000 }).catch(() => {})
}

// Opens the sheet with the menu button (on Presets on a fresh page) and switches to the Layers tab.
const openLayersTab = async (cdp, page) => {
  await openSheet(cdp, page)
  await tapVisible(cdp, page, '[data-menu-tab="layers"]')
}

// A tap on the visible part of an element (a pill can run off either edge of its row), scrolled into view first when the
// sheet's body scrolls on a short phone.
const tapVisible = async (cdp, page, selector) => {
  const [x, y] = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const box = el.getBoundingClientRect()
    const left = Math.max(box.left, 2)
    const right = Math.min(box.right, window.innerWidth - 2)
    return [(left + right) / 2, box.top + box.height / 2]
  }, selector)
  await tap(cdp, x, y)
  await sleep(500)
}

function sheetScenarios() {
  const scenarios = {}
  const sheetHeight = () => Math.round(Math.min(374, H * 0.6))
  const isLayersTab = (sheet) => sheet?.state === 'open' && sheet.page === 'layers' && sheet.tab === 'layers' && sheet.rows.join() === STACK.join()
  const isPresetsTab = (sheet) => sheet?.state === 'open' && sheet.page === 'presets' && sheet.tab === 'presets'
  // The menu button opens the sheet on Presets the first time, at the fixed height, on the screen's bottom edge; the gestures pause meanwhile.
  scenarios['sheet-open-button'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => { await openSheet(cdp, page); return snap(cdp, page, 'sheet-open-button') },
    expect: (before, after, mid) => before.sheet === null && isPresetsTab(mid.sheet) && mid.sheet.height === sheetHeight()
      && mid.sheet.bottom === H && mid.sheet.pillInView && after.sheet?.state === 'open',
  }
  // The long-press on the visual opens it on Presets too the first time.
  scenarios['sheet-open-long-press'] = {
    changes: [],
    run: async (cdp, page) => { await tap(cdp, W * 0.5, H * 0.2, 950); await sleep(500); return snap(cdp, page, 'sheet-open-long-press') },
    expect: (before, after, mid) => isPresetsTab(mid.sheet),
  }
  // Closed with a tap on the visual, the sheet reopens on the tab it was left on, by the menu button and by the long-press.
  scenarios['sheet-reopen-tab'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openSheet(cdp, page)
      await tapVisible(cdp, page, '[data-menu-tab="audio"]')
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(600)
      const closed = await page.evaluate(READ)
      await openSheet(cdp, page)
      const button = await page.evaluate(READ)
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(600)
      await tap(cdp, W * 0.5, H * 0.2, 950)
      await sleep(500)
      return { closed, button, longPress: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => mid.closed.sheet === null && mid.button.sheet?.tab === 'audio' && mid.button.sheet.pillInView
      && mid.longPress.sheet?.state === 'open' && mid.longPress.sheet.tab === 'audio',
  }
  // A layer button's long-press lands on that layer's page; the back button returns to the Layers tab.
  scenarios['sheet-open-layer-page'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      const [x, y] = await centerOf(page, '[data-layer="orbit"]')
      await tap(cdp, x, y, 950)
      await sleep(500)
      const onPage = await snap(cdp, page, 'sheet-open-layer-page')
      await tapVisible(cdp, page, '.sheet-back')
      return { onPage, back: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => mid.onPage.sheet?.page === 'orbit' && mid.onPage.sheet.back && mid.onPage.sheet.tab === null
      && mid.onPage.ui.layers.orbit === before.ui.layers.orbit && isLayersTab(mid.back.sheet),
  }
  // Each pill switches the tab and ends fully in view, the last one too (it starts cut off by the screen's edge).
  scenarios['sheet-tabs'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openSheet(cdp, page)
      const seen = []
      for (const tab of ['presets', 'color', 'effects', 'audio', 'camera', 'layers']) {
        await tapVisible(cdp, page, `[data-menu-tab="${tab}"]`)
        const read = tab === 'presets' || tab === 'audio' || tab === 'camera' ? await snap(cdp, page, `sheet-tab-${tab}`) : await page.evaluate(READ)
        seen.push({ tab, sheet: read.sheet })
      }
      return seen
    },
    expect: (before, after, mid) => mid.every(({ tab, sheet }) => sheet?.tab === tab && sheet.page === tab && sheet.pillInView && sheet.height === sheetHeight()),
  }
  // The tab row stays inside the sheet. A fade shows on the right at the start, on the left once a swipe reaches the end, and on
  // neither side past an end; the fades take no touches.
  scenarios['sheet-tab-fades'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      // A fade eases in and out over 0.15s, which can take seconds of frames under software GL; read once it has finished.
      const settle = () => page.evaluate(() => Promise.all(document.querySelector('.scroll-fades').getAnimations({ subtree: true }).map((a) => a.finished)))
      await openSheet(cdp, page)
      await settle()
      const start = await snap(cdp, page, 'sheet-tab-fades-start')
      const rowBox = () => page.evaluate(() => {
        const box = document.querySelector('.sheet-pills').getBoundingClientRect()
        return [box.left, box.right, box.top + box.height / 2]
      })
      // A swipe left well past the end (the row is much less than a screen wider than its box).
      const [left, right, y] = await rowBox()
      await drag(cdp, [[right - 10, y]], [[left + 10, y]], 12, 16)
      await sleep(800)
      await settle()
      const end = await snap(cdp, page, 'sheet-tab-fades-end')
      await drag(cdp, [[left + 10, y]], [[right - 10, y]], 12, 16)
      await sleep(800)
      await settle()
      const back = await snap(cdp, page, 'sheet-tab-fades-back')
      // A tap where the right fade is drawn still reaches the pill under it.
      const underFade = await page.evaluate(() => {
        const box = document.querySelector('.sheet-pills').getBoundingClientRect()
        return document.elementFromPoint(box.right - 6, box.top + box.height / 2)?.closest('[data-menu-tab]')?.dataset.menuTab ?? null
      })
      return { start, end, back, underFade }
    },
    expect: (before, after, mid) => {
      const shows = (fade, on) => fade.on === on && (on ? fade.opacity > 0.9 : fade.opacity < 0.1) && fade.pointerEvents === 'none'
      const { start, end, back } = mid
      // A swipe may take the active pill out of view; only selecting a tab brings it back.
      return [start, end, back].every((read) => read.sheet?.state === 'open' && read.sheet.pillRow.inside)
        && start.sheet.pillInView && back.sheet.pillInView
        && start.sheet.pillRow.maxScroll > 0
        && shows(start.sheet.fades.left, false) && shows(start.sheet.fades.right, true)
        && end.sheet.pillRow.scrollLeft >= end.sheet.pillRow.maxScroll - 1 && shows(end.sheet.fades.left, true) && shows(end.sheet.fades.right, false)
        && back.sheet.pillRow.scrollLeft <= 1 && shows(back.sheet.fades.left, false) && shows(back.sheet.fades.right, true)
        && mid.underFade !== null && after.sheet?.state === 'open' && after.sheet.tab === 'presets'
    },
  }
  // The icon in a row toggles its layer, like the bar's button.
  scenarios['sheet-layer-toggle'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      await tapVisible(cdp, page, '[data-menu-layer="logo"] .layer-header__toggle')
      return snap(cdp, page, 'sheet-layer-toggle')
    },
    expect: (before, after, mid) => mid.ui.layers.logo === !before.ui.layers.logo
      && Object.keys(before.ui.layers).every((key) => key === 'logo' || mid.ui.layers[key] === before.ui.layers[key]) && mid.sheet?.state === 'open',
  }
  // The row's arrow opens the layer's page.
  scenarios['sheet-layer-arrow'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      await tapVisible(cdp, page, '[data-menu-layer="fractal"] .menu-layer-row__open')
      return snap(cdp, page, 'sheet-layer-arrow')
    },
    expect: (before, after, mid) => mid.sheet?.page === 'fractal' && mid.sheet.back && mid.ui.layers.fractal === before.ui.layers.fractal,
  }
  // The Video page has Clips | People; on People a tap on a Trail chip picks it, and Length sits under the chips.
  scenarios['sheet-video-people'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      await tapVisible(cdp, page, '[data-menu-layer="video"] .menu-layer-row__open')
      const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-layer-subtab]')].map((el) => el.dataset.layerSubtab))
      await tapVisible(cdp, page, '[data-layer-subtab="people"]')
      await tapVisible(cdp, page, '[data-people-trail="color"]')
      const people = await page.evaluate(() => ({
        trail: window.config.people.trail.value,
        picked: [...document.querySelectorAll('[data-people-trail][aria-pressed="true"]')].map((el) => el.dataset.peopleTrail),
        chips: document.querySelectorAll('[data-people-trail]').length,
        length: !!document.querySelector('[data-people-length] input[type="range"]'),
        // Everything on the page is inside the sheet.
        fits: [...document.querySelectorAll('[data-people-trail], [data-people-length]')].every((el) => {
          const box = el.getBoundingClientRect()
          return box.left >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight
        }),
      }))
      return { ...(await snap(cdp, page, 'sheet-video-people')), tabs, people }
    },
    expect: (before, after, mid) => mid.sheet?.page === 'video' && mid.tabs.join() === 'clips,people' && mid.people.trail === 'color'
      && mid.people.picked.join() === 'color' && mid.people.chips === 4 && mid.people.length && mid.people.fits,
  }
  // A drag down on the sheet's top past 80px closes it; a shorter one lets it spring back.
  for (const [name, distance, closes] of [['sheet-drag-close', 150, true], ['sheet-drag-short', 40, false]]) {
    scenarios[name] = {
      changes: [],
      prepare: wake,
      run: async (cdp, page) => {
        await openSheet(cdp, page)
        const [x, y] = await page.evaluate(() => {
          const box = document.querySelector('.bottom-sheet__handle').getBoundingClientRect()
          return [box.left + box.width / 2, box.top + box.height / 2]
        })
        await drag(cdp, [[x, y]], [[x, y + distance]])
        await sleep(500)
        return page.evaluate(READ)
      },
      // Under software GL the slide-away timer can still be running at the mid read.
      expect: (before, after, mid) => (closes ? (mid.sheet === null || mid.sheet.state === 'closing') && after.sheet === null : mid.sheet?.state === 'open' && mid.sheet.bottom === H),
    }
  }
  // A tap on the visual closes the sheet without steering (the camera stays put).
  scenarios['sheet-tap-visual'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openSheet(cdp, page)
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(500)
      return page.evaluate(READ)
    },
    expect: (before, after, mid) => (mid.sheet === null || mid.sheet.state === 'closing') && after.sheet === null,
  }
  // While the sheet is open the gestures are paused: two fingers on the visual change no speed.
  scenarios['sheet-gestures-paused'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openSheet(cdp, page)
      await drag(cdp, [[C[0] - 60, H * 0.4], [C[0] + 60, H * 0.4]], [[C[0] - 60, H * 0.1], [C[0] + 60, H * 0.1]])
    },
    expect: (before, after) => after.speed === before.speed,
  }
  // In Limited and None there is no bar, so the long-press opens the sheet; the badge comes back while it is open.
  for (const mode of ['limited', 'none']) {
    scenarios[`sheet-${mode}`] = {
      changes: [],
      init: storedMode(mode),
      run: async (cdp, page) => {
        await tap(cdp, W * 0.5, H * 0.2, 950)
        await sleep(500)
        const open = await snap(cdp, page, `sheet-${mode}`)
        await tap(cdp, W * 0.2, H * 0.15)
        await sleep(600)
        return { open, closed: await page.evaluate(READ) }
      },
      expect: (before, after, mid) => before.ui.badge === null && isPresetsTab(mid.open.sheet) && mid.open.ui.badge === 'shown'
        && mid.open.ui.bar === null && mid.closed.sheet === null && mid.closed.ui.badge === null,
    }
  }
  return scenarios
}

// Opens a layer's page with a long-press on its bar button, as the bar does.
// Under software GL the long-press timer can fire late and miss (the flake noted for long-press), so a miss is tried once more.
const openLayerPage = async (cdp, page, layer) => {
  const wasOn = await page.evaluate((key) => window.config.layers.meta[key].enabled.value, layer)
  for (let attempt = 0; attempt < 2; attempt++) {
    const [x, y] = await centerOf(page, `[data-layer="${layer}"]`)
    await tap(cdp, x, y, 950)
    await sleep(600)
    if (await page.evaluate((key) => !!document.querySelector(`[data-layer-page="${key}"]`), layer)) return
    // A miss may have toggled the layer instead: put it back.
    await page.evaluate(([key, on]) => { if (!document.querySelector('[data-bottom-sheet]')) window.setLayerEnabled?.(key, on) }, [layer, wasOn])
  }
}

// Drags a range input's thumb `fraction` of the track to the right (negative: to the left).
const slideBy = async (cdp, page, selector, fraction) => {
  const [x, y, width] = await page.evaluate((sel) => {
    const input = document.querySelector(sel)
    const box = input.getBoundingClientRect()
    const at = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))
    return [box.left + 20 + (box.width - 40) * at, box.top + box.height / 2, box.width - 40]
  }, selector)
  await drag(cdp, [[x, y]], [[Math.max(4, Math.min(W - 4, x + width * fraction)), y]], 12, 20)
  await sleep(400)
}

function layerPageScenarios() {
  const scenarios = {}
  const sheetHeight = () => Math.round(Math.min(374, H * 0.6))
  const read = (page) => page.evaluate(READ)
  const fits = (sheet) => sheet?.state === 'open' && sheet.height === sheetHeight() && sheet.bottom === H
  const sliderSelector = '[data-layer-page] .sheet-slider .slider-input'
  // The Fractal page opens on Type: back, Type | Shape, the header row, the seven types four across. A tap picks a type.
  scenarios['page-fractal-type'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'fractal')
      const shown = await snap(cdp, page, 'page-fractal-type')
      await tapVisible(cdp, page, '.fractal-type:not(.fractal-type--active)')
      return { shown, picked: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.layer === 'fractal' && lp.subTab === 'type' && lp.segments.join() === 'type,shape' && lp.segment === 'type'
        && lp.headerRow && lp.types === 7 && lp.typeColumns === 4 && mid.picked.config.family !== before.config.family
    },
  }
  // Shape: the Morph slider on top, the pad about 140px wide beside Morph | Manual, the named shapes two across. A named shape moves the slider.
  scenarios['page-fractal-shape'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'fractal')
      await tapVisible(cdp, page, '[data-layer-subtab="shape"]')
      const shown = await snap(cdp, page, 'page-fractal-shape')
      await tapVisible(cdp, page, '.shape-pad-compact .shape-pad-chip:nth-child(3)')
      return { shown, picked: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.subTab === 'shape' && lp.segment === 'shape' && lp.sliderName === 'Morph' && Math.abs(lp.padWidth - 140) <= 2
        && lp.chips > 0 && lp.chipColumns === 2 && mid.picked.config.tour !== before.config.tour
    },
  }
  // Orbit Shape: five setting buttons, the first selected; picking Spread puts its slider below, and the slider moves Spread only.
  scenarios['page-orbit-shape'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'orbit')
      const first = await read(page)
      await tapVisible(cdp, page, '[data-one-slider-item="b"]')
      const shown = await snap(cdp, page, 'page-orbit-shape')
      await slideBy(cdp, page, sliderSelector, 0.25)
      return { first, shown, slid: await read(page) }
    },
    expect: (before, after, mid) => {
      const first = mid.first.sheet?.layerPage
      const lp = mid.shown.sheet?.layerPage
      const slid = mid.slid.sheet?.layerPage
      return fits(mid.shown.sheet) && first?.subTab === 'shape' && first.segments.join() === 'shape,particles,sprites' && first.selected === 'a' && first.sliderName === 'Radius'
        && lp.buttons.join() === 'a,b,c,d,e' && lp.selected === 'b' && lp.sliderName === 'Spread'
        && mid.slid.config.orbit.b !== before.config.orbit.b && ['a', 'c', 'd', 'e'].every((key) => mid.slid.config.orbit[key] === before.config.orbit[key])
        && slid.buttonValue === slid.sliderValue
    },
  }
  // Orbit Particles: Count, Size, Layers, Levels, with the load zones painted on the track.
  scenarios['page-orbit-particles'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'orbit')
      await tapVisible(cdp, page, '[data-layer-subtab="particles"]')
      const shown = await snap(cdp, page, 'page-orbit-particles')
      await tapVisible(cdp, page, '[data-one-slider-item="levels"]')
      return { shown, levels: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.subTab === 'particles' && lp.buttons.join() === 'particlesPerLayer,particleSize,layers,levels'
        && lp.selected === 'particlesPerLayer' && lp.sliderName === 'Count' && lp.sliderZoned
        && mid.levels.sheet.layerPage.sliderName === 'Levels' && mid.levels.sheet.layerPage.sliderZoned
    },
  }
  // Pushing Levels into the red holds the slider at the edge and asks first, as on the desktop (Count alone can't reach it).
  scenarios['page-orbit-red-zone'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'orbit')
      await tapVisible(cdp, page, '[data-layer-subtab="particles"]')
      await tapVisible(cdp, page, '[data-one-slider-item="levels"]')
      // Twenty layers first (set here, once the page is open: the heavier scene would slow the long-press past its timing).
      await page.evaluate(() => window.updateConfigItem('particle', 'layers', 20))
      await sleep(2000)
      await slideBy(cdp, page, sliderSelector, 1)
      const asked = await snap(cdp, page, 'page-orbit-red-zone')
      return { asked, modal: await page.evaluate(() => !!document.querySelector('.confirm-modal-card')) }
    },
    expect: (before, after, mid) => mid.modal && mid.asked.config.particle.levels < 20 && mid.asked.config.particle.levels >= before.config.particle.levels,
  }
  // Orbit Sprites: the desktop picker, six tiles across in two rows; a tap adds a built-in to the particle list.
  scenarios['page-orbit-sprites'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'orbit')
      await tapVisible(cdp, page, '[data-layer-subtab="sprites"]')
      const shown = await snap(cdp, page, 'page-orbit-sprites')
      await tapVisible(cdp, page, '.sprite-picker__tile:not(.sprite-picker__tile--selected):not(:disabled)')
      return { shown, picked: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.subTab === 'sprites' && lp.spriteColumns === 6 && lp.spriteTile >= 50
        && (before.config.sprites >= 4 || mid.picked.config.sprites === before.config.sprites + 1)
    },
  }
  // Logo Look: the logo picker (six across) and the 3D, Lean and Zoom pills; a tap on Zoom flips it.
  scenarios['page-logo-look'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'logo')
      const shown = await snap(cdp, page, 'page-logo-look')
      await tapVisible(cdp, page, '[data-layer-page] .config-checkbox-row input[name="zoom"] + label')
      return { shown, flipped: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.subTab === 'look' && lp.segments.join() === 'look,motion,pad' && lp.spriteColumns === 6
        && lp.pills.join() === 'threeD,lean,zoom' && mid.flipped.config.logo.zoom === !before.config.logo.zoom
    },
  }
  // Logo Motion (no design): Size, Spin Speed and Shake as one-slider buttons; Spin Speed is the desktop's dial, which a drag turns
  // without pulling the sheet down.
  scenarios['page-logo-motion'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'logo')
      await tapVisible(cdp, page, '[data-layer-subtab="motion"]')
      await tapVisible(cdp, page, '[data-one-slider-item="spinSpeed"]')
      const shown = await snap(cdp, page, 'page-logo-motion')
      // A drag across the dial that also runs downward turns the speed and leaves the sheet where it is.
      const [x, y] = await centerOf(page, '.sheet-slider .spin-dial')
      await drag(cdp, [[x, y - 22]], [[x + 22, y + 30]], 12, 20)
      await sleep(400)
      return { shown, turned: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.buttons.join() === 'size,spinSpeed,shake' && lp.selected === 'spinSpeed' && lp.sliderName === null
        && lp.dials === 1 && mid.turned.config.logo.spinSpeed !== before.config.logo.spinSpeed && mid.turned.sheet?.state === 'open'
    },
  }
  // Logo Pad (no design): the desktop pad, small enough for the sheet.
  scenarios['page-logo-pad'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'logo')
      await tapVisible(cdp, page, '[data-layer-subtab="pad"]')
      return snap(cdp, page, 'page-logo-pad')
    },
    expect: (before, after, mid) => fits(mid.sheet) && mid.sheet.layerPage?.subTab === 'pad' && mid.sheet.layerPage.padWidth > 0 && mid.sheet.layerPage.padWidth <= 172,
  }
  // Video: one page of cards, no sub-tabs; the live card turns the camera on (the fake camera) and back off, and the clips stay listed.
  scenarios['page-video'] = {
    changes: [],
    init: (ctx) => ctx.grantPermissions(['microphone', 'camera']),
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'video')
      const shown = await snap(cdp, page, 'page-video')
      await tapVisible(cdp, page, '.clip-card--live')
      await sleep(1500)
      const on = await snap(cdp, page, 'page-video-live')
      await tapVisible(cdp, page, '.clip-card--live')
      return { shown, on, off: await read(page) }
    },
    expect: (before, after, mid) => {
      const lp = mid.shown.sheet?.layerPage
      return fits(mid.shown.sheet) && lp?.layer === 'video' && lp.segments.length === 0 && lp.title === 'Video' && lp.camera === null && lp.clips > 0
        && mid.on.config.clips.includes('realtime') && mid.on.sheet.layerPage.camera === 'live'
        && !mid.off.config.clips.includes('realtime') && mid.off.sheet.layerPage.camera === null
    },
  }
  // A blocked camera turns the live card back off and the info line says why.
  scenarios['page-video-blocked'] = {
    changes: [],
    prepare: async (page) => {
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
      })
      await wake(page)
    },
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'video')
      await tapVisible(cdp, page, '.clip-card--live')
      await sleep(800)
      return snap(cdp, page, 'page-video-blocked')
    },
    expect: (before, after, mid) => !mid.config.clips.includes('realtime') && mid.sheet?.layerPage?.camera === 'error' && mid.sheet.layerPage.cameraInfo === 'Camera access was blocked',
  }
  // From the Layers tab's arrow too; after going back the page opens again on the sub-tab it was left on, and another page on its first.
  scenarios['page-from-layers-tab'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      await tapVisible(cdp, page, '[data-menu-layer="orbit"] .menu-layer-row__open')
      await tapVisible(cdp, page, '[data-layer-subtab="sprites"]')
      const sprites = await read(page)
      await tapVisible(cdp, page, '.sheet-back')
      await tapVisible(cdp, page, '[data-menu-layer="orbit"] .menu-layer-row__open')
      const again = await snap(cdp, page, 'page-from-layers-tab')
      await tapVisible(cdp, page, '.sheet-back')
      await tapVisible(cdp, page, '[data-menu-layer="logo"] .menu-layer-row__open')
      return { sprites, again, other: await read(page) }
    },
    expect: (before, after, mid) => mid.sprites.sheet?.layerPage?.subTab === 'sprites' && mid.again.sheet?.layerPage?.subTab === 'sprites'
      && mid.other.sheet?.layerPage?.layer === 'logo' && mid.other.sheet.layerPage.subTab === 'image',
  }
  // Adjust a setting, tap the visual to look, long-press the visual: the sheet is back on that page, sub-tab and setting, and
  // the menu button lands there too.
  scenarios['page-reopen-setting'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'orbit')
      await tapVisible(cdp, page, '[data-layer-subtab="particles"]')
      await tapVisible(cdp, page, '[data-one-slider-item="particleSize"]')
      await slideBy(cdp, page, sliderSelector, 0.1)
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(600)
      const closed = await read(page)
      await tap(cdp, W * 0.5, H * 0.2, 950)
      await sleep(600)
      const longPress = await snap(cdp, page, 'page-reopen-setting')
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(600)
      await openSheet(cdp, page)
      return { closed, longPress, button: await read(page) }
    },
    expect: (before, after, mid) => {
      const back = (sheet) => sheet?.state === 'open' && sheet.layerPage?.layer === 'orbit' && sheet.layerPage.subTab === 'particles'
        && sheet.layerPage.selected === 'particleSize' && sheet.layerPage.sliderName === 'Size'
      return mid.closed.sheet === null && back(mid.longPress.sheet) && back(mid.button.sheet)
        && mid.closed.config.particle.particleSize !== before.config.particle.particleSize
    },
  }
  // While the logo follows someone (the Third eye) the Logo Pad says so. A tap on it moves nothing and leaves the Third eye on; a drag
  // turns it off, and the stored position stays.
  scenarios['page-logo-following'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'logo')
      await page.evaluate(() => window.updateConfigItem('people', 'thirdEye', true))
      await sleep(400)
      const stored = () => page.evaluate(() => ({ x: window.config.logo.positionX.value, y: window.config.logo.positionY.value, thirdEye: window.config.people.thirdEye.value }))
      // The pad is under the sprites, further down the page.
      await page.evaluate(() => document.querySelector('.layer-page__pad .pad')?.scrollIntoView({ block: 'center' }))
      await sleep(400)
      const pad = await page.evaluate(() => {
        const box = document.querySelector('.layer-page__pad .pad')?.getBoundingClientRect()
        const label = document.querySelector('.layer-page__pad [data-logo-following]')
        const says = label?.getBoundingClientRect()
        return box && {
          left: box.left, top: box.top, width: box.width, height: box.height,
          label: label?.textContent ?? null,
          // The label is on the pad and on the screen, not cut off by the sheet.
          labelFits: !!says && says.width > 0 && says.left >= box.left && says.right <= box.right && says.bottom <= Math.min(box.bottom, window.innerHeight),
        }
      })
      if (!pad) return { pad: null }
      const before = await stored()
      const shown = await snap(cdp, page, 'page-logo-following')
      const spot = [pad.left + pad.width * 0.2, pad.top + pad.height * 0.25]
      await tap(cdp, spot[0], spot[1])
      await sleep(300)
      const tapped = await stored()
      await drag(cdp, [spot], [[spot[0] + pad.width * 0.4, spot[1]]])
      await sleep(400)
      const dragged = await stored()
      const labelAfter = await page.evaluate(() => document.querySelector('.layer-page__pad [data-logo-following]')?.textContent ?? null)
      return { shown, pad, before, tapped, dragged, labelAfter }
    },
    expect: (before, after, mid) => {
      const same = (a, b) => a.x === b.x && a.y === b.y
      return !!mid.pad && mid.pad.label === 'Following a person' && mid.pad.labelFits && mid.before.thirdEye
        && mid.tapped.thirdEye && same(mid.tapped, mid.before)
        && !mid.dragged.thirdEye && same(mid.dragged, mid.before) && mid.labelAfter === null
    },
  }
  // A layer button's long-press onto a page visited before restores its sub-tab and setting, after another tab was in between.
  scenarios['page-reopen-layer-button'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'logo')
      await tapVisible(cdp, page, '[data-layer-subtab="motion"]')
      await tapVisible(cdp, page, '[data-one-slider-item="shake"]')
      await tapVisible(cdp, page, '.sheet-back')
      await tapVisible(cdp, page, '[data-menu-tab="audio"]')
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(600)
      await openLayerPage(cdp, page, 'logo')
      return read(page)
    },
    expect: (before, after, mid) => {
      const lp = mid.sheet?.layerPage
      return mid.sheet?.state === 'open' && lp?.layer === 'logo' && lp.subTab === 'motion' && lp.selected === 'shake' && lp.sliderName === 'Shake'
    },
  }
  // Without the fractal Types (a production build without FEATURE_FLAGS=fractalTypes; a dev build turns every flag on) the Fractal
  // page is Shape alone: the title, no sub-tabs. Skipped (passes) where the flag is on.
  scenarios['page-fractal-flag-off'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayerPage(cdp, page, 'fractal')
      return snap(cdp, page, 'page-fractal-flag-off')
    },
    expect: (before, after, mid) => {
      const lp = mid.sheet?.layerPage
      if (lp?.segments.length === 2) return true
      return fits(mid.sheet) && lp?.subTab === 'shape' && lp.segments.length === 0 && lp.title === 'Fractal' && lp.types === 0 && lp.sliderName === 'Morph'
    },
  }
  return scenarios
}

// Opens the sheet on one of its tabs with the tab's pill.
const openTab = async (cdp, page, tab) => {
  await openSheet(cdp, page)
  await tapVisible(cdp, page, `[data-menu-tab="${tab}"]`)
}

function menuTabScenarios() {
  const scenarios = {}
  const sheetHeight = () => Math.round(Math.min(374, H * 0.6))
  const read = (page) => page.evaluate(READ)
  const fits = (sheet) => sheet?.state === 'open' && sheet.height === sheetHeight() && sheet.bottom === H
  const tabOf = (state, tab) => (state.sheet?.tab === tab ? state.sheet.menuTab[tab] : null)
  const EFFECTS = ['kaleidoscope', 'cyclone', 'wobWob', 'switcheroo', 'colorShift', 'glow', 'shockwave']
  // Effects: the 100px dial (no desktop chips under it) with the mirror count and three 30px mode buttons (44px targets) beside it,
  // then every effect, the kaleidoscope first, six to a row with 44px targets and one-line 10px names, and Auto full width under
  // them as a 24px row with a switch (a 44px target).
  scenarios['tab-effects'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'effects')
      return snap(cdp, page, 'tab-effects')
    },
    expect: (before, after, mid) => {
      const fx = tabOf(mid, 'effects')
      return fits(mid.sheet) && fx?.dial === 100 && fx.dialChips === 0 && fx.count === String(before.config.kaleidoscopeCount)
        && fx.modes.length === 3 && fx.modes[before.config.kaleidoscopeMode] === true && fx.modeHeight === 30 && fx.modeTarget >= 44
        && fx.buttons.join() === EFFECTS.join() && fx.columns === 6 && fx.rows === 2 && fx.minTarget >= 44
        && fx.labelSize === '10px' && fx.labelsOneLine && fx.autoWide && fx.autoHeight === 24 && fx.autoTarget >= 44 && fx.autoLast
        && EFFECTS.every((key) => fx.pressed[key] === before.ui.effects[key])
    },
  }
  // A tap on an effect switches it in the config, and its button and the bar's button follow; the kaleidoscope's too.
  scenarios['tab-effects-toggle'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'effects')
      await tapVisible(cdp, page, '[data-menu-effect="switcheroo"]')
      const one = await read(page)
      await tapVisible(cdp, page, '[data-menu-effect="kaleidoscope"]')
      const two = await snap(cdp, page, 'tab-effects-toggle')
      // The bar is hidden under the sheet: close it to see the bar's button.
      await tap(cdp, W * 0.5, H * 0.2)
      await sleep(600)
      return { one, two, closed: await read(page) }
    },
    expect: (before, after, mid) => {
      const one = tabOf(mid.one, 'effects')
      const two = tabOf(mid.two, 'effects')
      return mid.one.ui.effects.switcheroo === !before.ui.effects.switcheroo && one?.pressed.switcheroo === mid.one.ui.effects.switcheroo
        && mid.one.ui.effects.kaleidoscope === before.ui.effects.kaleidoscope
        && mid.two.ui.effects.kaleidoscope === !before.ui.effects.kaleidoscope && two?.pressed.kaleidoscope === mid.two.ui.effects.kaleidoscope
        && mid.closed.sheet === null && mid.closed.ui.effectButtons.kaleidoscope === mid.two.ui.effects.kaleidoscope
        && ['cyclone', 'wobWob', 'colorShift', 'glow', 'shockwave'].every((key) => mid.two.ui.effects[key] === before.ui.effects[key])
    },
  }
  // The mode buttons pick the mirror mode; a drag round the dial changes the mirror count, and the count beside it follows.
  scenarios['tab-effects-dial'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'effects')
      await tapVisible(cdp, page, '[data-kaleidoscope-mode="1"]')
      const moded = await read(page)
      const [cx, cy, r] = await page.evaluate(() => {
        const box = document.querySelector('.mobile-effects .kaleidoscope-dial').getBoundingClientRect()
        return [box.left + box.width / 2, box.top + box.height / 2, box.width * 0.4]
      })
      // From the top (the fewest mirrors) a quarter of the way round, clockwise.
      await drag(cdp, [[cx, cy - r]], [[cx + r, cy]], 12, 20)
      await sleep(400)
      return { moded, turned: await snap(cdp, page, 'tab-effects-dial') }
    },
    expect: (before, after, mid) => {
      const turned = tabOf(mid.turned, 'effects')
      return mid.moded.config.kaleidoscopeMode === 1 && tabOf(mid.moded, 'effects')?.modes.join() === 'false,true,false'
        && mid.turned.config.kaleidoscopeCount > before.config.kaleidoscopeCount && turned?.count === String(mid.turned.config.kaleidoscopeCount)
    },
  }
  // Auto turns on and off from the bottom of the tab.
  scenarios['tab-effects-auto'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'effects')
      const first = await read(page)
      await tapVisible(cdp, page, '.mobile-effects .auto-switch-button')
      const flipped = await read(page)
      await tapVisible(cdp, page, '.mobile-effects .auto-switch-button')
      return { first, flipped, back: await read(page) }
    },
    expect: (before, after, mid) => {
      const first = tabOf(mid.first, 'effects')?.autoOn
      return typeof first === 'boolean' && tabOf(mid.flipped, 'effects')?.autoOn === !first && tabOf(mid.back, 'effects')?.autoOn === first
    },
  }
  // Color: the palettes as a sideways row of tiles (it scrolls), the 12px range bar, Cycles, Phase and Saturation as one slider
  // (Cycles first), then Reverse and Hard Edge as 38px pills, in that order; the bar and the pills are 44px targets.
  scenarios['tab-color'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'color')
      return snap(cdp, page, 'tab-color')
    },
    expect: (before, after, mid) => {
      const color = tabOf(mid, 'color')
      return fits(mid.sheet) && color?.tiles.length > 6 && color.tile === (before.config.palette ?? color.tiles[0]) && color.rowScrolls && color.tileHeight >= 44
        && color.range && color.buttons.join() === 'paletteCycles,palettePhase,saturation' && color.selected === 'paletteCycles' && color.sliderName === 'Cycles'
        && color.pills.join() === 'paletteReverse,paletteHardEdge' && color.pillHeight === 38 && color.pillTarget >= 44 && color.rangeHeight === 12 && color.rangeTarget >= 44
        && color.order.join() === 'palette-picker,palette-range,one-slider,config-checkbox-row'
    },
  }
  // A palette tile picks the palette; Phase's button puts its slider below and the slider moves Phase only; Reverse flips.
  scenarios['tab-color-change'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'color')
      await tapVisible(cdp, page, '[data-palette]:not([aria-pressed="true"])')
      const picked = await read(page)
      await tapVisible(cdp, page, '[data-one-slider-item="palettePhase"]')
      await slideBy(cdp, page, '.mobile-color .sheet-slider .slider-input', 0.3)
      const slid = await read(page)
      await tapVisible(cdp, page, '.mobile-color__pills input[name="paletteReverse"] + label')
      return { picked, slid, reversed: await snap(cdp, page, 'tab-color-change') }
    },
    expect: (before, after, mid) => {
      const slid = tabOf(mid.slid, 'color')
      const { color } = before.config
      return mid.picked.config.palette !== before.config.palette && tabOf(mid.picked, 'color')?.tile === mid.picked.config.palette
        && slid?.sliderName === 'Phase' && mid.slid.config.color.palettePhase !== color.palettePhase
        && mid.slid.config.color.paletteCycles === color.paletteCycles && mid.slid.config.color.saturation === color.saturation
        && mid.reversed.config.color.paletteReverse === !color.paletteReverse && mid.reversed.config.color.paletteHardEdge === color.paletteHardEdge
    },
  }
  // Camera: Sway as the large slider and the 140px camera pad, nothing else (Speed, Rotation and Scale are gestures, no Reverse
  // Lean). At Sway 0 (the default) the pad and its caption are faded.
  scenarios['tab-camera'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'camera')
      return snap(cdp, page, 'tab-camera')
    },
    expect: (before, after, mid) => {
      const cam = tabOf(mid, 'camera')
      const off = before.config.sway === 0
      return fits(mid.sheet) && cam?.sliders === 1 && cam.sliderName === 'Sway' && cam.dials === 0 && cam.checkboxes === 0 && Math.abs(cam.padWidth - 140) <= 2
        && cam.sway === (off ? 'off' : 'on') && (off ? cam.padOpacity < 0.5 && cam.infoOpacity < 0.5 : cam.padOpacity === 1 && cam.infoOpacity === 1)
    },
  }
  // Raising Sway lights the pad up, and a drag on the pad moves the camera.
  scenarios['tab-camera-pad'] = {
    changes: ['camera'],
    prepare: wake,
    run: async (cdp, page) => {
      await openTab(cdp, page, 'camera')
      await slideBy(cdp, page, '.mobile-camera .sheet-slider .slider-input', 0.4)
      const swayed = await read(page)
      const [x, y, w] = await page.evaluate(() => {
        const box = document.querySelector('.mobile-camera .pad').getBoundingClientRect()
        return [box.left + box.width / 2, box.top + box.height / 2, box.width]
      })
      await drag(cdp, [[x, y]], [[x + w * 0.35, y - w * 0.3]], 12, 20)
      await sleep(300)
      return { swayed, dragged: await snap(cdp, page, 'tab-camera-pad') }
    },
    expect: (before, after, mid) => {
      const cam = tabOf(mid.swayed, 'camera')
      return mid.swayed.config.sway > 0 && cam?.sway === 'on' && cam.padOpacity === 1 && cam.infoOpacity === 1
    },
  }
  return scenarios
}

// The layer stack on the phone: the dock's layers and +, and the Layers tab's rows, add grid, hold to remove and Undo.
const READ_STACK = `(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, width: r.width, height: r.height } }
  const dock = document.querySelector('.mobile-bar__layers')
  const menu = document.querySelector('.mobile-bar__menu')
  return {
    order: [...window.config.layers.order].reverse(),
    opacity: Object.fromEntries(Object.entries(window.config.layers.meta).map(([key, meta]) => [key, meta.opacity.value])),
    page: document.querySelector('[data-menu-page]')?.dataset.menuPage ?? null,
    total: document.querySelector('[data-layer-total]')?.textContent ?? null,
    rows: Object.fromEntries([...document.querySelectorAll('[data-menu-layer]')].map((el) => [el.dataset.menuLayer, {
      revealed: 'revealed' in el.dataset,
      row: box(el.querySelector('.menu-layer-row')),
      icon: box(el.querySelector('.layer-header__toggle')),
      name: box(el.querySelector('.layer-header__title')),
      remove: el.querySelector('[data-layer-remove]') ? box(el.querySelector('[data-layer-remove]')) : null,
    }])),
    tiles: Object.fromEntries([...document.querySelectorAll('.add-grid [data-add-layer]')].map((el) => [el.dataset.addLayer, !el.disabled])),
    undo: document.querySelector('.layer-undo__bar')?.textContent ?? null,
    dock: dock && {
      scrollLeft: dock.scrollLeft, overflow: dock.scrollWidth - dock.clientWidth, fadeLeft: dock.dataset.fadeLeft, fadeRight: dock.dataset.fadeRight,
      tops: new Set([...dock.children, menu].map((el) => Math.round(el.getBoundingClientRect().top))).size,
      widths: [...dock.children].map((el) => Math.round(el.getBoundingClientRect().width)),
      box: box(dock), menu: box(menu),
    },
  }
})()`

function stackScenarios() {
  const scenarios = {}
  const read = (page) => page.evaluate(READ_STACK)
  const still = (a, b) => Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5
  // The middle of a row's name, away from its buttons.
  const nameOf = (page, layer) => page.evaluate((key) => {
    const box = document.querySelector(`[data-menu-layer="${key}"] .layer-header__name`).getBoundingClientRect()
    return [box.left + box.width / 2, box.top + box.height / 2]
  }, layer)
  const hold = async (cdp, page, layer) => {
    const [x, y] = await nameOf(page, layer)
    await tap(cdp, x, y, 1000)
    await sleep(500)
  }

  for (const [name, width, extra] of [['stack-dock-four', 375, []], ['stack-dock-narrow', 360, []], ['stack-dock-six', 375, ['orbit-2', 'fractal-2']], ['stack-dock-seven', 375, ['orbit-2', 'fractal-2', 'logo-2']]]) {
    // Second instances stand in for the layer types that are not built yet.
    scenarios[name] = {
      changes: [],
      viewport: { width, height: 667 },
      prepare: wake,
      run: async (cdp, page) => {
        await page.evaluate((ids) => ids.forEach((id) => window.setLayerEnabled(id, true)), extra)
        await sleep(400)
        const start = await read(page)
        await snap(cdp, page, `${name}-start`)
        const { left, right, top, height } = start.dock.box
        await drag(cdp, [[right - 20, top + height / 2]], [[left + 10, top + height / 2]], 12, 16)
        await sleep(800)
        await snap(cdp, page, `${name}-end`)
        return { start, end: await read(page) }
      },
      expect: (before, after, { start, end }) => {
        const pinned = same(start.dock.menu, end.dock.menu) && start.dock.menu.right <= width && start.dock.box.right <= start.dock.menu.left
        if (start.dock.tops !== 1 || !pinned || start.dock.widths.some((w) => w < 50) || start.order.length !== 4 + extra.length) return false
        // Nothing toggled by the swipe either.
        if (!same(before.ui.layers, after.ui.layers)) return false
        return extra.length
          ? start.dock.overflow > 0 && start.dock.fadeRight === 'on' && start.dock.fadeLeft === 'off' && end.dock.scrollLeft > 0 && end.dock.fadeLeft === 'on' && end.dock.fadeRight === 'off'
          : start.dock.overflow <= 0 && start.dock.fadeRight === 'off' && end.dock.scrollLeft === 0
      },
    }
  }

  // Holding a row shows Remove at its right end; the icon and name stay put and the opacity is left alone, also by the finger moving on.
  scenarios['stack-hold-remove'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      const start = await read(page)
      const [x, y] = await nameOf(page, 'orbit')
      await touch(cdp, 'touchStart', [[x, y]])
      await sleep(1000)
      await touch(cdp, 'touchMove', [[x + 60, y]], 1000)
      await sleep(100)
      await touch(cdp, 'touchEnd', [], 100)
      await sleep(500)
      const held = await read(page)
      await snap(cdp, page, 'stack-hold-remove')
      const [tx, ty] = await page.evaluate(() => { const r = document.querySelector('.menu-layers__head').getBoundingClientRect(); return [r.left + r.width / 2, r.top + 8] })
      await tap(cdp, tx, ty)
      await sleep(500)
      const closed = await read(page)
      await hold(cdp, page, 'orbit')
      await tapVisible(cdp, page, '[data-layer-remove="orbit"]')
      const removed = await read(page)
      await snap(cdp, page, 'stack-removed')
      await tapVisible(cdp, page, '.layer-undo__button')
      return { start, held, closed, removed, undone: await read(page) }
    },
    expect: (before, after, { start, held, closed, removed, undone }) => {
      const [a, b] = [start.rows.orbit, held.rows.orbit]
      return b.revealed && still(a.icon, b.icon) && still(a.name, b.name) && a.row.left === b.row.left && b.row.right <= b.remove.left && Math.abs(b.remove.height - b.row.height) < 1
        && same(start.opacity, held.opacity) && !Object.entries(held.rows).some(([key, row]) => key !== 'orbit' && row.revealed)
        && !closed.rows.orbit.revealed && same(closed.order, STACK)
        && removed.order.join() === 'logo,fractal,video' && removed.total === '3 layers' && removed.undo?.startsWith('Orbit removed')
        && same(undone.order, STACK) && undone.undo === null && !undone.rows.orbit.revealed
    },
  }
  // A sideways drag sets the opacity and never shows Remove, however slow; an up-and-down one sets nothing.
  scenarios['stack-row-opacity'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      const { rows: { fractal: { row } } } = await read(page)
      const y = row.top + row.height / 2
      const x = row.left + row.width * 0.5
      await drag(cdp, [[x, y]], [[row.left + row.width * 0.3, y]], 12, 100)
      await sleep(300)
      const dragged = await read(page)
      await drag(cdp, [[x, y]], [[x + 8, y - 60]], 12, 16)
      await sleep(300)
      return { dragged, scrolled: await read(page) }
    },
    expect: (before, after, { dragged, scrolled }) => Math.abs(dragged.opacity.fractal - 0.3) < 0.03 && !dragged.rows.fractal.revealed
      && same(dragged.order, STACK) && same(scrolled.opacity, dragged.opacity),
  }
  // Dragging the handle reorders the stack, and leaves the opacity alone.
  scenarios['stack-reorder'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      const start = await read(page)
      const [x, y] = await centerOf(page, '[data-menu-layer="logo"] .layer-handle')
      const step = start.rows.orbit.row.top - start.rows.logo.row.top
      await press(cdp, [[x, y]], [[x, y + step * 2]])
      await sleep(250)
      await snap(cdp, page, 'stack-reorder-held')
      await lift(cdp)
      await sleep(500)
      return { start, dropped: await read(page) }
    },
    expect: (before, after, { start, dropped }) => dropped.order.join() === 'orbit,fractal,logo,video' && Object.keys(dropped.rows).join() === dropped.order.join()
      && same(start.opacity, dropped.opacity) && after.sheet?.state === 'open',
  }
  // × on the layer page goes back to the Layers tab with an Undo; the dock's + opens the grid, and a tile there adds the layer at the
  // front and opens its page. A type in the stack can't be added.
  scenarios['stack-page-remove-and-add'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openLayersTab(cdp, page)
      await tapVisible(cdp, page, '[data-menu-layer="orbit"] .menu-layer-row__open')
      await snap(cdp, page, 'stack-layer-page')
      await tapVisible(cdp, page, '[data-layer-page="orbit"] .layer-header__remove')
      const removed = await read(page)
      await tap(cdp, W * 0.2, H * 0.15)
      await sleep(700)
      const closed = await read(page)
      await snap(cdp, page, 'stack-dock')
      const [x, y] = await centerOf(page, '[data-bar-add]')
      await tap(cdp, x, y)
      await sleep(800)
      const grid = await read(page)
      await snap(cdp, page, 'stack-add-grid')
      await tapVisible(cdp, page, '.add-grid [data-add-layer="logo"]')
      const refused = await read(page)
      await tapVisible(cdp, page, '.add-grid [data-add-layer="orbit"]')
      const added = await read(page)
      await tapVisible(cdp, page, '.sheet-back')
      return { removed, closed, grid, refused, added, back: await read(page) }
    },
    expect: (before, after, { removed, closed, grid, refused, added, back }) => removed.page === 'layers' && removed.undo?.startsWith('Orbit removed')
      && closed.dock.widths.length === 4 && grid.page === 'add' && grid.total === '3 layers'
      && Object.keys(grid.tiles).length === 4 && Object.entries(grid.tiles).every(([key, free]) => free === (key === 'orbit'))
      && refused.page === 'add' && same(refused.order, grid.order)
      && added.page === 'orbit' && added.order.join() === 'orbit,logo,fractal,video' && back.page === 'layers' && back.total === '4 layers',
  }
  return scenarios
}

function shellScenarios() {
  const scenarios = {}
  // The bar and badge replace the sidebar and top bar; signed out the badge is the person outline.
  scenarios['shell-resting'] = {
    changes: [],
    run: async (cdp, page) => { await wake(page); return snap(cdp, page, 'shell-resting') },
    expect: (before, after, mid) => !mid.ui.sidebar && !mid.ui.topbar && mid.ui.bar === 'shown' && mid.ui.badge === 'shown'
      && Object.keys(mid.ui.layerButtons).join() === STACK.join()
      && Object.keys(mid.ui.effectButtons).join() === 'kaleidoscope,wobWob,switcheroo,colorShift,glow,cyclone,shockwave'
      && Object.entries(mid.ui.layerButtons).every(([key, on]) => on === mid.ui.layers[key])
      && Object.entries(mid.ui.effectButtons).every(([key, on]) => on === mid.ui.effects[key]),
  }
  // A tap on a layer button toggles the layer like its hotkey, and the button follows (its category color on, grey off).
  for (const layer of ['fractal', 'orbit', 'logo', 'video']) {
    scenarios[`bar-layer-${layer}`] = {
      changes: [],
      prepare: async (page) => { await countMenuOpens(page); await wake(page) },
      run: async (cdp, page) => {
        const [x, y] = await centerOf(page, `[data-layer="${layer}"]`)
        await tap(cdp, x, y)
        return snap(cdp, page, `bar-layer-${layer}`)
      },
      expect: (before, after, mid) => mid.ui.layers[layer] === !before.ui.layers[layer] && mid.ui.layerButtons[layer] === mid.ui.layers[layer]
        && Object.keys(before.ui.layers).every((key) => key === layer || mid.ui.layers[key] === before.ui.layers[key]) && after.menuOpens === 0,
    }
  }
  // A tap on an effect button toggles that effect, and the button follows (green on).
  for (const effect of ['cyclone', 'wobWob', 'switcheroo', 'colorShift', 'glow', 'shockwave', 'kaleidoscope']) {
    scenarios[`bar-effect-${effect}`] = {
      changes: [],
      prepare: wake,
      run: async (cdp, page) => {
        const [x, y] = await centerOf(page, `[data-effect="${effect}"]`)
        await tap(cdp, x, y)
        return snap(cdp, page, `bar-effect-${effect}`)
      },
      expect: (before, after, mid) => mid.ui.effects[effect] === !before.ui.effects[effect] && mid.ui.effectButtons[effect] === mid.ui.effects[effect]
        && Object.keys(before.ui.effects).every((key) => key === effect || mid.ui.effects[key] === before.ui.effects[key]),
    }
  }
  // Beat-driven effects that are on flash with the beat, the ones off do not (the fake microphone's beeps set off beats); Cyclone never does.
  scenarios['bar-beat-pulse'] = {
    changes: [],
    prepare: async (page) => {
      await page.evaluate(() => {
        ;['cyclone', 'glow', 'wobWob', 'shockwave'].forEach((key) => window.updateConfigItem('effects', key, true))
        ;['colorShift', 'switcheroo'].forEach((key) => window.updateConfigItem('effects', key, false))
        window.__pulsed = new Set()
        window.subscribeBeat?.(() => requestAnimationFrame(() => document.querySelectorAll('[data-effect]').forEach((el) => {
          // Only the flash (a background-color transition is an animation too).
          if (el.getAnimations().some((a) => a.playState === 'running' && !(a instanceof CSSTransition))) window.__pulsed.add(el.dataset.effect)
        })))
      })
      await wake(page)
    },
    run: async (cdp, page) => {
      // Counted from here, after the toggles above have rendered.
      await page.evaluate(() => window.__pulsed.clear())
      // Keep the bar awake while the beats come in.
      for (let i = 0; i < 8; i++) { await wake(page); await sleep(1000) }
      return page.evaluate(() => [...(window.__pulsed ?? [])].sort())
    },
    expect: (before, after, mid) => ['glow', 'shockwave', 'wobWob'].every((key) => mid.includes(key)) && !['cyclone', 'colorShift', 'switcheroo', 'kaleidoscope'].some((key) => mid.includes(key)),
  }
  // The first fade comes 5s after load and later ones 3s after a touch. Once faded, a tap on the visual leaves them faded and
  // steers; only a tap in the bar's strip brings them back, and that tap steers nothing.
  scenarios['bar-idle-fade'] = {
    fadeMs: 3000,
    changes: ['camera'],
    prepare: wake,
    run: async (cdp, page) => {
      await sleep(3600)
      const faded = await snap(cdp, page, 'bar-idle-fade')
      await tap(cdp, W * 0.2, H * 0.25)
      await sleep(400)
      const stillFaded = await page.evaluate(READ)
      await tap(cdp, W * 0.5, H - 30)
      await sleep(400)
      return { faded, stillFaded, back: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => before.ui.bar === 'shown' && mid.faded.ui.bar === 'faded' && mid.faded.ui.badge === 'faded'
      && mid.stillFaded.ui.bar === 'faded' && mid.back.ui.bar === 'shown' && mid.back.ui.badge === 'shown',
  }
  // A touch on the visual never wakes the dock or keeps it up (#380): once faded, a steer tap and a two-finger drag leave it faded (it
  // does not slide off either, which would show it for the length of the slide); while it shows, repeated steer taps don't hold it.
  scenarios['bar-faded-gestures'] = {
    fadeMs: 3000,
    changes: ['camera', 'speed'],
    prepare: wake,
    run: async (cdp, page) => {
      await page.waitForFunction(() => document.querySelector('[data-mobile-bar]')?.dataset.mobileBar === 'faded', null, { timeout: 10000 })
      await tap(cdp, W * 0.2, H * 0.25)
      await sleep(400)
      const afterTap = await page.evaluate(READ)
      await press(cdp, [[C[0] - 60, H * 0.6], [C[0] + 60, H * 0.6]], [[C[0] - 60, H * 0.35], [C[0] + 60, H * 0.35]])
      const during = await snap(cdp, page, 'bar-faded-gestures')
      await lift(cdp)
      await sleep(500)
      return { afterTap, during, afterDrag: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => before.ui.bar === 'shown'
      && [mid.afterTap, mid.during, mid.afterDrag, after].every((r) => r.ui.bar === 'faded' && r.ui.badge === 'faded'),
  }
  scenarios['bar-steer-taps-fade'] = {
    fadeMs: 3000,
    changes: ['camera'],
    prepare: wake,
    run: async (cdp, page) => {
      const startedAt = Date.now()
      const seen = []
      // Steer taps every ~half second for well past the fade time.
      while (Date.now() - startedAt < 5000) {
        await tap(cdp, W * (0.2 + 0.1 * (seen.length % 4)), H * 0.3)
        seen.push(await page.evaluate(() => document.querySelector('[data-mobile-bar]')?.dataset.mobileBar ?? null))
        await sleep(400)
      }
      return { seen, final: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => before.ui.bar === 'shown' && mid.final.ui.bar === 'faded' && mid.final.ui.badge === 'faded',
  }
  // A tap in the faded bar's strip wakes it without steering.
  scenarios['bar-wake-no-steer'] = {
    fadeMs: 3000,
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await sleep(3600)
      await tap(cdp, W * 0.5, H - 30)
      await sleep(400)
      return { back: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => mid.back.ui.bar === 'shown',
  }
  // A tap on a bar button leaves an on/off note just above the bar.
  scenarios['bar-note'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await wake(page)
      const box = await page.evaluate(() => {
        const r = document.querySelector('[data-effect="glow"]').getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
      await tap(cdp, box.x, box.y)
      await sleep(250)
      const shot = await snap(cdp, page, 'bar-note')
      return { shot, note: await page.evaluate(() => document.querySelector('[data-bar-note]')?.textContent ?? null) }
    },
    expect: (before, after, mid) => /^Glow (on|off)$/.test(mid.note ?? ''),
  }
  // Seven effects fit in one row, even on a 320px-wide phone.
  scenarios['bar-effects-fit'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => page.evaluate(() => {
      const row = document.querySelectorAll('.mobile-bar__row')[1]
      const buttons = [...(row?.querySelectorAll('.mobile-bar__button') ?? [])]
      return { count: buttons.length, fits: buttons.every((b) => b.getBoundingClientRect().right <= window.innerWidth && b.getBoundingClientRect().left >= 0) }
    }),
    expect: (before, after, mid) => mid.count === 7 && mid.fits,
  }
  // During a gesture the bar slides away and the badge dims; Full's info line then holds the bar's place.
  scenarios['bar-gesture-away'] = {
    changes: ['speed'],
    prepare: wake,
    run: async (cdp, page) => {
      await press(cdp, [[C[0] - 60, H * 0.6], [C[0] + 60, H * 0.6]], [[C[0] - 60, H * 0.3], [C[0] + 60, H * 0.3]])
      const mid = await snap(cdp, page, 'bar-gesture-away')
      await lift(cdp)
      return mid
    },
    expect: (before, after, mid) => before.ui.bar === 'shown' && mid.ui.bar === 'away' && mid.ui.badge === 'dim',
  }
  // A long-press on a layer button opens the menu on that layer's page and does not toggle the layer.
  scenarios['bar-layer-long-press'] = {
    changes: [],
    prepare: async (page) => { await countMenuOpens(page); await wake(page) },
    run: async (cdp, page) => {
      const [x, y] = await centerOf(page, '[data-layer="orbit"]')
      await tap(cdp, x, y, 950)
    },
    expect: (before, after) => after.menuOpens === 1 && after.menuPage === 'orbit' && after.ui.layers.orbit === before.ui.layers.orbit,
  }
  // A long-press on an effect button opens the menu on the Effects tab and does not toggle the effect.
  scenarios['bar-effect-long-press'] = {
    changes: [],
    prepare: async (page) => { await countMenuOpens(page); await wake(page) },
    run: async (cdp, page) => {
      const [x, y] = await centerOf(page, '[data-effect="glow"]')
      await tap(cdp, x, y, 950)
      await sleep(500)
      return snap(cdp, page, 'bar-effect-long-press')
    },
    expect: (before, after, mid) => after.menuOpens === 1 && after.menuPage === 'effects'
      && mid.sheet?.state === 'open' && mid.sheet.tab === 'effects' && mid.sheet.page === 'effects' && mid.sheet.pillInView
      && Object.keys(before.ui.effects).every((key) => after.ui.effects[key] === before.ui.effects[key]),
  }
  scenarios['bar-menu-button'] = {
    changes: [],
    prepare: async (page) => { await countMenuOpens(page); await wake(page) },
    run: async (cdp, page) => {
      const [x, y] = await centerOf(page, '[aria-label="Open menu"]')
      await tap(cdp, x, y)
    },
    expect: (before, after) => after.menuOpens === 1 && after.menuPage === null,
  }
  scenarios['badge-tap'] = {
    changes: [],
    prepare: async (page) => { await countMenuOpens(page); await wake(page) },
    run: async (cdp, page) => {
      const [x, y] = await centerOf(page, '[data-mobile-badge]')
      await tap(cdp, x, y)
    },
    expect: (before, after) => after.accountOpens === 1 && after.menuOpens === 0,
  }
  // A touch on the faded bar or badge only brings them back: no layer or effect toggles, the camera does not steer, no menu or
  // account sheet opens, and a hold does not open the menu either. The next touch, with them shown, works as usual.
  const where = (page, selector) => page.evaluate((sel) => {
    const box = document.querySelector(sel).getBoundingClientRect()
    return [box.left + box.width / 2, box.top + box.height / 2]
  }, selector)
  for (const [name, selector, holdMs] of [['layer', '[data-layer="fractal"]', 60], ['effect', '[data-effect="glow"]', 60], ['menu', '[aria-label="Open menu"]', 60], ['hold', '[data-layer="orbit"]', 950]]) {
    scenarios[`bar-faded-tap-${name}`] = {
      fadeMs: 3000,
      changes: [],
      prepare: async (page) => { await countMenuOpens(page); await wake(page) },
      run: async (cdp, page) => {
        const [x, y] = await where(page, selector)
        await sleep(3600)
        const faded = await page.evaluate(READ)
        await tap(cdp, x, y, holdMs)
        await sleep(400)
        const woken = await page.evaluate(READ)
        if (name !== 'layer') return { faded, woken }
        // Shown now: the same spot is the layer button again.
        await tap(cdp, x, y)
        await sleep(400)
        return { faded, woken, again: await page.evaluate(READ) }
      },
      expect: (before, after, mid) => mid.faded.ui.bar === 'faded' && mid.woken.ui.bar === 'shown' && mid.woken.ui.badge === 'shown'
        && same(mid.woken.ui.layers, before.ui.layers) && same(mid.woken.ui.effects, before.ui.effects)
        && mid.woken.menuOpens === 0 && mid.woken.sheet === null && mid.woken.gesture === null
        && (name !== 'layer' || mid.again.ui.layers.fractal === !before.ui.layers.fractal),
    }
  }
  scenarios['badge-faded-tap'] = {
    fadeMs: 3000,
    changes: [],
    prepare: async (page) => { await countMenuOpens(page); await wake(page) },
    run: async (cdp, page) => {
      const [x, y] = await where(page, '[data-mobile-badge]')
      await sleep(3600)
      const faded = await page.evaluate(READ)
      await tap(cdp, x, y)
      await sleep(400)
      const woken = await page.evaluate(READ)
      await tap(cdp, x, y)
      await sleep(500)
      return { faded, woken, again: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => mid.faded.ui.badge === 'faded' && mid.woken.ui.badge === 'shown' && mid.woken.accountOpens === 0
      && mid.woken.account === null && mid.again.accountOpens === 1,
  }
  // In Full the bar is hidden, not faint, while the menu or the account sheet is open, and back when it closes.
  scenarios['bar-hidden-under-sheets'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openSheet(cdp, page)
      const menu = await page.evaluate(READ)
      await openAccountSheet(cdp, page)
      const account = await page.evaluate(READ)
      await tap(cdp, W * 0.5, H * 0.2)
      await sleep(600)
      return { menu, account, closed: await page.evaluate(READ) }
    },
    expect: (before, after, mid) => before.ui.bar === 'shown' && mid.menu.sheet?.state === 'open' && mid.menu.ui.bar === null && mid.menu.ui.badge === 'shown'
      && mid.account.account?.state === 'open' && mid.account.ui.bar === null && mid.closed.account === null && mid.closed.ui.bar === 'shown',
  }
  // Limited and None have the bar and badge too, but faded at rest (no wake here, which would bring them up).
  for (const mode of ['limited', 'none']) {
    scenarios[`shell-${mode}`] = {
      changes: [],
      init: storedMode(mode),
      run: async (cdp, page) => snap(cdp, page, `shell-${mode}`),
      expect: (before, after, mid) => !mid.ui.sidebar && !mid.ui.topbar && mid.ui.bar === 'faded' && mid.ui.badge === 'faded',
    }
    // A tap in the bottom strip brings the bar and badge up without steering (the badge's corner does not wake them here, see
    // shellChrome.test.ts). They fade again after the idle time (3s here), and a long-press on the visual still opens the menu.
    scenarios[`bar-wake-${mode}`] = {
      fadeMs: 3000,
      changes: [],
      init: storedMode(mode),
      prepare: countMenuOpens,
      run: async (cdp, page) => {
        await tap(cdp, W * 0.5, H - 30)
        await sleep(400)
        const woken = await snap(cdp, page, `bar-wake-${mode}`)
        await sleep(3600)
        const rested = await page.evaluate(READ)
        await tap(cdp, W * 0.5, H * 0.4, 950)
        await sleep(400)
        return { woken, rested }
      },
      expect: (before, after, mid) => before.controlsMode === mode && before.ui.bar === 'faded' && before.ui.badge === 'faded'
        && mid.woken.ui.bar === 'shown' && mid.woken.ui.badge === 'shown' && mid.woken.gesture === null
        && mid.rested.ui.bar === 'faded' && mid.rested.ui.badge === 'faded' && after.menuOpens === 1,
    }
  }
  return scenarios
}

// Opens the account sheet with the badge and waits for it to slide in.
const openAccountSheet = async (cdp, page) => {
  const [x, y] = await centerOf(page, '[data-mobile-badge]')
  await tap(cdp, x, y)
  await sleep(500)
}

function accountScenarios() {
  const scenarios = {}
  const sheetHeight = () => Math.round(Math.min(374, H * 0.6))
  const read = (page) => page.evaluate(READ)
  const fits = (account) => account?.state === 'open' && account.height === sheetHeight() && account.bottom === H
  // Signed out (a placeholder Clerk key) or before Clerk loads: the sheet still has the On-screen controls row.
  const guestOrLoading = (account) => (account?.account === 'guest' && account.signIn && account.rows.join() === 'controls')
    || (account?.account === 'loading' && !account.signIn && account.rows.join() === 'controls')
  const MODE_TITLES = { full: 'Full', limited: 'Limited', none: 'None' }

  // The badge opens the sheet at the menu's height on the root view; the gestures pause meanwhile, so a drag does not steer.
  scenarios['account-open'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openAccountSheet(cdp, page)
      const mid = await snap(cdp, page, 'account-open')
      await drag(cdp, [[W * 0.5, H * 0.3]], [[W * 0.8, H * 0.35]])
      return mid
    },
    expect: (before, after, mid) => before.account === null && fits(mid.account) && mid.account.view === 'root'
      && guestOrLoading(mid.account) && mid.account.controlsValue === MODE_TITLES[before.controlsMode] && mid.menuSheet === null,
  }
  // The row opens the picker (UIMode.html) with the current mode checked; a pick applies it at once and saves it in the browser,
  // and back shows it on the row.
  for (const [from, to] of [['full', 'limited'], ['full', 'none'], ['limited', 'full']]) {
    scenarios[`account-picker-${from}-${to}`] = {
      changes: [],
      init: storedMode(from),
      prepare: wake,
      run: async (cdp, page) => {
        // Limited shows no badge at rest: it comes back while the menu is open (MenuLimited.html), and the account sheet takes over.
        // The long-press can miss its timer under software GL (the known flake), so it is tried up to three times.
        for (let i = 0; from !== 'full' && i < 3 && !(await page.$('[data-mobile-badge]')); i++) {
          await tap(cdp, W * 0.5, H * 0.2, 950)
          await sleep(500)
        }
        await openAccountSheet(cdp, page)
        const opened = await read(page)
        await tapVisible(cdp, page, '[data-account-row="controls"]')
        const picker = await snap(cdp, page, `account-picker-${from}-${to}`)
        await tapVisible(cdp, page, `[data-controls-mode="${to}"]`)
        const picked = await snap(cdp, page, `account-picker-${from}-${to}-picked`)
        await tapVisible(cdp, page, '.account-sheet .sheet-back')
        return { opened, picker, picked, back: await read(page) }
      },
      expect: (before, after, mid) => {
        const { opened, picker, picked, back } = mid
        // From the menu the sheet may still be sliding in at the first read, so its place is checked on the last.
        return before.controlsMode === from && opened.account?.state === 'open' && opened.account.view === 'root' && opened.menuSheet !== 'open'
          && picker.account?.view === 'controls' && picker.account.title === 'On-screen controls'
          && Object.keys(picker.account.modes).join() === 'full,limited,none' && picker.account.modes[from] && !picker.account.modes[to]
          && picked.controlsMode === to && picked.storedMode === to && picked.account.modes[to] && !picked.account.modes[from]
          && picked.account.state === 'open'
          && fits(back.account) && back.account.view === 'root' && back.account.controlsValue === MODE_TITLES[to]
          && after.controlsMode === to
      },
    }
  }
  // Signed out with Clerk loaded (AccountGuest.html): the pitch, the sign-in button and the controls row. Needs a real Clerk
  // development key: with a placeholder Clerk never loads and the sheet stays on its loading state.
  scenarios['account-guest'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => { await openAccountSheet(cdp, page); return snap(cdp, page, 'account-guest') },
    expect: (before, after, mid) => fits(mid.account) && mid.account.account === 'guest' && mid.account.signIn
      && mid.account.rows.join() === 'controls',
  }
  // The sign-in button opens Clerk's modal above the sheet (the point in the sheet's middle is the modal's). Real key only, as above.
  scenarios['account-guest-sign-in'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openAccountSheet(cdp, page)
      // Clerk never loaded (a placeholder key): fail here rather than stop the whole run.
      if (!(await page.$('.account-signin'))) return { ...(await read(page)), modalOnTop: false }
      await tapVisible(cdp, page, '.account-signin')
      await sleep(1500)
      const mid = await snap(cdp, page, 'account-guest-sign-in')
      const modalOnTop = await page.evaluate(() => {
        const sheet = document.querySelector('.account-sheet').getBoundingClientRect()
        const top = document.elementFromPoint(sheet.left + sheet.width / 2, sheet.top + sheet.height / 2)
        return !!top && !top.closest('.account-sheet') && !!top.closest('[class*="cl-"]')
      })
      return { ...mid, modalOnTop }
    },
    expect: (before, after, mid) => mid.account?.state === 'open' && mid.modalOnTop,
  }
  // A tap on the visual closes it, without steering.
  scenarios['account-close-visual'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openAccountSheet(cdp, page)
      await tap(cdp, W * 0.5, H * 0.25)
      await sleep(500)
      return read(page)
    },
    expect: (before, after, mid) => (mid.account === null || mid.account.state === 'closing') && after.account === null,
  }
  // A drag down on its head closes it.
  scenarios['account-drag-close'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openAccountSheet(cdp, page)
      const top = H - sheetHeight() + 8
      await drag(cdp, [[W * 0.5, top]], [[W * 0.5, top + 200]])
      await sleep(500)
      return read(page)
    },
    expect: (before, after) => after.account === null,
  }
  // The sheet starts on its root view every time, even when it closed on the picker.
  scenarios['account-reopen-root'] = {
    changes: [],
    prepare: wake,
    run: async (cdp, page) => {
      await openAccountSheet(cdp, page)
      await tapVisible(cdp, page, '[data-account-row="controls"]')
      await tap(cdp, W * 0.5, H * 0.25)
      await sleep(600)
      await openAccountSheet(cdp, page)
      return read(page)
    },
    expect: (before, after, mid) => mid.account?.state === 'open' && mid.account.view === 'root',
  }
  // The long-press does not open the menu over the account sheet.
  scenarios['account-long-press'] = {
    changes: [],
    prepare: async (page) => { await countMenuOpens(page); await wake(page) },
    run: async (cdp, page) => {
      await openAccountSheet(cdp, page)
      await tap(cdp, W * 0.5, H * 0.2, 950)
      await sleep(500)
      return read(page)
    },
    expect: (before, after, mid) => mid.menuOpens === 0 && mid.menuSheet === null,
  }
  return scenarios
}

function readoutScenarios() {
  const GESTURES = {
    speed: { changes: ['speed'], from: [[C[0] - 60, H * 0.7], [C[0] + 60, H * 0.7]], to: [[C[0] - 60, H * 0.35], [C[0] + 60, H * 0.35]], info: 'Speed: two fingers up or down. Up is faster.' },
    scale: { changes: ['scaleFactor'], from: [[C[0] - 40, C[1]], [C[0] + 40, C[1]]], to: [[C[0] - 140, C[1]], [C[0] + 140, C[1]]], info: 'Scale: pinch in or out.' },
    rotation: { changes: ['rotationSpeed'], twist: true, info: 'Rotation: twist two fingers.' },
    // Sway defaults to 0, which greys out the camera pad (as on desktop), so the steer scenarios give it room first.
    steer: { changes: ['camera'], prepare: (page) => page.evaluate(() => window.updateConfigItem('user', 'sway', 200)), from: [[W * 0.25, H * 0.3]], to: [[W * 0.6, H * 0.6]], info: 'Steer: drag one finger. Tap to point the camera there.' },
  }
  const twistAt = (rad) => [[C[0] - 90 * Math.cos(rad), C[1] - 90 * Math.sin(rad)], [C[0] + 90 * Math.cos(rad), C[1] + 90 * Math.sin(rad)]]
  const hold = async (cdp, page, name, g) => {
    if (g.twist) await press(cdp, twistAt(0), twistAt(0.9))
    else await press(cdp, g.from, g.to)
    const mid = await snap(cdp, page, name)
    await lift(cdp)
    return mid
  }
  // What each mode shows mid-gesture: Full the panel and the info line, Limited the same control smaller in the top-left corner
  // with no info line, None nothing.
  const expected = {
    full: (kind) => ({ style: 'full', kind, info: true }),
    limited: (kind) => ({ style: 'compact', kind, info: false, topLeft: true }),
    none: () => null,
  }
  const CONTROL = { steer: 'pad', speed: 'vbar', scale: 'hbar', rotation: 'dial', reset: 'reset' }
  // In the top-left quarter, clear of the badge (top-right) and smaller than Full's panel would be.
  const topLeft = (box) => box.left < 40 && box.top < 80 && box.right < W / 2 + 40 && box.bottom < H * 0.2
  const scenarios = {}
  for (const mode of ['full', 'limited', 'none']) {
    for (const [kind, g] of Object.entries(GESTURES)) {
      if (mode === 'none' && kind !== 'speed') continue
      const name = `readout-${kind}-${mode}`
      scenarios[name] = {
        changes: g.changes,
        init: storedMode(mode),
        prepare: g.prepare,
        run: (cdp, page) => hold(cdp, page, name, g),
        // After the fade the readout is gone (Full's info line fades with it).
        expect: (before, after, mid) => {
          const want = expected[mode](kind)
          if (!want) return !mid.readout && !mid.info && !after.readout
          return mid.readout?.style === want.style && mid.readout.kind === kind && mid.readout.visible && mid.readout.control === CONTROL[kind]
            && (!want.topLeft || topLeft(mid.readout.box))
            && (want.info ? mid.info === g.info : !mid.info) && !after.readout?.visible
        },
      }
    }
  }
  scenarios['readout-reset-full'] = {
    changes: ['speed', 'rotationSpeed'],
    init: storedMode('full'),
    prepare: async (page) => { await page.evaluate(() => { window.updateConfigItem('user', 'speed', 9); window.updateConfigItem('user', 'rotationSpeed', -6) }) },
    run: async (cdp, page) => {
      await tap(cdp, C[0], C[1]); clockMs += 120; await tap(cdp, C[0], C[1])
      return snap(cdp, page, 'readout-reset-full')
    },
    expect: (before, after, mid) => mid.readout?.kind === 'reset' && mid.readout.visible && mid.info === 'Double-tap resets speed and rotation.',
  }
  scenarios['readout-reset-limited'] = {
    changes: ['speed', 'rotationSpeed'],
    init: storedMode('limited'),
    prepare: async (page) => { await page.evaluate(() => { window.updateConfigItem('user', 'speed', 9); window.updateConfigItem('user', 'rotationSpeed', -6) }) },
    run: async (cdp, page) => {
      await tap(cdp, C[0], C[1]); clockMs += 120; await tap(cdp, C[0], C[1])
      return snap(cdp, page, 'readout-reset-limited')
    },
    expect: (before, after, mid) => mid.readout?.style === 'compact' && mid.readout.kind === 'reset' && mid.readout.visible
      && mid.readout.control === 'reset' && topLeft(mid.readout.box) && !mid.info,
  }
  scenarios['readout-replace'] = {
    // A new gesture while the last readout is fading replaces it at once.
    changes: ['speed', 'scaleFactor'],
    init: storedMode('limited'),
    run: async (cdp, page) => {
      await hold(cdp, page, 'readout-replace-first', GESTURES.speed)
      return hold(cdp, page, 'readout-replace', GESTURES.scale)
    },
    expect: (before, after, mid) => mid.readout?.kind === 'scale' && mid.readout.visible,
  }
  return scenarios
}

// A stand-in for ClerkJS, set on `window.Clerk` before the app loads so clerk-react uses it instead of downloading the real one
// (a placeholder key cannot load). Signed out, or signed in as a sample user, with a token the mocked API below accepts. Only the
// layout checks use it: it is enough for the account sheet's views and the preset lists, not for Clerk's own modals.
const fakeClerk = (signedIn) => (ctx) => ctx.addInitScript((signed) => {
  const user = signed ? {
    id: 'user_bench', fullName: 'Sample Person', firstName: 'Sample', lastName: 'Person', username: 'sample',
    primaryEmailAddress: { emailAddress: 'sample@example.com' }, emailAddresses: [], imageUrl: '', hasImage: false,
    publicMetadata: {}, unsafeMetadata: {}, externalAccounts: [], organizationMemberships: [],
  } : null
  const session = signed ? { id: 'sess_bench', status: 'active', user, getToken: async () => 'bench-token', lastActiveToken: { jwt: { claims: { sub: 'user_bench', sid: 'sess_bench' } } } } : null
  const listeners = new Set()
  const state = () => ({ client: { sessions: session ? [session] : [], signedInSessions: session ? [session] : [] }, session, user, organization: null })
  const noop = () => {}
  const clerk = {
    loaded: false,
    version: 'bench',
    status: 'loading',
    isSignedIn: !!signed,
    load: async () => { clerk.loaded = true; clerk.status = 'ready' },
    addListener: (listener) => { listeners.add(listener); listener(state()); return () => listeners.delete(listener) },
    on: (event, handler, options) => { if (event === 'status' && options?.notify) handler(clerk.status) },
    off: noop,
    get client() { return state().client },
    session, user, organization: null,
    openSignIn: noop, openSignUp: noop, openUserProfile: noop, closeUserProfile: noop, signOut: async () => {},
    telemetry: { record: noop },
    __internal_state: {},
  }
  window.Clerk = new Proxy(clerk, { get: (target, key) => (key in target ? target[key] : noop) })
}, signedIn)

// What the mocked /api/billing answers; sheet-fit switches it to measure the Plan view for each kind of account.
const BILLING_STATES = {
  free: { plan: 'free', status: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, canManageBilling: false, available: true },
  lucid: { plan: 'tier1', status: 'active', currentPeriodEnd: '2026-12-28T00:00:00.000Z', cancelAtPeriodEnd: false, canManageBilling: true, available: true },
  thirdEye: { plan: 'tier2', status: 'active', currentPeriodEnd: '2026-12-28T00:00:00.000Z', cancelAtPeriodEnd: false, canManageBilling: true, available: true },
  unavailable: { plan: 'free', status: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, canManageBilling: false, available: false },
}
let billingState = BILLING_STATES.free

// The API the preset tab and the Plan view read, mocked: built-in and premium packs, an own pack, and more presets than fit.
const mockApi = (signedIn) => (ctx) => {
  const packs = [
    { id: 'p1', name: 'Classics', slug: 'classics', isPremium: false, isOwn: false, isEntitled: true },
    { id: 'p2', name: 'Festival', slug: 'festival', isPremium: true, isOwn: false, isEntitled: false },
    { id: 'p3', name: 'Ambient', slug: 'ambient', isPremium: false, isOwn: false, isEntitled: true },
    ...(signedIn ? [{ id: 'p4', name: '@sample', slug: 'sample', isPremium: false, isOwn: true, isEntitled: true }] : []),
  ]
  const words = ['Aurora', 'Nebula', 'Pulse', 'Drift', 'Ember', 'Prism', 'Vortex', 'Bloom', 'Echo', 'Halo', 'Tide', 'Flux']
  const presets = Array.from({ length: 24 }, (_, i) => {
    const pack = packs[i % packs.length].name
    return { id: `id${i}`, name: `bench${i}`, label: `${words[i % words.length]} ${Math.floor(i / words.length) + 1}`, pack, packs: [pack], sprite: '', isOwn: pack === '@sample', updatedAt: null }
  })
  const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  return Promise.all([
    ctx.route('**/api/presets*', (route) => route.fulfill(json(presets))),
    ctx.route('**/api/packs*', (route) => route.fulfill(json(packs))),
    ctx.route('**/api/me*', (route) => (signedIn
      ? route.fulfill(json({ clerkId: 'user_bench', displayName: 'Sample Person', settings: {}, entitlements: { plan: 'free', quotas: { savedPresets: 10, particleUploads: 10, privatePacks: 1, publicPacks: 0 }, features: { builtInPremiumPacks: false, allPacks: false, customFractalPath: false } }, usage: { savedPresets: 3, particleUploads: 0, privatePacks: 1, publicPacks: 0 } }))
      : route.fulfill({ status: 401, body: '{}' }))),
    ctx.route('**/api/billing*', (route) => route.fulfill(json(billingState))),
  ])
}

// Runs in the page: how far the open sheet's content runs past its height. `over` is the body's scrollHeight minus its clientHeight
// (0 when it fits); `inner` lists any element inside the body that scrolls up and down on its own. A scroller marked
// `data-sheet-scroll="list"` (the preset grid: a user can have any number of presets) is reported apart and not counted as fixed content.
const MEASURE_SHEET = () => {
  const sheet = document.querySelector('[data-bottom-sheet="open"]')
  const body = sheet?.querySelector('.bottom-sheet__body')
  if (!sheet || !body) return null
  const scrolls = (el) => {
    const style = getComputedStyle(el)
    return (style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1
  }
  const name = (el) => (el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/)[0]}` : el.tagName.toLowerCase())
  const inner = [...body.querySelectorAll('*')].filter(scrolls).map((el) => ({
    el: name(el), list: el.closest('[data-sheet-scroll="list"]') !== null, over: el.scrollHeight - el.clientHeight,
  }))
  const list = body.querySelector('[data-sheet-scroll="list"]')
  const top = (selector) => body.querySelector(selector)?.getBoundingClientRect().top ?? null
  const presets = body.querySelector('.menu-presets')
  return {
    height: Math.round(sheet.getBoundingClientRect().height),
    bodyHeight: body.clientHeight,
    over: Math.max(0, body.scrollHeight - body.clientHeight),
    inner,
    list: list ? { over: Math.max(0, list.scrollHeight - list.clientHeight), fade: list.dataset.more ?? null } : null,
    // The Plan view: how many tiers are fully inside the body's visible box, which one is current, which offer an upgrade, and
    // whether Manage billing shows.
    plan: body.querySelector('.sheet-plan') ? (() => {
      const view = body.getBoundingClientRect()
      const tiers = [...body.querySelectorAll('[data-plan-tier]')]
      const inView = (el) => { const r = el.getBoundingClientRect(); return r.top >= view.top - 1 && r.bottom <= view.bottom + 1 && r.left >= view.left - 1 && r.right <= view.right + 1 }
      return {
        tiers: tiers.length,
        tiersInView: tiers.filter(inView).length,
        current: body.querySelector('[data-plan-tier][aria-current="true"]')?.dataset.planTier ?? null,
        upgrades: tiers.filter((el) => el.querySelector('[data-plan-action="upgrade"]')).map((el) => el.dataset.planTier),
        manage: !!body.querySelector('[data-plan-action="manage"]'),
      }
    })() : null,
    // The Presets tab's order, top to bottom: the packs, the presets, the save form.
    presetsOrder: presets ? top('.pack-tabs') < top('.menu-presets__save') && top('.menu-presets__save') < top('.presets-grid') : null,
  }
}

// Every screen of the menu and account sheets, opened in turn through the DOM (the layout is what is checked, not the touches): the
// tabs, each layer page with each sub-tab and each one-slider setting, and the account sheet's root and picker (and Plan when signed in).
const sheetFitScreens = async (page, { menu = true } = {}) => {
  const click = async (selector) => {
    const found = await page.evaluate((sel) => {
      const el = document.querySelector(sel)
      if (!el) return false
      el.click()
      return true
    }, selector)
    await sleep(250)
    return found
  }
  const shots = path.join(outDir, 'sheet-fit')
  fs.mkdirSync(shots, { recursive: true })
  let shot = 0
  const measure = async (key) => {
    await page.screenshot({ path: path.join(shots, `${String(shot++).padStart(2, '0')}-${key.replace(/[^a-z0-9-]+/gi, '_')}.png`) })
    return page.evaluate(MEASURE_SHEET)
  }
  const screens = {}
  const oneSliderItems = async (key) => {
    const items = await page.evaluate(() => [...document.querySelectorAll('[data-one-slider-item]')].map((el) => el.dataset.oneSliderItem))
    if (items.length < 2) { screens[key] = await measure(key); return }
    for (const item of items) {
      await click(`[data-one-slider-item="${item}"]`)
      screens[`${key}:${item}`] = await measure(`${key}:${item}`)
    }
  }
  await wake(page)
  if (menu) await click('[aria-label="Open menu"]')
  await sleep(300)
  for (const tab of menu ? ['presets', 'layers', 'color', 'effects', 'audio', 'camera'] : []) {
    await click(`[data-menu-tab="${tab}"]`)
    if (tab === 'color') await oneSliderItems('tab:color')
    else screens[`tab:${tab}`] = await measure(`tab:${tab}`)
  }
  if (menu) {
    await click('[data-menu-tab="layers"]')
    await click('[data-menu-add-layer]')
    screens['tab:layers/add'] = await measure('tab:layers/add')
    await click('.sheet-back')
  }
  for (const layer of menu ? ['fractal', 'orbit', 'logo', 'video'] : []) {
    await click('[data-menu-tab="layers"]')
    await click(`[data-menu-layer="${layer}"] .menu-layer-row__open`)
    const subTabs = await page.evaluate(() => [...document.querySelectorAll('[data-layer-subtab]')].map((el) => el.dataset.layerSubtab))
    for (const sub of subTabs.length ? subTabs : [null]) {
      if (sub) await click(`[data-layer-subtab="${sub}"]`)
      await oneSliderItems(`page:${layer}${sub ? `/${sub}` : ''}`)
    }
    await click('.sheet-back')
  }
  // The account sheet: the badge closes the menu and opens it.
  await click('[data-mobile-badge]')
  await sleep(300)
  const account = await page.evaluate(() => document.querySelector('[data-account-sheet]')?.dataset.accountSheet ?? null)
  screens[`account:${account}`] = await measure(`account:${account}`)
  await click('[data-account-row="controls"]')
  screens['account:controls'] = await measure('account:controls')
  await click('.sheet-back')
  for (const [name, state] of Object.entries(BILLING_STATES)) {
    billingState = state
    if (!await click('[data-account-row="plan"]')) break
    await sleep(1500)
    screens[`account:plan:${name}`] = await measure(`account:plan:${name}`)
    await click('.sheet-back')
  }
  billingState = BILLING_STATES.free
  return screens
}

// The screens whose fixed content runs past the sheet: anything but a preset list may not scroll, and a preset list that does
// scroll shows its fade.
// The Plan view shows every tier at once, marks the current one, offers the upgrades above it and Manage billing to a subscriber.
const PLAN_EXPECTED = {
  free: { current: 'free', upgrades: 'tier1,tier2', manage: false },
  lucid: { current: 'tier1', upgrades: 'tier2', manage: true },
  thirdEye: { current: 'tier2', upgrades: '', manage: true },
  unavailable: { current: 'free', upgrades: '', manage: false },
}
const planWrong = (key, m) => {
  const expected = PLAN_EXPECTED[key.split(':')[2]]
  if (!expected) return false
  const plan = m.plan
  return !plan || plan.tiers !== 3 || plan.tiersInView !== 3 || plan.current !== expected.current
    || plan.upgrades.join() !== expected.upgrades || plan.manage !== expected.manage
}
const overflowing = (screens) => Object.entries(screens).filter(([key, m]) => !m || m.over > 0 || m.inner.some((i) => !i.list)
  || (m.list && m.list.over > 0 && m.list.fade !== 'yes') || m.presetsOrder === false || planWrong(key, m))

// Logs each screen's overflow and passes when none overflows.
const sheetFits = (screens) => {
  for (const [key, m] of Object.entries(screens)) {
    const inner = m?.inner.length ? ` inner ${JSON.stringify(m.inner)}` : ''
    const list = m?.list ? ` list ${JSON.stringify(m.list)}` : ''
    const order = m?.presetsOrder === null || m?.presetsOrder === undefined ? '' : ` packs-first ${m.presetsOrder}`
    const plan = m?.plan ? ` plan ${JSON.stringify(m.plan)}` : ''
    console.log(`  ${key.padEnd(40)} ${m ? `over ${String(m.over).padStart(4)}px${inner}${list}${order}${plan}` : 'not shown'}`)
  }
  return Object.keys(screens).length > 0 && overflowing(screens).length === 0
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const close = (a, b) => a && b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1
// The camera is in pixels and the logo in fractions of the screen, so the logo compares exactly.

const main = async () => {
  const wanted = flag('scenarios')
  const names = !wanted || wanted === 'all' ? Object.keys(SCENARIOS) : wanted.split(',')
  fs.mkdirSync(outDir, { recursive: true })
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [...EXTRA_ARGS, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  })
  const results = []
  for (const name of names) {
    const scenario = SCENARIOS[name]
    if (!scenario) { console.log('unknown scenario', name); continue }
    // A fresh page per scenario, so one scenario's leftovers (a pending double-tap, a moved camera) never leak into the next.
    const ctx = await browser.newContext({ ...DEVICE, ...(scenario.viewport ? { viewport: scenario.viewport } : {}), permissions: ['microphone'] })
    await seedOnboarding(ctx)
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 160)))
    // The dev server's error overlay (a Clerk key that cannot load, say) would cover the canvas and take the touches.
    if (scenario.init) await scenario.init(ctx)
    // The idle fade is stretched so slow software-GL touches land on a shown bar; scenarios about the fade itself keep 3s.
    await ctx.addInitScript((fadeMs) => { window.benchControlsFadeMs = fadeMs }, scenario.fadeMs ?? 60000)
    await ctx.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style')
        style.textContent = '#webpack-dev-server-client-overlay { display: none !important }'
        document.head.appendChild(style)
      })
    })
    await page.goto(url, { waitUntil: 'load' })
    await page.waitForFunction(() => typeof window.getPerfData === 'function' && typeof window.updateConfigItem === 'function', null, { timeout: 60000 })
    await page.evaluate(() => { window.setQuality?.('saver') })
    await sleep(2500)
    const cdp = await ctx.newCDPSession(page)
    if (scenario.prepare) { await scenario.prepare(page); await sleep(300) }
    const before = await page.evaluate(READ)
    await page.screenshot({ path: path.join(outDir, `${name}-0-before.png`) })
    clockMs = Date.now() - 2000
    const mid = await scenario.run(cdp, page, before)
    // The camera eases toward its target; give it time to travel before the screenshot.
    await sleep(1500)
    const after = await page.evaluate(READ)
    await page.screenshot({ path: path.join(outDir, `${name}-1-after.png`) })

    const changed = ['speed', 'scaleFactor', 'rotationSpeed', 'camera', 'logo'].filter((key) => (key === 'camera' ? !close(before.camera, after.camera) : !same(before[key], after[key])))
    const unexpected = changed.filter((key) => !scenario.changes.includes(key))
    const missing = scenario.changes.filter((key) => !changed.includes(key))
    const ok = before.shell && unexpected.length === 0 && missing.length === 0 && (!scenario.expect || scenario.expect(before, after, mid))
    results.push({ name, ok, changed, unexpected, missing, before, after, mid })
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: changed [${changed.join(', ')}]${before.shell ? '' : ' (mobile shell not active)'}`)
    await ctx.close()
  }
  await browser.close()
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 1))
  console.log('screenshots and results.json in', outDir)
  if (results.some((r) => !r.ok)) process.exitCode = 1
}

main().catch((e) => { console.error(e); process.exit(1) })
