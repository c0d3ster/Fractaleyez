# PRD: Layer Picker

Status: draft, 2026-12-02. Owner: Dakota.
Inputs: the "Fractaleyez Layer Picker" design canvas (https://claude.ai/artifact/WWaP6MT5hL5ZCbqiRK3vKn), `docs/implementation-plans/visualizer-layers.md` (the layer model this changes), `docs/prd/space-layer.md`, `docs/prd/monetization.md` (quotas and locked presets), `docs/mobile-design/` (dock, menu sheet)

## Summary

Layers stop being a fixed list of four that is always on screen. The sidebar, the expanded view and the mobile menu show only the layers in the stack, and an Add layer list brings in the rest by category. Each layer gets an icon that is also its on/off switch, and how many layers a user can add depends on their plan.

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
- Sub-types inside a layer (Frequency's Bars/Wave/Ring, Elements' effects). Those live in each layer's own Type row, like Fractal and Orbit types.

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

## Registry

Each `LAYER_REGISTRY` entry gains:

- `category`: `shapes` (Fractal, Orbit), `atmosphere` (Space, Elements), `sound` (Frequency), `media` (Video, Logo).
- `icon`: one stroke icon, used white or grey in rows and headers, and in its color in the add list, the dock and the expanded view's add tray. Fractal is a spiral, Orbit a dotted Hopalong cross receding to its center (a tunnel, not a planet in orbit), Space a ringed planet, Elements the four alchemical triangles for fire, water, air and earth, Frequency bars, Video a play frame, Logo a diamond.
- `description`: the one line shown in the add list.
- `isNew` (optional): the add list's "New" tag.

## UI

- **Layer row and header** (sidebar, expanded view, mobile layer page): the icon replaces the power button as the toggle; the opacity drag, blend picker and z-number stay. Remove is a button in the layer's body, not on the row, so it is never one stray tap away mid-show.
- **Sidebar**: a Layers section listing the stack front first, with an Add layer button. Add folds the list into the add list in place, grouped by category (icon, name, description, and "In stack" or +); Done folds it back.
- **Expanded view**: the global columns (User, Color, Effects, Audio), then one column per layer in the stack, front first. Add layer is a tab on the info strip; it grows the strip into one row of layer tiles over the four columns it already covers, then shrinks back to hover text. No column moves when the strip opens.
- **Mobile**: the Layers tab lists the stack with an Add layer row; Add swaps the sheet to a 4-across grid of tiles. The dock's layer row shows the stack front first as icons plus a + button; it scrolls sideways past six.
- **At the limit**: in the add list every type not in the stack is shown with the rainbow premium outline and opens the upgrade prompt, with the limit named in the info strip or under the list.

## Plan limits

- Each plan gets a `layers` limit in `server/services/entitlements.ts`, returned in `/api/me` like the other quotas: Dream and Guest a small number, Lucid more, Third Eye and admins none (`null`).
- The limit only blocks adding. A preset with more layers than the plan allows (most often a built-in one, many of which lock controls for free users anyway) loads and plays as made; layers can be toggled and removed, and Add is locked until the stack is under the limit.
- `PresetService.savePreset` refuses a save whose stack is over the user's limit (403, `quota_exceeded`), so a modified client cannot save more.

## Milestones

Stacks: `stack: M1 -> M2 -> M3 -> M4 -> M5`, `limits: M6`

### M1: Stack model

Status: todo
`layers.order` holds only layers in the stack; add and remove actions in `ConfigProvider`; registry `category`, `icon`, `description`; preset load and save keep today's layers; `LAYER_CAP` removed.
Acceptance: every bundled preset and a shared link load with the same layers on screen as on main; removing a layer and adding it again restores its values; a saved preset stores only the stack; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.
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
The Layers section shows only the stack; Add folds it into the grouped add list; Remove in each layer's body.
Acceptance: adding Space from the sidebar puts it at the front and opens its body in two clicks; Done restores the list; types in the stack show "In stack".
Depends on: M2
Open decision: whether to replace the z-number stepper with drag-to-reorder rows, or keep the stepper and add drag later.

### M4: Expanded view columns and info strip tray

Status: todo
Layer columns from the stack; the info strip's Add layer tab and tile tray.
Acceptance: with the strip open, no column moves; adding a layer appends its column at the front of the layer columns; the popup's hotkey forwarding still works with the tray open.
Depends on: M3
Open decision: none

### M5: Mobile Layers tab and dock

Status: todo
The Layers tab's Add row and grid; the dock showing the stack as icons plus +.
Acceptance: on a 375-wide phone the dock fits one row with up to six layers and scrolls sideways past that; adding a layer from the grid opens its layer page.
Depends on: M4
Open decision: none

### M6: Plan layer limits

Status: todo
`layers` limit per plan in the entitlements table and `/api/me`; Add locked at the limit with the premium outline and upgrade prompt; server refusal on save.
Acceptance: as Dream at the limit, the add list is locked and opens the upgrade prompt; a built-in preset over the limit plays, its layers can be toggled and removed, and Add unlocks once under the limit; a Dream save over the limit returns 403 `quota_exceeded`; Third Eye has no limit.
Depends on: M1
Open decision: the limit per plan. Dream 2 or 3, Lucid 4 or 5; recommended Dream 3, Lucid 5 (so the default look, four layers, is a Lucid-sized stack and a free user meets the limit only by adding).

## Open questions

1. Whether a stack can hold two layers of the same type (two Orbit layers, or Rain and Lightning as separate Elements layers). The model and UI allow either: the add list would show "Add another" in place of "In stack". Decided before M1 is built, since it sets how layers are keyed in config.
2. Whether Elements is one layer with several effects on at once, or one effect per layer. Decided in the Elements PRD; it depends on question 1.
