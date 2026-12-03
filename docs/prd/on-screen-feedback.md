# PRD: On-screen feedback

Status: draft, 2026-12-03. Owner: Dakota.
Inputs: `src/config/mobileControls.config.ts` (the controls modes), `src/input/touchController.ts` and `touchGestures.ts` (the gestures), `src/input/longPressMenu.ts`, `src/input/logoDrag.ts`, `src/components/mobile/gestureReadoutStore.ts`, `src/components/config/ConfigWindow.tsx` (second-screen placement), #408 (logo drag on touch laptops)

## Summary

Touch gestures, the long-press menu and the gesture readout only run in the mobile shell, which needs a coarse primary pointer and a viewport of 820px or less. A touchscreen laptop gets none of them, and a finger on its canvas is handed to the browser's own pan and zoom. This PRD runs the gestures for every touch, whatever the layout, makes long-press open the config that fits the screens, and turns the phone's "On-screen controls" setting into one setting for feedback from every input: touch, arrow keys and hotkeys.

## Problem

- On a touchscreen laptop (desktop layout) a finger does nothing useful on the canvas: no steering, pinch or rotate, and the browser cancels a logo drag after its first moves (#408).
- Touch users on desktop cannot reach the sidebar's menu tab or the account badge, which only appear on hover.
- Arrow keys and hotkeys change the visual with no sign of what changed. A layer that fades in over a second reads as a dead key, and someone who never opens the menu cannot learn what Speed and Rotation are.

## Goals

1. Every touch on the canvas gets the gestures, in the desktop layout as well as the mobile shell. Mouse and trackpad input is unchanged.
2. Long-press opens the expanded config window when a second screen is connected, and the sidebar otherwise (the menu sheet in the mobile shell, as today).
3. One "On-screen controls" setting (Full, Limited, None) decides the feedback for touch gestures, arrow keys and hotkeys, on every device, defaulting to Full.
4. A finger can reach the menu tab and the account badge without hovering.

## Non-goals

- Changing the mobile shell's layout, its bottom bar or its sheet.
- Feedback for mouse steering: the mouse steers all the time it moves, so a readout would never go away.
- The expanded config's info strip. It is hover help ("what does this control do") and no mode changes it.
- New gestures. The existing set (tap to steer, double-tap reset, pinch, two-finger rotate and drag) carries over as is.

## Users

- **Touch laptop or tablet-mode users** (desktop layout, finger on the canvas): get the gestures, long-press and the readout.
- **Keyboard users** (desktop): get feedback for arrow keys and hotkeys.
- **Phone users** (mobile shell): no change, apart from the setting's wider reach.
- **Mouse-only users**: no change unless they use the keyboard, in which case they get the keyboard feedback and can turn it off with None.

## Behavior

### Gestures on every touch

- The gesture engine starts for any pointer with `pointerType === 'touch'` on the canvas, at any width. It no longer waits for the mobile shell.
- `touch-action: none` moves from the `mobile-shell` class to the canvas in every layout, so the browser never claims a finger on the canvas. This replaces the logo-only `touchstart` cancel from #408.
- Mouse steering keeps listening to `mousemove` and ignores touch pointers.
- The logo drag keeps its arming rules (a tap's slop before it takes the finger), now in both layouts.

### Long-press

- In the mobile shell: the menu sheet, as today (on the Logo page when the press is on the logo).
- In the desktop layout: the expanded config window when `screen.isExtended` is true, placed on the second screen the way the pop-out already places itself; otherwise the sidebar opens. A press on the logo opens either one at the Logo section.
- If the expanded window is already open, long-press focuses it.

### Reaching the menu tab and the badge by touch

- A tap in the top strip wakes the account badge for the fade time; a tap on the left edge does the same for the menu tab. Neither tap steers (the same exception the phone has for its bottom edge).
- Hover still works for the mouse. The badge and the menu tab are not affected by the controls mode.

### Feedback per mode

| Input | Full | Limited | None |
|---|---|---|---|
| Touch gesture | Full readout (camera pad, spin dial, sliders) with the info line | Small readout in the corner | Nothing |
| Arrow keys | Full readout of what they move (Speed slider for up and down, spin dial for left and right) with the info line | Small readout in the corner | Nothing |
| Hotkey | A line naming what changed with its description ("Orbit off", "Shockwave on", "Preset 3 · Shlump Salad") | The name only, in the corner | Nothing |
| Logo drag | The Logo pad readout with the info line | Small Logo pad in the corner | Nothing |

- The info line only shows in Full.
- On a phone the modes also decide the bottom bar and the badge, as today. On desktop there is no bar in any mode: the sidebar covers it.
- The readout fades after the input stops, on the same timing as the phone's gesture readout.

### The setting

- Stays `controlsMode` in the user settings (`full`, `limited`, `none`), default `full`, saved through `PATCH /api/me` and kept per browser for guests, as today.
- Phone: in the account sheet, as today. Desktop: on the Settings page under Display, with the same three rows and descriptions reworded for every input.

## Milestones

### M1: Gestures and long-press on every touch

- Start the touch controller on the canvas for every touch; move `touch-action: none` onto the canvas.
- Long-press in the desktop layout opens the expanded window on a second screen, or the sidebar.
- Tap zones for the badge and the menu tab.
- Remove #408's logo-only `touchstart` cancel once the canvas has `touch-action: none` (or ship #408 first and remove it here).

Acceptance: on a touch laptop at 1280x800, tap, pinch, rotate and logo drag all work, and a long-press opens the right config for the screens connected.

### M2: One feedback setting for every input

- Generalize `gestureReadoutStore` into a feedback store fed by gestures, arrow keys, hotkeys and the logo drag.
- Render the readout in the desktop layout (it exists only in the mobile shell today).
- The hotkey line: name and description in Full, name only in Limited.
- The setting on the desktop Settings page.

Acceptance: each row of the table above behaves as written in each mode, on desktop and on a phone.

### M3: Polish

- Readout placement that avoids the info strip and the pop-out's screen.
- Checks with `scripts/bench/hitch.js` that the readout costs nothing measurable while hidden.

## Proposed issues

1. Run the touch gestures on every touch, not only in the mobile shell (M1).
2. Long-press opens the expanded config on a second screen, else the sidebar (M1).
3. Tap zones for the account badge and the menu tab on touch (M1).
4. Feedback store for gestures, arrow keys, hotkeys and the logo drag (M2).
5. Readout and hotkey line in the desktop layout, per mode (M2).
6. Controls mode on the desktop Settings page (M2).

## Open questions

- Should a tap on a layer button in the phone's bottom bar also show the hotkey line? The button already shows its state, so the current answer is no.
- Does a desktop keyboard user who has never touched the screen start in Full, or in Limited to keep a large screen quiet? Current answer: Full everywhere, None is one setting away.
