# PRD: Elements Layer

Status: active, 2026-12-13. Owner: Dakota.
Inputs: `docs/prd/layer-picker.md` (registry, stack, instances, plan limits), `docs/prd/space-layer.md` (flag, shared knobs, chips), `docs/prd/monetization.md` (type gating), `docs/implementation-plans/visualizer-layers.md` (the layer model)

## Summary

A new layer that puts weather and forces of nature over the show. Its Type is one element: Rain, Lightning, Fire, Ice or Quake. Each reacts to the drums and the song's sections. Rain, Ice, Fire and Quake also bend the layers behind them, so droplets refract, frost blurs, heat shimmers and the ground shakes.

## Problem

Every layer today draws its own picture. None of them acts on the rest of the show, and nothing gives a drop or a kick a physical hit beyond bloom and shockwave. Elements adds moments people can name ("the lightning on the drop") and a way for one layer to change how the others look.

## Goals

1. Each element is recognizable at a glance and visibly answers the music.
2. Elements composite over any stack: black is transparent, and distortion applies only to the layers behind.
3. The five knobs mean the same thing for every element, so switching element never changes the controls.
4. Two Elements layers (Rain over Lightning) work independently.
5. No textures or clips to download. Everything is procedural.

## Non-goals

- Adding, removing and listing layers, icons, colors, hotkeys and plan layer limits. That is the Layer Picker. Elements registers there in the Atmosphere category, dark amber, hotkey X, with the four-glyph icon.
- More than one element in a layer. Add a second Elements layer.
- Physical simulation (fluid, real fracture). The bar is that it reads right.
- Auto mode driving Elements. Decided when Auto covers more areas.

## Stack behavior

- One `elements` section per instance (`elements`, `elements-2`), per the Layer Picker's instance rules.
- Default blend `screen`, so the element lights what is under it without knocking it out.
- Added at the front like any layer. Distortion only reaches layers below it, so moving it back changes what it bends.
- Motion runs on the global Speed times `getMusicSpeedMultiplier`, like Orbit and Space. At Speed 0 the element holds still, and hits still fire.
- Changing element crossfades over the particle crossfade duration. Knob values carry over.
- The Rotation dial, Cyclone and Wob Wob do not apply. Rain falls down and fire rises whatever the orbit is doing.

## Plans

Rain is free. Lightning, Fire, Ice and Quake need Lucid, under the same preview and lock rules as Fractal and Orbit types (`docs/prd/monetization.md`, "Fractal and orbit types"). That PRD's M5 covers only those two layers today, so Elements joins the gate when M5 ships, or in a follow-up if M5 is already in.

## Elements

Each element has parts, shown as chips. All parts are on by default.

| Element | Parts | Drawn as | Distorts | Music |
| --- | --- | --- | --- | --- |
| Rain | Falling, Glass, Splashes | instanced streaks in 3 depth bands; droplets on a glass pane that bead, merge and slide; rings where drops land | droplets refract | energy sets density; kicks splash and ripple; hats add fine drops; a drop turns it to downpour; breaks and quiet let dew build up |
| Lightning | Bolts, Sheet, Arcs | branching polylines with a glow; a soft cloud flash; short arcs from the screen edges | no | kicks strike; snares re-flicker the last bolt; a buildup grows the sheet glow; a drop fires the biggest strike |
| Fire | Flames, Embers, Haze | layered noise flames rising from the bottom edge; rising sparks; heat shimmer | heat shimmer above the flames | bass sets height; mids set turbulence; hats throw embers; a drop flares |
| Ice | Frost, Cracks, Snow | crystal growth inward from the edges; fracture lines; falling flakes | frost blurs and cracks offset | frost grows through quiet and buildups; kicks and snares crack it; a drop shatters it clear |
| Quake | Cracks, Shake, Debris | glowing fissures; a jolt of everything behind; dust and rocks kicked up | shake and fissure offset | bass rumbles; kicks jolt; a drop opens a fissure across the screen |

Music comes from what the app already reads: `AudioSnapshot` (energy, bands, beat), `audioAnalysis.drumHits.getLastHits()` for kick, hat, snare and clap, and `sectionTracker.getState()` for section, intensity and buildup progress. Until the section model has loaded, section reactions are skipped. When the drum model reads no kick, the beat stands in.

### Flash safety

Lightning flashes, Ice shatter and Fire flare never produce more than 3 large bright flashes in any second, whatever the knobs or tempo (the WCAG 2.3.1 limit). Extra hits draw dim bolts or are dropped. The limit is shared by all Elements instances.

## Distortion

A layer draws into its own render target and cannot read what is under it. Refraction therefore happens in the composite shader, not in the layer.

- A distorting layer draws two textures in one target (`count: 2`): its color, and a low-resolution offset map (screen UV offset, plus a blur amount for frost).
- The composite already walks layers front to back (`planLayers`). After it passes a distorting slot, it adds that slot's offset to the UV it uses to sample every layer behind.
- No extra full-screen pass. The cost is the offset map and a few instructions per pixel, plus 4 extra taps where frost blurs.
- At most 2 distorting layers bend at once, the front two. A third draws its color only.
- With no distorting layer in the stack, the composite must be pixel-identical to today (`scripts/bench/parity.js`).

