# PRD: First-Run Onboarding

Status: active, 2026-12-27. Owner: Dakota.
Inputs: the [First-Run Onboarding doc](https://claude.ai/artifact/7y3g8navxrPCvirjNiMSsy) this file is planned from, the [onboarding design canvas](https://claude.ai/artifact/QDdnKkBFYfKdvUkDTBgb37) (an outline board and a desktop and mobile board for every step), `src/loader/` (the loading screen the landing reuses), `src/audioanalysis/audio-lifecycle.ts` and `sound-hint.ts` (the microphone request), `server/services/EntitlementService.ts` (`premium_preview`), `src/components/presets/` (the premium preview and saving)

## Summary

First-time visitors get a landing screen with two choices: a guided tour that builds a visual one layer at a time and ends in account creation, or a quick drop into the visualizer. The eye logo guides the tour as a small character that opens the visitor's third eye, unlocking every Type for the length of the tour. It ships with the public launch and is the main path from a curious visitor to a signed-up user with a saved preset.

## Problem

A first visit loads straight into the full visual. The browser asks for the microphone with no explanation, and the menu is out of sight (behind a hover on desktop, behind the dock's menu button on phones). New visitors see something pretty with no idea it reacts to music, that it is customizable, or that they can save what they make.

## Goals

1. Every first-time visitor understands within 10 seconds that the visual reacts to music around them.
2. The microphone request arrives with context, after a click, so it gets granted and the audio starts reliably.
3. The tour teaches the layers, the layer stack, effects, steering and the second-screen setup by having people do each one.
4. The tour ends with a preset the visitor built, and a reason to create an account: saving it.
5. The tour lets people build with premium Types, so the first visual they make shows what the paid plans add.

## Non-goals

- Selling premium step by step. Every Type is open during the tour, but the tour never stops to pitch; the Third Eye plan comes up once, at the save step.
- Teaching every slider. The tour covers one task per layer; the rest stays for exploring.
- Re-running onboarding for returning visitors, beyond a way to replay the tour from the menu.
- Unlocking a premium Type for good. The visual made on the tour keeps it; nothing else does.

## Users

First-time visitors on desktop and phones, arriving from a Reddit post, an ad or a shared link. A shared preset link skips the landing and opens the visual as today. Signed-in users never see the landing.

## The landing

- The landing is the loading screen already in `src/loader/` (`BootLoader`): black, "FRACTALEYEZ" in Michroma drawing into focus as the progress bar, the eye logo spinning as a 3D solid with its orange glow, and the status line. Today it only shows for a shared link to a preset with a people region; it shows on every first visit too, with the visual loading behind it.
- When loading finishes, the status line gives way to the tagline, "Show me the way" (the tour) and "Explore the visualizer", plus a line about playing music nearby.
- Explore fades the loader out as it does now (about 900ms) and lands in free play.
- The tour hands off to the eye guide: the spin stops with the eye facing the viewer while the title fades (0 to 700ms), then the eye blinks and shrinks to guide size as the visual fades in (700 to 1300ms), and says its first line.

## The eye as tour guide

The Fractaleyez eye guides the tour as a small character: an awakened being that opens the visitor's third eye and walks them through the app.

- **Look:** the eye logo at about 56px on desktop and 48px on phones, floating gently while a line is read, and gliding to whatever the step points at (`data-tour` targets).
- **Blink:** a quick blink (open, half, closed, half, open, about 120ms a frame) every few seconds and when a step completes. Only the almond outline closes: its top and bottom curves meet in a flat line, and the iris and spiral keep their size and place, clipped to the opening (an SVG clipPath from the same almond path). There is no eyelid shape. The tour starts with a slower awakening open, closed to wide over about 600ms. With reduced motion, both become a fade.
- **Speech bubble:** dark translucent with light text and a short tail toward the eye, carrying the step name and counter ("Fractal · 2 of 10"), Next and Skip tour. A step with several beats shows a sub-counter ("1 of 3"). One or two short lines per beat, calm and a little mystical, never jokey.
- **Placement on phones:** the eye and its bubble sit just above the dock on the left, clear of the dock, the badge (top-right) and the readout (top-left). When a step opens a layer page, the bubble sits above the partly raised menu sheet.
- **Bow out:** at the end the eye closes slowly to a flat line, the same way it blinks, and the line shrinks back into the logo, with "Your third eye stays open. Come back anytime."

Sample lines (the canvas outline has a line for every step; the ones marked draft there need final copy):

| Moment | Line |
| --- | --- |
| Tour start | I've opened your third eye. Let me guide you through. |
| Sound | Play something. I see what you hear. |
| Types unlocked | Every Type is open to you for now. Try one that calls to you. |
| Save | Save the visual your third eye made. |
| Third Eye plan | Want to keep your third eye open? |
| End | Your third eye stays open. Come back anytime. |

## Tour steps

Each layer step shows the layer being worked on at full strength, with the layers already added dimmed behind it, so the visitor sees what they are changing without losing the whole. Step 6 brings every layer back to full and teaches the stack. Each step highlights its part of the menu (the sidebar on desktop, the menu sheet on phones) and moves on when the task is done or the person clicks Next.

| # | Step | Layers on | Task (desktop) | Task (mobile) | Done when |
| --- | --- | --- | --- | --- | --- |
| 1 | Sound | Logo | Allow the mic, play a song | Same | Mic granted and the first beat detected (the logo pulses) |
| 2 | Fractal | Fractal full, Logo dimmed | Press A, pick any Type (all are open), then a named shape | Press and hold the Fractal button, same pickers | Layer on and a shape chosen |
| 3 | Orbit | Orbit full, the rest dimmed | Press Z, pick any Type and a sprite | Press and hold the Orbit button, same pickers | Layer on and a sprite chosen |
| 4 | Logo | Logo full, the rest dimmed | Keep the eye or upload a logo | Same, from the camera roll | Logo picked, or Next |
| 5 | Video | Video full, the rest dimmed | Press V, pick a clip or turn on the live camera (C) | Press and hold the Video button, pick a clip or the live camera | Layer on and a clip or the camera chosen |
| 6 | Layers | All four at full | Learn the stack (order, opacity, blend), then make final changes, including turning a layer off | Same, in the menu sheet (full parity: order, on and off, opacity, blend) | Next |
| 7 | Feel: effects | The ones kept | Turn on two effects, pick a palette | Same, in the menu sheet | Two effects on |
| 8 | Feel: steering | The ones kept | Fly with arrows and mouse | Tap to steer, two-finger drag for speed, pinch to zoom | 3 seconds of steering input |
| 9 | Setup | The ones kept | Pop out the menu, or Next. The wording depends on whether a second screen is connected | Learn the pop-out for when they are at a computer, then Next | Either button. Shown to everyone, on every device |
| 10 | Save | The ones kept | Name it, create an account and save | Same, in a bottom sheet | Account created and preset saved, or Not now |

Details:

- **Order:** layers come in by importance (Fractal, Orbit, Logo, Video). The logo is alone for step 1 because its pulse is the clearest sign the mic hears the beat.
- **Dimmed while building:** during steps 2 to 5 the layer being worked on is at full strength and the ones already added drop to about 20 to 25% opacity; layers not added yet stay off. Step 6 restores them. Like the logo-only start, this is tour state and never saved to the preset.
- **The layers step:** step 6 brings every layer back to 100% and explains the stack in three short beats: the order front to back, each layer's opacity and blend mode, and that Fractal and Orbit can crowd each other and the video behind. It then asks for final changes, such as turning a layer off or down. A layer turned off is not deleted and can come back from the menu.
- **Live camera:** step 5 also points out that the camera can be the video layer (C on desktop), so the visitor can step inside the visual, with people regions outlining them. The browser asks for camera permission the first time.
- **Premium Types:** every Type on every layer is unlocked from the start of the tour to the save step. A premium Type shows a small glowing third-eye mark in place of its lock. Skipping the tour or choosing Not now ends the unlock: a premium Type in use keeps playing with its controls locked, the same as a free built-in preset that uses one.
- **Fractal shapes:** the shape pad is premium, so the tour uses the named shape buttons, which are free for everyone and jump to the exact shape; moving the Tour slider hands it back to the Tour. Only dragging the pad (Manual) is premium.
- **Mic denied on step 1:** say the visual still runs without sound, offer to try again, and continue. The effects and steering steps still work without audio.
- **Second screen:** the menu on a second screen with the visual whole on the big one is the preferred way to run Fractaleyez, so step 9 shows for everyone. With a second screen connected (`window.screen.isExtended`, which `ConfigWindow.tsx` already checks and which needs no permission) the eye offers to pop the menu out there. Without one, it explains the setup and Pop out still opens the window. On phones it explains the setup for next time they are at a computer. Firefox and Safari don't expose `isExtended`, so they get the no-second-screen wording. Clicking Pop out is where the browser's own window-placement prompt appears.
- **Skip tour:** always visible. Skipping fades in whatever layers the person has turned on so far, at full strength, rather than jumping to the default, and lands them in free play.
- **Replay:** a "Take the tour" item restarts it from step 1.

## Technical requirements

### First-run detection

- Show the landing when no onboarding flag is in localStorage, nobody is signed in, and the address is not a preset link.
- Set the flag when either choice is clicked, not on page load, so a bounce shows the landing again next time.
- localStorage can be blocked or throw (private mode), as `previewRecord.ts` already handles. Then treat the visit as a first visit every time.

### Audio start

- On a first visit the microphone is not requested at load. The visual runs on silence behind the landing.
- Explore requests the microphone on its click. The tour defers it to step 1, so the request has its explanation next to it. Both requests come from the click itself, so they count as the gesture (`AudioLifecycle` already requires `getUserMedia` before any await).
- Returning visitors keep today's request at load.

### Tour state

- A `TourController` owns the step index, the beat within a step, and a temporary layer state (logo only at the start, dimmed layers during steps 2 to 5). The temporary state is never written to the loaded preset or the reset points, so Skip and Reset behave predictably.
- Steps advance on events the app already produces: `toggleLayer` for the layer hotkeys (A, Z, G, V), `updateConfigItem` for picks in the menu, the audio feed's first beat for step 1, and steering input for step 8. Expose these as a small event emitter rather than having the tour poll config.
- Menu sections and controls, in the desktop sidebar and the mobile menu sheet and dock, get `data-tour` attributes, so the tour can open one section and spotlight one control without depending on layout.
- Hotkeys and the menu stay fully usable during the tour. The tour reacts to what people do and never blocks it.
- `TourController` exposes whether Types are unlocked; the Type pickers and the locks read `entitled || tourUnlocked` instead of the plan alone.
- The eye guide is a component of its own, driven by the controller's step and a target from `data-tour`.

### Saving the visual

- At the save step, serialize the current config in the slim preset format (`toStoredConfig`) and keep it in localStorage as a pending preset.
- After sign-up through Clerk, wait for `/api/me` to return the new user (the Clerk webhook creates them), then save the pending preset through the existing save-preset route and load it. The free plan allows 3 saved presets, so the first one always fits.
- If sign-up is abandoned, keep the pending preset. Offer to save it the next time they sign in.
- The saved preset keeps any premium Type the visitor picked. It plays as built, with that Type's controls locked afterwards, the same rule as free built-in presets with Pro Types; the layer can still switch to a free Type. Picking a premium Type anywhere else goes through the normal upgrade prompt. The Type itself is never unlocked for good.
- The save route accepts that preset for a free account: today a save is refused with `premium_preview` when its source is premium, so the tour save needs its own allowance (one per account, flagged on the preset). Since tour state lives in the client, a forged tour save only gets what a free built-in Pro preset already gives: the look with locked controls.

### Analytics

- The app already ships `@vercel/analytics`. Log a custom event per step reached, skipped and completed, plus mic granted or denied and account created from the tour. Confirm the Vercel plan includes custom events.

## Metrics

| Metric | Target |
| --- | --- |
| First visits that click a choice on the landing | Set a baseline in launch week |
| Tour starts that reach the save step | Set a baseline in launch week |
| Mic granted, of those asked | Set a baseline in launch week |
| Accounts created from the tour, of tour starts | Set a baseline in launch week |

## Milestones

Stacks: `onboarding: M1.1 -> M1.2 -> M2.1 -> M2.2 -> M3.1 -> M3.2 -> M3.3 -> M3.4 -> M4.1 -> M4.2`, `solo: M5`

### M1: The landing

Status: todo
First-run detection, the microphone deferred on first visits, and the loading screen as the landing with its two choices.
Acceptance: see M1.1 and M1.2.
Depends on: none
Open decision: none

### M2: The eye guide

Status: todo
The guide character and the hand-off from the loading screen into the tour.
Acceptance: see M2.1 and M2.2.
Depends on: M1

### M3: The tour

Status: todo
The tour controller and all ten steps on desktop and phones, with the Types unlocked for the tour.
Acceptance: see M3.1 to M3.4.
Depends on: M2

### M4: Saving and the ending

Status: todo
The save step with the pending preset through Clerk, the tour allowance on the save route, the bow out and free play.
Acceptance: see M4.1 and M4.2.
Depends on: M3

### M5: Analytics

Status: todo
Custom events for the funnel.
Acceptance: an event per step reached, skipped and completed, mic granted or denied, and account created from the tour, visible in Vercel Analytics.
Depends on: M3.1

## Proposed issues

- **M1.1 First-run detection and the deferred microphone.** Acceptance: a first visit (no onboarding flag, not signed in, not a preset link) is detected, with blocked localStorage treated as a first visit; on a first visit the microphone is not requested at load and the visual runs on silence; a request made from a later click counts as the gesture; returning visitors and preset links keep today's request at load; unit tests for the detection and for the lifecycle's deferred request. Depends on: none.
- **M1.2 The loading screen as the landing.** Acceptance: `BootLoader` shows on every first visit, with the visual loading behind it; when loading finishes the status line gives way to the tagline, "Show me the way" and "Explore the visualizer" and the line about music, at desktop and phone sizes as on the canvas; Explore requests the microphone in its click, sets the flag and fades the loader out into free play; "Show me the way" sets the flag and starts the tour (a stub until M3.1); the people-region loading keeps working as today. Depends on: M1.1.
- **M2.1 The eye guide component.** Acceptance: an SVG eye matching the logo, with the masked flat-line blink (the almond closes, the iris keeps its size, clipped) every few seconds and on demand, the 600ms awakening open, a gentle float, a glide to a `data-tour` target, and a speech bubble with step name, counter, sub-beats, Next and Skip tour; phone placement above the dock or above a raised menu sheet, clear of the badge and readout; reduced motion turns the blink and glide into fades; unit tests for the blink and placement logic. Depends on: M1.2.
- **M2.2 Loader to guide hand-off.** Acceptance: choosing the tour stops the loader's spin facing the viewer while the title fades (0 to 700ms), then the eye blinks and shrinks to guide size as the visual fades in (700 to 1300ms), and the guide says the awakening line with Continue and Skip tour; reduced motion uses a fade. Depends on: M2.1.
- **M3.1 Tour controller, events and tour state.** Acceptance: a `TourController` with the step index and beats, an event emitter fed by `toggleLayer`, `updateConfigItem`, the first beat and steering input; `data-tour` attributes on the sidebar, menu sheet and dock targets; a temporary layer state (logo only at the start, dimmed layers during steps 2 to 5) never written to the preset or the reset points; Skip tour fades in the layers turned on so far at full strength and lands in free play; a "Take the tour" item restarts it; hotkeys and menus stay usable; tests for step advancing and that tour state never reaches the preset. Depends on: M2.2.
- **M3.2 Steps 1 to 5: sound and the four layers.** Acceptance: steps 1 to 5 run on desktop and phones as the table and canvas describe, each opening and spotlighting its real control (desktop: the sidebar section; phones: press and hold opens the layer page in a partly raised sheet) and completing on its Done when; step 1 asks for the microphone and handles a denied one (try again, or continue without sound); step 5 includes the live camera; the dimming follows the step. Depends on: M3.1.
- **M3.3 Steps 6 to 9: layers, effects, steering and setup.** Acceptance: step 6 restores every layer to full and walks its three beats over the real layer list (desktop) and the menu sheet's Layers tab (phones); steps 7 and 8 complete on two effects on and 3 seconds of steering; step 9 shows on every device with the wording for a second screen, no second screen (and Firefox and Safari) and phones, and Pop out opens the config window. Depends on: M3.2.
- **M3.4 Every Type unlocked for the tour.** Acceptance: from the tour start to the save step the Type pickers and locks read `entitled || tourUnlocked`, premium Types show the third-eye mark instead of the lock, and a premium Type can be picked and played with full controls; Skip tour or Not now ends the unlock and a premium Type in use keeps playing with its controls locked; tests for the lock rule. Depends on: M3.3.
- **M4.1 Save step with the pending preset.** Acceptance: step 10 serializes the config with `toStoredConfig` into a pending preset in localStorage; after Clerk sign-up it waits for `/api/me`, saves through the save-preset route and loads it; an abandoned sign-up keeps the pending preset and offers it at the next sign-in; the save route accepts a tour save with a premium Type for a free account once per account (flagged on the preset), and the saved preset plays with that Type's controls locked; the Third Eye plan link opens the upgrade prompt; server tests for the allowance. Depends on: M3.4.
- **M4.2 Bow out and free play.** Acceptance: after Save or Not now the eye says the end line, closes to a flat line and shrinks back into the logo, and the visitor lands in free play with the layers they kept; reduced motion uses a fade. Depends on: M4.1.
- **M5 Analytics events.** Acceptance: as M5 above. Depends on: M3.1. Open decision: whether the Vercel plan includes custom events.

## Open questions

1. Does step 1 wait for a real beat, or time out after a few seconds of silence and move on?
2. Should the logo step offer upload before sign-in? Uploads currently need an account.
3. Is 10 steps too long? Measure where people drop off in the first week and cut there.
4. Should Explore also offer the tour later, for example a nudge after 2 minutes without opening the menu?
5. Does the eye guide appear outside the tour (tips, empty states), or only during it?
6. Where does "Take the tour" live: the menu, the account sheet, or both?
7. Are the logo Types (Zoom, Ring, Edge, Tree, Spiral) free or premium? Only the fractal and orbit Types have a rule today.
8. Final copy for every line, read aloud in the eye's voice.
