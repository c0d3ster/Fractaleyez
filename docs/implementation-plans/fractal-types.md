# Fractal Types

## Context

The fractal layer started as one Julia set, z² + c, with an endless zoom. PR #355 turned it into a set of **types** the user picks from a row of thumbnails above the Shape pad, each with its own tour, named shapes and parameter map. The mode can grow much further, and the people who love the math behind it (the fractal communities this will be shared with) deserve a place that explains it. This plan covers which types to add next. The math behind them is explained on the app-wide Learn page (`learn-page.md`), so the fractal controls themselves stay simple.

## Status

Nine types are in (`src/visualization/fractal-families/`; the first six in PR #355, Bubbles, Tie Dye and Nebula after):

| Type | Map | Look |
| --- | --- | --- |
| Classic | z² + c | spirals, seahorses, lightning; mapped by the Mandelbrot set |
| Triad | z³ + c | three-fold trefoils, pinwheels |
| Quad | z⁴ + c | four-fold crosses, snowflakes, vortices |
| Rings | z³ + c/z³ (McMullen) | rings and carpets of round holes |
| Bouquet | c·eᶻ | plumes, feathers and hairs (a Cantor bouquet) |
| Ribbon | c·sin z | a band of ferns and spiral flowers repeating forever |
| Bubbles | a reflection group (mirrors and a circle) | rings of bubbles streaming out of a black hole; triangle, square and hex cells |
| Tie Dye | pleated bands over wrapped noise, in log-polar coordinates | a dyed cloth: rings, a sunburst, spiral arms, a mandala or crumpled blotches, with jagged pleats, black folds and dark pools |
| Nebula | a ray-marched kaleidoscopic IFS, close to a Mandelbox | soft colored cloud around a folded 3D shape, with the camera circling it |

Switching types crossfades over the Crossfade Duration. Every type loops its zoom seamlessly, has named shapes that sit exactly on tour stops, and is checked by `fractal-families.test.ts` (a repelling fixed point at every stop, the zoom coordinate matching the map, shapes on the pad). Bubbles, Tie Dye and Nebula are not escape-time sets, so each has its own shader and its own tests (below).

## Bubbles

Bubbles is the first type that is not a Julia set. It draws a **reflection group**: a kaleidoscope of mirrors that tiles the plane with cells (triangle, square or hex) plus a circle around each cell's center. Folding a point into the kaleidoscope's triangle and inverting it out of the circle, over and over, either lands it outside the circle (a bubble) or keeps it inverting forever (the black lacework between bubbles). The math is in `fractal-families/bubbles-math.ts` (CPU copy, used by the Type thumbnail and the tests) and `shaders/bubbles-fragment.glsl.ts` (the same steps per pixel).

**The zoom.** The flat tiling is wrapped into rings around the center of the screen, `zeta = s log z`, with `around` cells to a ring (3 triangle, 4 square, 6 hex). Shifting zeta by a translation of the lattice is the same picture, so sliding it along zooms into the center endlessly and every whole loop period is exactly the starting picture: the loop is seamless at every Scale, so Bubbles never needs the breathing zoom (`seamSafeRadius` is infinite). A second term, `hole / z^12`, opens a black hole that stays put on screen while the rings stream out of its rim. The steep power keeps its pull to a thin rim, so everything past it is a true zoom (a gentler power made the area around the hole morph instead of zoom); 12 is a multiple of every cell's symmetry, so the hole keeps the picture symmetric. Each cell's hole strength is set so the hole is the same size on screen for all three (about 37% of the half height at the default Scale).

**The shape.** The shape is (across, folds) (`nebulaShape`). The imaginary part is the fold count, 1 to 8: 1 is six marbles on black, 2 and 3 are beads and bubbles on black, 4 to 6 fill the screen with bubbles and cells, and 7 and 8 are soft cloud. The real part, 0 to 1, runs the two angles each fold turns by along one wave: the first (x into y) from 0.24 to 0.60, the second (y into z) up and down once around 0.27. In the pad's right half most fold counts blur into a flat wash, so the tour stays in the left half. A small change of angle is a big change of shape, so the audio and slow drift are scaled down, and they never move the fold count.

**Between fold counts.** The count can sit between two whole numbers: the next fold is applied partway (the point, the scale and the color's distance each go that share of the way from before the fold to after it). So the shape moves from one count to the next with no jump and no second render, and a whole count costs nothing extra. Blending the two shapes' distances was the other option tried; the partial fold was picked for its fuller in-between shapes.

**The tour.** Each fold count has a share of the Morph slider's 100, fewest at the bottom. One fold looks the same at every angle, so it has only the bottom 3. The other seven share the rest evenly (about 14 each), which puts 5 folds on the default of 50. A share holds its whole count through its middle and glides to its neighbor's over the 2 stops either side of the boundary. Within a share the angles run from the pad's left edge to its middle and back. Named shapes sit in the middle of three shares: Marbles (9, 2 folds), Cells (50, 5 folds) and Cloud (93, 8 folds). Fewer folds are lighter to draw: timing the CPU copy put 5 folds at about 70% of 8 and 2 folds at about 45%, at the same steps.

**Scale.** The Scale slider's radius is taken to a power (`bubbleView`) so the default 1.5 shows the hole at about 37% of the half height, 2.0 a large hole with a thin rim of bubbles, and the zoomed-out end (0.1 to 0.3) the whole tunnel with only a small center. The dive slows to a stop between 0.7 and 0.3 like the other types' wide views (`diveSettlesWide`), so the widest Scales are still pictures; the picture itself is one continuous zoom from end to end, with no blend between modes.

**Color.** A pixel's palette position follows its bubble as it zooms (half a palette cycle per loop period), so new colors are born at the hole and ride outward. Cycles, phase drift and Color Shift work as on the other types. Glow brightens the lacework edge.

**Tests.** `bubbles-math.test.ts`: the fold always lands in the triangle, one loop period later every pixel is the same (its color half a cycle on), each cell is symmetric around the center, and the hole is the same size for every cell at the default Scale.

**Open.** Lock Layout does nothing for Bubbles (it has no black side to follow). Options worth trying later: a Ride slider (colors pinned to the screen instead of riding), the around count as a setting, and the earlier cross-shaped dive (the hole-centered Apollonian picture) as a second mode.

## Tie Dye

Tie Dye is a dyed, pleated cloth, not a set of a formula. It is a Type with its own shader, like Bubbles. The math is in `fractal-families/tie-dye-math.ts` (CPU copy, used by the Type thumbnail and the tests) and `shaders/tie-dye-fragment.glsl.ts` (the same steps per pixel).

**The picture.** Every pixel gets two numbers. Its palette position is which dye it took: the band it sits in, pushed back and forth by the pleats, which makes the jagged edges. Its depth is how much dye it took: black on a fold the dye never reached, then the plain color, then darker and more saturated in a valley where the dye pooled and sat longest. Streaks of black and dark run along the bands, broken up by noise. The black is what makes the Type work with the `mask` blend out of the box: the layers behind show through the folds. How much black there is and how jagged the pleats are are separate (`TieDyeLook`), so a pattern can be soft or jagged, with or without black. Without black the depth stays near the middle, so the cloth is evenly dyed with soft shading and covers everything; that is the look to use without masking, and the default.

**The zoom.** The cloth is drawn in log-polar coordinates: the angle as a share of a turn, and log r in loop periods (a period is an 8x zoom). Every piece repeats exactly once around the circle and once per period: bands have whole numbers of arms and turns, pleats whole numbers of folds, and the noise sits on a lattice that wraps both ways. So the picture joins up around the circle, and one period later it is the same picture. The loop is seamless at every Scale (`seamSafeRadius` is infinite), with no turn. Because the picture looks the same at every size, Scale zooms it while the slider moves and settles on the same kind of picture; the dive slows to a stop at the wide end like the other Types (`diveSettlesWide`). Noise octaves, pleats and streaks each fade to their mean where they get finer than a couple of pixels, so the center does not shimmer.

**The shape.** The shape's real part is the look, -1 to 1 (`tieDyeLook`). 0 is soft with no black: wide bands, gentle edges, even color. Going left the pleats sharpen and the cloth stays fully dyed (jagged, no black at -1). Going right the black comes in first, fully by 0.45 while the bands are still soft, and from 0.5 the pleats sharpen (jagged with black at 1). The imaginary part is the pattern by row:

| Row | Pattern | Bands | Pleats |
| --- | --- | --- | --- |
| 0 | Bullseye | rings, two palette passes per period | around the circle |
| 1 | Sunburst | wedges, two palette passes around the circle | outward, so the wedges' edges zigzag as they go out |
| 2 | Spiral | one palette pass around the circle and one per period, so each color is an arm | around the circle |
| 3 | Mandala | rings bent into eight round petals: the angle is folded back and forth into mirrored wedges, and the bands shift outward along a quarter sine from each wedge's seam to its middle | along the fold |
| 4 | Crumple | blotches of dye with black creases, from the noise alone | none |

Between rows the shader draws both and mixes them. The tour gives each pattern a fifth of the slider (20 of its 100: Bullseye 0 to 20, Sunburst 20 to 40, Spiral 40 to 60, Mandala 60 to 80, Crumple 80 to 100), with its named shape in the middle (10, 30, 50, 70 and 90), soft with no black. Over the last 4 on each end of a share the pattern fades into its neighbor, half way at the boundary (`TOUR_FADE`; Bubbles keeps the shared tour's narrower fade, `row-tour.ts`), and the look is soft with no black all through the fade, so no black shows while two patterns mix. Between the fade and the middle the look swings out and back (`lookAcross`, which `rowTour` takes in place of Bubbles' arch): for Spiral, 45 to 49 is jagged with no black (most at 47), 50 is soft, 51 and 55 are soft with black, and 52 to 54 jagged with black (most at 53). Spiral is the middle row, so the tour's default of 50 is the soft spiral with no black. The tour has 101 stops (one per slider step, ends included), 20 a pattern like Bubbles' cells, so a Switcheroo hop is as small a move within a pattern. Its Switcheroo hop is a quarter of other Types' (`switcherooHopScale`: half a stop at the default Speed, still growing with Speed), since the four looks sit within 3 stops of a pattern's middle. The audio and slow drift only nudge the look, never the row.

**Color.** The palette position rides with the cloth, so colors stream outward as it zooms. The banded patterns wrap the palette around the circle, so they take whole palette passes only: Cycles is rounded, and never less than 1. Crumple takes Cycles as it is. Glow brightens the whole cloth a little.

**Tests.** `tie-dye-math.test.ts`: one period later every pixel has the same depth and a color a whole number of passes on, a point one zoom further out matches the point one period earlier, there is no seam where the angle wraps, values stay in range at the center, black shows only in the looks that have it (soft or jagged alike), jagged pushes the bands further off their line whatever the black, the look across the pad, each pattern has 20 of the Morph slider with the four looks in its middle and a soft 4-wide fade at each end, and no black while two patterns mix.

**Open.** Crumple is the weakest pattern and could use real crease lines. An earlier version had pale folds (the color mixed toward cloth white) in place of black; it read more like a shirt, but bloomed to white with Glow on and covered every layer behind it. The number of spiral arms, turns and pleats are fixed per pattern (they must be whole numbers, so they cannot slide on the pad); a setting for them is the next step. Scale has no lasting effect on a picture that looks the same at every size; it could set the pleat count instead.

## Next types

Candidates that work with the seamless zoom loop. Previews were rendered while picking the sixth type; all of them looked good, so they are worth adding.

- **Nova**: z − (z³ − 1)/(3z²) + c, Newton's root-finding method with `+ c`. Colors by how fast a point *settles* onto a root instead of how fast it escapes, which gives smooth stained-glass bands with spirals and small Mandelbrot-like islands. The most different look from the current six.
  - Needs a "settled" test (|z_{n+1} − z_n| small) in place of the escape test, and a smooth count from how small that step got.
  - The roots attract, so the zoom has to sit on a repelling fixed point elsewhere on the Julia set: fixed points of the map solve z³ − 1 = 3c·z², with multiplier 2c/z. Check that the tour keeps it above about 1.3.
  - Its parameter map is the orbit of a critical point (the free one, z = 1 for the plain Nova).
- **Magnet**: ((z² + c − 1)/(2z + c − 2))², from magnetism models in physics. Bubbles and blobs packed in a disc with lightning-like seams. Close to Rings in feel but softer.
  - Two exit tests: escaping to infinity, or settling at the attracting fixed point 1. Color by whichever comes first.
  - A rational map, so its fixed points are polynomial roots (Durand-Kerner, as Rings does).
- **Tangent**: c·tan z. Tangent never escapes to infinity, so points are colored by how fast they settle into a cycle: soft color fields with eye-like spirals strung along one line, a stained-glass look unlike the others. Its Julia set is a thin dusty line, so the dive is calmer than the other types; pick tour values where the settling cycle shows clearly (some `c` never settle and draw black). It uses the same "settled" coloring as Nova, so it is cheap to add once Nova is in.
- **Golden** (a named shape for Classic, not a new type): c ≈ −0.3905 − 0.5868i, the golden-mean Siegel disk, whose rotation is the golden ratio. Its other fixed point repels, so the zoom can dive there; check the multiplier against the ~1.3 rule and place it on the tour. The bulbs leading to it on the Mandelbrot set have Fibonacci periods (2, 3, 5, 8, 13…), a good Learn page story. The Fibonacci sunflower itself is an orbit type (`orbit-types.md`).
- Not worth adding: **cosine**, c·cos z. cos z = sin(z + π/2), so it draws the same scalloped band as Ribbon from different `c` values.
- Others worth a look later: higher Multibrot degrees (z⁵, z⁶) and rational maps with more symmetry.
- Not possible with the loop: Burning Ship and Tricorn. They are not complex-differentiable, so there is no Koenigs coordinate and the wrap would pop. They could only use the breathing zoom.

### Adding a type

The checklist the six types followed:

1. Write the family (`FractalFamily` in `family.ts`): the CPU step and escape test, the GLSL step, escape and smooth count, and `fixedPoint` returning the Koenigs coefficients from f′, f″ and f‴ (`fixedPointResult` in `koenigs.ts`).
2. Map the parameter plane offline and trace a tour just inside the edge of the interesting region. Check every stop for a fixed point with a multiplier of at least about 1.3 and render thumbnails of the zoomed view to cut repetitive stretches.
3. Pick named shapes as tour stops (`tourStop`).
4. Measure the seam: the wrap error against view radius, and set `seamSafeRadius` where it matches Classic's at 0.2. Set `parameterScale` to the size of the map next to Classic's, and `referenceMultiplier` if its multipliers run far from Classic's.
5. Rotate the parameter (use i·c) if the map is taller than wide, so it fits the 3:2 pad.
6. Append it to `FRACTAL_FAMILIES` (only ever append: presets store the index) and raise `fractal.family_MAX`.
7. Check the loop in the app for pops and take screenshots at the default zoom and at 0.30x, with Cyclone off.

## The Learn page

How the fractals work, for anyone who wants the math, is part of the app-wide Learn page: see `learn-page.md`. It covers the fractal layer (including why the Shape pad is the parameter plane and why it beats two sliders) alongside the orbit, the logo zoom, layer blending, the audio analysis and the rest.

## Open questions

- Where the Learn page lives: a route in the app, or a page on the marketing site that the app links to.
- Whether types beyond the first few are free or part of a paid tier.

## Nebula

Nebula is the ray-marched shape from the browser vision bench's load shader (`browser-vision-bench`, `src/live/load.ts`), run at about its Light setting, with the number of folds opened up as part of the shape. The math is in `fractal-families/nebula-math.ts` (CPU copy, used by the Type thumbnail and the tests) and `shaders/nebula-fragment.glsl.ts` (the same steps per pixel).

**The picture.** A point in space is folded one to eight times: mirrored into the positive corner, shifted, turned by two angles, and pushed out of a sphere. The distance to the shape is read off what is left. A ray is marched from the camera through each pixel in a fixed number of steps, and every step adds light: brightest where the ray grazes the shape, colored from the palette by how near the folds came to an axis and by how far the ray has gone. With few steps the light never resolves into a surface, which is the look: more steps would sharpen it into a hard fractal and cost more.

**Steps and cost.** The tier's iteration count (`uMaxIter`, the fractal layer's one quality lever) sets the ray steps: 18 on Saver, 28 on Balanced (the bench's Light), 37 on Quality, 44 on Ultra, never under 16 or over 44 (`nebula-steps.ts`; Ultra's count would give 56, which cost more for little that shows). Each step is the shape's folds (1 to 8) and one palette lookup, so a pixel on Balanced is about 140 folds at the default 5. That is heavier than an escape-time Type at the same tier. On software rendering (no GPU, Balanced, fractal layer only, 1280x720) a Nebula frame took about 9 times a Classic frame and 5.6 times a Bubbles frame; Tie Dye took the same as Classic. Software rendering is not a GPU, so read that as the order of the cost, not a frame time. It has not been timed on a real GPU: `scripts/bench/bench.js --family=8` does that (see its README).

**The motion.** There is no zoom into a point. The camera circles the shape, half a turn per loop period, and swings in and out by 12% once a period. The first fold mirrors x and z, so the shape looks the same from the opposite side: unsteered, half a turn is the same picture. The camera is stepped from where it is and not read off the loop's progress, so a wrap of the loop never moves it (`seamSafeRadius` is infinite). A full circle takes two minutes at the default Speed with no music (`loopPace`, a new optional field on `FractalFamily`: a zoom's loop takes 25 s). The Speed slider and the music's speed multiplier scale it as they do every Type's loop.

