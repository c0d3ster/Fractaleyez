# PRD: People Regions

Status: active, 2026-12-21. Owner: Dakota.
Inputs: [browser-vision-bench](https://github.com/c0d3ster/browser-vision-bench) (model results, street and close up, and a blind test of how much lag people notice), `docs/experiments/people-mask-load.md` (GPU load beside the app), `docs/implementation-plans/site-roadmap.md` (exhibit mode)

## Summary

Each layer gets a region: Everywhere, People or Background. A fractal can fill the people on camera while the rest of the picture stays as it was, or fill everything except them. RF-DETR Seg Nano finds the people, in the browser, on the viewer's own machine.

## Problem

The live camera is only a picture. Every layer covers the whole frame, so nothing reacts to the people in it. At an exhibit or on a stream, people are the most interesting thing in view, and today the visuals can't tell them from the wall.

## Goals

1. Any layer can be limited to people or to the background, and all four blend modes keep working.
2. Someone who walks into frame sees the visuals respond without instructions.
3. The mask keeps up with movement and the visuals keep their frame rate (see Targets).
4. Camera frames never leave the device, and no frame, mask or count is stored.
5. Anyone not using it pays no extra GPU work and sees no camera prompt. The model (32 MB with its runtime) downloads in the background once startup is over, so a region is quick to turn on. Phones, data saver, mobile data and browsers without WebGPU are left out.

## Non-goals

- A second model. MediaPipe Selfie is ruled out, including as a fallback (see Model).
- Telling people apart, or guessing age, gender or mood.
- Recording frames or masks, or running the model on a server.
- Trailing, glow, presence, eyes and the other ideas under Later. Each gets its own PRD.

## Users

- **Streamers:** one person filling the frame, close to a webcam.
- **Exhibit visitors:** one to ten people walking past, often in the dark or in stage light.
- **Performers:** need it to never hurt the frame rate mid-show.

## Model

**RF-DETR Seg Nano, FP16, WebGPU, score cutoff 0.3.** Apache 2.0. Its weights are sent as 8 bits and turned back into FP16 in the browser, so it is a 28 MB download instead of 62 and scores the same in the bench (close up 93.1 against 92.4, street 80.7 against 80.8, one run each).

| Model | Why or why not |
|---|---|
| RF-DETR Seg Nano | Best mix of accuracy, speed and license. Holds up on movement and stage light |
| YOLO26n-seg | Similar accuracy and speed, but AGPL or a paid license, and this is a paid hosted app |
| Sparrow Seg | Similar street accuracy, but much slower: 92 ms on the M2 Max with nothing else running, against 50 for Nano |
| MediaPipe Selfie | Fastest, but lost the dancer's legs (56 against 90), scored about 53 on street clips against 80, and its edges look jagged in motion |

- **Cutoff 0.3, not the 0.55 first used.** It scored as well or better on all eight outline clips and finds more people in the dark (DJ clip: 75 to 90). It marked 4 of 242 photos without people, up from 1, and nothing in an empty room.
- **FP16 over FP32:** half the download. FP32 is slightly faster on the X16 when the GPU is idle, but not under load.
- **Known limits:** the close up test is four clips. Both webcam clips show one person barely moving.

## Targets

Measured with every layer of the default preset on, on the Quality tier.

| Metric | Target | X16, RTX 4070 Laptop | MacBook Pro, M2 Max |
|---|---|---|---|
| Median lag, camera frame arriving to that frame and its mask on screen | 200 ms at most | 83 ms | 68 ms |
| Masks a second | At least 10. Below 8 lowers the quality tier | 20 | 30 |
| App frame rate against the same look without regions | Within 10% | 119 fps | 119 to 120 fps |
| Share of time the mask is under 100 ms old | Report only | 29% | 71% |

- **Where the limits come from:** a blind test in the bench, one person with three tries at each setting. With the camera picture held (see Region behavior), lag up to 231 ms never bothered them and 281 ms always did, so 200 ms leaves some margin. They also felt the picture slip behind the beat from about 150 ms, which is worth keeping under when a machine can. 12 masks a second never bothered them, 10 did once in three, and 8 twice in three, so 10 is the aim and only a rate that stays below 8 changes anything.
- The two limits were tested one at a time, not together. A slow machine will hit both at once.
- On Ultra the X16 still passes, at 19 masks a second and 84 ms. The MacBook Pro keeps 29 and 67 ms. On a 240 Hz screen Ultra draws twice as many frames, and the X16 had 17 masks a second at 83 ms.
- Both machines ran at 120 Hz with one external monitor, and the 0.3 cutoff.
- Medians of three rounds on each machine, in `docs/experiments/people-mask-load.md`.
- These runs had the model in a second window on test clips, not in the app on a live camera. M2.3 repeats them in the app.
- Lag leaves out the camera and the screen, which add their own.
- Not measured: integrated graphics, 4K, heavy presets, phones.

## Region behavior

The region gives each pixel a weight from 0 to 1. It multiplies the layer's color and its coverage, so the four blends keep their math. With the camera at the back and a People layer in front:

| Blend | On people |
|---|---|
| Over | The layer replaces the person, a solid silhouette |
| Mask | The person shows through the layer's dark parts |
| Screen | A glow over the person, who stays visible |
| Difference | Inverted colors, only on the person |

- The default is Everywhere, which looks exactly as it does today.
- **Camera on, nobody in frame:** People layers are empty and Background layers fill the frame. The mask fades in and out, so walking in is a reveal.
- **People are found in what the Video layer shows:** the live camera, or the clip that is playing. While one clip fades into the next, it is the one that shows more. A clip never opens the camera, though it stays on for 10 seconds after a switch to one, so switching back shows it at once. (Changed 2026-12-25: the mask used to come from the camera whatever Video showed.)
- **Video off, or with nothing selected:** there is nobody to find, so every region draws as Everywhere and nothing runs. Video at 0% opacity counts as on.
- **No mask available** (camera blocked, no WebGPU, model failed to load): every region draws as Everywhere, so shared presets still look right.
- **The camera picture waits for its mask.** While a region is in use, each camera frame is shown together with the mask made from it, so the outline always fits the person. The camera then updates only as often as the mask and is late by the lag above. Everything else keeps its own frame rate. In the blind test, a mask trailing a live picture was noticed from about 106 ms, and always at 155.
- A clip waits for its mask in the same way while someone is in it, so it then plays at the mask's rate. With nobody in it there is no outline to fit and it plays at its own rate (it goes back to that a second after the last person was found). When it starts to wait it keeps its frame until a mask catches up, so it never jumps back. A built-in clip has its people found ahead of time (`docs/people-model.md`), so it always plays at its own rate and never waits.
- With no region in use, or no mask available, the camera picture is live, as it is today.
- **Region changes crossfade** over the user's Crossfade Duration: picking a region, going back to Everywhere, the first mask coming in, and the mask being lost. A layer that is fading out keeps its shape.
- The mask uses the same crop and mirroring as the camera picture.
- Post effects run after the regions, as they do now.
- **Cutting out the background needs no control of its own:** set Video to People. What replaces the background is whatever is behind Video in the stack, or black. To put visuals behind a person, Video goes in front with the Over blend.

## Plans

Regions are free on every plan, guests included. The plans of the people effects are in `docs/prd/monetization.md` (Free and Lucid options).

## Later: ideas that build on this

None of these are in this PRD, and none are tasks yet. Each needs its own PRD. They are kept here so they aren't lost.

Trails, glow and other effects on the people mask are now in `docs/prd/people-effects.md`. An outline that moves with the music is a type of the Frequency layer (`docs/prd/frequency-layer.md`).

**Other ideas.** Free or premium is not decided.

| Idea | What people see | Also needs |
|---|---|---|
| Visuals behind me | One click sets up Video in front, on Over, set to People | Nothing new |
| Presence | More movement or more people means more energy, alongside the music | Frame difference, or a count of people |
| Eyes | The eye logo sits over people's eyes | A face model, a lit face, and a camera facing the crowd |
| Body pose | Hands up on a drop fires Shockwave | A body keypoint model |
| Hand gestures | A palm or a fist changes the look | A hand model, close up only |
| Objects | A prop or totem triggers its own effect | A detector, custom trained for unusual props |
| Screen feedback | The camera films its own screen, an endless tunnel | A camera behind the crowd |
| Auto regions | Auto mode picks regions by itself | Rules for when it should |

What this PRD does for them: the mask is one shared texture that any layer or effect can read, not something private to the compositor.

## Slow machines

On Auto quality, the mask rate moves the tier as well as the frame rate does:

| Masks a second | What Auto does |
|---|---|
| Below 8 for 3 seconds | Goes to the light model first (below). With that one running, or none to go to, drops one tier, and repeats down to Saver if it is still slow |
| 8 to 12 | Nothing, so it doesn't bounce between two tiers |
| 12 or more for 10 seconds | May climb again, if the frame rate allows it too |

- If a climb makes the mask slow again, Auto drops back and waits longer before the next try, as it already does for Ultra.
- The light model (`docs/people-model.md`, The light model) comes before a lower tier, whether the tier is Auto's or the user's. The large one goes on until the light one has an outline, so nothing on screen shows the change. The large one is tried again after 15 seconds, out of sight, and takes over once it keeps up; each try that fails doubles the wait, up to 4 minutes, and picking a higher tier by hand tries it at once. Saver picked by hand goes to it at once, and a machine that cannot run the large one keeps it. It also finds people while the large one downloads and starts. `?people=full` turns all of this off.
- When neither is left to change, nothing else does. Regions stay on with a slower mask and a choppier camera picture, even past 200 ms of lag.

Regions are never switched off for being slow, because a People layer would then cover the whole frame mid-show.

## Data

`LayerMeta` (`src/config/configDefaults.ts`) gains `region: 'everywhere' | 'people' | 'background'`. It is a bare value like `blendMode`, stored only when it isn't Everywhere. Unknown values load as Everywhere, and old presets load unchanged. Which camera to use stays per browser, never in a preset.

## Mask pipeline

- `PersonMask` shares the existing `cameraSource`, runs the model in a worker and publishes the newest mask as one shared texture, which `LayerCompositor` reads, together with the camera frame it was made from, which the camera picture shows.
- The model sits behind one interface, frame in and mask out, with a fake version for tests and for M1.
- Drawing never waits for the model: only the camera picture is held, and the visuals keep drawing. The worker takes only the newest frame, with no queue. At most two camera frames are kept, the one on screen and the one being worked on, and each is released once replaced.
- If the worker fails or stops answering, the camera picture goes back to live and every region draws as Everywhere, so the picture never freezes.
- It runs only while an enabled layer uses People or Background. Once none does, it looks at no more pictures, but stays ready so a region clicked back on shows at once: the camera is released after 10 seconds and the model after 60.
- `browser-vision-bench` has working code to port: `src/worker/onnx.ts`, `src/lib/preprocess.ts`, `src/lib/decode.ts` and `src/lib/masks.ts`.

## Download

- The model and the ONNX Runtime files are served from our own storage (the public R2 bucket) under a versioned name, and cached in the browser after the first load.
- The download starts as soon as a layer uses People or Background, with progress shown: when someone picks a region, or when a preset or shared link that uses one loads. The browser then asks for the camera, when Video shows it. (Changed 2026-12-23: presets used to wait for a click.)
- **A look with a region never shows before its region works,** since it would be the wrong picture:
  - **Opening a preset link:** a loading screen (`src/loader/`) covers the visual: the title in Michroma, which comes into focus as the download goes, over the spinning eye. Then the finished visual fades in. The landing page is meant to use the same title and eye.
  - **Loading a preset later:** the one on screen plays on, with the download's progress in the status line, and crossfades to the new one once it is ready. Picking another preset meanwhile drops the wait.
  - **When regions can't run** (no WebGPU, a failed download, a blocked camera, or a camera prompt left unanswered for 20 seconds), the look shows anyway with every region as Everywhere.

## Controls

- One icon button beside each layer's blend picker (`LayerBlendPicker`) cycles Everywhere, People and Background, on desktop and on the mobile layer page. It has an info line and an accessible label.
- It shows whenever Video is on, or when the loaded preset already uses a region.
- A camera-on indicator shows whenever the mask is using the camera: over the visual, or only in the expanded config window while that is open.
- Only a person changes a region. Auto mode leaves regions alone for now.

## Rollout

The region buttons sit behind a `peopleRegions` flag in `src/config/featureFlags.ts` until M3 is accepted. A preset that uses a region works with the flag off, and shows its buttons.

Unattended sessions have no camera or real GPU. Criteria marked **Owner check** are run by Dakota on the X16 and the Mac before that PR merges, and the PR must list them as not yet run.

## Milestones

Stacks: `regions: M1.1 -> M1.2 -> M2.2 -> M2.3 -> M3.1 -> M3.2`, `solo: M2.1`

### M1: Regions with a fake mask

Status: todo
The data, the shader and the control, driven by a fake mask. Needs no model.
Acceptance: M1.1 and M1.2 are done.
Depends on: none
Open decision: none

### M2: Live mask

Status: todo
Nano runs in a worker on the camera and drives the regions.
Acceptance: M2.1, M2.2 and M2.3 are done, and the Targets are met on both laptops.
Depends on: M1
Open decision: none

### M3: Show ready

Status: todo
Slow machines, offline use and long runs.
Acceptance: M3.1 and M3.2 are done, and the flag can be turned on for everyone.
Depends on: M2
Open decision: none

## Proposed issues

- **M1.1 Region data and compositor.** Add the flag, `region` on `LayerMeta`, and a mask texture and per-layer region in `composite.glsl.ts`, with a fake moving mask behind the mask interface. Acceptance: with every region on Everywhere, `scripts/bench/parity.js` shows pictures identical to main; tests cover saving and loading `region`, an unknown value and an old preset; with the fake mask, each blend matches the Region behavior table in screenshots attached to the PR; with no mask, every region draws as Everywhere; the mask interface hands back the camera frame with its mask; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass. Depends on: none.
- **M1.2 Region button.** Add the button to the sidebar, the expanded view and the mobile layer page. Acceptance: a click cycles the three regions and the picture follows; it works by keyboard and names its state to a screen reader; it is hidden with the flag off, and with the camera off unless the preset uses a region; loading a preset that uses a region opens no camera prompt; guests can use it; a test shows Auto mode never changes a region. Depends on: M1.1.
- **M2.1 Host the model.** A script uploads the FP16 model and the ONNX Runtime files to R2 under versioned names with a long cache life, and the Apache 2.0 notice is added. Needs Dakota to run the upload with the R2 keys. Acceptance: the script has a dry run that lists each file with its size and hash; a second run uploads nothing; after the upload, the app's origin can fetch every file. Depends on: none.
- **M2.2 Mask worker.** Port the model code into a worker behind the mask interface, with cutoff 0.3 and newest-frame-only. Acceptance: decoding tests ported from the bench pass; a test shows frames arriving while the model is busy are skipped, not queued; a failed download or missing WebGPU reports a reason and leaves the visuals running. **Owner check:** the mask on a still photo matches the bench's. Depends on: M1.1, M2.1.
- **M2.3 Live camera regions.** Connect the worker to `cameraSource` and the compositor, add download progress and the camera-on indicator, and report mask lag and masks a second in `?perf=1`. Acceptance: with no region in use, the model is at most downloaded in the background, never started, and the camera is released; blocking the camera draws every region as Everywhere; a test shows the camera picture changes only together with its mask while a region is in use, is live otherwise, and goes back to live if the worker stops answering; replaced camera frames are released. **Owner check:** with Video in front on Over and set to People, and Fractal behind it, the person appears over the fractal with no camera background; the outline stays on a fast moving person, with no trailing, and is mirrored correctly; edges look at least as good as Nano in the bench's live preview; the Targets are met on both laptops, with results added to `docs/experiments/`. Depends on: M1.2, M2.2.
- **M3.1 Slow machines.** Feed the mask rate into Auto quality (`src/visualization/quality-controller.ts`, `quality-governor.ts`) as in Slow machines. Acceptance: tests with a fake slow model show Auto drops one tier at a time, stops at Saver, leaves the tier alone between 8 and 12 masks a second, and doesn't bounce between two tiers; a tier the user picked never changes; regions stay on throughout, Saver included; with no region in use, Auto behaves as on main. Depends on: M2.3.
- **M3.2 Offline and long runs.** Keep the model cached for use with no network, and soften the mask's edge. Acceptance: with the app already open, turning a region on works offline once the model was downloaded before. **Owner check:** a two hour run on the X16 shows no steady memory growth and no drop in mask rate; one person at 1 to 3 m and a group at 3 to 8 m are found in show lighting. Depends on: M3.1.

## Open questions

1. (decided for now, 2026-12-21) Will the first exhibit's camera face the crowd or sit behind it? It faces the front of the people, with the visual also in front of them, so the camera does not capture the visual. People see their own face and the output directly. Two later setups to keep in mind:
   - **Performing:** the camera is in front and the visual is behind the performer, so the mask has to tell the person apart from the visual to prevent a mirror effect.
   - **Behind people:** the camera may sit behind them, such as for a far away crowd view or another exhibit layout.
