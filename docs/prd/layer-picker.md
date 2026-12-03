# PRD: Layer Picker

Status: active, 2026-12-02. Owner: Dakota.
Inputs: the "Fractaleyez Layer Picker" design canvas (https://claude.ai/artifact/WWaP6MT5hL5ZCbqiRK3vKn), `docs/implementation-plans/visualizer-layers.md` (the layer model this changes), `docs/prd/space-layer.md`, `docs/prd/monetization.md` (quotas and locked presets), `docs/mobile-design/` (dock, menu sheet)

## Summary

Layers stop being a fixed list of four that is always on screen. The sidebar, the expanded view and the mobile menu show only the layers in the stack, and an Add layer list brings in any type by category, including a second copy of a type already in the stack. Each layer gets an icon that is also its on/off switch, rows reorder by dragging, and how many layers a user can add depends on their plan.

## Problem

Every layer type has a permanent row, column and dock button, and the global cap of 5 is hard-coded. That worked with four types; Space, Elements and Frequency take it to seven, with more planned. The expanded view would need more columns than a second screen holds, the mobile dock would overflow, and the cap would block shows that need more. Layer count is also a natural thing for the paid plans to differ on, and there is nowhere to apply that today.

## Goals

1. The sidebar, the expanded view and the mobile dock show only the layers in the stack, so adding a layer type never adds permanent UI.
2. Any layer type can be added in at most two clicks or taps from any surface, and removed from the layer's own body.
3. Every layer is recognizable by its icon, and the icon turns it on and off in one click or tap.
4. The number of layers a user can add comes from their plan, enforced on the client and the server.
5. Existing presets and shared links load with the same layers on screen as before.

## Non-goals

- The new layer types themselves. Space has `docs/prd/space-layer.md`; Elements (rain, lightning, fire, ice, quake) and Frequency (bars, waveform, ring and other band-based visuals) get their own PRDs.
- New blend modes or blend-picker changes.
- Sub-types inside a layer. Those live in each layer's own Type row, like Fractal and Orbit types: Frequency's Bars, Wave and Ring, and Elements' single element per layer (Rain, Lightning, Fire, Ice, Quake). Two elements at once are two Elements layers.

## Users

- **Performers** using the expanded view on a second screen mid-show: nothing may move when a layer is added or toggled.
- **Mobile viewers**: the dock must fit one row.
- **Free users** meeting the layer limit for the first time, often through a built-in preset that already has more layers.

## Stack model

- `layers.order` holds only the layers in the stack, back to front. A layer not in it is not drawn, has no row, column or dock button, and keeps its section's values in config so adding it again restores them.
- In the stack, `enabled` is the icon toggle: off keeps the layer in place, dimmed, with its row and column. Off layers count toward the limit.
- Loading a preset: a layer whose sections are stored is in the stack (today's `presentLayers` rule), in its stored order; an off layer stays off. Old presets therefore load unchanged.
- Adding puts the layer at the front with its section defaults (or its last values this session), on, and opens its body.
- The hard-coded `LAYER_CAP` and the "turn another layer off first" path go away; the plan limit replaces them.

## Multiple layers of one type

- A stack can hold several layers of the same type (two Orbit layers with different types and sprites, Rain over Lightning). Each is an instance with its own sections, opacity, blend mode and place in the stack.
- Layers are keyed by instance id. The first instance of a type keeps today's key (`orbit`, `fractal`), so old presets and shared links load unchanged; a later one gets `<type>-2`, `<type>-3`, with its own copy of the type's sections, starting from the type's defaults.
- Names show the number from the second one on: Orbit, Orbit 2. The dock and the expanded view's headers show a small number on the icon.
- In the add list a type already in the stack shows how many ("(2 in stack)"); the + is the same for every type.
- A layer hotkey toggles every instance of its type together.
- Each instance counts toward the plan limit.

## Registry

Each `LAYER_REGISTRY` entry gains:

- `category`: `shapes` (Fractal, Orbit), `atmosphere` (Space, Elements), `sound` (Frequency), `media` (Video, Logo).
- `icon`: one stroke icon, in its category color when on and grey when off, the same on every surface. Fractal is a thin Mandelbrot outline with a short antenna and nested circles shrinking into the cusp of its body, Orbit a dotted Hopalong cross receding toward an empty center (a tunnel), Space a ringed planet, Elements four small glyphs in a + (flame on top, drop right, mountain below, wind left), each in its own color (orange, blue, pale grey, green) whether the layer is on or off, Frequency bars, Video a play frame, Logo a diamond.
- `description`: the one line shown in the add list.
- `isNew` (optional): the add list's "New" tag.
- `color`: one color per category, the same in every view (rows, headers, add list, dock): Shapes violet, Atmosphere dark amber, Sound cyan, Media white, with no exceptions (Elements' four glyphs are all dark amber). An off layer's icon is grey.
- `hotkey`: one key per layer, in a key column per category on the left hand, shown as a small keycap badge beside the layer's name wherever the name appears on desktop (the same badge the presets have, and each effect chip gets one for its Q to U key; phones have no hotkeys, so no badges there): Shapes A Fractal and Z Orbit, Atmosphere S Space and X Elements, Sound F Frequency, Media G Logo and V Video (C, the camera, sits beside Video).
- Hotkey map after the remap: 1 to 9 stay the preset hotkeys; effects take Q W E R T Y U in the Effects section's order, which changes to match (Kaleidoscope first as today, then Wob Wob, Switcheroo, Color Shift, Glow, Cyclone, Shockwave), so Shockwave leaves S; the camera toggle stays on C, beside Video; F, O and L change meaning (F becomes Frequency, O and L are freed), so the release notes call it out; H stays the HUD; arrows stay speed and rotation.

## UI

- **Layer row and header** (sidebar, expanded view, mobile layer page): the icon replaces the power button as the toggle; the opacity drag and blend picker stay. The z-number stepper goes: rows reorder by dragging (it kept rows in familiar fixed places, which no longer holds once the list is the stack), with arrow keys on a focused row's handle for keyboard users. An × on the header removes the layer on every surface, with an Undo toast for a few seconds, so a stray click mid-show costs nothing.
- **Sidebar**: a Layers section listing the stack front first, with an Add layer button. Add folds the list into the add list in place, grouped by category (icon, name, description, "(N in stack)" when the type is already there, and the same + on every type); Done folds it back. The section title shows the total against the plan limit (Layers 4 / 5).
- **Expanded view**: the global columns (User, Color, Effects, Audio) on the left half, one column per layer in the stack, front first, on the right half. A section bar sits in the existing gap between the presets and the columns: "Global" over the left half, "Layers 4 / 5" and an Add layer button over the right half. Add layer opens a dropdown of the grouped add list over the layer columns; nothing moves, the info strip stays the info strip, and the bar takes no height the window did not already spend. Each layer column's top row reads percent, blend, reset, then × at the far right.
- **Mobile**: the Layers tab lists the stack with an Add layer row; Add swaps the sheet to a 4-across grid of tiles. The dock's layer row shows the stack front first as icons plus a + button; it scrolls sideways past six.
- **Total**: every surface shows the stack's size against the plan limit at the top of its layer list or add list (4 / 5; Third Eye shows the count alone).
- **At the limit**: the + on every type, and the Add layer button, turn into the premium lock and open the upgrade prompt, with the limit named in the info strip or under the list.

## Plan limits

- Each plan gets a `layers` limit in `server/services/entitlements.ts`, returned in `/api/me` like the other quotas: Guest and Dream 3, Lucid 5, Third Eye and admins none (`null`). The default look has four layers, so a free user meets the limit only by adding.
- The limit only blocks adding. A preset with more layers than the plan allows (most often a built-in one, many of which lock controls for free users anyway) loads and plays as made; layers can be toggled and removed, and Add is locked until the stack is under the limit.
- `PresetService.savePreset` refuses a save whose stack is over the user's limit (403, `quota_exceeded`), so a modified client cannot save more.

## Milestones

Stacks: `stack: M1 -> M2 -> M3 -> M4 -> M5`, `limits: M6`

### M1: Stack model

Status: todo
`layers.order` holds only layers in the stack, keyed by instance id; add (including another of a type) and remove actions in `ConfigProvider`; registry `category`, `icon`, `description`; preset load and save keep today's layers; `LAYER_CAP` removed.
Acceptance: every bundled preset and a shared link load with the same layers on screen as on main; removing a layer and adding it again restores its values; two Orbit layers with different types draw independently and save and reload as two; a layer hotkey toggles both; a saved preset stores only the stack; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.
Depends on: none
Open decision: none

### M2: Layer icons as toggles

Status: todo
The seven icons, and the icon replacing the power button in the shared layer header on every surface.
Acceptance: each layer's header shows its icon, white when on and grey when off; clicking or tapping it toggles the layer; keyboard and screen reader still reach it as a toggle with the layer's name.
Depends on: M1
Open decision: none

### M3: Sidebar list and add list

Status: todo
The Layers section shows only the stack; Add folds it into the grouped add list; drag to reorder replaces the z-number stepper; Remove in each layer's body.
Acceptance: adding Space from the sidebar puts it at the front and opens its body in two clicks; Done restores the list; a type in the stack shows "(1 in stack)" and the same + as the others; × on a row removes it and Undo brings it back with its values; dragging a row changes the stack order on screen, and arrow keys on a focused handle do the same; the stepper is gone from every surface.
Depends on: M2
Open decision: none

### M4: Expanded view columns and section bar

Status: todo
Layer columns from the stack, each with × beside its reset; the section bar with the 4 / 5 total and the Add layer dropdown.
Acceptance: opening the dropdown moves no column and leaves the info strip as it was; the layer columns start level with User, Color, Effects and Audio; the window does not grow taller than today; adding a layer appends its column at the front of the layer columns; the popup's hotkey forwarding still works with the tray open.
Depends on: M3
Open decision: none

### M5: Mobile Layers tab and dock

Status: todo
The Layers tab's Add row and grid; the dock showing the stack as icons plus +.
Acceptance: on a 375-wide phone the dock fits one row with up to six layers and scrolls sideways past that; a second Orbit shows a 2 on its icon; adding a layer from the grid opens its layer page; rows on the Layers tab reorder by dragging.
Depends on: M4
Open decision: none

### M6: Plan layer limits

Status: todo
`layers` limit per plan in the entitlements table and `/api/me`; Add locked at the limit with the premium outline and upgrade prompt; server refusal on save.
Acceptance: as Dream with three layers, the add list is locked and opens the upgrade prompt; a built-in preset over the limit plays, its layers can be toggled and removed, and Add unlocks once under the limit; a Dream save over the limit returns 403 `quota_exceeded`; Third Eye has no limit.
Depends on: M1
Open decision: none

## Open questions

None.
