# Beat / config-window benchmark

Measures frame pacing and main-thread cost of the visualizer in headed Chromium, with a synthetic drum loop fed in as a fake
microphone so the beat detector fires. Built to find stutter on beats, especially with the pop-out config window open (it shares
the main thread with the visualizer).

## Setup

```sh
pnpm client-dev                                   # app on :3000 (presets fall back to bundled ones, no API needed)
export BENCH_DIR=scripts/bench/out                # wavs, browser profiles, results (git-ignored)
export CHROME_PATH=/path/to/chrome                # any Chromium/Chrome executable
export PLAYWRIGHT_CORE=playwright-core            # module to require (optional if it is resolvable)
python scripts/bench/mkwav.py "$BENCH_DIR/drums.wav"
```

The scripts start on a new browser profile, which the app takes for a first visit: with the `onboarding` flag on (always, in a dev build) it
does not ask for the microphone until a click on the landing. So every script that opens the app seeds the `onboardingSeen` flag first
(`seedOnboarding` in `seed-onboarding.js`, called before the first `goto`), and a new script should too. `attach-trace.js` seeds a profile that
has no flag and reloads it once; the other attach scripts expect a page opened by `debug-launch.js`, which seeds it.

## Run

```sh
node scripts/bench/bench.js <label> [--popup] [--noshock] [--throttle=3] [--size=1700x1000] [--secs=20]
scripts/bench/rep.sh <prefix> <n> [bench args]     # n runs -> result-<prefix>-r<i>.json
node scripts/bench/agg.js <prefix> [<prefix> ...]  # table of averages across runs
```

`--popup` opens the config window (the case that matters). `--throttle=N` slows the CPU N times, which shows how a slower or busier
machine behaves. The columns that matter in `agg.js`: `nearBeat p95` against the overall `p95` (a beat hitch shows as near-beat frames
running slower), `near>9ms%` (frames that missed a vsync within 200 ms of a beat), and `busy ms/s` (main-thread time per second).

## Quality tiers

```sh
scripts/bench/rep.sh q-saver 3 --quality=saver
scripts/bench/rep.sh q-balanced 3 --quality=balanced
scripts/bench/rep.sh q-quality 3 --quality=quality
scripts/bench/rep.sh q-ultra 3 --quality=ultra
node scripts/bench/agg.js q-saver q-balanced q-quality q-ultra
```

