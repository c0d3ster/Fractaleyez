# PRD: First-Run Onboarding

Status: active, 2026-12-27. Owner: Dakota.
Inputs: the [First-Run Onboarding doc](https://claude.ai/artifact/7y3g8navxrPCvirjNiMSsy) this file is planned from, the [onboarding design canvas](https://claude.ai/artifact/QDdnKkBFYfKdvUkDTBgb37) (an outline board and a desktop and mobile board for every step), `src/loader/` (the loading screen the landing reuses), `src/audioanalysis/audio-lifecycle.ts` and `sound-hint.ts` (the microphone request), `server/services/EntitlementService.ts` (`premium_preview`), `src/components/presets/` (the premium preview and saving)

## Summary

First-time visitors get a landing screen with two choices: a guided tour that builds a visual one layer at a time and ends in account creation, or a quick drop into the visualizer. The eye logo guides the tour as a small character that opens the visitor's third eye, unlocking every Type and the Shape pad's Manual mode for the length of the tour. It ships with the public launch and is the main path from a curious visitor to a signed-up user with a saved preset.

## Problem

A first visit loads straight into the full visual. The browser asks for the microphone with no explanation, and the menu is out of sight (behind a hover on desktop, behind the dock's menu button on phones). New visitors see something pretty with no idea it reacts to music, that it is customizable, or that they can save what they make.

## Goals

1. Every first-time visitor understands within 10 seconds that the visual reacts to music around them.
2. The microphone request arrives with context, after a click, so it gets granted and the audio starts reliably.
3. The tour teaches the layers, the layer stack, effects, steering and the second-screen setup by having people do each one.
4. The tour ends with a preset the visitor built, and a reason to create an account: saving it.
5. The tour lets people build with premium Types, so the first visual they make shows what the paid plans add.

## Non-goals

- Selling premium step by step. Every premium option is open during the tour, but the tour never stops to pitch; the Third Eye plan comes up once, at the save step.
- Teaching every slider. The tour covers one task per layer; the rest stays for exploring.
- Re-running onboarding for returning visitors, beyond a way to replay the tour from the menu.
- Unlocking a premium Type for good. The visual made on the tour keeps it; nothing else does.

## Users

First-time visitors on desktop and phones, arriving from a Reddit post, an ad or a shared link. A shared preset link skips the landing and opens the visual as today. Signed-in users never see the landing.

## The landing

- The landing is the loading screen already in `src/loader/` (`BootLoader`): black, "FRACTALEYEZ" in Michroma drawing into focus as the progress bar, the eye logo spinning as a 3D solid with its orange glow, and the status line. Today it only shows for a shared link to a preset with a people region; it shows on every first visit too, with the visual loading behind it.
- The title comes into focus over 2.8 seconds, whatever the loading behind it does. Then, once every layer is in and the app's UI has mounted under the black, so the fade doesn't land on that work, the black thins to a dark veil (76%), so the visual moves dimly behind the title, the eye and the choices, drifting on silence. The app's own UI stays hidden until a choice is made, which brightens the visual. A visual that is slow or can't start leaves the landing black.
- When loading finishes, the status line gives way to the tagline, "Show me the way" (the tour) and "Explore the visualizer", plus a line about playing music nearby.
- Explore fades the loader out as it does now (about 900ms) and lands in free play.
- The tour hands off to the eye guide: the spin stops with the eye facing the viewer while the title fades (0 to 700ms), then the eye blinks and shrinks to guide size as the visual brightens from behind the veil (700 to 1300ms), and says its first line. There the eye is in the exact middle of the screen with its bubble under it, moved up only when a short screen has no room.

## The eye as tour guide

The Fractaleyez eye guides the tour as a small character: an awakened being that opens the visitor's third eye and walks them through the app.

- **Look:** the eye logo at about 72px on desktop and 56px on phones, floating gently while a line is read, and gliding to whatever the step points at (`data-tour` targets).
- **Blink:** a quick blink (open, half, closed, half, open, about 120ms a frame) every few seconds and when a step completes. Only the almond outline closes: its top and bottom curves meet in a flat line, and the iris and spiral keep their size and place, clipped to the opening (an SVG clipPath from the same almond path). There is no eyelid shape. The tour starts with a slower awakening open, closed to wide over about 600ms. With reduced motion, both become a fade.
- **Speech bubble:** dark translucent with light text and a short tail toward the eye, carrying the step name and counter ("Fractal · 2 of 10"), Next and Skip tour. A step with several parts shows a sub-counter ("1 of 3"), which counts the extra too. One or two short lines per beat, calm and a little mystical, never jokey.
- **Placement on desktop:** beside what it points at. It moves only when that changes to something else, and once: it holds still while the sidebar slides or scrolls. When the control is scrolled out of view the bubble adds "This is further down." (or up), and the dashed outline follows the control. With nothing to point at, the eye sits at the bottom of the vertical center line with the bubble beside it.
- **Placement on phones:** the eye and its bubble sit just above the dock on the left, clear of the dock, the badge (top-right) and the readout (top-left). When a step opens a layer page, the bubble sits above the partly raised menu sheet.
- **Where it appears:** only in the tour and the nudge after Explore (below). Tips for first-time sections or new features can come later.
- **Closing:** after the save step the eye stays to point things out, one at a time, each until the visitor presses on. A saved look: its preset, lit and outlined in the menu. A plan without every option: the account (top right, shown while it is pointed at), with See plans; left out when they asked for the plans before signing up, since those open by themselves. A visitor without an account: the sign-in, with Create account. Not now keeps their look in the browser, so a sign-up from there saves it and a later sign-in is offered it.
- **Bow out:** then the eye closes slowly to a flat line, the same way it blinks, and the line shrinks back into the logo, with "Your third eye stays open. Come back anytime." on a plan with every option and "Come back anytime." on any other.

Sample lines (the canvas outline has a line for every step; the ones marked draft there need final copy):

| Moment | Line |
| --- | --- |
| Tour start | I've opened your third eye. Let me guide you through. |
| Sound | Play something. I see what you hear. |
| Fractal | Pick a Type that calls to you. Then: Now pick a shape. |
| Task done | Nice. Keep playing, or press Next. |
| Save | Save the visual your third eye made. |
| Third Eye plan | Want to keep your third eye open? |
| Closing, saved | Your visual is saved. Here it is, with your presets. |
| Closing, plans | Your third eye rests for now. Lucid and Third Eye keep it open. |
| Closing, no account | I'll hold on to this visual for you. Create an account to save it. |
| End | Your third eye stays open. Come back anytime. (Or only "Come back anytime." when the plan closes it.) |

## Tour steps

Each layer step shows the layer being worked on at full strength, with the layers already added dimmed behind it, so the visitor sees what they are changing without losing the whole. Step 6 brings every layer back to full and teaches the stack. Each step highlights its part of the menu (the sidebar on desktop, the menu sheet on phones).

**The tour never surprises.** A step is left only with Next, so trying options never moves the tour on. When its task is done the eye blinks and says "Nice. Keep playing, or press Next." Only these move on by themselves: Sound 3 seconds after the first beat, Steering once they have steered and then let go for 3 seconds, Setup with either of its buttons, and Save once saved. Next is always there, except on Sound until it has listened for 8 seconds and on Steering until they have steered, and it always goes to the next step; only the Layers step's three lines are walked with it.

**Within a step,** each thing it asks for has a line of its own, and comes up after about 2 seconds without a press, a key or a scroll. The prompt and the outline change, and nothing in the menu folds or closes. The menu scrolls to the next control when it isn't properly in view. One under another sub-tab, or another tab of the phone's sheet, has that tab opened for them. The palettes on desktop are the exception, since the Color section can open with Effects left open.

| # | Step | Layers on | Task (desktop) | Task (mobile) | Done when |
| --- | --- | --- | --- | --- | --- |
| 1 | Sound | Logo | Allow the mic, play a song | Same | Mic granted and the first beat detected (the logo pulses), then on by itself, or Next, which shows after about 8 seconds without a beat or after a denied mic |
| 2 | Fractal | Fractal full, Logo dimmed | Press A, pick any Type (all are open), then a shape. Extra: Morph or the pad | Press and hold the Fractal button (the tour turns the layer on), same pickers | Layer on and a shape chosen |
| 3 | Orbit | Orbit full, the rest dimmed | Press Z, pick any Type, then turn a knob | Press and hold the Orbit button (the tour turns the layer on), same pickers | Layer on and a knob turned |
| 4 | Logo | Logo full, the rest dimmed | Keep the eye, pick a built-in logo, or upload one (no account needed on the tour), then pick a Type | Same, uploading from the camera roll | Layer on and a Type chosen |
| 5 | Video | Video full, the rest dimmed | Press V, which shows a clip with somebody in it, play a layer only on them, then pick a clip or turn on the live camera (C) | Press and hold the Video button (the tour turns the layer on), pick a clip or the live camera | Layer on and a clip or the camera chosen |
| 6 | Layers | All four at full | Learn the stack (order, opacity, blend), then make final changes, including turning a layer off | Order, opacity and blend in the menu sheet; then the sheet closes and the last changes, turning a layer on or off, are made on the dock, with the whole visual in view | Next |
| 7 | Feel: effects | The ones kept | Every effect starts off; turn them on one at a time, hovering each to see what it does, then pick a palette | The sheet closes and the effects are the dock's buttons, so each one shows on the whole visual; tapping one shows what it does in the eye's bubble. The sheet opens again for the palette | Two effects switched on and a palette picked |
| 8 | Feel: steering | The ones kept | Fly with arrows and mouse, or the camera pad, which shows the position move | Tap to steer, two-finger drag for speed, pinch to zoom | The first steering input, then on by itself 3 seconds after they let go |
| 9 | Setup | The ones kept | Pop out the menu, or Next. The wording depends on whether a second screen is connected | Learn the pop-out for when they are at a computer, then Next | Either button. Shown to everyone, on every device |
| 10 | Save | The ones kept | Name it, create an account and save | Same, in a bottom sheet | Account created and preset saved, or Not now |

Details:

- **Order:** layers come in by importance (Fractal, Orbit, Logo, Video). The logo is alone for step 1 because its pulse is the clearest sign the mic hears the beat.
- **Dimmed while building:** during steps 2 to 5 the layer being worked on is at full strength and the ones already added drop to about 20 to 25% opacity; layers not added yet stay off. Step 6 restores them. Like the logo-only start, this is tour state and never saved to the preset.
- **The layers step:** step 6 brings every layer back to 100% and explains the stack in three short beats: the order front to back, each layer's opacity and blend mode, and that Fractal and Orbit can crowd each other and the video behind. It then asks for final changes, such as turning a layer off or down. A layer turned off is not deleted and can come back from the menu.
- **Live camera:** step 5 also points out that the camera can be the video layer (C on desktop), so the visitor can step inside the visual, with people regions outlining them. The browser asks for camera permission the first time.
- **Premium options:** every Type on every layer, every people effect and logo outline effect, and the Shape pad's Manual mode, are unlocked from the start of any tour to its save step, replays included. Premium packs stay locked. A premium Type, effect and Manual show a small glowing third-eye mark in place of their lock. Skipping the tour or choosing Not now ends the unlock: a premium Type or effect or a hand-picked shape in use keeps playing with its own controls locked, the same as a free built-in preset that uses one.
- **Upload on the tour:** the logo step lets a visitor without an account upload one logo, so they see it's an option. It goes through the usual conversion (`sprite-strip`), is kept locally (IndexedDB) with the pending preset, and is uploaded to R2 on sign-up, counting as one of the free plan's 3 uploads. One upload per tour; outside the tour, uploading still needs an account.
- **Extras:** the fractal, the orbit and the video each offer one more thing once their task is done: Drag Morph or the Shape pad, turn one of the orbit's knobs, and play a layer only on the people. Doing it, or Next, ends it. One the visitor did already isn't offered. The last points at the Video's own region button, which is in view in both menus and whose layer isn't dimmed. It is offered while a clip that shows somebody plays, or with the camera on (only built-in clips are known to have nobody).
- **Sway:** the tour turns Sway all the way up when it starts, so steering is easy to see. It is a real config change that stays in the look; somebody signed in who skips gets their own back with the rest of their look.
- **Only Wob Wob at first:** the tour starts with every other effect off, so the layers move with the beat and nothing hides the shapes being picked.
- **Effects one by one:** step 7 switches every effect off when it starts (a real config change, so whatever the visitor turns on stays on), so each one they turn on shows what it does on its own. Desktop already shows each effect's description in the info strip on hover (`EffectChips.tsx` `DESCRIPTIONS`), and the eye says so. Phones only have icons, so during the tour a tap on an effect, in the dock or the Effects tab, toggles it as usual and shows its name and description in the eye's bubble.
- **Steering:** the first steering input completes step 8 and Next appears, so nobody steers and then wonders why nothing happened. On desktop the step opens the User section at the camera pad, whose dot shows where they are, and steering from the pad counts; a phone's sheet closes instead. The hint mentions dragging the logo only while the logo is on. There is no progress bar.
- **Fractal shapes:** the tour points at the named shape buttons, which are free for everyone and jump to the exact shape; moving the Morph slider hands it back to Morph. Dragging the pad (Manual) is premium outside the tour and open during it. Morph and the pad count as the step's shape too, and then their extra isn't offered.
- **Mic denied on step 1:** say the visual still runs without sound, offer to try again, and continue. The effects and steering steps still work without audio.
- **Second screen:** the menu on a second screen with the visual whole on the big one is the preferred way to run Fractaleyez, so step 9 shows for everyone. With a second screen connected (`window.screen.isExtended`, which `ConfigWindow.tsx` already checks and which needs no permission) the eye offers to pop the menu out there. Without one, it explains the setup and Pop out still opens the window. On phones it explains the setup for next time they are at a computer. Firefox and Safari don't expose `isExtended`, so they get the no-second-screen wording. Clicking Pop out is where the browser's own window-placement prompt appears.
- **Skip tour:** always visible. Skipping fades in whatever layers the person has turned on so far, at full strength, rather than jumping to the default, and lands them in free play, with "As you wish. The visual is yours to wander. Come find me whenever you want a guide." and Got it. Skipping at the welcome requests the microphone in that click, so a visitor who skips still gets sound.
- **Reload:** reloading the page midway goes on with the tour. The step it is on and the look so far are kept for the tab (`sessionStorage`, for a day): the page starts on that look instead of the default one, and the tour picks up at the start of that step. What was done within the step is asked for again. A logo uploaded on the tour comes back too: its image is kept in IndexedDB from the upload until the tour ends. Skipping or finishing the tour forgets it, and a shared preset link or a sign-up that left the save step starts the page its own way.
- **Replay:** "Take the tour" lives in the account menu (the badge) on desktop and phones, for guests and signed-in users, with no extra sidebar row. It restarts at step 1. A replay unlocks the premium options like the first tour, but can't make another free tour save: the tour save allowance is one per account on the server, so a later tour's look with a premium option gets the upgrade prompt when it is saved, and the visitor can switch the option to a free one and save again.
- **Nudge after Explore:** a visitor who chose Explore and has no account gets a small offer from the eye on later visits, "Want me to show you around?", with Show me the way, Not now and a "Don't show again" checkbox. It stops once they make an account, take the tour or tick the box.
- **Logo Types:** like every Type, all logo Types are open during the tour. Outside it they follow the Monetization PRD's split (Single, Zoom and Ring free; Edge, Tree and Spiral premium).

## Technical requirements

### First-run detection

- Show the landing when no onboarding flag is in localStorage, nobody is signed in, and the address is not a preset link. Signed in is read before Clerk loads (its `__client_uat` cookie), since the microphone decision is made at startup.
- Set the flag when either choice is clicked, not on page load, so a bounce shows the landing again next time.
- localStorage can be blocked or throw (private mode), as `previewRecord.ts` already handles. Then treat the visit as a first visit every time.

### Audio start

- On a first visit the microphone is not requested at load. The visual runs on silence behind the landing.
- Explore requests the microphone on its click. The tour defers it to step 1, so the request has its explanation next to it. Both requests come from the click itself, so they count as the gesture (`AudioLifecycle` already requires `getUserMedia` before any await).
- Returning visitors keep today's request at load.

### Tour state

- A `TourController` owns the step index and the beat within a step. Its layer setup (logo only at the start, then each step's layer turned on) switches layers in the live config, so hotkeys, the dock and the menu stay truthful; it never touches the preset baseline or the reset points. The dimming of steps 2 to 5 is render-only, a multiplier on the layer opacities the pipeline hands the compositor, and is never saved. A Reset or preset load mid-tour is allowed: the step stays and the dimming follows whatever is on.
- Steps advance on events the app already produces: `toggleLayer` for the layer hotkeys (A, Z, G, V), `updateConfigItem` for picks in the menu, the audio feed's first beat for step 1, and steering input for step 8. Expose these as a small event emitter rather than having the tour poll config.
- Menu sections and controls, in the desktop sidebar and the mobile menu sheet and dock, get `data-tour` attributes, so the tour can open one section and spotlight one control without depending on layout.
- Hotkeys and the menu stay fully usable during the tour. The tour reacts to what people do and never blocks it.
- `TourController` sets whether the premium options are unlocked (`tourUnlock`); the Type pickers, the effect chips, the Shape pad and the locks read `entitled || tourUnlocked` (`optionAccess`) instead of the plan alone.
- The eye guide is a component of its own, driven by the controller's step and a target from `data-tour`.

### Saving the visual

- At the save step, serialize the current config in the slim preset format (`toStoredConfig`) and keep it in localStorage as a pending preset.
- After sign-up through Clerk, call `/api/me` (which creates the user itself through `getOrCreateUser`), upload a logo kept from the tour to R2, then save the pending preset through the existing save-preset route and load it. The free plan allows 3 saved presets, so the first one always fits.
- The preset is saved outside any pack, and the step says so: packs group presets, and it goes into one later by saving it again with a pack name.
- If sign-up is abandoned, keep the pending preset. Offer to save it the next time they sign in.
- The saved preset keeps any premium Type, effect or hand-picked fractal shape the visitor chose. It plays as built, with that option's own controls locked afterwards, the same rule as free built-in presets with Pro Types; the layer can still switch to a free Type. Picking a premium Type anywhere else goes through the normal upgrade prompt. The Type itself is never unlocked for good.
- The save route accepts that preset for a free account once per account (a `tourSave` flag on the preset). The allowance gets past only the Monetization PRD's option refusal (its M5.1, which refuses a Dream save with a premium Type or effect or a hand-picked fractal shape); `premium_preview`, which guards copying a preset from a premium pack, still applies. Overwriting the tour preset is allowed while it adds no new premium option, as with any own preset. Since tour state lives in the client, a forged tour save only gets what a free built-in Pro preset already gives: the look with locked controls.
- A signed-in user replaying the tour saves directly, with the allowance only if their account hasn't used it.

### Analytics

- The app already ships `@vercel/analytics`, and `src/analytics/trackEvent.ts` lists every custom event, the tour's and the rest of the app's (the upgrade funnel, listening time, one report per visit, and problems). Log a custom event per step reached, skipped and completed, plus mic granted or denied and account created from the tour. The Vercel team is on Pro (since December 2026), which includes them, with up to 32 properties each.

## Metrics

| Metric | Target |
| --- | --- |
| First visits that click a choice on the landing | Set a baseline in launch week |
| Tour starts that reach the save step | Set a baseline in launch week |
| Mic granted, of those asked | Set a baseline in launch week |
| Accounts created from the tour, of tour starts | Set a baseline in launch week |

## Milestones

Stacks: `onboarding: M1.1 -> M1.2 -> M2.1 -> M2.2 -> M2.3 -> M3.1 -> M3.2 -> M3.3 -> monetization M5.1 -> monetization M5.2 -> M3.4 -> M4.1 -> M4.2 -> M5`

The Monetization PRD's M5.1 and M5.2 (`docs/prd/monetization.md`) join this stack: the tour's unlock (M3.4) and save allowance (M4.1) are written against their option lock.

### M1: The landing

Status: todo
First-run detection, the microphone deferred on first visits, and the loading screen as the landing with its two choices.
Acceptance: see M1.1 and M1.2.
Depends on: none
Open decision: none

### M2: The eye guide

Status: todo
The guide character, the hand-off from the loading screen into the tour, and the nudge for returning visitors who explored.
Acceptance: see M2.1 to M2.3.
Depends on: M1

### M3: The tour

Status: todo
The tour controller and all ten steps on desktop and phones, with the premium options unlocked during a tour.
Acceptance: see M3.1 to M3.4.
Depends on: M2, monetization M5.2

### M4: Saving and the ending

Status: todo
The save step with the pending preset and any uploaded logo through Clerk, the tour allowance on the save route, the bow out and free play.
Acceptance: see M4.1 and M4.2.
Depends on: M3

### M5: Analytics

Status: todo
Custom events for the funnel.
Acceptance: an event per step reached, skipped and completed, the landing choice, mic asked with its outcome, and account created from the tour, visible in Vercel Analytics.
Depends on: M4.1
Decided: the Vercel plan is Pro, which includes custom events.

## Proposed issues

- **M1.1 First-run detection and the deferred microphone.** Acceptance: a first visit (no onboarding flag, not signed in as read from Clerk's cookie, not a preset link) is detected, with blocked localStorage treated as a first visit; a first visit doesn't request the microphone at load and shows no sound hint or mute icon, and a request made from a later click counts as the gesture; returning visitors and preset links keep today's request at load; bench scripts on fresh profiles seed the flag; unit tests for the detection and for the lifecycle's deferred request. Depends on: none.
- **M1.2 The loading screen as the landing.** Acceptance: `BootLoader` shows on every first visit, with the visual loading behind it; when loading finishes the status line gives way to the tagline, "Show me the way", "Explore the visualizer" and the line about music, at desktop and phone sizes as on the canvas; Explore requests the microphone in its click, sets the flag and fades the loader out into free play; "Show me the way" sets the flag and behaves like Explore until M2.2; the hidden app takes no hotkeys or logo drags while the landing is up, and the UI underneath is inert; the people-region loading keeps working as today. Depends on: M1.1.
- **M2.1 The eye guide component.** Acceptance: an SVG eye matching the logo, with the masked flat-line blink (the almond closes, the iris keeps its size, clipped) every 3 to 6 seconds and on demand, the 600ms awakening open, a gentle float, a glide to a `data-tour` target, and a speech bubble with step name, counter, sub-beats, a primary button and Skip tour; phone placement above the dock or above a raised menu sheet, clear of the badge, readout and mute button; reduced motion turns the blink and glide into fades; unit tests for the blink and placement logic. Depends on: M1.2.
- **M2.2 Loader to guide hand-off.** Acceptance: choosing the tour stops the loader's spin facing the viewer while the title fades (0 to 700ms), then the eye blinks and shrinks to its welcome size (170px) as the visual fades in (700 to 1300ms), opens to Wide, and says the awakening line with Continue and Skip tour; Skip tour requests the microphone in its click; reduced motion uses a cross-fade. Depends on: M2.1.
- **M2.3 The nudge after Explore.** Acceptance: on a later visit by someone who chose Explore and has no account, once the visual is up, the eye offers "Want me to show you around?" with Show me the way, Not now and a "Don't show again" checkbox; Show me the way starts the tour (a stub until M3.1); it stops after an account, a tour, or the box being ticked; tests for when it shows. Depends on: M2.2.
- **M3.1 Tour controller, events and tour state.** Acceptance: a `TourController` with the step index and beats; an event emitter fed by every path a visitor can take (layer switches from hotkeys, the dock and headers, picks of Types, shapes, sprites, logos, clips, the camera and palettes, the first beat, the microphone outcome, and steering by mouse, keys, touch, wheel and the camera pad), ignoring the tour's own and programmatic writes; `data-tour` attributes on the sidebar, menu sheet and dock targets, and a way to open a sidebar section; the layer setup switches layers in the live config and never touches the baseline or reset points, and the dimming is render-only; Skip tour fades in the layers turned on so far at full strength with its line, and lands in free play; "Take the tour" in the account menu on desktop and phones restarts it; hotkeys and menus stay usable; tests for step advancing and that the dimming never reaches the preset. Depends on: M2.3.
- **M3.2 Steps 1 to 5: sound and the four layers.** Acceptance: steps 1 to 5 run on desktop and phones as the table and canvas describe, each opening and spotlighting its real control (desktop: the sidebar section; phones: press and hold opens the layer page in a partly raised sheet, and the tour turns the step's layer on) and completing on its Done when, with Next always available; step 1 offers Next after about 8 seconds without a beat or after a denial, and handles a denied or missing microphone (try again, or continue without sound); step 4 lets a visitor without an account upload one logo, converted as usual and kept locally for M4.1; step 5 includes the live camera, and a blocked camera doesn't complete it; the dimming follows the step. Depends on: M3.1.
- **M3.3 Steps 6 to 9: layers, effects, steering and setup.** Acceptance: step 6 restores every layer the visitor added to full and walks its three beats over the real layer list (desktop) and the menu sheet's Layers tab and a layer page's blend picker (phones); step 7 switches every effect off at its start and completes on two effects switched on and a palette picked, with desktop pointing to the hover descriptions and phones showing an effect's name and description in the bubble when it is tapped during the tour; step 8 completes on the first steering input; step 9 shows on every device with the wording for a second screen, no second screen (and Firefox and Safari) and phones, and Pop out opens the config window without ever closing one that is open. Depends on: M3.2.
- **M3.4 Every premium option unlocked during a tour.** Acceptance: from the start of any tour, replays included, to its save step, the fractal, orbit and logo Type pickers, the Shape pad's Manual and the locks read `entitled || tourUnlocked`, premium Types and Manual show the third-eye mark instead of the lock, and a premium Type or a hand-picked shape can be used with full controls; Skip tour, Not now or a completed save ends the unlock and a premium Type or shape in use keeps playing with its controls locked; premium packs and people effects stay locked; tests for the lock rule. Depends on: M3.3, monetization M5.2.
- **M4.1 Save step with the pending preset.** Acceptance: step 10 serializes the config with `toStoredConfig` (without the tour's dimming) into a pending preset in localStorage, with an uploaded logo in IndexedDB; after Clerk sign-up, including a redirect sign-up, it calls `/api/me`, uploads the logo to R2, saves through the save-preset route and loads it, exactly once; an abandoned sign-up keeps the pending preset and the eye offers it at the next sign-in, with Save and Discard; the save route accepts one tour save per account with a premium Type for a free account, past the option refusal only (`premium_preview` still applies); a signed-in replay saves directly; the saved preset plays with that Type's controls locked; the Third Eye link writes the pending preset first, then asks a signed-out visitor to sign in and shows the tiers; name conflicts, quota and network failures keep the pending preset; server tests for the allowance. Depends on: M3.4.
- **M4.2 Bow out and free play.** Acceptance: after Save or Not now the save and menu sheets close, the eye goes through the closing, says the end line for about 3 seconds, closes to a flat line while drifting to the logo, and the line shrinks into it (the screen center when the logo is off), and the visitor lands in free play with the layers they kept; after a redirect sign-up it plays once the save lands; a failed save has no bow out; reduced motion uses a fade. Depends on: M4.1.
- **M5 Analytics events.** Acceptance: as M5 above, through a typed wrapper around `track` that never affects the tour, with events sent before `<Analytics />` mounts kept, no personal data, and the privacy page updated. Depends on: M4.1. Decided: the Vercel plan is Pro, which includes custom events.

## Open questions

1. (deferred, measured in launch week) Is 10 steps too long? Cut where people drop off.
2. (deferred, Dakota) Final copy for every line. The draft lines on the canvas outline ship until replaced.
3. (answered) Whether the Vercel plan includes custom events (M5): yes, it is Pro.
