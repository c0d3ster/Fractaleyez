# PRD: Layer Picker

Status: active, 2026-12-03, revised 2026-12-13 (one layer per type for now). Owner: Dakota.
Inputs: the "Fractaleyez Layer Picker" design canvas (https://claude.ai/artifact/WWaP6MT5hL5ZCbqiRK3vKn, exported to `docs/prd/layer-picker/`), `docs/implementation-plans/visualizer-layers.md` (the layer model this changes), `docs/prd/space-layer.md`, `docs/prd/monetization.md` (quotas and locked presets), `docs/mobile-design/` (dock, menu sheet)

## Summary

Layers stop being a fixed list of four that is always on screen. The sidebar, the expanded view and the mobile menu show only the layers in the stack, and an Add layer list brings in any type not already there, by category. For now a stack holds at most one layer of each type; the stack model and the layer code are built around instance ids so several of one type can follow later without another preset migration (see Later: multiple layers of one type). Each layer gets an icon that is also its on/off switch, rows reorder by dragging, and how many layers a user can add depends on their plan.

## Design

The canvas is the source of truth for layout, sizes and states; the images below are its boards as of this PRD (the canvas link above is private to the owner, the images are in the repo). This document covers what the boards cannot show: behavior, data and limits.

| View | Boards |
|---|---|
| Sidebar | [Resting](layer-picker/sidebar-resting.webp) · [Adding](layer-picker/sidebar-adding.webp) · [At the limit](layer-picker/sidebar-limit.webp) |
| Expanded view | [Resting](layer-picker/expanded-resting.webp) · [Adding](layer-picker/expanded-adding.webp) · [At the limit, more to the right](layer-picker/expanded-limit.webp) · [At the limit, scrolled right](layer-picker/expanded-limit-scrolled.webp) |
| Mobile | [Layers tab](layer-picker/mobile-layers.webp) · [Layer page](layer-picker/mobile-layer-page.webp) · [Add sheet](layer-picker/mobile-add.webp) · [At the limit](layer-picker/mobile-limit.webp) · [Dock](layer-picker/mobile-dock.webp) |
| Icons, colors and hotkeys | [Board](layer-picker/icons-and-hotkeys.webp) |

![Expanded view, adding a layer](layer-picker/expanded-adding.webp)

## Problem

Every layer type has a permanent row, column and dock button, and the global cap of 5 is hard-coded. That worked with four types; Space, Elements and Frequency take it to seven, with more planned. The expanded view would need more columns than a second screen holds, the mobile dock would overflow, and the cap would block shows that need more. Layer count is also a natural thing for the paid plans to differ on, and there is nowhere to apply that today.

## Goals

1. The sidebar, the expanded view and the mobile dock show only the layers in the stack, so adding a layer type never adds permanent UI.
2. Any layer type can be added in at most two clicks or taps from any surface, and removed from the layer's own body.
3. Every layer is recognizable by its icon, and the icon turns it on and off in one click or tap.
4. The number of layers a user can add comes from their plan, enforced on the client and the server.
5. Existing presets and shared links load with the same layers on screen as before.

## Non-goals

- Several layers of one type, for now (see Later: multiple layers of one type).
- The new layer types themselves. Space has `docs/prd/space-layer.md`; Elements (rain, lightning, fire, ice, quake) has `docs/prd/elements-layer.md`; Frequency (bars, waveform, ring, sine lines, a person's outline and other band-based visuals) has `docs/prd/frequency-layer.md`, still a draft.
- New blend modes or blend-picker changes.
- Sub-types inside a layer. Those live in each layer's own Type row, like Fractal and Orbit types: Frequency's Bars, Wave, Ring, Sine and Outline, and Elements' single element per layer (Rain, Lightning, Fire, Ice, Quake, Clouds). Two elements at once wait for multiple layers of one type.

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

## Instance ids (prep for multiple layers of one type)

A stack holds at most one layer of each type for now. Several of one type are cut for the hotkeys (what V means with two videos) and the GPU cost (two fractals or two clips at once), not because the data can't hold them. Today almost everything assumes a layer's type is its identity: config sections are keyed by type (`config.logo`), the pipeline holds one field per layer class, and the layer classes read their section by name. M1 removes that assumption from the data and the layer code, so lifting the limit later is UI and tuning work only.

- **Id and type.** Each stack entry has an `id` and a `type`. The registry stays keyed by type (`LayerType`, today's `LayerKey`); the stack, `layers.meta` and the compositor are keyed by id (`LayerId`). Code that needs the type asks `layerType(id)` rather than treating the id as one.
- **Ids now.** A layer's id is its type (`orbit`, `fractal`), the key old presets and shared links already use, so stored presets don't change shape. A later instance would get `<type>-2`, `<type>-3`.
- **Sections by instance.** A layer's config sections come from `layerSections(id)`, which maps an instance to its sections (today `orbit` to `config.orbit` and `config.particle`). Layer classes get their sections from the pipeline at construction and read them through it, never `window.config.<type>` by name.
- **Pipeline by id.** The pipeline builds its layers from the stack through a type-to-factory table and keeps them in a map by id, instead of a field per layer class. Adding, removing and reordering go through that map.
- **Singletons named.** What exists once regardless of instances is marked as such: the steered camera, logo drag and `getLogoOutline`, the C camera hotkey, Auto mode's targets and the HUD getters. Each takes the front-most enabled layer of its type, so with one per type nothing changes.
- **Hotkeys by type.** A layer hotkey toggles the layers of its type (today one).
- **Not in M1.** UI components keep reading sections by type name; they are rebuilt per surface in M3 to M5 and take a layer id there.

## Later: multiple layers of one type

Not scheduled. With the instance ids in place, what's left:

- Names show the number from the second one on (Orbit, Orbit 2), with a small number on the icon in the dock and the expanded view's headers; the add list shows a type already in the stack as "(2 in stack)" instead of disabled.
- Stored config grows instance sections (`orbit-2`, with its own `particle`) next to today's keys, which a loader that knows only today's keys ignores.
- Decisions to make then: whether a hotkey toggles every instance or the front one, which instance the camera steers and logo drag grabs, and the GPU budget (a per-type cap, or quality tiers that count instances).
- Each instance counts toward the plan limit, as every layer does now.

## Registry

Each `LAYER_REGISTRY` entry gains:

- `category`: `shapes` (Fractal, Orbit), `atmosphere` (Space, Elements), `sound` (Frequency), `media` (Video, Logo).
- `icon`: one stroke icon, in its category color when on and grey when off, the same on every surface. Fractal is a thin Mandelbrot outline with a short antenna and nested circles shrinking into the cusp of its body, Orbit a dotted Hopalong cross receding toward an empty center (a tunnel), Space a ringed planet, Elements four small glyphs in a + (flame on top, drop right, mountain below, wind left), Frequency bars, Video a play frame, Logo a diamond.
- `description`: the one line shown in the add list.
- `isNew` (optional): the add list's "New" tag.
- `color`: one color per category, the same in every view (rows, headers, add list, dock): Shapes violet, Atmosphere dark amber, Sound cyan, Media white, with no exceptions (Elements' four glyphs are all dark amber). An off layer's icon is grey.
- `hotkey`: one key per layer, in a key column per category on the left hand, shown as a small keycap badge beside the layer's name wherever the name appears on desktop (the same badge the presets have, and each effect chip gets one for its Q to U key; phones have no hotkeys, so no badges there): Shapes A Fractal and Z Orbit, Atmosphere S Space and X Elements, Sound F Frequency, Media G Logo and V Video (C, the camera, sits beside Video).
- Hotkey map after the remap: 1 to 9 stay the preset hotkeys; effects take Q W E R T Y U in the Effects section's order, which changes to match (Kaleidoscope first as today, then Wob Wob, Switcheroo, Color Shift, Glow, Cyclone, Shockwave), so Shockwave leaves S; the camera toggle stays on C, beside Video; F, O and L change meaning (F becomes Frequency, O and L are freed), so the release notes call it out; M opens the expanded config (was E) and N the sidebar (was M); H stays the HUD; arrows stay speed and rotation.

## UI

What each surface looks like is on its boards (see Design). The behavior behind them:

- **Toggle, opacity, blend.** The icon replaces the power button as the layer's toggle on every surface. A sideways drag on a layer row or header still sets its opacity, and the blend picker stays.
- **Reorder.** The z-number stepper goes. Rows reorder by dragging the handle (it kept rows in fixed places, which no longer holds once the list is the stack), with arrow keys on a focused handle for keyboard users.
- **Remove.** The × beside a layer's reset removes it, on the sidebar row, the expanded view's column header and the mobile layer page. On the mobile Layers tab, holding a row slides its right end (the % and the arrow) left and shows a full-height Remove beside it; the handle, icon and name stay put. A sideways swipe is not used because that drag is the opacity. Every removal shows Undo for a few seconds, so a stray click mid-show costs nothing.
- **Add.** Every surface lists the types grouped by category (Shapes and Atmosphere, then Sound and Media). A type already in the stack shows "In stack" in place of its + (a check in the tile's corner on mobile) and can't be added again. The boards show a count and a + on those types, which belongs to Later: multiple layers of one type. Adding puts the layer at the front, on, and opens its body (its column on the expanded view, its page on mobile).
  - Sidebar: Add folds the Layers section into the add list in place; Done folds it back.
  - Expanded view: a section bar in the existing gap between the presets and the columns reads "Global" over the left half and "Layers 4 / 5" with Add layer over the right half. Add layer opens a two-column dropdown over the layer columns; nothing moves, and the info strip stays the info strip.
  - Mobile: Add swaps the Layers tab for the grouped tile grid, a small + pill under each name.
- **Total.** Every surface shows the stack's size against the plan limit at the top of its layer list or add list (4 / 5; Third Eye shows the count alone).
- **At the limit.** The + on every type and the Add layer button become the premium lock with the rainbow premium outline (`premium-outline`), and open the upgrade prompt, with the limit named next to the button or under the list.
- **Expanded view, more than four layers.** Layer columns past the fourth scroll sideways. The edge with more columns past it fades (covering the last few pixels of the nearest column and showing a sliver of the hidden one) and carries a plain arrow; an edge with nothing past it has neither. The presets keep their page pager ("← 1 / 3 →") at the end of the second preset row.
- **Expanded view fits the window.** Nothing in either half may reach below the info strip at the 822px window height. To make room:
  - Each layer column leads with its picker (Fractal and Orbit types, the logo Type), then its sub-tabs, the same tabs as the mobile layer pages (Fractal Type | Shape, Orbit Shape | Particles | Sprites, Logo Image | Motion | Shape). The Orbit "Particles" picker is renamed Sprites. The logo's Type picker is two rows of three (Single, Zoom, and the Bloom shapes Ring, Edge, Tree and Spiral), paging past six; its Image tab holds the logo image picker and the pad, Motion has two pills at the top (3D and Lean for Single and Zoom; Lean and Cycle for a Bloom shape, which is flat) over Size, Spin and Shake, and Shape has the Bloom shape's four knobs (Copies, Shrink, Reach, Twist). A Bloom shape grows with the music by default, fully only on the biggest hits; Cycle instead grows it a generation per beat to fully grown and back.
  - Effects' Auto becomes a small A button beside the section's reset icon.
  - In the Audio column the Frequency HUD's bars and the Beat HUD's waveform and drum rows get shorter (Frequency `barHeight` about 40, down from 64), so the Section HUD ends above the info strip. These are props the app passes, so the lab page keeps its large HUDs.
- **Dock (mobile).** The layer row shows the stack front first as icons plus a + button, a step larger than the effects row (54px against 44px, as today), and scrolls sideways past six.

## Plan limits

- Each plan gets a `layers` limit in `server/services/entitlements.ts`, returned in `/api/me` like the other quotas: Guest and Dream 3, Lucid 5, Third Eye and admins none (`null`). The default look has four layers, so a free user meets the limit only by adding.
- The limit only blocks adding. A preset with more layers than the plan allows (most often a built-in one, many of which lock controls for free users anyway) loads and plays as made; layers can be toggled and removed, and Add is locked until the stack is under the limit.
- `PresetService.savePreset` refuses a save whose stack is over the user's limit (403, `quota_exceeded`), so a modified client cannot save more.

## Milestones

Stacks: `stack: M1 -> M2 -> M3 -> M4 -> M5`, `limits: M6`

The boards still show multiple layers of one type (counts in the add list, a 2 on the dock icon); until that lands, build those spots as described under UI.

### M1: Stack model

Status: done
`layers.order` holds only layers in the stack, each with an instance id and a type (id equal to type for now); add and remove actions in `ConfigProvider` (add refuses a type already in the stack); registry `category`, `icon`, `description`; the instance-id prep under Instance ids (sections by instance, pipeline layers in a map by id, layer classes reading their sections through the pipeline, singletons taking the front-most layer of their type); preset load and save keep today's layers; `LAYER_CAP` removed.
Acceptance: every bundled preset and a shared link load with the same layers on screen as on main (`scripts/bench/parity.js` shows identical pictures); removing a layer and adding it again restores its values; a saved preset stores only the stack and has today's shape; no layer class reads `window.config.<type>` by name (a test or lint rule checks it); the pipeline holds no field per layer class; a unit test builds a stack with two instances of one type through the pipeline's map and `layerSections`, and each reads its own sections; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.
Depends on: none
Open decision: none

### M2: Icons, colors and hotkeys

Status: done
The seven icons in their category colors replacing the power button in the shared layer header on every surface; the hotkey remap, the Effects order that goes with it, and the key badges on layer names and effect chips.
Acceptance: each layer's header shows its icon in its category color when on and grey when off; clicking or tapping it toggles the layer; keyboard and screen reader still reach it as a toggle with the layer's name; the keys on the icons and hotkeys board toggle what it says, from the main window and the pop-out; desktop shows the key badges and phones do not.
Depends on: M1
Open decision: none

### M3: Sidebar list and add list

Status: done
The Layers section shows only the stack; Add folds it into the grouped add list; drag to reorder replaces the z-number stepper; × beside reset removes a layer, with Undo.
Acceptance: adding Space from the sidebar puts it at the front and opens its body in two clicks; Done restores the list; a type in the stack shows "In stack" and can't be added again; × on a row removes it and Undo brings it back with its values; dragging a row changes the stack order on screen, and arrow keys on a focused handle do the same; the stepper is gone from every surface.
Depends on: M2
Open decision: none

### M4: Expanded view columns and section bar

Status: done
Layer columns from the stack, each with × beside its reset and its picker first, then sub-tabs; the section bar with the 4 / 5 total and the two-column Add layer dropdown; sideways scrolling with edge fades and arrows past four layers; Auto as the A button; the shorter Audio HUDs.
Acceptance: matches the expanded boards; opening the dropdown moves no column and leaves the info strip as it was; the layer columns start level with User, Color, Effects and Audio; at 822px nothing in any column, the Section HUD included, reaches below the info strip, with any Type, sub-tab or Particle config open; with five layers the right edge fades with an arrow, and after scrolling the left edge does instead; adding a layer puts its column at the front of the layer columns; the pop-out's hotkey forwarding still works with the dropdown open.
Depends on: M3
Open decision: none

### M5: Mobile Layers tab and dock

Status: done
The Layers tab's Add row and grouped grid; hold a row to remove; × on the layer page; the dock showing the stack as icons plus +.
Acceptance: matches the mobile boards; on a 375-wide phone the dock fits one row with up to six layers and scrolls sideways past that; adding a layer from the grid opens its layer page; rows on the Layers tab reorder by dragging, a sideways drag still sets opacity, and holding a row reveals Remove without moving its icon or name.
Depends on: M4
Open decision: none

### M6: Plan layer limits

Status: todo
`layers` limit per plan in the entitlements table and `/api/me`; Add locked at the limit with the premium outline and upgrade prompt; server refusal on save.
Acceptance: as Dream with three layers, every add list is locked with the premium outline and opens the upgrade prompt; a built-in preset over the limit plays, its layers can be toggled and removed, and Add unlocks once under the limit; a Dream save over the limit returns 403 `quota_exceeded`; Third Eye has no limit.
Depends on: M1
Open decision: none

## Open questions

None.
