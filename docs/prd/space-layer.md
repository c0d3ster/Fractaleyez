# PRD: Space Layer

Status: draft, 2026-12-02. Owner: Dakota.
Inputs: the former `docs/implementation-plans/space-layer.md` (PR #403, folded in here and removed), `docs/implementation-plans/visualizer-layers.md` (the layer model), `docs/implementation-plans/orbit-types.md` (depth travel, types pattern), `docs/prd/monetization.md` (paid content)

## Summary

A new layer that flies through space on the global Speed: stars, dust, suns, planets, asteroids, supernovas, nebulae and comets, all reacting to the music. Beyond procedural space it offers real places (the Solar System, our night sky, the Milky Way, famous supernova remnants) and a Tour that starts overhead at the viewer's location and zooms out to the Earth, the Solar System and the galaxy.

## Problem

Every layer today is abstract (fractal, attractor particles, video, logo). There is no scene with a sense of place and travel, which is what a show or an exhibit most wants during long builds and breakdowns. Space fits the app's black-background compositing for free, and real objects and the Tour give the Learn page and the festival exhibit something people recognize.

## Goals

1. The Space layer travels with the orbit layer at the same rate on the same Speed, and holds still at Speed 0.
2. Each body type can be switched on or off on its own, and presets keep those choices when types are added later.
3. Real scenes are recognizable: the constellations from Earth, the real planets, the shapes of the Crab Nebula and SN 1987A.
4. The Tour goes from overhead at a chosen location to the galaxy in one continuous flight, and works without a network from the whole-Earth stage on.
5. Black space is transparent through the `mask` blend, so Space composites with every other layer with no extra work.

## Non-goals

- How layers are added, removed and listed. That is the Layer Picker (`docs/prd/layer-picker.md`): Space registers there like any layer, in the Atmosphere category with S as its hotkey.
- Scientific accuracy beyond recognizability (orbits to scale, real-time ephemerides).
- Photo billboards of real objects. They read as flat the moment you fly past them.

## Users

- **Performers** (VJs, DJs): Space as a backdrop that travels with the music.
- **Exhibit visitors**: the Tour from the venue's own location.
- **Curious viewers**: real scenes, each with a Learn page entry.

## Flight

- Each frame the layer moves forward by the orbit layer's step: `user.speed × getMusicSpeedMultiplier(audio)`, times the layer's own Travel knob (default 1×), so slow planets can drift behind fast orbit particles.
- Stars and dust wrap in depth in the vertex shader (`depth = fract(seed + travel)`), so the per-frame CPU cost does not depend on speed. Stars stretch into streaks as speed rises.
- Bodies (suns, planets, asteroids) are placed far out along the path, grow as you approach, slide off to the side and pass; a new one spawns far ahead.
- The Rotation dial and Cyclone spin the field like the orbit; wobWob kicks it backward on peaks.

## Body types

| Type | Drawn as | Audio |
| --- | --- | --- |
| Stars | GPU points with seed and depth; twinkle, wrap, streaks in the vertex shader | highs twinkle; energy lengthens streaks |
| Dust | a softer point set drifting on a noise field | bass pushes it outward |
| Suns | camera-facing quad, procedural surface, corona, limb darkening | bass pulses the corona; peaks throw flares |
| Planets | camera-facing quads, procedural surfaces (banded, rocky, icy), rings, day/night | mids shift cloud bands |
| Asteroids | instanced low-poly rocks with noise-displaced vertices | drum hits nudge their spin |
| Supernovas | event: flash, expanding shock ring, fading nebula | a drop sets one off; can drive the shockwave effect |
| Nebulae | layered-noise billboards | energy brightens them |
| Comets | a head and a particle tail away from the nearest sun | none at first |

Reference for Suns: the Flaring star example on `webgl-shaders.com` draws a corona and flares from noise read along the radius and the angle, in about 75 lines (LGPL, so it is read for the method and written fresh).

Each type is a module behind one contract (`spawn`, `update`, `draw`), like orbit types, so types ship as separate PRs. Procedural bodies load no textures, so they stay out of startup.

## Scenes

A scene decides where you are; the body chips decide what is drawn.

| Scene | What it is | Data | License |
| --- | --- | --- | --- |
| Deep Space | procedural, driven by chips and knobs (default) | none | n/a |
| Solar System | the Sun and the eight planets with real surfaces, distances compressed | Solar System Scope textures, based on NASA imagery | CC BY 4.0, commercial use with credit |
| Our Sky | about 120k real stars with true positions, brightness and color | HYG catalog (Hipparcos, Yale, Gliese) | CC BY-SA 4.0: credit, and the processed star file stays CC BY-SA |
| Milky Way | a barred spiral from the galaxy's known structure, the Sun in the Orion Spur | procedural from published parameters | n/a |
| Crab Nebula | SN 1054's filaments around a pulsar spinning about 30 times a second, its pulse locked to the BPM | procedural from known shape | n/a |
| SN 1987A | the bright inner ring and two faint outer rings | procedural from known shape | n/a |
| Cassiopeia A | a debris shell to fly through | procedural from known shape | n/a |

Credits for licensed data go on the Learn page and in a `NOTICE` next to the assets. Each real scene gets a Learn page entry.

## Tour

1. **Overhead**: Google Photorealistic 3D Tiles (Map Tiles API) in three.js through `3d-tiles-renderer`.
2. **Whole Earth**: crossfade to a Blue Marble sphere (NASA, public domain) with clouds and night lights, where the tiles and the sphere match.
3. **Solar System**, then 4. **Milky Way**, then 5. **Deep Space** (or loop to 1).

Google tiles rules that shape the design:

- One root tileset request covers at least three hours of tile requests, so a Tour start is about one billable request; the default quota is 10,000 root requests per day.
- The Google logo and the aggregated data attributions (`asset.copyright` per tile) show while tiles are on screen, uncovered. Only stage 1 shows Google content.
- No pre-fetching, caching or storing tiles: stage 1 always streams live.
- The API key ships in the client, restricted by HTTP referrer.
- With no key, no network or no quota, the Tour starts at stage 2, zoomed to the location.

Location: browser geolocation asked only when a Tour starts; or a typed place saved per device (not in presets, which are shared); or the venue's location in exhibit mode; else a default location.

## Config

```ts
export type SpaceConfigSection = {
  scene: string // 'deepSpace' | 'solarSystem' | 'ourSky' | 'milkyWay' | 'crabNebula' | 'sn1987a' | 'cassiopeiaA'
  bodies: MultiselectItem // camelCase names
  density: SliderItem
  warp: SliderItem
  bodyRate: SliderItem // shown as "Bodies"
  volatility: SliderItem
  travel: SliderItem
}
```

- `space.config.ts` holds the min, max, default and step constants, like `orbit.config.ts`.
- Scene and body values are names, not indices, so they can be added or reordered without breaking presets. Unknown names from a newer preset fall back to the defaults in the merge.
- Default body chips on: Stars, Dust, Planets, Suns.
- A new layer starts off, so it never appears over existing shows; its default z-position is at the back.
- The Tour location is a device setting, not config.
- Hotkey S (shown bold in the name, per `docs/prd/layer-picker.md`); Shockwave moves to Y in the effects hotkey remap.

## UI

The layer body under the shared layer header, one sidebar accordion and one 205px popup column:

- **Scene**: a dropdown with a small thumbnail per scene.
- **Body chips**: every type as a pill, wrapping onto a second or third line. A real scene hides chips that do not apply.
- **Knobs**: Density, Warp, Bodies, Volatility, Travel. The same five in every scene, with the same meaning, so switching scenes never changes the controls; a scene only changes which chips show. A knob with nothing to act on (Volatility with Supernovas off) is dimmed with `config-inactive`, not hidden. Dust has no knob of its own: its chip turns it on and Density sets how thick it is.
- **Tour**: a collapsed nested accordion with Start, Location (use my location, or type a place), Loop, and the attribution note.
- **Mobile**: the same blocks stacked on the layer's page in the menu sheet.

## Milestones

Stacks: `space-core: M1 -> M2 -> M3`, `space-bodies: M4.1 -> M4.2 -> M4.3`, `space-scenes: M5 -> M6 -> M7`, `space-tour: M8.1 -> M8.2`, `space-objects: M9.1 -> M9.2 -> M9.3`, `solo: M10`

### M1: Layer and starfield

Status: todo
The `space` layer behind a `spaceLayer` flag: `SpaceConfigSection`, `space.config.ts`, registry entry, `LayerKey`, merge with name fallbacks, `space-layer.ts`, and the GPU starfield with Speed-driven travel, wrap, streaks and twinkle, plus Rotation, Cyclone and wobWob.
Acceptance: with the flag on and the layer enabled, stars travel with the orbit layer at the same rate at Travel 1× and hold still at Speed 0; no pop at the depth wrap; black space is transparent over the fractal and the video; an old preset with no `space` section loads with the layer off; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.
Depends on: none
Open decision: none

### M2: Dust, suns and knobs

Status: todo
Dust and Suns body types, the body contract, all five knobs and the default chips. The first version worth showing.
Acceptance: each knob visibly changes the scene across its range; suns pass and respawn at the Bodies rate; bass pulses the corona and peaks throw flares; frame time with all layers on stays within the Balanced tier's budget on the dev laptop.
Depends on: M1
Open decision: none

### M3: Layer body UI

Status: todo
Scene dropdown (Deep Space only), body chips, knobs and dimming in the sidebar, the popup column and the mobile menu sheet.
Acceptance: toggling a chip adds or removes that type within a frame; Volatility dims when Supernovas is off; switching scenes never changes the knob rows; the popup column fits 205px; the mobile page wraps chips without scrolling sideways.
Depends on: M2
Open decision: none

### M4: Planets, asteroids and supernovas

Status: todo
The remaining core body types, one PR each (see Proposed issues).
Acceptance: see Proposed issues.
Depends on: M3
Open decision: none

### M5: Solar System scene

Status: todo
The Sun and eight planets with Solar System Scope textures, loaded on demand when the scene is picked, credited.
Acceptance: each planet is recognizable; no texture loads at startup; credit on the Learn page and in `NOTICE`.
Depends on: M4
Open decision: none

### M6: Our Sky scene

Status: todo
The HYG catalog processed at build time into a compact binary, loaded on demand, drawn with true position, magnitude and color.
Acceptance: Orion, the Big Dipper and the Southern Cross read correctly from Earth's position; the file is under 2 MB gzipped; CC BY-SA credit and license note next to the file.
Depends on: M5
Open decision: none

### M7: Milky Way scene

Status: todo
A barred spiral from published parameters, flyable from outside and seen as a band from inside.
Acceptance: from outside, the bar and arms read; from the Sun's position, the band crosses the sky.
Depends on: M6
Open decision: none

### M8: Tour

Status: todo
The Earth-to-galaxy flight (see Proposed issues): Blue Marble stages first, then the Google tiles stage.
Acceptance: see Proposed issues.
Depends on: M7
Open decision: none

### M9: Famous objects

Status: todo
Crab Nebula, SN 1987A and Cassiopeia A as scenes, one PR each, each with its Learn page entry.
Acceptance: see Proposed issues.
Depends on: M3
Open decision: none

### M10: Nebulae and comets

Status: todo
The last two body types.
Acceptance: nebulae brighten with energy; comet tails point away from the nearest sun; both toggle from the chips.
Depends on: M4
Open decision: none

## Proposed issues

- **M4.1 Planets.** Acceptance: banded, rocky and icy surfaces with rings on some; day/night shading from the nearest sun; mids shift cloud bands. Depends on: M3.
- **M4.2 Asteroids.** Acceptance: instanced rocks tumble and pass; drum hits nudge spin; 500 asteroids add under 1 ms of GPU time. Depends on: M4.1.
- **M4.3 Supernovas.** Acceptance: a drop sets one off at the Volatility rate; flash, ring and fading nebula; can trigger the shockwave effect. Depends on: M4.2.
- **M8.1 Tour stages 2 to 5.** Acceptance: one continuous flight from a Blue Marble Earth zoomed to the location out to Deep Space, on the global Speed; works offline; location from geolocation (asked on Start only), a typed place, or the default. Depends on: M7.
- **M8.2 Google tiles stage.** Acceptance: stage 1 streams Photorealistic 3D Tiles over the location and crossfades into stage 2 without a jump; the Google logo and data attributions show during stage 1 only and are never covered; no tile is cached (network panel and service worker checked); with no key, network or quota the Tour starts at stage 2. Depends on: M8.1.
- **M9.1 Crab Nebula.** Acceptance: filament web around a pulsar whose pulse locks to the BPM; Learn page entry. Depends on: M3.
- **M9.2 SN 1987A.** Acceptance: the inner ring and two outer rings read from the classic viewing angle; Learn page entry. Depends on: M9.1.
- **M9.3 Cassiopeia A.** Acceptance: a debris shell you can fly through; Learn page entry. Depends on: M9.2.

## Open questions

1. Which scenes are free and which are paid. Decided in `docs/prd/monetization.md`, alongside the type gating.
2. Whether Auto mode should drive the Tour from song sections (overhead in the intro, launch on the drop, galaxy at the breakdown). Decided in the Auto mode plan once it steers more areas.
3. Whether Our Sky tracks real time (the sky right now over the location) or stays a free flight.
