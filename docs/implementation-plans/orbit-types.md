# Orbit Types

## Context

The orbit layer drew one thing, Barry Martin's Hopalong attractor, shaped by five knobs (`orbit.a` to `orbit.e`, named Radius, Spread, Sharpness, Shift and Drift). The particle system around it (sprites, layers, levels, depth travel, spin, Cyclone, colors, the crossfade on a shape change, Switcheroo) does not care how the points were placed. So, like the fractal layer's types (`fractal-types.md`), the orbit can grow into a set of **types**: each one a rule that places every particle from the same five knobs, with its own names for them.

## Status

Two types are in (`src/visualization/orbit-types/`), behind the `orbitTypes` feature flag:

| Type | Rule | Look |
| --- | --- | --- |
| Hopalong | Barry Martin's attractor (the original) | arms, petals and diamonds of hopping points |
| Golden | self-similar phyllotaxis: seed n turns n golden angles and shrinks by the same factor each seed | a Fibonacci number of golden-spiral arms that you dive down forever |

How it fits together:

- `orbit.kind` stores the type's index in `ORBIT_TYPES` (append only, like `fractal.family`). It is a pad item, so it gets no slider row; the Type row (`OrbitTypePicker`) sits above the knobs in the sidebar, the expanded window and the mobile Orbit page. With the flag off the picker is hidden and `activeOrbitType` draws Hopalong whatever a preset says.
- `HopalongVisualizer.generateOrbit` asks the active type to place the points through a `write(layer, index, x, y)` callback, then fits them to the screen. A type only places x and y: the depth travel, recycling behind the camera, spin and colors are the same for every type.
- A type can rename and redescribe any knob (`OrbitType.knobs`); the desktop rows and the mobile one-slider buttons read them through `orbitKnobText`.
- `orbit-types.test.ts` checks that Hopalong still draws exactly the orbit the old inline loop drew, and pins Golden's geometry.

### Golden: the Fibonacci dive

- **Geometry.** Seeds n turn n × the golden angle (137.508°) and shrink by the same factor each seed, like a pinecone or a succulent seen from above. Seeds a Fibonacci number F apart line up into F arms, and the shrink is chosen so that at the golden angle every arm is a true golden spiral (×φ per quarter turn). The particles run along the arms, spaced evenly by radius (evenly by turn piles them into the center, and the depth copies add that up to white).
- **Knobs.** Arms (1, 2, 3, 5, 8, 13, 21, 34, 55, 89; 8 at the default), Angle (the middle is golden; either side curls the arms tighter, straightens them into spokes, or turns them the other way), Sharpness (scatter), Depth (how far the arms wind in), Seeds (smooth lines at 0, sunflower-like dots at 1).
- **Why the dive lines up.** The orbit layer draws about 12 copies of the shape at different depths, so each lands on screen at a different size. A sunflower's spirals at 12 sizes blur into noise. A log spiral scaled by s is the same spiral turned by `pitch × ln s`, so `OrbitType.depthTwist` gives that pitch and the visualizer turns each copy by `-pitch × ln(distance to the camera)` every frame (`applyDepthTwist`, adding only the change so the spin still works). Self-similar types also keep their center on the origin with one scale on both axes. Cyclone groups by color layer for them (not by object), so each colored strand turns as one through every depth and the strands wind against each other. Each color layer sits a share of the gap between arms further round, so the colors lie side by side instead of adding to white.
- **Live morph.** Golden is `smooth`: its knobs apply every frame in place (no crossfade, no 250 ms poll), and Switcheroo becomes a kick: each beat bends Angle off golden (alternating sides, `KICK_DEPTH`), and it eases back over about 220 ms (`KICK_EASE_MS`). The arms curl or unwind on the beat and settle into golden spirals again.

## Next steps for Golden

- **Move the placement to the GPU.** The live morph rewrites every point on the CPU each frame of a kick (about 30,000 points at the defaults, a millisecond or two, plus the upload). A vertex shader can compute each point from its arm, its depth along the arm and a few uniforms (angle, shrink, span, seeds), so a kick only changes uniforms. Hopalong stays on the CPU, since each point depends on the one before it.
- **An Auto area for it.** Drive Angle (and Arms on section changes) from the music through the per-area Auto switches, not only from Switcheroo's beat kick: drops push harder, breakdowns settle on the golden angle.
- **Crossing families.** A real sunflower shows two families at once (8 and 13, or 21 and 34) crossing each other. Only one family is self-similar under the depth twist at a time, so a second family would shimmer as you dive; worth trying as a knob once the GPU path makes it cheap. Seeds at 1 already hints at it.
- **Check the sprites up close.** The copies nearest the camera draw their sprites large; with big galaxy sprites that reads as haze over the spiral. A type could ask for a smaller near size.

## Next types

Candidates, all of which fit the `generate` contract as is:

- **Clifford**: x′ = sin(a·y) + c·cos(a·x), y′ = sin(b·x) + d·cos(b·y). Smoky ribbons and veils, the best known attractor in generative art. Chaotic like Hopalong, so it keeps the crossfade. The four parameters live in about [−3, 3]; map the five knob ranges onto that, and use `e` for a small symmetric perturbation.
- **De Jong**: x′ = sin(a·y) − cos(b·x), y′ = sin(c·x) − cos(d·y). Similar ribbons with sharper folds; worth adding right after Clifford since the knob mapping is the same.
- **Gumowski–Mira**: feathers, birds and starfish shapes from a single parameter pair; a softer, more organic look than the sine attractors. Needs a long warm-up before writing points.
- **Rose / Lissajous**: r = cos(k·θ) and related curves. Smooth and symmetric, so it can use the live morph like Golden; not self-similar, so its depth copies won't line up the way Golden's do. Good for calm sections.
- **Any other self-similar shape** (a log-spiral galaxy, nested polygons turning by a fixed angle per step) can line up through the depth the same way: give it a `depthTwist`.
- Not worth adding as an orbit type: anything that is a picture rather than points (an escape-time fractal belongs in the fractal layer).

### Adding a type

1. Write the type (`OrbitType` in `orbit-type.ts`): a `generate` that writes every point of every layer once, and `knobs` text for each knob it reads differently from Hopalong.
2. Pick the knob mapping so the shared defaults (a 5, b 0.5, c 5.5, d 0.5, e 0) draw the type's best-known look, and so every knob's full range stays finite (the tests check both ends of each).
3. Append it to `ORBIT_TYPES` (only ever append: presets store the index) and raise `orbitConfig.KIND_MAX`.
4. Add it to the cases in `orbit-types.test.ts` and pin anything that defines its look.
5. Decide `smooth` (small knob change, small shape change: live morph instead of a crossfade) and, for a self-similar shape, `depthTwist`.
6. Check it in the running app, not only as a flat plot: the depth copies change how a shape reads. Check with Cyclone off and on, at the default particle counts and at the red-zone edge, and that the Type row's thumbnail reads.

## Open questions

- Whether to give each type its own knob defaults, so picking a type moves the knobs to its best look. Today every type shares one set of defaults, which keeps presets simple but means each mapping has to look good at the same values.
- Switcheroo already means something per type (Hopalong re-rolls its seeds, Golden kicks its Angle). Whether the effects should say so in their descriptions when a type changes them.
- Whether types beyond the first few are free or part of a paid tier (same question as the fractal types).
