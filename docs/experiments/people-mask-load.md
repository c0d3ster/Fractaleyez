# GPU load of the default preset, and people outlines beside it (2026-12-21)

How much GPU time does the app use, and can a model that outlines people run next to it? This decides how the live camera can use one. Every number is in `people-mask-load.json`.

## Setup

- **Machine:** ROG Flow X16, RTX 4070 Laptop GPU, i9-13900H, on AC power (Turbo). Laptop screen at 240 Hz, with two external monitors connected. Chrome 159.
- **App:** www.fractaleyez.com with `?perf=1`, signed out, default preset, all four layers on, full screen (1707x1010), a drum loop as a fake microphone. Live camera off.
- **Model:** RF-DETR Seg Nano (FP16) from [browser-vision-bench](https://github.com/c0d3ster/browser-vision-bench), in a small window over the app, in the same Chrome.
- **Three rounds** with the tiers in a different order each time and nothing else in use. Tables show the median, with the lowest and highest in brackets.

## The app alone

"At 60 fps" is mean GPU time per frame x drawn fps / 60. The benchmark's GPU load always draws 60 times a second, so this puts both on one scale. On this machine Light is 2.4 ms, Medium 5.2 to 5.5 ms and Heavy 8.4 ms.

| Tier | GPU per frame | Drawn fps | At 60 fps | Closest load |
|---|---|---|---|---|
| Balanced | 1.6 ms | 64 | **1.7 ms** (1.4 to 2.0) | Below Light |
| Quality | 1.3 ms | 118 | **2.5 ms** (2.0 to 2.8) | Light |
| Ultra | 3.0 ms | 239 | **11.8 ms** (11.2 to 11.9) | Above Heavy |

- **Ultra is heavy because it has no frame cap.** Each frame is only about twice the cost of the others, but on this screen it draws 239 a second.
- Treat this as a rough scale. The GPU changes its clock with load, and a slower clock makes each frame look more expensive.

## With Seg Nano running

| What else is running | Masks/s it could do | Lag | Model call | Under 100 ms old | Live score |
|---|---|---|---|---|---|
| Nothing | 22 (22 to 22) | 71 ms (71 to 71) | 34.4 ms | 60% | 70.8 |
| App, Balanced | 21 (20 to 21) | 75 ms (75 to 75) | 37.4 ms | 52% | 70.7 |
| App, Quality | 20 (20 to 20) | 75 ms (75 to 79) | 39.6 ms | 49% | 70.4 |
| App, Ultra | 17 (17 to 18) | 83 ms (83 to 87) | 46.2 ms | 34% | 69.0 |
| Bench Light | 21 (21 to 21) | 75 ms (75 to 75) | 32.7 ms | 52% | 69.7 |
| Bench Medium | 18 (18 to 18) | 87 ms (83 to 87) | 33.3 ms | 33% | 67.9 |
| Bench Heavy | 13 (13 to 13) | 104 ms (104 to 104) | 40.0 ms | 6% | 65.7 |

| Tier | App fps alone | With Seg Nano | Frames over 50 ms, per run |
|---|---|---|---|
| Balanced | 64 | 65 | 1 of 2048 |
| Quality | 118 | 119 | 1 of 3753 |
| Ultra | 239 | 237 | 1 of 7649 |

- **Balanced and Quality act like the Light load.** Seg Nano loses 1 or 2 masks a second.
- **Ultra acts like the Medium load**, not Heavy, even though its GPU time is above Heavy. So GPU time at 60 fps overstates what a high frame rate costs the model. Why is not known.
- **The app keeps its frame rate on every tier**, within 1%.

## Limits

- One machine and one preset. Not covered: the live camera, heavier presets, 4K, integrated graphics.
- In round 2, the benchmark window was hidden for about 12 seconds while its own loads ran. Its numbers match the other two rounds, so they are kept.
- These replace an earlier single run made while the laptop was in use.

## Repeat it

Open the app with `?perf=1`, pick a tier, let it settle, then in the console:

```js
window.perfProbe.reset()
// about 10 seconds later
const { gpuTimer, gpuFrame, gap } = window.perfProbe.summary()
console.log(gpuTimer, 'at 60 fps:', (gpuFrame.mean * (1000 / gap.mean)) / 60, 'ms')
```
