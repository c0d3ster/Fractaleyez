# Orbit Types

## Context

The orbit layer drew one thing, Barry Martin's Hopalong attractor, shaped by five knobs (`orbit.a` to `orbit.e`, named Radius, Spread, Sharpness, Shift and Drift). The particle system around it (sprites, layers, levels, depth travel, spin, Cyclone, colors, the crossfade on a shape change, Switcheroo) does not care how the points were placed. So, like the fractal layer's types (`fractal-types.md`), the orbit can grow into a set of **types**: each one a rule that places every particle from the same five knobs, with its own names for them.

## Status

Two types are in (`src/visualization/orbit-types/`), behind the `orbitTypes` feature flag:

| Type | Rule | Look |
| --- | --- | --- |
| Hopalong | Barry Martin's attractor (the original) | arms, petals and diamonds of hopping points |
| Golden | phyllotaxis: seed n turns n golden angles and shrinks by the same factor each seed | a tunnel of golden spirals in a Fibonacci number of arms, seeds like a sunflower's |

How it fits together:

- `orbit.kind` stores the type's index in `ORBIT_TYPES` (append only, like `fractal.family`). It is a pad item, so it gets no slider row; the Type row (`OrbitTypePicker`) sits above the knobs in the sidebar, the expanded window and the mobile Orbit page. With the flag off the picker is hidden and `activeOrbitType` draws Hopalong whatever a preset says.
- `HopalongVisualizer.generateOrbit` asks the active type to place the points through a `write(layer, index, x, y)` callback, then fits them to the screen. A type only places x and y: the depth travel, recycling behind the camera, spin and colors are the same for every type.
- A type can rename and redescribe any knob (`OrbitType.knobs`); the desktop rows and the mobile one-slider buttons read them through `orbitKnobText`. Keep the five slots as close to Hopalong's meaning as the type allows (Radius stays the size of the opening, Sharpness stays sharpness, Drift stays "0 is most symmetric"), remapping only where the type needs it.
- Each type has its own `defaults`, kept the same as Hopalong's where it can be, on the same ranges. Switching types keeps every knob both types name the same (Radius, Sharpness and Drift between Hopalong and Golden) and sets the ones the new type reads differently to its defaults (`knobsAfterSwitch`). Presets keep whatever knobs they saved.
- The Type row sits at the top of the orbit section (sidebar and expanded window), like the fractal's. On the mobile Orbit page it is a compact row of small thumbnails above the Shape knobs, scrolling sideways once the types outgrow it, instead of a fourth sub-tab.
- `orbit-types.test.ts` checks that Hopalong still draws exactly the orbit the old inline loop drew, and pins Golden's geometry.

### Golden