**Steering.** The Camera Position pad (and the mouse) steers the camera's travel; on Nebula it does not shift the picture's center as it does on the zoom Types, since there is no dive for that to steer. The fractal layer keeps the camera as a turn matrix (`FractalFamily.camera`, new and optional; `uCamera` in the shader), and every frame turns it about the shape by how far the loop moved, the way it is heading (`stepCamera`). With the pad in the middle it heads up the screen, which is its own circle and keeps the left to right mirror. Pushed out (35% of the pad's reach and beyond) it heads where the pad points: left or right takes it off its circle and the mirror goes, a corner gives a diagonal. Pushed against its heading it slows to a stop and comes back the other way. The camera always turns from where it is, so a change of steering bends its path and never jumps it. Off its own circle a lobe of the shape sometimes passes close enough to fill the screen for a moment. The pad's full reach is 200 of its units (the Sway slider's default).

**Even travel.** The same turn of the camera changes the picture several times more at some points of its circle than at others (three to seven times, measured as the average change of brightness per pixel), most of all where it passes close to the shape. So from 4 folds up the loop is paced by how fast the picture is changing: the family's `frameMeasure` hook marches its grid of rays a second time a little further along the loop and returns a `pace`, which the fractal layer eases over half a second and multiplies into the loop's speed. Paced, the rate of change stays within a factor of about two all the way round (1.3 to 2.3 at the middle of each share from 4 folds up, against 2.1 to 4.6 unpaced), and a circle still takes about two minutes. Three folds and fewer are not paced this way: the camera turns at one steady rate, since the measure made 3 folds less even and would send the marbles round at the fastest pace. The grid is 144 rays (16 by 9); the 45 used before paced the cloud evenly but not the bubbles, whose big shapes fall between the rays.

**Steadiness.** The bench shader darkens a pixel by the number of ray steps that land within a hard distance of the surface. On a surface with endless fine detail that count changes by whole steps when the camera moves a hair, so in motion every pixel jumped and the picture boiled, in some parts of the circle several times worse than in others: it read as the Type racing at up to ten times its pace. The shade is now a smooth falloff with distance (`SURFACE_FALLOFF`), which draws the same rings and dark centers a little softer and changes three to five times less per frame of movement.

**Scale.** Scale is the camera's distance, within a narrow range (`nebulaDistance`): 4.2 at the default, 1.5 times that at the widest Scale and never nearer than 0.85 times. Nearer, the camera swings inside the shape and the screen goes black; farther, the ray's steps and the fall of light along it run out before the shape and it fades to nothing.

**The shape.** The shape is the two angles each fold turns by, in radians: the real part turns x into y (0.24 to 0.60 on the tour), the imaginary part y into z (0.13 to 0.41). The tour crosses the pad left to right in one slow wave and passes the middle of both ranges (0.42, 0.27, the bench's own center) at 50. Small turns (the left of the pad) give thin shapes, small bright clusters in haze; large ones give full cloud that gathers into rings around dark centers, which is the one named shape, Cells, at the tour's right end. A small change of angle is a big change of shape, so the audio and slow drift are scaled down to 15%.

**Color and brightness.** Every step looks its color up in the palette, so Cycles, phase and Color Shift work as on the other Types. How much light a frame gathers changes a lot: thin shapes gather less than half of what full ones do, and it rises and falls as the camera circles and with its distance. One exposure for all either fills the screen with pale color at the full shapes (the bench's 6, which bloomed to white with Glow on) or leaves the thin ones murky. So the exposure is measured as it goes: a grid of 144 rays is marched on the CPU and the exposure found that gives them an average brightness of 0.62, within 1.2 to 32. Three folds and fewer leave most of the screen black, and more exposure to make up for the black only flattens the marbles' shading, so their limit is 14, rising to 32 by 4 folds. The measure takes about 2.5 ms at 8 folds and 1.2 ms at 2 on a 2.1 GHz Xeon. The fractal layer asks for it every 100 ms through the family's `frameMeasure` hook (new on `FractalFamily`; every other Type leaves it unset), hands it to the shader as `uExposure` and eases it over a quarter second, so a sudden change is a quick fade and not a flicker. That is about 25 ms of main-thread time per second at 8 folds. A beat raises the exposure by up to half (Glow).

**Mirroring.** The folds that make the cloud mirror it in all three axes. The camera sits level with the shape's middle and is rolled a quarter turn, so every frame is an exact mirror image left to right, and it is also mirrored top to bottom whenever the camera faces the shape square on (four times a circle). The roll is only a rotation of the picture, so the Rotation slider turns the mirror line the other way. Raising the camera (`CAMERA_PITCH`, 0 now) removes the mirror and keeps the seamless loop; it also turns the thin shapes' clusters into fuller haze, since the camera then looks through more of the shape. Not decided.

**Tests.** `nebula-math.test.ts`: one period later every pixel is the same, the shape is mirrored in x and z, every tour shape gives finite light in range, every frame from 4 folds up is exposed to the same average brightness (around the camera's circle, at the nearest and farthest Scale), the camera stays within its distances, the steps per tier, a partial fold starts and ends on the whole counts either side, the camera's own path from small steps, the heading for each way of steering (and the stop and turn back when steered against it), a long steered walk staying a clean turn, the tour's shares, glides and named shapes, and the steady pace up to 3 folds.

**Open.** Frame time on real hardware. Whether to raise the camera. More names for shapes worth stopping at. A step count of its own in the quality tiers, if riding on the iteration count proves too coarse.
