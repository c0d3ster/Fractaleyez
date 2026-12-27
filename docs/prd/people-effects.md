# PRD: People Effects

Status: active, 2026-12-23. Owner: Dakota. Wanted for the Roboflow demo at new year.
Inputs: `docs/prd/people-regions.md` (the mask, its targets and its download), `docs/prd/layer-picker.md` (sub-tabs), the clickable prototype ([Fractaleyez people effects](https://claude.ai/artifact/HSMimmhezvhbPqXKtmhFrz), private to Dakota)

## Summary

The Video layer gets a People tab with effects that react to the person in the picture: trails, lines and light around their outline, a shockwave in their shape, a third eye on their forehead, a tunnel that follows their head and visuals that tilt with their body. They work on the live camera and on any clip with a person in it.

## Problem

The app can find people, but all it does with them is choose where a layer shows. It also looks only at the camera, so a clip with a dancer in it does nothing.

## Goals

1. Someone in front of the camera sees the visuals answer their own movement within a second.
2. The effects follow whatever Video shows, camera or clip.
3. Effects combine freely, with regions, with each other and with the usual effects.
4. The app's frame rate stays within 10% of the same look without them, on the X16 and the MacBook Pro.
5. Everything saves in a preset, so a show can switch looks with the number keys.

## Non-goals

- A second model before M5. The forehead is worked out from the outline first (see Third eye).
- An outline that moves with the frequency bands. That is the Outline type in `docs/prd/frequency-layer.md`.
- An RGB split. That is a regular effect, for later.
- More than one Video layer, or a different effect per person.
- Hotkeys. Q to U are taken, and presets already switch looks.
- Auto mode turning these on.

## What the mask looks at

- **The picture on the Video layer:** the camera when it is live, otherwise the clip that is playing. While one clip fades into the next, it is the one that shows more.
- Region buttons show on every layer whenever Video is on, not only with the camera.
- A clip is held to its mask the same way the camera is, so an outline always fits the person. The clip then updates as often as the mask does.
- **Video off:** there is nobody to find, so regions draw as Everywhere and the effects stop. Video at 0% opacity counts as on, so an outline can show with no picture. This changes one thing: a region with a clip playing, or with Video off, used to open the camera without showing it, and no longer does.
- A clip never opens the camera.

## People tab

The Video column gets two sub-tabs, **Clips** (what it shows today) and **People**, in the sidebar, the expanded view and the mobile Video page.

| Group | Controls | How it works |
|---|---|---|
| Trail | Off, Smear, Echoes, Color | Pick one. A Length slider, 0.3 to 2 s, and the Silhouette and Mask Layers switches |
| Outline | Contours, Shockwave, Glow, Disperse | Chips that combine. An Out / In switch for Contours and Shockwave, and a Reach slider |
| Follow | Third eye, Tunnel, Lean | Three chips that combine. Tunnel is dimmed with Orbit off, and Lean with Orbit and Fractal both off |

- Everything is off by default. Color is the trail suggested first.
- Chips look and flash like the ones in Effects.
- A slider, switch or Follow chip with nothing to act on is dimmed, not hidden, so the tab never jumps. A dimmed chip can still be switched, so a look can be set up before its layer is on.
- Colors come from the palette. There is no color picker.
- **Model not ready:** the control that was clicked shows the download's progress, then its effect fades in.
- **Can't run** (no WebGPU, or the model failed): the controls are greyed out and the info strip gives the reason.
- Every effect fades in and out over the Crossfade Duration.

## Effects

| Effect | What people see |
|---|---|
| Smear | Movement leaves a soft streak that fades out |
| Echoes | Six copies of the person, each further back in time and fainter |
| Color echoes | The same copies, each tinted from the palette |
| Contours | The person's outline echoes outward with the music: every beat sends out a new line in a palette color. With In, the lines close in on the middle of the body |
| Shockwave | On a loud beat, a ring in the person's shape bursts out and bends everything behind it |
| Glow | Light around the outline that swells with the beat. With the Color Shift effect on it takes another palette color on each beat |
| Disperse | On a beat, the outer part of the person breaks into sharp pieces that fly outward, and what is behind them shows through. Then they come back |
| Third eye | The logo sits on the forehead and tilts with the head |
| Tunnel | The far end of the orbit tunnel and the center of the fractal stay behind the head |
| Lean | Orbit and the fractal tilt with the person's body, on top of Rotation |
| Skeleton (M5) | The person is hidden and a skeleton dances in their place, matching their moves |

- **Trails belong to the Video layer:** they sit right behind the person and use Video's opacity and blend mode. With People it shows on its own, with none of the clipped background around it. Two switches: **Silhouette** (off by default) makes the trail the person's flat shape instead of their picture, in palette colors with Color and dark with Smear and Echoes, which on a Background Video are holes like the person's own. **Mask Layers** (on by default) has the other layers' regions take the trail for the person: one on Background stays out of it and one on People shows in it. Off, they go by the person alone.
- **Outline effects draw over the finished stack,** before the regular effects, so the kaleidoscope mirrors them. They don't use Video's opacity.
- This Shockwave is separate from the one in Effects, which leaves from the center. Both can be on.
- **Nobody in frame:** outlines and trails fade out, and the logo, the tunnel and the tilt ease back to where they were.

### Contours

- Each beat starts one line at the outline, in the person's shape, that travels outward and fades by the end of Reach. Louder beats send a thicker, brighter line.
- The lines travel faster as the energy rises, so a drop throws them out quickly and a break lets them drift.
- With no beats, no new lines leave, and the ones already out finish their trip.
- Each line takes the next palette color, so several are usually visible at once, like echoes. At most 8, and past that the oldest fades early.
- It differs from Shockwave: Contours are thin lines on every beat that bend nothing, Shockwave is one burst on a loud beat that bends the picture.

### Disperse

- Each beat breaks the outer part of the person into sharp, irregular pieces that fly out past the outline and are back before the next beat (90 ms out, 380 ms back).
- The pieces come in three sizes (about 7, 15 and 30 pixels at 1080p), in a new pattern each burst. Each carries its bit of the picture unstretched, so it stays as sharp as the person. They are thrown, not slid out together: each flies its own distance, anywhere from none to the whole way, and up to half a radian off to one side, the small ones furthest, and fewer land the further out.
- Up to the default Reach (25) the pieces are compact and reach out evenly all round. Past it they turn into shards, more the longer the Reach: up to four times as long as they are wide and pointing away from the body, thrown up to 1.8 times the Reach, more of them far out, and some spots on the outline throwing theirs much further than their neighbors. At 50 they fly most of the way across the screen.
- How much of the person breaks up goes by how heavy the hit is and by the Reach, which sets the size of the whole effect. At the default Reach (25) it is 5% of the screen's height into the body on the quietest beat and 25% on the loudest. At a Reach of 5 it is 2% to 10%, and at 50 it is 8% to 40%, which still leaves the middle of a person. More pieces leave near the outline than deep inside. At 25% most of a head or an arm comes apart.
- Where a piece has left, what is behind the person shows through: the stack as it is off a person, when a layer is on People or Background. With every layer on Everywhere (the camera on its own, in a room) nothing else is behind them, so the hole shows what is just outside the outline, straight out from it: the room closes over where the piece was. That is a smear of the room, not the room itself, and it shows as streaks in the middle of a body that a heavy hit has broken up.
- Reach sets how far the pieces fly past the outline, the same slider as the other outline effects. A louder beat throws them further, up to the whole Reach.
- They always fly outward: the Out / In switch does not turn them.

### The same effects on the logo

- The Logo layer has the four outline effects too, around the logo's own shape: Contours, Shockwave, Glow and Disperse, with its own Out / In switch and its own Outline Reach. They are separate settings from the people's, so both can be on with different looks.
- They are on the logo's Motion tab, under Shake, which stays as it is: one row of chips, with the Out / In switch as a small pill at the end of the Outline heading's line (the People tab's is there too), and a Reach that takes no room until an effect is on. On a phone the Reach is a fourth setting on the page's one slider. Like the People tab they show with the `peopleEffects` flag, or in a look that has one on.
- The shape is the logo as drawn, every Type and copy: a Ring or a Spiral glows around each copy.
- On Zoom the outline is the largest copy's. It stays with that copy until it has all but faded away (about a twentieth of it left), then moves to the next one in. At a large Size the copies outgrow the screen, the outline leaves it and the Glow washes over the picture.
- Disperse breaks up less of a logo than of a person at the same settings, by how tall the logo is on the screen, so a small logo is not taken apart whole by a quiet hit. Where a piece has left, the stack without the logo shows.
- No model and no camera: the logo's effects work with Video off.

### Third eye

- The head is the top of the largest person's outline: its width gives the size, and the line from the shoulders gives the tilt. While too little of the body shows to read the tilt, the last one is kept for half a second and then eases upright.
- Raised arms can beat the head to the top of the outline, so the estimate has to follow the head's last position and refuse a sudden jump.
- With several people it follows the largest, and keeps to them until they leave or someone else is clearly larger for a second. Clearly larger means more than 1.25 times the area (decided in #484).
- When Video changes what it shows (another clip, or the camera), it starts over with the largest person of the new picture.
- It takes over the logo's position and size. The Logo Pad says it is following someone, and dragging the logo, on the pad or on the visual, turns Third eye off and moves the logo with the same drag. A click changes nothing.
- The logo's own Spin pauses while it follows, so the tilt shows. The chip is dimmed when the Logo layer is off, and turning Third eye on never adds or enables a layer (decided in #485).
- This is the first version. M5 moves it to the eye points of a body keypoint model, which also gives the tilt directly.

### Tunnel

- Uses the same head position. It moves the orbit's vanishing point and the fractal's center: Speed, Rotation and Cyclone work as before.
- It adds to the arrow keys and mouse steering instead of replacing them.
- It moves Orbit and the fractal, so its chip is dimmed when both are off (#484 had it move the Orbit only, changed after trying it).
- The far end moves while the particles up close stay about where they are, so the tunnel bends toward the head instead of sliding as a whole.

### Lean

Added in #484, which is its spec.

- It follows the tilt of the whole body, not where the person stands: the line that fits their outline best from the feet to the head (`bodyLean`), so it also turns with a camera that tilts. It first followed the line from the chest to the head, which an arm or big hair could swing by 60 degrees in half a second.
- It is eased twice over (a half-life of 0.15 s each), so the visual glides after the person instead of twitching with every step.
- The tilt adds to the bearing that Rotation turns, for Orbit and the fractal together. A look that spins keeps spinning at its speed and leans with the person, and with Rotation at 0 the visual tilts the same way and by about the same angle as the person.
- It never changes the stored Rotation or the bearing the Rotation dial draws, and dragging the dial works as before.
- With Cyclone on, half of Orbit's systems turn the other way, but all of them lean the same way. The fractal's Cyclone twist is not touched either: Lean tilts the whole picture.
- The camera's picture is mirrored, so the tilt is mirrored with it: the visual leans the way the person is seen to lean.
- With nobody in frame, or when it is turned off, the tilt eases back to 0.
- Its chip is dimmed when Orbit and Fractal are both off.

## Data

A `people` section that belongs to the Video layer: `trail` (`off`, `smear`, `echoes`, `color`), `trailLength`, `trailSilhouette`, `trailMask`, `contours`, `contoursDirection` (`out`, `in`), `shockwave`, `glow`, `disperse`, `reach`, `thirdEye`, `tunnel`, `lean`. Bare values, stored only when Video is in the stack. Old presets load with everything off, and an unknown value loads as the default.

## How it draws

- One pass turns each new mask into the **distance from the outline**, outside and inside. Contours, Shockwave and Glow all read it, and so will the Frequency layer's Outline type. It is made once per mask, not per frame.
- The mask is 78 by 78 for the whole picture, so the distance is smoothed before anything draws lines from it.
- Trails keep past pictures of the person at a reduced size, at most 2 seconds of them (about 30 MB of GPU memory at 480 by 270), taken once per mask. The memory is freed when Trail is off.
- With everything off, none of this exists: no pass, no memory, and the picture is identical to today's.
- Trails are the same on every quality tier. They are expected to cost little next to the people model, so lower tiers get a smaller size or fewer echoes only if the frame rate check in M1 fails. Effects never switch off by themselves mid-show.
- The one mask merges everyone, so the model's worker also sends each person on their own (their box and their own grid, everyone found), which is what the head is read from. The tracker is plain code on the main thread, stepped once per new mask and eased lightly once per frame.
- Using any of these effects counts as using the mask, for the download, the loading screen on preset links and the camera's release. Tunnel and Lean count while they have a layer to act on.

## Plans

Color echoes, Glow and Third eye are planned as free, and the rest as Lucid. The split, the 15s previews and the lock itself live in `docs/prd/monetization.md` (Free and Lucid options, M5.4), not here. Presets that use a Lucid effect play in full for everyone. During the demo everything is free behind the flag, and the flag comes off only once M5.4 there is in.

## Rollout

Behind a `peopleEffects` flag. As with regions, a preset that uses an effect works with the flag off and shows its controls.

Unattended sessions have no camera or real GPU. Criteria marked **Owner check** are run by Dakota on the X16, and on the MacBook Pro where they say so, before that PR merges, and the PR lists them as not yet run.

## Milestones

Everything builds on the preset loading work in #464. One stack: `M1 -> M2 -> M3 -> M4`, then `M5` later, after the demo.

### M1: People tab and trails

Status: code built, 2026-12-26 (#482). Owner checks are left.
The tab, the `people` section, the flag, and the three trails on the live camera.
Acceptance: each trail matches its row in Effects, with the fake mask in screenshots on the PR; Length works; with everything off `scripts/bench/parity.js` shows pictures identical to main; tests cover saving, loading, an old preset and an unknown value; the tab works by keyboard and on the mobile page; turning Trail off frees its memory. **Owner check:** each trail on a real person, with the frame rate within 10% on the X16 and the MacBook Pro.

Built (#482):
- The `people` section (`trail`, `trailLength`), stored with Video, and the `peopleEffects` flag. The Video column has Clips and People tabs in the sidebar, the expanded view and the mobile Video page. With the flag off the People tab shows only for a look whose preset uses an effect.
- Smear, Echoes and Color (`src/visualization/layers/person-trail.ts`). A trail is drawn into the Video layer's picture, behind the people in it, so it takes Video's opacity and blend mode. It shows off Video's region through a second composite program, used only on frames that have a trail.
- A trail counts as using the mask (`effectsUseMask` in `plan.ts`): it starts the model, a preset link with one waits behind the loading screen, and the camera is released once it is off and has faded out.
- The history holds one picture per new mask at 480 by 270, at most 68 of them (about 35 MB, a little over the 30 MB estimated above: it keeps every mask of a model that makes 30 a second). All of it is freed when Trail is off.
- `?fakeMask=1` puts a made-up outline in the model's place, and `scripts/bench/people-shots.js` takes the screenshots in `docs/screenshots/people-effects/` with it.

Left:
- **Owner check**, not run yet: each trail on a real person, with the frame rate within 10% on the X16 and the MacBook Pro.
- Whether Echoes and Color read well at the real model's mask rate. Echoes that would repeat a picture are left out, so a model that makes few masks a second shows fewer than six at a short Length.
Depends on: #464
Open decision: none

### M2: Outline effects

Status: code built, 2026-12-26 (#483). The owner check is left.
The distance pass, Contours, Shockwave and Glow.
Acceptance: the distance matches a computed one for a known shape in a test; effects combine; Shockwave fires on the same loud beats as the one in Effects; with a scripted run of beats, Contours starts one line per beat and none in silence, a louder beat's line is brighter, lines travel further in the same time at higher energy, and they move the same at 30 and 120 fps; with Video at 0% only the outlines show. **Owner check:** contours look smooth on a real person, not stepped or jittery, and read as echoing out with the music.

Built (#483):
- The distance from the outline (`outlineDistance`, `src/visualization/person-mask/outline-distance.ts`): made on the CPU once per new mask, in screen heights, positive off a person and negative on one. The outline is found between cells from the soft mask values, and the result is smoothed. It is kept in a 78 by 78 texture, read through a cubic lookup so lines have no corners at a cell's border.
- Contours, Shockwave and Glow (`src/visualization/layers/person-outlines.ts`) are one pass over the finished stack, before the kaleidoscope and the other effects. The pass, its program and its texture exist only while one of them is on or fading out.
- Contours: a line per beat in the next palette color, thicker (about 3 to 48 pixels at 1080p) and brighter for a louder beat, going by the loudest the hit gets in its first 120 ms, 0.05 to 0.45 screen heights a second by the energy. At most 8: the oldest starts to fade as the eighth leaves. In sends them toward the middle of the body.
- Shockwave fires on every detected beat, like the one in Effects, and not on Auto's drop wave. Its ring is as narrow and pushes as hard as that one's, so it refracts the picture the same way, and it travels 2.2 times the Reach, out or in with the same switch as Contours. Glow always shows clearly and swells with the beat to a thick band of light, almost the whole Reach wide.
- Reach is 5 to 50 hundredths of the screen's height, 25 by default, and sets how far all three go.
- The people section has `contours`, `contoursDirection`, `shockwave`, `glow`, `disperse` and `reach`. An outline effect counts as using the mask, with Video at 0% too.
- Disperse (#507, `outline-disperse.ts`) is drawn in the same pass, after Shockwave and before Glow: the screen is cut into irregular cells at three sizes, each one a piece that has left or not and that shows the picture from back the way it flew. Where one has left a person the pass shows the stack as it is off a person, which the compositor draws into a target of the pass's own (`LayerCompositor.renderBehind`, one more composite) only while a burst is out. It has no control of its own.
- `scripts/bench/people-shots.js` has the outline shots (`docs/screenshots/people-effects/outline-*.png`), on the beeps of Chrome's fake microphone.

Left:
- **Owner check**, not run yet: contours look smooth on a real person, not stepped or jittery, and read as echoing out with the music.
- The speeds, widths and brightness are first guesses, tuned on the fake outline only.
Depends on: M1
Open decision: none
- The logo's outline effects (#511, stacked on #507): the logo section has the same six settings, and a second `PersonOutlines` draws them in a pass right after the people's. Its mask is the logo layer's own picture shrunk to 120 cells high and read back without waiting (`LogoMask`, `logo-mask.ts`, `readRenderTargetPixelsAsync`), so it is a frame or two behind the logo. For the Disperse the compositor draws the stack without the logo (`LayerCompositor.renderWithout`).

### M3: People in clips

Status: code built, 2026-12-26. Owner checks and the effects' side are left.
The mask follows the Video layer's picture.
Acceptance: a clip with a person drives regions and effects without opening the camera; region buttons show whenever Video is on; the mask changes over once during a crossfade between clips; switching between camera and clips keeps the effects on; with Video off nothing runs. **Owner check:** clip playback looks smooth enough while held to its mask.

Built:
- #468: the mask is made from what Video shows, the camera or the clip that is playing, and a clip never opens the camera. A clip with someone in it is held to its mask. The mask changes over once, halfway through a crossfade, and a picture with an outline fades through black. Region buttons show whenever Video is on. With Video off, or nothing selected, nothing runs. The camera stays on for 10 s after a switch to a clip.
- #481: Video at 0% opacity. The compositor does not draw a layer at 0%, and the crossfade only moved when the layer was drawn, so a change of clip or camera never finished there. The crossfade now moves once per frame, drawn or not (`Layer.update`), so the mask and the camera follow every switch at 0%.

Left:
- The effects' half of the acceptance (a clip drives effects, and a switch keeps them on) can only be checked once M1 and M2 are in. Nothing more is expected to be needed here: the effects read the same mask.
- **Owner check**, not run yet: clip playback looks smooth enough while held to its mask; the real model on a clip with a person in it; the real webcam going to a clip and back, at 0% too.
- A clip of a person that we have the rights to.
Depends on: M1. Also needs a clip of a person that we have the rights to.
Open decision: none

### M4: Follow

Status: built, 2026-12-26 (#484, #485). The owner checks are left.
Head tracking, Tunnel and Lean (M4a), then Third eye (M4b).
Acceptance: tests with recorded or drawn masks show the head is followed through raised arms, a second person walking in and the person leaving; Tunnel moves the far end while the near particles stay about where they are, and adds to the steering; with Lean on and Rotation at 0 the visual tilts the same way and by the same angle as the person, and with Rotation running it keeps its speed; dragging the logo turns Third eye off and leaves the stored position alone. **Owner check:** the tunnel stays behind the head on a real person at 1 to 3 m, Lean follows a dancing person without jitter, and the eye stays on the forehead while dancing, close up and at 1 to 3 m.

Built (#484):
- The worker sends each person's box and own grid with the mask (`shapesFromGrids`, `src/visualization/person-mask/masks.ts`).
- The head tracker (`HeadTracker`, `src/visualization/person-mask/head-tracker.ts`): the head is found in the person's own outline by its shape (`findHead`, `find-head.ts`): a filled oval with nothing around its top and sides, near the top of the line the body leans along. It used to be whatever was above the neck, which swelled to the whole chest or shrank to a strand of hair when the shoulders went up or the person turned. Its size only changes slowly, the place nearest the last head is preferred, and a head that jumps is refused for 0.4 s (one that moved while masks missed the person is given that time too). It keeps to one person until they are unseen for 0.3 s or someone else has more than 1.25 times their area for a second, and starts over when Video changes what it shows, turning the head on show over with the picture when the mirroring changes.
- Tunnel follows the head eased twice over (a half-life of 0.06 s each), calmer than the Third eye. It (`src/visualization/layers/tunnel-projection.ts`) works like this: the Orbit camera's projection is offset every frame, so the far end that shows through the fog goes to the head and what is close to the camera stays put: nearer than the pivot, the particles' shader takes the bend out. It adds to the steering, and with Tunnel off the projection is not touched. The fractal's center moves by the same amount (`JuliaVisualizer.setTunnel`), and so does the center the Effects Shockwave leaves from.
- Lean: the tilt turns the Orbit's whole scene and is added to the fractal's view angle as it is drawn, outside its Cyclone twist, so neither the stored Rotation, the bearing nor the dial sees it.
- Both come in and go out over the Crossfade Duration, and ease back with nobody in frame.
- The people section has `tunnel` and `lean`, and the People tab has the Follow group. Each counts as using the mask while it has a layer to act on.
- `scripts/bench/people-shots.js` has the `follow-*` shots (`docs/screenshots/people-effects/follow-*.png`). The fake person sways as it walks, so there is a lean to follow.

Built (#485):
- Third eye (`src/visualization/layers/third-eye.ts`): the logo is drawn on the forehead, 0.28 head widths above the middle of the head along its tilt, with the longer side of what shows of the image 0.4 head widths, and turned with the head. Both numbers are first guesses from the drawn outline.
- It is drawn there, never written: `LogoLayer.setThirdEye` blends between the stored position and size and the forehead, so the config, the pad's readouts and a preset saved meanwhile keep the stored ones. The tilt is on the logo's pivot.
- The logo's Spin stands still while it is on a head and the logo eases upright by the shortest way, in 3D face-on. It carries on from where it stopped once the logo is back.
- A Bloom on a followed head takes its depth from the logo's stored Size, so a head that changes size fades single copies and never pops a whole generation in or out.
- It comes in and goes out over the Crossfade Duration, and eases back with nobody in frame. The beat's swell and shake, the stack order and the logo's region work as before.
- The people section has `thirdEye`, and it is the first Follow chip. It is dimmed with the Logo layer off, and switching it on never adds or enables a layer. It counts as using the mask while a Logo layer is on.
- While the logo is the Third eye's to place (`logoFollows`: it is on, with a Logo layer, a Video layer that shows a clip or the camera, and a people model that can run and has not failed), the Logo Pad says "Following a person" and shows the stored spot faintly. A click on the logo, on the pad or on the visual, does nothing. Once a press has moved 10 px it turns Third eye off and moves the logo: on the visual from where it is drawn, so it stays under the pointer while its size and tilt ease back, also when it was still easing back from a head, and on the pad from the stored spot. The zoom point's dot and the double-click reset work as before.
- `scripts/bench/people-shots.js` has the `eye-*` shots (`docs/screenshots/people-effects/eye-*.png`), and `mobile-check.js` has `page-logo-following`.

Left:
- **Owner check**, not run yet: the tunnel stays behind the head on a real person, at 1 to 3 m, Lean follows a dancing person without jitter, and the eye stays on the forehead while dancing, close up and at 1 to 3 m.
- Lean reads a little short (17 for 20 degrees, 26 for 30), and one raised arm pulls it by about 7 degrees, or 12 up close.
- The head comes from the outline alone, so something as big and round as a head can still pass for one, mostly up close when a person comes into view with a fist up. A face model would settle it.
- How far the tunnel bends up close and the smoothing times are first guesses, tuned on the fake outline only.
Depends on: M2
Open decision: none

### M5: Body keypoints: Skeleton and Third eye from the eyes

Status: later
A second model, RF-DETR Keypoint, finds 17 body points per person, eyes included. Skeleton hides the person with the mask and draws a skeleton on their points. Third eye moves from the outline estimate to the point between the eyes. Tunnel can follow the same point.
Acceptance: the keypoint model is downloaded only when Skeleton is picked, or Third eye after M5, and loads in the background while the mask keeps running, with the effect turning on once it arrives; with no keypoint effect in use, no keypoint file is requested; a test with recorded points shows the skeleton matches them and fades when the person leaves; if the keypoint model can't run, Third eye falls back to the M4 estimate. **Owner check:** the skeleton keeps up with dancing, and the eye stays between the eyes at 1 to 3 m, steadier than M4.
Depends on: M4. Also needs the keypoint model measured in browser-vision-bench first.
Open decision: whether the pack8 download keeps keypoint accuracy, and its WebGPU speed with the mask running.

**The keypoint download,** measured on 2026-12-24. The only RF-DETR Keypoint checkpoint is a preview (40.7M parameters) whose weights may still change.

| File | Size | With Brotli |
|---|---|---|
| Checkpoint, PyTorch | 163.7 MB | |
| ONNX FP32 | 145.1 MB | 133.2 MB |
| ONNX FP16 | 73.2 MB | 66.2 MB |
| FP16 sent as 8 bits (pack8) | 37.8 MB | 33.3 MB |

For comparison, Seg Nano is 61.8 MB at FP16 and 28.1 MB packed with Brotli. Packing about halves the keypoint download.

**If time runs short before the demo:** M1 and M2 are the show. M4 needs only the camera, so it can go before M3 if the demo uses a webcam.

## Open questions

1. Will the demo use a webcam or a clip? It decides whether M3 or M4 goes first.
2. What is the exact date of the demo?
