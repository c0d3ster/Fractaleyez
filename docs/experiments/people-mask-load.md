# GPU load of the default preset, and people outlines beside it (2026-12-21)

How much GPU time does the app use, and can a model that outlines people run next to it? This decides how the live camera can use one. Every number is in `people-mask-load.json`.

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

## Limits

- One machine and one preset. Not covered: the live camera, heavier presets, 4K, integrated graphics.
- The keyboard or mouse was used for about 20 seconds as round 1 started Ultra. Its numbers match round 3, so they are kept.
- **These replace an earlier run at cutoff 0.55, with the screen at 240 Hz.** Speed and live scores matched within a mask a second and half a point, so the cutoff doesn't change the cost. Lag was 71 to 75 ms there, apart from Ultra, which drew 239 frames a second and left Seg Nano 17 masks a second at 83 ms. That is the case to expect on a 240 Hz screen.

## Repeat it

Open the app with `?perf=1`, pick a tier, let it settle, then in the console:

```js
window.perfProbe.reset()
// about 10 seconds later
const { gpuTimer, gpuFrame, gap } = window.perfProbe.summary()
console.log(gpuTimer, 'at 60 fps:', (gpuFrame.mean * (1000 / gap.mean)) / 60, 'ms')
```
