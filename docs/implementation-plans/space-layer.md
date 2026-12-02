# Space Layer

## Context

A new layer that flies through space: stars, dust, suns, planets, asteroids, supernovas and nebulae, all reacting to the music. It can be procedural or modeled on real places (our night sky, the Solar System, the Milky Way, famous supernova remnants), and it has a Tour that starts overhead at the viewer's location and zooms out to the Earth, the Solar System and the galaxy.

Space is mostly black, so the default `mask` blend composites it with no extra work: stars and suns sit over the fractal or the video, and the rest shows through the empty space.

## Locked decisions

1. **One new layer, `space`.** One entry in `LAYER_REGISTRY` (`src/config/layers.ts`), `LayerKey` widened, and a `Layer` implementation (`src/visualization/layers/space-layer.ts`) with its own scene, rendering to its own target like the others.
2. **Flight follows the global Speed.** The layer moves forward each frame by the same step as the orbit layer: `user.speed × getMusicSpeedMultiplier(audio)`, so both layers travel together and speed up as the music's energy rises. A `space.travel` knob (default 1×) multiplies it, so slow planets can drift behind fast orbit particles. The Rotation dial and Cyclone spin the field like the orbit; wobWob kicks it backward on peaks. At Speed 0 the field holds still and only twinkles.
3. **Body types are chips, stored by name.** `space.bodies` is a multiselect shown as a row of pills: Stars, Dust, Asteroids, Planets, Suns, Supernovas, Nebulae, Comets. Values are camelCase names (`['stars', 'dust', 'planets', 'suns']`), not indices, so types can be added or reordered without breaking presets. Default on: Stars, Dust, Planets, Suns.
4. **Five shared knobs.** Density (how full the scene is), Warp (streak length and travel feel), Bodies (how often you pass a sun, planet or asteroid), Dust (thickness), Volatility (how often supernovas and flares fire). A knob with nothing to act on (Dust with Dust off, Volatility with Supernovas off) is dimmed with `config-inactive`, not hidden, so the layout never jumps.
5. **A Scene picker above the chips.** `space.scene` stores the scene's name. A scene decides *where* you are; the chips decide *what* is drawn. Procedural Deep Space is the default.
6. **Real scenes are models built from real data, not photos.** A photo is flat and reads as flat the moment you fly past it. Real objects are rebuilt in 3D from their known structure and catalog data.
7. **Each body type is its own module** behind one contract (`spawn`, `update`, `draw`), like orbit types, so types ship as separate small PRs.

## Body types

| Type | How it is drawn | Audio |
| --- | --- | --- |
| Stars | GPU points; each has a seed and depth, the vertex shader handles position, twinkle and wrap (`depth = fract(seed + travel)`), so per-frame CPU cost does not depend on speed. Stretch into streaks as speed rises. | highs drive twinkle; energy drives streak length |
| Dust | a second, softer point set drifting on a noise field | bass pushes it outward |
| Suns | camera-facing quad with a procedural fragment shader: churning surface, corona, limb darkening | bass pulses the corona; peaks throw flares |
| Planets | camera-facing quads with procedural surfaces (banded gas giants, rocky, icy), rings, day/night shading | slow; mids shift cloud bands |
| Asteroids | instanced low-poly rocks with noise-displaced vertices, tumbling | hits on the drum row nudge their spin |
| Supernovas | short-lived event: flash, expanding shock ring, then a nebula that fades | a drop sets one off; can drive the existing shockwave effect |
| Nebulae | volumetric-looking billboards from layered noise | energy brightens them |
| Comets | a head plus a particle tail pointing away from the nearest sun | none at first |

Bodies (suns, planets, asteroids) are placed far out along the path, grow as you approach, slide off to the side and pass, then a new one spawns far ahead. The Bodies knob sets the spacing. No textures are loaded for procedural bodies, which keeps them out of startup.

## Scenes

