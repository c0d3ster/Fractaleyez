# PRD: Elements Layer

Status: active, 2026-12-13. Owner: Dakota.
Inputs: `docs/prd/layer-picker.md` (registry, stack, instances, plan limits), `docs/prd/space-layer.md` (flag, shared knobs, chips), `docs/prd/monetization.md` (type gating), `docs/implementation-plans/visualizer-layers.md` (the layer model)

## Summary

A new layer that puts weather and forces of nature over the show. Its Type is one element: Rain, Lightning, Fire, Ice, Quake or Clouds. It moves with Speed and energy and hits on the beat, like the other layers, and the usual effects run over it. Rain, Ice, Fire, Quake and Clouds also bend the layers behind them, so droplets refract, frost blurs, heat shimmers, the ground shakes and haze softens.

## Problem

Every layer today draws its own picture. None of them acts on the rest of the show, and nothing gives a beat a physical hit beyond bloom and shockwave. Elements adds moments people can name ("lightning on the beat") and a way for one layer to change how the others look.

## Goals

1. Each element is recognizable at a glance and visibly answers the music.
2. Elements composite over any stack: black is transparent, and distortion applies only to the layers behind.
3. The five knobs mean the same thing for every element, so switching element never changes the controls.
4. The layer reads its sections through `layerSections(id)` like every layer (Layer Picker, Instance ids), so a second Elements layer can follow when the stack allows several of one type.
5. No textures or clips to download. Everything is procedural.

## Non-goals

- Adding, removing and listing layers, icons, colors, hotkeys and plan layer limits. That is the Layer Picker. Elements registers there in the Atmosphere category, dark amber, hotkey X, with the four-glyph icon.
- More than one element at once, for now. A layer has one element, and a second Elements layer waits for multiple layers of one type (Layer Picker).
- Physical simulation (fluid, real fracture). The bar is that it reads right.
- Auto mode driving Elements, including anything keyed to song sections or single drums. See "Later, in Auto mode".

## Stack behavior

- One `elements` section, keyed by the layer's instance id per the Layer Picker's Instance ids (today the id is `elements`).
- Default blend `screen`, so the element lights what is under it without knocking it out. Screen only reaches what the `mask` and `over` layers in front of it leave visible, so an element behind another layer stays behind it. Clouds is the one element that can also cover: with the layer's blend set to `over` its alpha is the cloud's thickness, so thick cloud hides what is behind it and thin cloud lets it through.
- Added at the front like any layer. Distortion only reaches layers below it, so moving it back changes what it bends.
- Motion runs on the global Speed times `getMusicSpeedMultiplier`, like Orbit and Space. At Speed 0 the element holds still, and hits still fire.
- Changing element crossfades over the particle crossfade duration. Knob values carry over.
- The Rotation dial, Cyclone and Wob Wob do not apply. Rain falls down, fire rises and clouds drift whatever the orbit is doing.

## Plans

Rain is planned as free, and Lightning, Fire, Ice, Quake and Clouds as Lucid. The split, the 15s previews and the lock itself live in `docs/prd/monetization.md` (Free and Lucid options, M5.5), not here. Presets that use a Lucid element play in full for everyone. The `elementsLayer` flag comes off only once M5.5 there is in.

## Elements

Each element has parts, shown as chips. All parts are on by default.

