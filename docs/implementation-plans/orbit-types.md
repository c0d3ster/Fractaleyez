# Orbit Types

## Context

The orbit layer drew one thing, Barry Martin's Hopalong attractor, shaped by five knobs (`orbit.a` to `orbit.e`, named Radius, Spread, Sharpness, Shift and Drift). The particle system around it (sprites, layers, levels, depth travel, spin, Cyclone, colors, the crossfade on a shape change, Switcheroo) does not care how the points were placed. So, like the fractal layer's types (`fractal-types.md`), the orbit can grow into a set of **types**: each one a rule that places every particle from the same five knobs, with its own names for them.

## Status

Two types are in (`src/visualization/orbit-types/`), behind the `orbitTypes` feature flag:

| Type | Rule | Look |
| --- | --- | --- |
| Hopalong | Barry Martin's attractor (the original) | arms, petals and diamonds of hopping points |
| Golden | phyllotaxis: seed n turns n golden angles, radius n^p | a sunflower head; spirals in Fibonacci numbers (8, 13, 21, 34) |

How it fits together:

- `orbit.kind` stores the type's index in `ORBIT_TYPES` (append only, like `fractal.family`). It is a pad item, so it gets no slider row; the Type row (`OrbitTypePicker`) sits above the knobs in the sidebar, the expanded window and the mobile Orbit page. With the flag off the picker is hidden and `activeOrbitType` draws Hopalong whatever a preset says.
- `HopalongVisualizer.generateOrbit` asks the active type to place the points through a `write(layer, index, x, y)` callback, then fits them to the screen as before. A type change goes through the same crossfade as a knob change.
- A type can rename and redescribe any knob (`OrbitType.knobs`); the desktop rows and the mobile one-slider buttons read them through `orbitKnobText`. Golden's knobs are Core, Angle, Sharpness, Pull and Twist. Angle's middle (0.5, the shared default) is exactly the golden angle, so the default knobs draw a perfect sunflower.
- `orbit-types.test.ts` checks that Hopalong still draws exactly the orbit the old inline loop drew, and pins Golden's geometry (the golden turn, the √n radius, the core hole).

## Next steps for Golden

- **Live morph.** Golden is smooth in its knobs (a small move makes a small change), unlike Hopalong, where any change reshuffles every point and needs the crossfade. So Golden can skip the crossfade and follow the knobs every frame, and the audio can drive Angle directly: on a drop the sunflower bends into spokes and swirling arms, then settles back. That needs a per-type flag (`smooth: true`) that makes `updateOrbit` rewrite the buffers in place instead of starting a fade.
- **Move the placement to the GPU.** Rewriting 4 layers × 7,500 points on the CPU every frame and uploading them is what made Switcheroo expensive on slow machines. A closed-form type can instead give each point only its seed number as an attribute and compute the position in the vertex shader from uniforms (angle, exponent, core, twist), so a live morph costs nothing on the CPU. Hopalong stays on the CPU, since each point depends on the one before it.
- **Per-layer detune.** Give each layer a slightly different angle, so flying through the levels passes blooms with different spiral counts. It needs a knob or a fixed small step, and a check that the default still reads as a sunflower.

## Next types

Candidates, all of which fit the `generate` contract as is:

- **Clifford**: x′ = sin(a·y) + c·cos(a·x), y′ = sin(b·x) + d·cos(b·y). Smoky ribbons and veils, the best known attractor in generative art. Chaotic like Hopalong, so it keeps the crossfade. The four parameters live in about [−3, 3]; map the five knob ranges onto that, and use `e` for a small symmetric perturbation.
- **De Jong**: x′ = sin(a·y) − cos(b·x), y′ = sin(c·x) − cos(d·y). Similar ribbons with sharper folds; worth adding right after Clifford since the knob mapping is the same.
- **Gumowski–Mira**: feathers, birds and starfish shapes from a single parameter pair; a softer, more organic look than the sine attractors. Needs a long warm-up before writing points.
- **Rose / Lissajous**: r = cos(k·θ) and related curves. Smooth and symmetric, so it can use the live morph and the GPU path like Golden. Good for calm sections.
- **Spiral galaxy**: logarithmic spiral arms with density falling off from the core. Smooth, and an obvious match for Twist.
- Not worth adding as an orbit type: anything that is a picture rather than points (an escape-time fractal belongs in the fractal layer).

### Adding a type

1. Write the type (`OrbitType` in `orbit-type.ts`): a `generate` that writes every point of every layer once, and `knobs` text for each knob it reads differently from Hopalong.
2. Pick the knob mapping so the shared defaults (a 5, b 0.5, c 5.5, d 0.5, e 0) draw the type's best-known look, and so every knob's full range stays finite (the tests check both ends of each).
3. Append it to `ORBIT_TYPES` (only ever append: presets store the index) and raise `orbitConfig.KIND_MAX`.
4. Add it to the cases in `orbit-types.test.ts` and pin anything that defines its look.
5. Check it in the app with Cyclone off and on, at the default particle counts and at the red-zone edge, and that the Type row's thumbnail reads.

## Open questions

- Whether to give each type its own knob defaults, so picking a type moves the knobs to its best look. Today every type shares one set of defaults, which keeps presets simple but means each mapping has to look good at the same values.
- Whether Switcheroo should mean something per type. For Hopalong it re-rolls the random seeds; for Golden it only re-rolls the Sharpness scatter.
- Whether types beyond the first few are free or part of a paid tier (same question as the fractal types).