`--quality=<auto|saver|balanced|quality|ultra>` picks the tier after load (the app's default is `auto`). Each tier should cost less
than the one above it: compare `busy ms/s` and, on Windows, the GPU ms per frame from `gpusumm.js`. A Saver run is frame-capped at
30fps: `fps` still counts display frames, so judge it on `drawnFps` (what the app drew), `busy ms/s` and GPU time. `--shot` saves `shot-<label>.png` four seconds into the measured
window, to compare how the tiers look. The `tier` column of `agg.js` is the tier the run ended on, and the result JSON's `tiers`
lists every change with its time in seconds (negative is before the measured window started).

To test Auto, start on `--quality=auto` with a heavy scene under `--throttle=4`: it should step down within about 3 to 8 seconds
and then stay put. On a healthy run it should not move at all.

## GPU runs (Windows)

```sh
node scripts/bench/bench.js <label> --gpu=nvidia --size=2560x1440 --pos=2560,59 --secs=15
node scripts/bench/gpusumm.js <prefix>     # GPU 3D% per adapter and GPU ms per frame
```

`--gpu=nvidia` launches with `--force_high_performance_gpu`, which puts Chrome on the dedicated GPU; without it Chrome uses the
integrated one on a hybrid laptop. `--pos` and `--size` place the window on a particular monitor. `--off=fractal,logo,glow,...`
switches layers (`video`, `fractal`, `orbit`, `logo`) and effects (`kaleidoscope`, `shockwave`, `glow`) off, to see what each
costs. `--family=<index>` draws one fractal Type (its place in `FRACTAL_FAMILIES`: 0 Classic, 6 Bubbles, 7 Tie Dye, 8 Nebula), so the
Types can be compared on the same tier: `--family=8 --quality=balanced --off=video,orbit,logo` against `--family=0` with the rest the same.
GPU utilization comes from Windows GPU engine counters for the benchmark browser's processes (`gpu-util.ps1`), so close
any other copy of the app first or it will share the GPU and skew the numbers.

Runs vary by about ±100 ms/s between browser launches, so compare averages of several runs, not single ones.

## Startup

```sh
pnpm exec webpack --mode production --devtool source-map    # the source map lets --cpu name the modules
node scripts/bench/serve.js public 4100                     # gzips text like a CDN
node scripts/bench/startup.js <label> [--runs=3] [--throttle] [--fullres] [--cpu] [--filmstrip] [--query=a=b]
```

Cold loads in a fresh browser each, with `?perf=1`. Each run keeps `window.perfProbe.startup()` plus what the page cannot see itself: every request
with its size and timing, a Chrome trace (script compile and evaluation per file), every WebGL shader compile and texture upload, and with
`--cpu` a sampled CPU profile, its self time per module in each phase (the phases end at the page's marks, in the order they were reached).
`--throttle` is Chrome's Fast 4G preset plus a 4x CPU slowdown, `--fullres` loads the 4K clips. `--filmstrip` saves a screencast frame every
250 ms as `film-<label>-<ms>.jpg` (to see what shows when; it costs a little, so judge numbers from runs without it). The table prints medians:
`first layer shown` (the first layer joining, which is what a visitor first sees), `meaningful` (every enabled layer in, the video showing), `ui mounted`.

## Event hitches, GPU time per pass, and the config window

`bench.js` measures steady state. A hitch is one bad frame when something happens, which an average hides, so `hitch.js` measures those.
Both rely on the page's perf probe (`src/visualization/perf`): off unless the address has `?perf=1` (or `localStorage.perfProbe = '1'`), and
then `window.perfProbe.summary()` returns, per section (`audio`, `layers.plan`, `layer.<key>`, `post.composite`, `post.effects`, `camera`), the
CPU time to submit the work and the GPU time it took (`EXT_disjoint_timer_query_webgl2`), the whole frame on each, frame gaps over 25 and 50 ms,
the long animation frames of the page and of the pop-out window, and counters. If the browser hides the timer extension the summary says
`gpuTimer: 'unavailable'` and the GPU columns stay empty; readings that are impossible (software GL returns garbage) are dropped and counted in `gpuFaults`.

```sh
node scripts/bench/hitch.js <label> [--scenarios=idle,glow-first,orbit-drag|all] [--popup] [--quality=quality] [--headless]
node scripts/bench/hitch.js <label> --attribution          # popup idle and slider drags, once per widget hidden
node scripts/bench/hitch.js <label> --popup --hide=".perf-hud-wrapper"
```

Each scenario runs on a fresh page load, because first-use costs (a shader compile on the first Glow toggle, the first layer drawn) only
happen once per load. Read `gapMax`, `gapP99`, `>25` and `>50` (display frame gaps), `cpuP95/cpuMax` (drawn frames, submit only) and `gpuP95`.

**Measure with the expanded config window open.** The pop-out is not a separate app: its React root is created from the page's script, so every
config change re-renders the page's tree and the pop-out's tree on the thread that draws the visualizer, and the pop-out then needs frames of its
own. The page's long animation frames (`loaf.page`) show the React work; the pop-out's (`loaf.popup`) show its style, layout and paint. The
`popup-drag-*` scenarios use a real pointer drag on a slider, which sets the value from the console would skip. `popupCommits` and
`changeToPopupMs` say how many commits a drag caused and how long the pop-out took to show a change. Run `--attribution` to see which widget
costs what; the earlier perf work (#181, #224, #236) found the answer was one animating widget at a time, not the sliders. `logo-drag` is a real
mouse drag on the logo on the visual (it writes the logo's position each frame, as the Logo Pad does) and says so if the logo did not move.

Software GL (`BENCH_CHROME_ARGS="--use-angle=swiftshader --enable-unsafe-swiftshader"`) only proves the scripts run: its frames take hundreds of
milliseconds and say nothing about a real GPU. Use a headed browser on the target hardware (an integrated GPU is where the video and pop-out problems showed).

## Before and after, in one command

```sh
scripts/bench/ab.sh 997da3b HEAD --runs=3 --popup --quality=quality --scenarios=idle,glow-first,particle-count,popup-drag-speed
```

Checks each ref out in its own git worktree under `$BENCH_DIR/ab`, builds it with the production webpack config (React in production mode, which is
what users run and is cheaper than the dev build the other scripts use), serves both on their own ports, runs `hitch.js` against each, alternating
which side goes first so a drifting machine hits both alike, and prints the median of each metric with the change (`compare-hitch.js`). Remove the worktrees afterwards
with `git worktree remove --force $BENCH_DIR/ab/base` (and `new`).

- `997da3b` is the right "before" for the perf work on this branch: it sits directly on the original code and adds only the probe, so the rendering is the old rendering
  but it can report GPU time (the original has no probe to read).
- Use a headed browser on the hardware you care about: `CHROME_PATH=...`, then `--gpu=nvidia` or `--gpu=intel` (`--force_low_power_gpu`). Always pass one on a hybrid laptop: the driver may
  prefer the dedicated GPU, so the default is not reliably the integrated one (check the WebGL renderer if unsure). `--pos=x,y` picks the monitor for the visual and
  `--popup-pos=x,y` for the pop-out, so it can sit on its own screen as in real use instead of over the visual.
  Close other apps. Run on AC power with the same display refresh in both runs. Three runs per side is the minimum for numbers worth believing.
- GPU rows need a browser that exposes `EXT_disjoint_timer_query_webgl2` (the result says `gpuTimer: 'unavailable'` when it does not, and the GPU rows are then empty; the
  Windows GPU engine counters from `bench.js` and `gpusumm.js` still work). A privacy-focused browser may hide the extension.
- Read the rows that matter for this branch: `cpu worst frame` and `display gap max` on `glow-first`, `particle-count`, `particle-levels` and `bundle` (hitches); `cpu` and `gpu ms/frame p50`
  on `idle` and `popup-idle` (steady cost); `popup long frames`, `popup commits` and `page long frames` on `popup-drag-*` (the expanded config window).

## What the expanded config window costs on its own

```sh
node scripts/bench/popup-cost.js http://localhost:4102        # a production build served by ab.sh/serve.js, or the dev server
```

Switches every layer and effect off and measures the main thread while the pop-out is open: idle for 8 s, then five slider drags. `dragPer250Moves.taskMs / 255` is the cost of one slider
move; `layouts` should be 0 in the page (a hidden sidebar that lays out on every move is wasted work). On the production build, one move used to cost about 11 ms of main-thread time (about 5 ms of script) because the page tree and the pop-out tree each re-rendered in full
on every change, and the sidebar's hidden config body added about a fifth of that. With the sidebar body left out while the pop-out is open it is about 9 ms (3.6 script), and with components reading
slices of the config (`useConfigSelector`) about 6 ms (1.3 script); React's render time in the dev profile fell by 96%. The rest is the browser's own work (events, style, paint, the frame loop).

`ui-check.js` is the safety net for changes to how the config UI renders: it replays a scripted session (real slider drags, a double-click reset, effect chips, layer hotkeys, section resets, the sidebar), saves the state of every
control and the config after each step, and `compare` shows any difference between two captures. Capture before a change and after it; a refactor of rendering must leave all of them identical.

## How much does supersampling buy?

```sh
node scripts/bench/scale-probe.js [1,1.25,1.5,1.75,2] [4] [outdir]
```

Renders one Ultra-tier fractal frame at each scale and measures the error against a true reference (the page drawn `4x` larger without supersampling and averaged in 4x4
blocks). On the one frame tried: 1.25 closes about two thirds of the gap between 1x and 2x, 1.5 only a little more for 44% more pixels, 1.75 is no better than 1.5, and 2 is clearly best
because a whole-number scale gives the GPU's bilinear lookup an even 2x2 average. That is why Ultra is 1.25. One frame and one view of the fractal, so try your own presets.

## Proving a rendering change leaves the picture alone

```sh
node scripts/bench/parity.js capture <dir>          # on the code before the change
node scripts/bench/parity.js capture <dir2>         # again after it
node scripts/bench/parity.js compare <dir> <dir2> [--tolerance=2]
```

`capture` loads the app on a virtual clock (`performance.now`, `Date` and `requestAnimationFrame` replaced, `Math.random` seeded with a separate stream for
three.js's UUIDs, no microphone), draws an exact number of frames per scenario and saves the canvas pixels. `compare` prints how many pixels differ and by how much.
Software GL is fine, since only the pixels matter. On one machine and browser, `fractal-only`, `orbit-only`, `orbit-levels` and `fractal-orbit` are bit-identical run to run;
scenes that also have the logo or video layers drift by a few hundred pixels of at most 2 levels. Capture the unchanged code twice to see that floor, and treat anything inside it as no change.
It cannot see anything that needs a beat (Switcheroo): `hopalong-visualizer.test.ts` covers Switcheroo directly. The shockwave is set off by `window.triggerShockwave` a few frames before the capture (`effects-shockwave`).
`novideo-bloom`, `novideo-bloom-saver` and `effects-shockwave` call `window.setGlowLevel` and `window.triggerShockwave`, which only the current build defines: a build from before them has to have those two hooks added (as `window` assignments in `main.ts`) before `capture`, or those scenarios fail there and are left out of the comparison.
The scenarios cover the default look, each effect alone, each layer alone, every fractal Type (`fractal-type-1` to `-5`, `fractal-only` is Type 0) and the logo in 3D, flat and on Ultra (bicubic magnification). The video's frame depends on real time, so every scene with the video drifts by up to about 8 levels between two
captures of the same code; `novideo-glow`, `novideo-kaleidoscope` and `novideo-all` put the effects over every other layer so they compare exactly.

Compare against the dev build (`webpack --mode development`), not the production one: the minifier renames three's `generateUUID`, so the
UUID stream is no longer kept apart from the scene's random numbers and the orbit draws differently on every three version.

## Digging into a result

```sh
node scripts/bench/trace.js <label> [--popup] [--secs=10]   # Chrome timeline + V8 CPU profile -> trace-<label>.json
node scripts/bench/analyze.js <label> 10                    # renderer main-thread events, JS entry points, GC
node scripts/bench/prof.js <label> 10 30                    # self time by function from the CPU profile
```

Add `--early` to `trace.js` to start tracing before the popup opens (catches animation composite failures).

## People effects without the model (`?fakeMask=1`, `people-shots.js`)

```sh
node scripts/bench/people-shots.js [--out=<dir>] [--only=smear,echoes] [--settle=5000] [url]
```

`?fakeMask=1` in the address puts a made-up outline in the people model's place (`FakeMaskModel`, `src/visualization/person-mask`): one
person-shaped outline walks from side to side over whatever the Video layer shows, a clip or Chrome's fake camera
(`--use-fake-device-for-media-stream`). Nothing is downloaded, and it needs no WebGPU, so the regions and the people effects can be looked at
on any machine. `?fakeMask=slow` also pretends to download the model for a few seconds first, to see what shows meanwhile. The outline does
not follow the picture: on a still clip a plain trail shows the same pixels as the clip under it, so the shots put Video on People, where
the trail is the only thing outside the outline.

`people-shots.js` saves a screenshot per look (`docs/screenshots/people-effects/` has a set): each trail on a clip and on the fake camera,
Length at both ends, Video on People and on Everywhere, and the People tab in the sidebar, worked by keyboard there and in the expanded
view, and while the model downloads. `mobile-check.js --scenarios=sheet-video-people` covers the tab on the mobile Video page.

The `outline-*` shots are the outline effects (Contours, Shockwave, Glow): over Video alone, with a trail and a region, with Video at 0%
(`window.setLayerOpacity`), under the kaleidoscope, over the whole stack and on the fake camera. Contours and Shockwave need beats, which
the beeps of Chrome's fake microphone give, about two a second. A wave is only out for a moment, so `outline-shockwave` is taken right
after a beat. `tab-outline` is the tab with two of them on.

The `follow-*` shots are the Follow effects (Tunnel, Lean) over the Orbit, on a clip and on the fake camera. The fake person sways as it
walks, so there is a lean to follow, and each shot's line in the report has what the effects give on that frame (`window.getPeopleFollow`):
where the far end of the tunnel goes, the tilt in degrees and the head on the screen. `follow-fractal` is Tunnel on the fractal alone. `tab-follow` is the Follow chips with Orbit off.

The `eye-*` shots are the Third eye: the logo on the fake person's forehead on a clip (`eye-clip`) and on the fake camera (`eye-camera`),
with `eye-off` as the same look without it. Each line in the report has where the logo is drawn (`logo`: the middle of its outline and its
height, as shares of the screen), how far it is on the head (`followed.eye`) and what the Logo Pad says (`pad`). `eye-click` and
`eye-drag` press the logo on the visual, and `eye-pad-click` and `eye-pad-drag` an empty spot on the Logo Pad: `stored` in the report is the
logo's stored position and size and the Third eye's switch, before and after. A click changes nothing, and a drag turns the switch
off and stores where the logo was dropped. The fake person walks, so the frames are held for the press on the visual. `eye-pad` is the pad saying it, and `tab-eye` the chip
dimmed with the Logo layer off. `mobile-check.js --scenarios=page-logo-following` does the pad on the mobile Logo page.

## Mobile gestures (`mobile-check.js`)

```sh
node scripts/bench/mobile-check.js [--scenarios=steer,speed|all] [--out=<dir>] [url]
```

Opens the app in Playwright's iPhone 13 profile (`isMobile`, `hasTouch`, so the mobile shell's `(pointer: coarse)` matches) and runs named
touch scenarios through CDP touch events (`Input.dispatchTouchEvent`, two touch points for the two-finger gestures), each on a fresh page.
Every event carries its own timestamp, so tap lengths and double-tap gaps stay as written even when software GL keeps the page busy. For each
scenario it saves a screenshot before and after (`<name>-0-before.png`, `<name>-1-after.png`) and checks that the step moved only the
settings it should (`speed`, `scaleFactor`, `rotationSpeed`, the camera target), then writes `results.json`; it exits non-zero on a failure.
Output goes to `$BENCH_DIR/mobile`, or `scripts/bench/out/mobile` (git-ignored). The dev server's error overlay is hidden, so a dev build
with a placeholder `CLERK_PUBLISHABLE_KEY` is enough. Every mobile issue adds its own scenarios here and attaches the screenshots to its PR.

Gesture scenarios (`#360`): `steer` (tap), `steer-drag`, `long-press` (must not steer), `speed`, `scale`, `rotation`, `double-tap` (speed and
rotation back to the preset, tapped on the logo so it also checks that a tap there still reaches the gestures), `logo-drag` (a drag that
starts on the logo moves it by the finger's distance and does not steer; `steer-drag` starts off the logo). Every scenario also checks
that the logo's position only changes where it should. Emulation cannot show how the gestures feel, iOS Safari's own touch handling, or real multi-touch noise.