| Element | Parts | Drawn as | Distorts | Music |
| --- | --- | --- | --- | --- |
| Rain | Falling, Glass, Splashes | instanced streaks in 3 depth bands; droplets on a glass pane that bead, merge and slide; rings where drops land | droplets refract | energy speeds the fall and thickens it; beats splash and ripple |
| Lightning | Bolts, Sheet, Arcs | branching polylines with a glow; a soft cloud flash; short arcs from the screen edges | no | beats strike; energy sets brightness, branching and the sheet glow |
| Fire | Flames, Embers, Haze | layered noise flames rising from the bottom edge; rising sparks; heat shimmer | heat shimmer above the flames | energy sets height and turbulence; beats throw embers |
| Ice | Frost, Cracks, Snow | crystal growth inward from the edges; fracture lines that heal; falling flakes | frost blurs and cracks offset | energy speeds the snow; beats crack the frost |
| Quake | Cracks, Shake, Debris | glowing fissures; a jolt of everything behind; dust and rocks kicked up | shake and fissure offset | energy sets the rumble; beats jolt and open cracks |
| Clouds | Billows, Haze, Glow | layers of noise clouds, each pushed around by slower noise so it billows, drifting sideways and toward the viewer; a thin mist between them; light inside the cloud | haze blurs | energy thickens the cloud and speeds its churn; beats light it from inside |

Music comes from `AudioSnapshot` only (`energy`, `energyAverage` and `beat`), the same feed Orbit and the logo use. No drum model and no section tracker.

The global effects (Glow, Shockwave, Kaleidoscope) run on the composite, so they apply to Elements with no extra work.

### Clouds