- **Geometry.** Seed n turns n × the golden angle (137.508°) and shrinks by the same factor each seed, like a pinecone seen from above. Seeds a Fibonacci number F apart line up into F arms, and the shrink is chosen so that at the golden angle every arm is a true golden spiral (×φ per quarter turn). The particles run along the arms from the rim in to the opening, spaced evenly by radius, and gather into the seeds as Seeds rises. Each color layer sits a share of the gap between arms further round, so the layers lie side by side as strands instead of adding up to white.
- **Knobs** (Hopalong's slot in brackets): Radius (a, Radius) is the opening in the middle; Arms (b, Spread) steps through 1, 2, 3, 5, 8, 13, 21, 34, 55 (8 at the middle) and reads as the count (a type's knob can set its own `step` and `format`); Sharpness (c, Sharpness) is how exactly particles follow the arms; Seeds (d, Shift) gathers them from smooth lines into sunflower dots, eased so 0.5 already reads as dots; Drift (e, Drift) detunes from the golden angle (0 is exact; the arms curl, straighten into spokes, then turn over by 1).
- **Defaults**: the same values as Hopalong's (Radius 5, 8 arms, Sharpness 5.5, Seeds 0.5, Drift 0), on the same ranges: a narrow tunnel of seed dots in eight golden spirals. Radius grows the opening with its square, so 5 is about a tenth of the rim.
- **Motion.** A type only places x and y, so Golden flies, recycles, spins with Rotation and splits with Cyclone exactly like Hopalong. An earlier version turned each depth copy by its distance from the camera so the copies lined up into one endless spiral; it looked like the arms were spinning even at Rotation 0, and it overrode Cyclone, so it was dropped. With an open center the copies nest into a tunnel the way Hopalong's do.
- **Live morph.** Golden is `smooth`: its knobs apply every frame in place (no crossfade, no 250 ms poll), and Switcheroo becomes a kick (`OrbitType.kick`): each beat pushes the detune off golden, alternating sides, and it eases back over about 220 ms (`KICK_EASE_MS`), so the arms curl or unwind on the beat and settle again. The kick is as strong as the travel is fast: in proportion to the final speed (Speed × the music's multiplier), full from 24 up (`orbit-kick.ts`), so the default Speed of 2 bends gently.

## Next steps for Golden

- **Move the placement to the GPU.** The live morph rewrites every point on the CPU each frame of a kick (about 30,000 points at the defaults, a millisecond or two, plus the upload). A vertex shader can compute each point from its arm, its place along the arm and a few uniforms, so a kick only changes uniforms. Hopalong stays on the CPU, since each point depends on the one before it.
- **An Auto area for it.** Drive Drift (and Arms on section changes) from the music through the per-area Auto switches, not only from Switcheroo's beat kick.
- **The aligned dive as an option.** The depth twist (each copy turned by `pitch × ln(distance)`) is worth bringing back as an opt-in for a hypnotic endless spiral, as long as it adds to Rotation and Cyclone instead of replacing them.

## Next types

Candidates, all of which fit the `generate` contract as is:

- **IFS (kaleidoscope)**: an iterated function system played as a chaos game. A handful of maps that each shrink, turn and shift the plane; each particle starts somewhere and takes a fixed number of steps (about 25), applying one of the maps chosen at random each step, and lands on the fractal. This is how the Barnsley fern and the Sierpinski triangle are drawn, and with a mirror in each map it gives the "kaleidoscopic IFS" look. Knobs: **Copies** (3 to 8 maps, set evenly around the center, which sets the symmetry), **Shrink** (how much each map shrinks, dense to lacy), **Twist** (each map's turn, straight branches to spirals), **Reach** (how far each map shifts from the center) and **Fold** (a mirror inside each map). Each particle's sequence of map choices is fixed by its index (a seeded sequence, not a fresh random pick), so its landing point moves continuously with the knobs: a smooth type, like Golden, that can live morph and follow the audio (bass on Twist or Shrink) instead of needing the crossfade. Only Copies changes the picture in steps.
- **Apollonian**: the Apollonian gasket, circles packed into circles forever, played as the same chaos game with circle inversions instead of affine maps. Start from three circles touching each other inside a fourth; the four circles that pass through each three of their touching points are the gasket's mirrors, and inverting a point in one of them at random (never the same one twice in a row) settles it onto the gasket. As particles it draws rings of glowing dots tracing every circle, not the filled discs of the escape-time picture in `fractal-types` previews. Knobs: **Shift** and **Shift angle** (a Möbius shift of the disc, which smoothly reshapes the gasket from three equal circles to one large circle and many small ones), **Twist** (turns the whole gasket), **Depth** (steps per particle, from only the big circles to fine dust) and **Spread** (how many particles each depth gets, so large circles do not hog the particle budget). It shares the chaos-game code with IFS and is smooth the same way, so it can live morph too: bass on Shift makes the circles bulge and squeeze. The filled version would be a fractal layer Type instead (breathing zoom only, since the seamless dive needs a Koenigs coordinate), and is more work.
- **Clifford**: x′ = sin(a·y) + c·cos(a·x), y′ = sin(b·x) + d·cos(b·y). Smoky ribbons and veils, the best known attractor in generative art. Chaotic like Hopalong, so it keeps the crossfade. The four parameters live in about [−3, 3]; map the five knob ranges onto that, and use `e` for a small symmetric perturbation.
- **De Jong**: x′ = sin(a·y) − cos(b·x), y′ = sin(c·x) − cos(d·y). Similar ribbons with sharper folds; worth adding right after Clifford since the knob mapping is the same.
- **Gumowski–Mira**: feathers, birds and starfish shapes from a single parameter pair; a softer, more organic look than the sine attractors. Needs a long warm-up before writing points.
- **Rose / Lissajous**: r = cos(k·θ) and related curves. Smooth and symmetric, so it can use the live morph like Golden; not self-similar, so its depth copies won't line up the way Golden's do. Good for calm sections.
- Not worth adding as an orbit type: anything that is a picture rather than points (an escape-time fractal belongs in the fractal layer). IFS and Apollonian are the exception that proves it: they are built from points to begin with.

Suggested order: IFS and Apollonian first (one chaos-game core, both smooth, and the most different from Hopalong), then Clifford and De Jong together.

### Adding a type

1. Write the type (`OrbitType` in `orbit-type.ts`): a `generate` that writes every point of every layer once, and `knobs` text for each knob it reads differently from Hopalong.
2. Map the knobs as close to Hopalong's as the type allows, keep every knob's full range finite (the tests check both ends of each), and pick `defaults` that draw the type's best-known look.
3. Append it to `ORBIT_TYPES` (only ever append: presets store the index) and raise `orbitConfig.KIND_MAX`.
4. Add it to the cases in `orbit-types.test.ts` and pin anything that defines its look.
5. Give it `defaults`, decide `smooth` (small knob change, small shape change: live morph and a `kick` instead of a crossfade) and `centered` (a round shape around the camera's axis).
6. Check it in the running app, not only as a flat plot: the depth copies change how a shape reads. Check with Cyclone off and on, at the default particle counts and at the red-zone edge, and that the Type row's thumbnail reads.

## Open questions

- Switcheroo already means something per type (Hopalong re-rolls its seeds, Golden kicks its Drift; the chaos-game types could re-roll each particle's map sequence). Whether the effects should say so in their descriptions when a type changes them.
- Whether types beyond the first few are free or part of a paid tier (same question as the fractal types).