The composite shader unrolls one sampler per slot up to `LAYER_CAP` (`composite.glsl.ts`). The Layer Picker removes that cap, so its M1 has to decide how many layers the compositor can draw (or composite in two passes). The Picker PRD does not cover this yet.

## Config

```ts
export type ElementsConfigSection = {
  element: SelectItem<'rain' | 'lightning' | 'fire' | 'ice' | 'quake'> // shown as Type
  parts: MultiselectItem // camelCase part names across all elements
  intensity: SliderItem // how much of it: drops, strikes, flame coverage, frost, cracks
  size: SliderItem // scale of each drop, bolt, flame, crystal or fissure
  reaction: SliderItem // how hard the music drives it; 0 is ambient only
  wind: SliderItem // -1 to 1: rain slant, flame lean, bolt drift, snow drift, shake direction
  distortion: SliderItem // lens strength; dimmed for Lightning
  natural: CheckboxItem // on: the element's own colors; off: the Color config's palette
}
```

- `elements.config.ts` holds the constants, like `orbit.config.ts`.
- Element and part values are names, not indices. Unknown names from a newer preset fall back to the defaults in the merge.
- `parts` keeps the choices for every element, so switching back restores them.
- Default element: Rain. Old presets have no section and load without the layer.

## UI

- The layer body leads with the Type row (five thumbnails), like Fractal and Orbit, then sub-tabs Element | Look: Element holds the part chips and knobs, Look holds Natural colors.
- Chips show only the current element's parts.
- A knob with nothing to act on (Distortion on Lightning) is dimmed with `config-inactive`, not hidden.
- One sidebar accordion, one 205px expanded column, the same blocks stacked on the mobile layer page. It must end above the info strip at 822px.
- Every control has an info strip description in `configDefaults`.

## Performance

- Particles (drops, flakes, embers, debris) are instanced and moved in the vertex shader, so CPU cost does not grow with count. The glass droplets are the exception: a CPU list capped at 300 that merges and slides.
- Each quality tier gets an `elementsScale` (render target size) and a particle share. Saver turns distortion off.
- Only the element on screen compiles at startup. The others go through `background-warm.ts`.
- Budget: one Elements layer adds under 2 ms of GPU time on the dev laptop at Balanced, two add under 4 ms.

## Milestones

Stacks: `elements-rain: M1 -> M2 -> M3`, `elements-light: M4`, `elements-heat: M5`, `elements-lens: M6 -> M7`

All sit behind the `elementsLayer` feature flag.

### M1: Layer and falling rain

Status: todo
`ElementsConfigSection`, constants, registry entry, merge with name fallbacks, `elements-layer.ts` with an element module contract (`update`, `onHit`, `draw`, optional `drawOffset`), Rain's Falling and Splashes, and the sidebar, expanded column and mobile body with all five knobs.
Acceptance: with the flag on, adding Elements shows rain over the stack; each knob visibly changes it across its range; kicks splash; Speed 0 holds the streaks still; black is transparent over fractal and video; presets save and reload the section; old presets load unchanged; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.
Depends on: Layer Picker M1
Open decision: none

### M2: Distortion and rain on glass

Status: todo
The composite offset path and Rain's Glass part with beading, merging, sliding and dew build-up.
Acceptance: droplets refract the layers below and nothing above; with no distorting layer `scripts/bench/parity.js` is identical; dew builds in a break and clears on the drop; frame time stays in budget.
Depends on: M1
Open decision: none

### M3: Section reactions and two instances

Status: todo
Downpour on the drop, the shared section and drum feed for elements, and the quality tier fields.
Acceptance: on a replayed session a drop visibly changes the rain; two Rain layers with different knobs draw independently; Saver draws no distortion; `scripts/bench/hitch.js` shows no new hitch from adding the layer.
Depends on: M2
Open decision: none

### M4: Lightning

Status: todo
Bolts, Sheet and Arcs, with the flash limit.
Acceptance: kicks strike and a drop fires the largest strike; at 180 BPM with Reaction at max no second holds more than 3 large flashes (unit test on the limiter); Rain over Lightning works as two layers.
Depends on: M1
Open decision: none

### M5: Fire

Status: todo
Flames, Embers and Haze.
Acceptance: flames rise from the bottom edge and follow the bass; haze bends only the layers below; a drop flares within the flash limit.
Depends on: M2, M4
Open decision: none

### M6: Ice

Status: todo
Frost, Cracks and Snow.
Acceptance: frost grows through quiet and buildups and blurs what is behind it; hits crack it; a drop shatters it clear; it never covers more than the edge 40% of the screen at Intensity max.
Depends on: M5
Open decision: none

### M7: Quake

Status: todo
Cracks, Shake and Debris.
Acceptance: kicks jolt the layers below while layers above hold still; no screen edge shows a gap or a smear during a jolt; a drop opens a fissure that closes within 4 bars.
Depends on: M6
Open decision: none

## Open questions

None.