| Scene | What it is | Data | License |
| --- | --- | --- | --- |
| Deep Space | procedural, driven by the chips and knobs | none | n/a |
| Solar System | the Sun and the eight planets with real surfaces, at compressed distances | Solar System Scope textures (based on NASA imagery) | CC BY 4.0, commercial use allowed with credit |
| Our Sky | about 120k real stars with true positions, brightness and color; fly from Earth toward Orion and see the constellations in perspective | HYG catalog (Hipparcos, Yale, Gliese) | CC BY-SA 4.0: credit required, and the processed star file stays under CC BY-SA |
| Milky Way | a barred spiral built from the galaxy's known structure (bar, major arms, the Sun in the Orion Spur); fly in from outside or see the band from inside | procedural from published parameters | n/a |
| Crab Nebula | SN 1054's filament web around a pulsar that spins about 30 times a second; the pulse can lock to the BPM | procedural from known shape | n/a |
| SN 1987A | the bright inner ring and two faint outer rings | procedural from known shape | n/a |
| Cassiopeia A | a debris shell to fly through | procedural from known shape | n/a |

Credits for every licensed dataset go on the Learn page and in a `NOTICE` next to the assets. Each real scene also gets a Learn page entry (what the Crab is, why it pulses).

Real scenes beyond Deep Space are candidates for premium packs, same open question as fractal and orbit types.

## Tour: from your street to the galaxy

An optional one-shot (or looping) flight: overhead at the viewer's location, out to the whole Earth, then the Solar System, then the Milky Way, and back into Deep Space. It rides the same Speed as everything else, so a calm section drifts and a drop launches you.

### Stages

1. **Overhead** (street to a few hundred km up): Google Photorealistic 3D Tiles through the Map Tiles API, rendered in three.js with `3d-tiles-renderer` (NASA-AMMOS), which has a Google tiles plugin.
2. **Whole Earth**: hand off to a Blue Marble sphere (NASA, public domain) with a cloud layer and city lights on the night side. The handoff happens around the altitude where the tiles and the sphere look the same, with a short crossfade.
3. **Solar System**: the Solar System scene, pulling back past the Moon and the planets.
4. **Galaxy**: the Milky Way scene, pulling back until the Sun is lost in the Orion Spur.
5. **Deep Space**: settles into the procedural scene, or loops back to stage 1.

### Google tiles: what it takes

- A Google Cloud project with billing, the Map Tiles API enabled, and an API key restricted by HTTP referrer (it ships in the client).
- Billing is per root tileset request, which covers at least three hours of tile requests, so one tour start is about one billable request. The default quota is 10,000 root requests per day per project.
- The Google logo and the aggregated data attributions from each tile's `asset.copyright` must be visible while the tiles are on screen, and nothing may cover the logo. Only stage 1 shows Google content, so the attribution only shows then.
- No pre-fetching, caching or storing tiles. Stage 1 must stream live every time, so the Tour needs a network connection; the rest works offline.
- Fallback when there is no key, no network or no quota: start at stage 2 on the Blue Marble sphere, zoomed to the location.

### Location

- Browser geolocation, asked only when the user starts the Tour, never at startup.
- Or a place typed in the Tour settings, saved per device (not in presets, since a preset is shared).
- Exhibit mode (desktop app): the venue's location set once in its settings.
- With none of these, the Tour starts over a default location.

## UI

The Space layer body follows the other layers: the shared layer header (power, name, opacity drag, layer number), then the body. Everything fits one sidebar accordion and one 205px popup column.

```text
┌ Space ───────────────── 100%  5 ┐
│ Scene   [Deep Space        ▾]   │
│ ( Stars )( Dust )( Planets )    │
│ ( Suns )( Supernovas ) ( +3 )   │
│ Density     ━━━━━━●━━━━         │
│ Warp        ━━━●━━━━━━━         │
│ Bodies      ━━━━●━━━━━━         │
│ Dust        ━━━━━●━━━━━         │
│ Volatility  ━━●━━━━━━━━  (dim)  │
│ Travel      ━━━━━●━━━━━  1.0×   │
│ ▸ Tour                          │
└─────────────────────────────────┘
```

