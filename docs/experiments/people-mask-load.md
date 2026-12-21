# GPU load of the default preset, and people outlines beside it (2026-12-21)

How much GPU time does the app use, and can a model that outlines people run next to it? This decides which model the live camera can use. Raw numbers: `people-mask-load.json`.

## Setup

- **Machine:** ROG Flow X16, RTX 4070 Laptop GPU, i9-13900H, on AC power (Turbo). Laptop screen at 240 Hz. Chrome 159.
- **App:** www.fractaleyez.com with `?perf=1`, signed out, default preset, all four layers on, a drum loop as a fake microphone. Live camera off.
- **Models:** RF-DETR Seg Nano (FP16) and MediaPipe Selfie from [browser-vision-bench](https://github.com/c0d3ster/browser-vision-bench).
- One run per setting, about 8 s each for the app alone.

## The app alone

"At 60 fps" is mean GPU time per frame x drawn fps / 60. The benchmark's GPU load always draws 60 times a second, so this puts both on one scale.

| Tier | Full screen, 1707x1011 | Drawn fps | At 60 fps | Window, 1036x849 | At 60 fps |
|---|---|---|---|---|---|
| Saver | not measured | 30 | | 1.82 ms | 0.9 ms |
| Balanced | 1.62 ms | 60 | 1.6 ms | 0.82 ms | 0.8 ms |
| Quality | 0.84 ms | 120 | 1.7 ms | 0.95 ms | 1.9 ms |
| Ultra | 2.70 ms | 238 | **10.7 ms** | 2.32 ms | **9.2 ms** |

The benchmark's loads on this machine: Light 2.4 ms, Medium 5.2 to 5.5 ms, Heavy 8.4 ms.

- **Saver, Balanced and Quality are below Light.**
- **Ultra is above Heavy**, mostly because it has no frame cap: on this screen it draws about 238 times a second.
- Treat this as a rough scale. The GPU changes its clock with load (390 MHz on Balanced, 1065 on Quality, 1650 on Ultra), and a slower clock makes each frame look more expensive.

## With a model running

The benchmark ran in a small window over the full screen app, in the same Chrome. Its own loads ran later, with the app closed.

| What else is running | Seg Nano masks/s | Seg Nano lag | Seg Nano model call |
|---|---|---|---|
| Nothing | 21 | 71 ms | 37.0 ms |
| App, Balanced | 21 | 75 ms | 39.1 ms |
| App, Quality | 20 | 79 ms | 41.5 ms |
| App, Ultra | 18 | 75 ms | 47.1 ms |
| Bench Light | 20 | 75 ms | 35.9 ms |
| Bench Medium | 16 | 92 ms | 37.5 ms |
| Bench Heavy | 12 | 108 ms | 42.7 ms |

| Tier | App fps alone | With Seg Nano | Frames over 50 ms with Seg Nano |
|---|---|---|---|
| Balanced | 66 | 61 | 13 of 2094 |
| Quality | 118 | 117 | 2 of 3394 |
| Ultra | 236 | 217 | 1 of 16159 |

- **On Balanced and Quality, Seg Nano runs almost as fast as on its own**, and the app keeps its frame rate.
- **The two methods disagree on Ultra.** By GPU time it is as heavy as Heavy, and its model call was the slowest of all. But Seg Nano still gave 18 masks a second, against 12 under Heavy.

## Do not rely on yet

- **The Ultra run with Seg Nano.** Its live score fell to 47.5 (about 70 on the other tiers) and it ran much longer than the others, so a clip probably stalled. The laptop was also in use during these runs. It needs a clean rerun.
- **The 13 long frames on Balanced.** Not explained.
- **Selfie without the app.** Not measured: the benchmark window was hidden by then.
- Not covered: the live camera, heavier presets, 4K, integrated graphics, other machines.

## Repeat it

Open the app with `?perf=1`, pick a tier, let it settle, then in the console:

```js
window.perfProbe.reset()
// about 10 seconds later
const { gpuTimer, gpuFrame, gap } = window.perfProbe.summary()
console.log(gpuTimer, 'at 60 fps:', (gpuFrame.mean * (1000 / gap.mean)) / 60, 'ms')
```
