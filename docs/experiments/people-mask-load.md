# GPU load of the default preset, and people outlines beside it (2026-12-21)

How much GPU time does the app use, and can a model that outlines people run next to it? This decides how the live camera can use one. Every number is in `people-mask-load.json` (ROG Flow X16) and `people-mask-load-m2-max.json` (MacBook Pro).

## Setup

- **Machine:** ROG Flow X16, RTX 4070 Laptop GPU, i9-13900H, on AC power (Turbo). Laptop screen at 120 Hz, as on the M2 Max, with one external monitor connected. Chrome 159.
- **App:** www.fractaleyez.com with `?perf=1`, signed out, default preset, all four layers on, full screen (1707x1010), a drum loop as a fake microphone. Live camera off.
- **Model:** RF-DETR Seg Nano (FP16, score cutoff 0.3) from [browser-vision-bench](https://github.com/c0d3ster/browser-vision-bench), in a small window over the app, in the same Chrome. The window was brought to the front before each run and checked every 1.5 seconds. No run was hidden.
- **Three rounds** with the tiers in a different order each time and nothing else in use. Tables show the median, with the lowest and highest in brackets.

## The app alone

"At 60 fps" is mean GPU time per frame x drawn fps / 60. The benchmark's GPU load always draws 60 times a second, so this puts both on one scale. On this machine Light is 2.4 ms, Medium 5.2 to 5.5 ms and Heavy 8.4 ms.

| Tier | GPU per frame | Drawn fps | At 60 fps | Closest load |
|---|---|---|---|---|
| Balanced | 1.5 ms | 60 | **1.5 ms** (1.5 to 1.9) | Below Light |
| Quality | 2.0 ms | 119 | **4.0 ms** (2.0 to 4.3) | Between Light and Medium |
| Ultra | 3.2 ms | 120 | **6.4 ms** (5.0 to 6.6) | Between Medium and Heavy |

- **Ultra has no frame cap,** so its cost follows the screen. Here it draws 120 a second. On a 240 Hz screen it draws 239, and its GPU time at 60 fps was 11.8 ms, above Heavy (see Limits).
- Treat this as a rough scale. The GPU changes its clock with load, and a slower clock makes each frame look more expensive.

## With Seg Nano running

| What else is running | Masks/s it could do | Lag | Model call | Under 100 ms old | Live score |
|---|---|---|---|---|---|
| Nothing | 22 (21 to 22) | 83 ms (83 to 83) | 36.0 ms | 39% | 70.8 |
| App, Balanced | 21 (21 to 21) | 83 ms (83 to 83) | 38.0 ms | 33% | 70.4 |
| App, Quality | 20 (20 to 20) | 83 ms (83 to 83) | 40.3 ms | 29% | 70.2 |
| App, Ultra | 19 (19 to 19) | 84 ms (83 to 91) | 42.8 ms | 26% | 69.9 |
| Bench Light | 21 (21 to 21) | 83 ms (83 to 83) | 33.4 ms | 34% | 70.2 |
| Bench Medium | 18 (17 to 18) | 92 ms (92 to 92) | 34.1 ms | 20% | 68.8 |
| Bench Heavy | 13 (12 to 13) | 117 ms (117 to 117) | 40.7 ms | 2% | 65.8 |

| Tier | App fps alone | With Seg Nano | Frames over 50 ms, per run |
|---|---|---|---|
| Balanced | 60 | 60 | 1 of 1884 |
| Quality | 119 | 119 | 1 of 3789 |
| Ultra | 120 | 119 | 1 of 3834 |

- **Every tier costs the model less than the Medium load.** Seg Nano loses 1 to 3 masks a second beside the app, against 4 beside Medium.
- **Lag lands on 83 ms in most rows.** A result can only appear at a screen update, every 8.3 ms at 120 Hz, so small differences round to the same step. Only Medium and Heavy push it further.
- **The app keeps its frame rate on every tier**, within 1%.

## MacBook Pro, M2 Max

The same test on a second machine.

- **Machine:** MacBook Pro 16-inch, M2 Max with the 38-core GPU, 64 GB, on AC power. Built-in screen at 120 Hz, with one external monitor connected. macOS 15.5, Chrome 159.
- **App:** the same site and preset, in a Chrome app window with no address bar (1728x995), with a drum loop as a fake microphone.
- **Model:** RF-DETR Seg Nano (FP16) at the 0.3 cutoff, as on the X16.
- **Three rounds** with the tiers in a different order each time. A check every 5 seconds confirmed the benchmark window stayed in front of the app.

The benchmark's loads on this machine: Light 3.5 ms, Medium 7.3 ms, Heavy 14.0 ms.

| Tier | GPU per frame | Drawn fps | At 60 fps | Closest load |
|---|---|---|---|---|
| Balanced | 2.9 ms | 60 | **2.9 ms** (2.7 to 3.0) | Below Light |
| Quality | 3.5 ms | 119 | **7.0 ms** (6.7 to 8.1) | Medium |
| Ultra | 6.0 ms | 119 | **12.0 ms** (10.0 to 14.1) | Between Medium and Heavy |

| What else is running | Masks/s it could do | Lag | Model call | Under 100 ms old | Live score |
|---|---|---|---|---|---|
| Nothing | 30 (24 to 31) | 59 ms (58 to 67) | 28.1 ms | 75% | 73.2 |
| App, Balanced | 30 (30 to 30) | 58 ms (58 to 59) | 28.0 ms | 83% | 74.1 |
| App, Quality | 30 (30 to 30) | 68 ms (67 to 74) | 28.6 ms | 71% | 72.6 |
| App, Ultra | 29 (29 to 30) | 67 ms (67 to 68) | 29.2 ms | 73% | 72.8 |

| Tier | App fps alone | With Seg Nano | Frames over 50 ms, per run |
|---|---|---|---|
| Balanced | 60 | 60 | 0 of about 1970 |
| Quality | 119 | 120 | 0 of about 3940 |
| Ultra | 119 | 120 | 0 of about 3945 |

- **Seg Nano barely notices the app.** It keeps 29 or 30 masks a second on every tier, and lag rises by about 10 ms at most.
- **The screen caps Ultra here.** At 120 Hz, Ultra draws as often as Quality, so its higher cost comes from heavier frames, not more of them.
- **GPU time at 60 fps overstates the cost.** Quality measures as Medium and Ultra close to Heavy, but against the benchmark's own Medium load the model loses far more (this machine: 18.6 masks a second, 92 ms).
- **One slow run with nothing else running:** round 2 gave 24 masks a second and 67 ms, the others 30 and 58 ms. Nothing in the run explains it.

## Both machines

| On Quality | X16 | MacBook Pro |
|---|---|---|
| Masks a second | 20 | 30 |
| Lag | 83 ms | 68 ms |
| App frame rate kept | Within 1% | Within 1% |

## In the app, on a live camera

**Not run yet on either laptop.** This repeats the test with the model inside the app (`docs/prd/people-regions.md`, M2.3), on Quality with every layer of the default preset on.

1. Open the app with `?flags=peopleRegions&perf=1`, press C for the camera, pick Quality in Settings and let it settle.
2. With every region on Everywhere, run the console lines under Repeat it and note `1000 / gap.mean`, the frame rate.
3. Set Video to People with its region button, wait for "Camera on", and run:

```js
window.perfProbe.reset()
// about 10 seconds later
const { gap, latencies, gauges, shares } = window.perfProbe.summary()
console.log({
  fps: 1000 / gap.mean,
  medianLagMs: latencies['people.lag'].p50,
  masksPerSecond: gauges['people.masksPerSecond'], // over the last 2 seconds
  under100ms: shares['people.maskUnder100ms'],
})
```

Lag runs from the camera frame reaching the page to the start of the app frame that draws it with its mask. The screen adds its own.

| On Quality | Target | X16 | MacBook Pro |
|---|---|---|---|
| Median lag | 200 ms at most | | |
| Masks a second | At least 10 | | |
| App frame rate, regions off and on | Within 10% | | |
| Mask under 100 ms old | Report only | | |

## Two hour run

**Not run yet.** For the X16 (`docs/prd/people-regions.md`, M3.2).

1. Open the app with `?flags=peopleRegions&perf=1`, press C for the camera, pick Quality in Settings and set Video to People.
2. Once "Camera on" shows, reload the page and set Video to People again, so the log starts with the masks.
3. Note the memory of the tab and of the GPU process in Chrome's Task Manager (Shift+Esc) at 10 and at 120 minutes. The log only sees the page's own JS heap, not the worker's memory or the GPU's.
4. Keep the tab visible for two hours, with someone in frame now and then, then run:

```js
const { rows, heapChange, maskRateChange } = window.perfProbe.longRun()
console.table(rows.map(({ gauges, ...row }) => ({ ...row, ...gauges })))
console.log({ heapChange, maskRateChange })
```

There is a row a minute. `heapChange` compares the last minute with minute 10, and `maskRateChange` the last 10 minutes with the first 10. Both are shares, so 0.1 is 10% more.

| | Target | X16 |
|---|---|---|
| JS heap, 120 minutes against 10 | Within 10% | |
| Tab memory, 120 minutes against 10 | Within 10% | |
| GPU process memory, 120 minutes against 10 | Within 10% | |
| Mask rate, last 10 minutes against first 10 | Within 10% | |
| three.js geometries, textures and programs | Do not climb | |

## Limits

- Two machines and one preset. Not covered: the live camera, heavier presets, 4K, integrated graphics.
- The keyboard or mouse was used for about 20 seconds as round 1 started Ultra. Its numbers match round 3, so they are kept.
- **The X16 rounds replace an earlier run at cutoff 0.55, with the screen at 240 Hz.** Speed and live scores matched within a mask a second and half a point, so the cutoff doesn't change the cost. Lag was 71 to 75 ms there, apart from Ultra, which drew 239 frames a second and left Seg Nano 17 masks a second at 83 ms. That is the case to expect on a 240 Hz screen.

## Repeat it

Open the app with `?perf=1`, pick a tier, let it settle, then in the console:

```js
window.perfProbe.reset()
// about 10 seconds later
const { gpuTimer, gpuFrame, gap } = window.perfProbe.summary()
console.log(gpuTimer, 'at 60 fps:', (gpuFrame.mean * (1000 / gap.mean)) / 60, 'ms')
```