- **Look.** Soft colored cloud, not a flat fog: a few layers of noise at different depths, each warped by slower noise, moving at different rates so the near cloud passes faster than the far. With Natural colors on it is white and gray sky cloud; off, the palette position drifts across the cloud field, so Cycles and Color Shift recolor it like any other layer.
- **Motion.** The cloud comes toward the viewer on Speed and drifts sideways on Wind. Noise looks the same at every size, so the approach loops with no seam: fine detail fades in as the large shapes grow past the screen. At Speed 0 it holds still and only churns slowly.
- **Knobs.** Intensity is cover, from a few wisps to a full sky. Size is the size of the billows. Reaction is how much the energy thickens it and how bright the beats light it. Wind is the drift. Distortion is the Haze blur.
- **Parts.** Billows is the cloud itself. Haze is the thin mist between billows and the blur of the layers behind it (the same blur amount in the offset map that frost uses). Glow lights the cloud from inside on a beat, brightest in the thickest cloud, and falls under the flash limit below.
- **Not this.** The ray-marched cloud picture (the folded 3D shape from the vision bench's load shader) is a fractal Type, not an element: it is a whole picture to fly into, with a Shape pad and a Morph slider. Clouds here is weather over the show. The two can share the noise code.

### Flash safety

Lightning flashes, Fire flares and the Clouds Glow never produce more than 3 large bright flashes in any second, whatever the knobs or tempo (the WCAG 2.3.1 limit). Extra hits draw dim bolts or are dropped. The limit is shared by all Elements instances.

## Later, in Auto mode

Not built here. Ideas for when Auto covers Elements: downpour on the drop, dew building through a break, frost growing through a buildup and shattering on the drop, the biggest strike, flare or fissure on the drop, and separate reactions per drum (kick, snare, hat).

## Distortion

A layer draws into its own render target and cannot read what is under it. Refraction therefore happens in the composite shader, not in the layer.

- A distorting layer draws two textures in one target (`count: 2`): its color, and a low-resolution offset map (screen UV offset, plus a blur amount for frost).
- The composite already walks layers front to back (`planLayers`). After it passes a distorting slot, it adds that slot's offset to the UV it uses to sample every layer behind.
- No extra full-screen pass. The cost is the offset map and a few instructions per pixel, plus 4 extra taps where frost blurs.
- At most 2 distorting layers bend at once, the front two. A third draws its color only.
- With no distorting layer in the stack, the composite must be pixel-identical to today (`scripts/bench/parity.js`).

The composite shader unrolls one sampler per slot up to `COMPOSITE_SLOTS` (`layers.config.ts`), a shader size and not a limit on the stack. It has to hold one layer of every type (`layers.test.ts` fails otherwise), so raise it when a new type needs the room. WebGL2 guarantees 16 samplers, which leaves room for the planned seven types and two offset maps in one pass.

## Config

```ts
export type ElementsConfigSection = {
  element: SelectItem<'rain' | 'lightning' | 'fire' | 'ice' | 'quake' | 'clouds'> // shown as Type
  parts: MultiselectItem // camelCase part names across all elements
  intensity: SliderItem // how much of it: drops, strikes, flame coverage, frost, cracks, cloud cover
  size: SliderItem // scale of each drop, bolt, flame, crystal, fissure or billow
  reaction: SliderItem // how hard the music drives it; 0 is ambient only
  wind: SliderItem // -1 to 1: rain slant, flame lean, bolt drift, snow drift, shake direction, cloud drift
  distortion: SliderItem // lens strength; dimmed for Lightning
  natural: CheckboxItem // on: the element's own colors; off: the Color config's palette
}
```

- `elements.config.ts` holds the constants, like `orbit.config.ts`.
- Element and part values are names, not indices. Unknown names from a newer preset fall back to the defaults in the merge.
- `parts` keeps the choices for every element, so switching back restores them.
- Default element: Rain. Old presets have no section and load without the layer.

## UI

- The layer body leads with the Type row (six thumbnails), like Fractal and Orbit, then sub-tabs Element | Look: Element holds the part chips and knobs, Look holds Natural colors.
- Chips show only the current element's parts.
- A knob with nothing to act on (Distortion on Lightning) is dimmed with `config-inactive`, not hidden.
- One sidebar accordion, one 205px expanded column, the same blocks stacked on the mobile layer page. It must end above the info strip at 822px.
- Every control has an info strip description in `configDefaults`.

## Performance

- Particles (drops, flakes, embers, debris) are instanced and moved in the vertex shader, so CPU cost does not grow with count. The glass droplets are the exception: a CPU list capped at 300 that merges and slides.
- Each quality tier gets an `elementsScale` (render target size) and a particle share. Saver turns distortion off.
- Clouds is one full-screen noise pass at `elementsScale`, with no particles. Each tier sets its cloud layers and noise octaves; Saver draws one layer.
- Only the element on screen compiles at startup. The others go through `background-warm.ts`.
- Budget: one Elements layer adds under 2 ms of GPU time on the dev laptop at Balanced, two add under 4 ms.

## References

Two outside sources checked on 2026-12-31. Both are for technique only: each element is written as our own shader in the layer's render target.

**Canvas UI** (`canvasui.dev`, repo `DavidHDev/canvas-ui`, MIT with a Commons Clause: fine inside an app, the components themselves may not be resold or redistributed).

| Element | Part | Canvas UI component | What to take from it |
| --- | --- | --- | --- |
| Rain | Glass | Droplets | Drops, trails and small static beads drawn entirely in the fragment shader on a grid, with no CPU list. The drop's normal is the refraction offset, which is what our offset map stores |
| Rain | Splashes | Ripple | Expanding rings that refract |
| Fire | Flames, Embers, Haze | Blaze | Noise firelight from the bottom edge, embers at several depths, haze as a UV offset. It also has smoke lit from below |
| Ice | Frost | Frost | Crystal growth from tiling noise, and blur by sampling a lower mip instead of extra taps |
| Ice, Quake | Cracks | Shatter | Shards offset around a point |
| Clouds | Billows, Haze | Clouds | Noise layers with a blur of what is behind |

- **Not installable as is.** Every engine opens its own WebGL2 context on its own canvas, and its only picture source is live HTML captured with the html-in-canvas API (Chrome 157 and later, off on Android). Our layers draw in the shared three.js renderer and bend the stack through the offset map, so the package cannot take our layers as its source or write our two targets.
- **License check before porting any GLSL.** Droplets' rain functions match the Shadertoy shader Heartfelt (BigWings, 2017), which is CC BY-NC-SA and carries no credit in Canvas UI. Do not port that code into a product with paid plans. Write the grid-of-drops method fresh, or ask the author for a commercial license. Check the other engines the same way before copying anything.

**WebGL shader examples** (`webgl-shaders.com`, repo `jagracar/webgl-shader-examples`, LGPL-3.0 in the repo and CC BY-SA on the site, last commit 2019, GLSL 1 with glslify). Each is 30 to 120 lines, so they are read for the idea and rewritten.

- Rain drops: ring ripples on a grid, for Splashes.
- Fire: a noise flame, for Flames.

## Milestones

Stacks: `elements-rain: M1 -> M2 -> M3`, `elements-light: M4`, `elements-heat: M5`, `elements-lens: M6 -> M7`, `elements-sky: M8`

All sit behind the `elementsLayer` feature flag.

### M1: Layer and falling rain

Status: todo
`ElementsConfigSection`, constants, registry entry, merge with name fallbacks, `elements-layer.ts` with an element module contract (`update`, `onHit`, `draw`, optional `drawOffset`), Rain's Falling and Splashes, and the sidebar, expanded column and mobile body with all five knobs.
Acceptance: with the flag on, adding Elements shows rain over the stack; each knob visibly changes it across its range; beats splash; Speed 0 holds the streaks still; black is transparent over fractal and video; presets save and reload the section; old presets load unchanged; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.
Depends on: Layer Picker M1
Open decision: none

### M2: Distortion and rain on glass

Status: todo
The composite offset path and Rain's Glass part with beading, sliding and dew build-up, and merging if the droplets are kept on the CPU.
Acceptance: droplets refract the layers below and nothing above; with no distorting layer `scripts/bench/parity.js` is identical; dew builds over time and droplets slide faster with energy; frame time stays in budget.
Depends on: M1
Open decision: Glass droplets on the CPU or on a shader grid, which never truly merges them (see Open questions)

### M3: Quality tiers

Status: todo
The quality tier fields.
Acceptance: Saver draws no distortion; `scripts/bench/hitch.js` shows no new hitch from adding the layer.
Depends on: M2
Open decision: none

### M4: Lightning

Status: todo
Bolts, Sheet and Arcs, with the flash limit.
Acceptance: beats strike and louder ones strike brighter; at 180 BPM with Reaction at max no second holds more than 3 large flashes (unit test on the limiter).
Depends on: M1
Open decision: none

### M5: Fire

Status: todo
Flames, Embers and Haze.
Acceptance: flames rise from the bottom edge and follow the energy; haze bends only the layers below; flares stay within the flash limit.
Depends on: M2, M4
Open decision: whether Smoke is a fourth part (see Open questions)

### M6: Ice

Status: todo
Frost, Cracks and Snow.
Acceptance: frost grows over time and blurs what is behind it; beats crack it and the cracks heal; it never covers more than the edge 40% of the screen at Intensity max.
Depends on: M5
Open decision: none

### M7: Quake

Status: todo
Cracks, Shake and Debris.
Acceptance: beats jolt the layers below while layers above hold still; no screen edge shows a gap or a smear during a jolt; fissures close again within a few seconds.
Depends on: M6
Open decision: none

### M8: Clouds

Status: todo
Billows and Glow first, then Haze once the blur path from M6 is in.
Acceptance: clouds read as clouds at every Intensity from wisps to full cover; the approach loops with no visible seam at any Speed and holds still at Speed 0; Wind drifts them both ways; energy thickens them and beats light them within the flash limit; with the blend on `screen` black is transparent, and on `over` thick cloud hides the layers behind while thin cloud does not; Haze blurs only the layers below; frame time stays in budget.
Depends on: M1 (Haze also needs M6)
Open decision: none

## Open questions

- Clouds is listed as Lucid with the other elements after Rain. Confirm, or make it a second free element.
- Rain's Glass part: keep the CPU list of up to 300 droplets that merge and slide, or draw the drops in the shader on a grid (see References). The grid costs no CPU and scales with resolution, but its drops never truly merge.
- Fire: add Smoke as a fourth part (see References), or leave it at three.