- **Scene** is a dropdown with a small thumbnail per scene, like the fractal Type row but compact, since there will be more scenes than fit a row.
- **Body chips** wrap onto two lines; rare types (Nebulae, Comets, Asteroids) collapse behind `+3` in the sidebar and show in full in the popup. A real scene hides chips that do not apply (Our Sky has no procedural planets) instead of showing dead toggles.
- **Knobs** are the existing slider rows; dimmed when they have nothing to act on.
- **Tour** is a nested accordion (collapsed by default): Start button, Location (Use my location / type a place), Loop toggle, and the Google attribution note. Starting a Tour from a hotkey or Auto mode is a follow-on.
- **Mobile:** the Space page in the menu sheet stacks the same blocks; chips wrap; the dock gets the layer button like the others.
- **Hotkey:** `s` is taken by Shockwave. `x` is free and proposed.

## Config

```ts
export type SpaceConfigSection = {
  scene: string // 'deepSpace' | 'solarSystem' | 'ourSky' | 'milkyWay' | 'crabNebula' | 'sn1987a' | 'cassiopeiaA'
  bodies: MultiselectItem // camelCase names
  density: SliderItem
  warp: SliderItem
  bodyRate: SliderItem // the "Bodies" knob
  dust: SliderItem
  volatility: SliderItem
  travel: SliderItem
}
```

- New `src/config/space.config.ts` with the min/max/default/step constants, mirroring `orbit.config.ts`.
- Unknown scene or body names from a newer preset fall back to the defaults in the merge (`mergeConfigSection` plus a filter on known names).
- `space` defaults to off (a new layer should not appear over existing shows), and `ORDER_DEFAULT` puts it at the back: `['space', 'video', 'fractal', 'orbit', 'logo']`.
- The Tour's location is a device setting, not config.

## Layer cap

There are four layers and `layerConfig.CAP` is 5, so Space fills the last slot. All five can be on at once, but the next layer type (Image, Elemental) needs the cap raised and the five-target GPU cost measured again. Measure frame time and memory with all five on at the largest resolution before raising it.

## Implementation order

1. **Config, registry, flag:** `SpaceConfigSection`, `space.config.ts`, registry entry, `LayerKey`, merge, a `spaceLayer` feature flag.
2. **Layer and Stars:** `space-layer.ts`, GPU starfield with Speed-driven travel, wrap, streaks, twinkle; Rotation, Cyclone and wobWob.
3. **Dust and Suns.** First shippable PR (behind the flag): Deep Space with Stars, Dust and Suns, the five knobs and Travel.
4. **UI:** layer body (Scene dropdown with only Deep Space, chips, knobs) in the sidebar, popup and mobile page.
5. **Planets, Asteroids, Supernovas**, one PR each; Supernovas hook into drops and the shockwave.
6. **Solar System scene** (textures, credits).
7. **Our Sky scene** (HYG processed to a compact binary at build time, loaded on demand).
8. **Milky Way scene.**
9. **Tour**: Blue Marble stages first (works with no Google account), then the Google tiles stage with attribution and the fallback.
10. **Famous objects**: Crab Nebula, SN 1987A, Cassiopeia A, one per PR, each with its Learn page entry.
11. **Nebulae and Comets.**

## Open questions

- Raise the layer cap to 6, or keep 5 and let users choose?
- Which scenes are free and which go in a paid pack.
- Whether the Tour should be driven by song sections (overhead in the intro, launch on the drop, galaxy at the breakdown) once Auto mode can steer it.
- Whether Our Sky should track real time (the sky as it is right now over the user's location) or stay a free flight.
- Hotkey: `x`, or something else.

## Verification

- `pnpm typecheck`, `pnpm lint`, `pnpm test` per stage.
- Speed 0, default and max: stars hold still, travel, and streak without popping at the wrap.
- Orbit and Space at the same Speed and Travel 1× move together.
- Mask blend over the fractal and the video: black space is transparent.
- All five layers on: frame time and memory at the largest resolution, Auto quality steps.
- Tour: attribution visible during stage 1 only, logo not covered, fallback with no key or offline, no tile caching (check the network panel and service worker).
- Old presets with no `space` section load with the layer off.
