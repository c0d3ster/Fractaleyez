# Why the Hopalong orbit is sometimes not symmetric

Research for #401, with the fix it led to.

## Finding

The map itself is not the problem. The cause is that the layers do not all draw the same orbit.

Hopalong's plane is split into separate orbits that never mix. With settings that draw clean curves, two seeds a hair apart can land on different ones. Each layer after the first starts from a random seed within `s * 0.005` of the origin (`orbit-types/hopalong.ts`), so on most loads a few layers land on a neighbouring orbit and draw a different figure than the rest.

The squareMandala preset (Radius 2.5, Spread 0.06, Sharpness 5.9, Shift 1, Drift 0.5, 20 layers of 4,832) shows it (`docs/screenshots/hopalong-symmetry-square-mandala.png`, top row):

- Most seeds land on a chain of three circles: bottom left, bottom right, top right.
- About one seed in seven lands on the ring of seven circles around that chain. The top left circle belongs to this ring, not to the chain, so only the stray layers draw it.
- A few seeds land on a slowly leaking orbit that scatters points far out.

Two things follow. The stray layers draw circles the others don't, in one color and with few points. And the fit in `generateOrbit` takes its bounds from every layer, so one stray layer doubles the box and the main figure is drawn at half size, in a different place on each load.

## The candidates from the issue

| Candidate | Result |
| --- | --- |
| Layer seeds | The cause, as above. |
| Fitting | Not a cause on its own. It stretches each axis separately, which keeps the diagonal mirror as long as the box is square, and it is whenever the layers agree. It amplifies the seed problem, since stray layers set the box. |
| Drift | Not the cause here. The three circle chain keeps its diagonal mirror from Drift 0 to 0.5 (its box stays square); Drift adds the small lobes where the circles meet. |
| Transient and outliers | Only through the leaking orbits above, which are a seed problem. |
| Particle count | Not a cause for the chain (4,832 points close every circle). A ring layer spreads the same points over seven circles, so its circles are thinner. |

## What the figure's symmetry really is

Hopalong hops a quarter turn around one point (`turnCentre`), and its rule flips at `x = 0`. If that line passed through the point, every figure would mirror across both diagonals. It doesn't (Radius and Drift move the point away from it), so one mirror is lost and only the mirror across `x + y = a` is left. The figure comes out with a part missing at one end of the mirror it kept: three circles of four for squareMandala, seven of a ring of eight for the default orbit, galaxySalad and edgeChaseSpin. No seed and no setting draws the missing part: about 80,000 knob combinations were searched for four circles in a square and none has them.

Moving the flip line through the turning point does make every figure whole, but they all become similar dotted diamonds and the circles and ovals are gone. The lopsided line is what gives Hopalong its shapes, so the formula stays.

## Fix

Both parts are in `orbit-types/hopalong.ts`.

1. **Every layer on the same figure** (`placeLayers`), for layers of 500 particles or more. The seeds are drawn as before, then each layer's box is measured. When at least three in four of the layers after the first cover the same box (within 2% of its larger side; two of them when there are only three, as with the default 4 layers), a layer outside it is traced again from where a layer that draws the figure stopped, the widest first. That is the next stretch of the same orbit, so it lands on the figure without guessing a seed. Layer 0 (always on the origin) and settings whose layers share no box (the chaotic ones, where the spread is the look) are left alone.
2. **The missing part drawn back in** (`completeLayer`), for every layer. A particle has a partner when the layer has drawn something where its half-turn image around the turning point lands. The particles without one are split in two, evenly along the orbit: one half stays, and each particle of the other half is placed on the image of one that stayed. Parts that already have their partner stay exactly as they were, so a figure that is whole does not change. A setting with no turning point on the right of the flip line is left as traced, since turning it about anything else draws a ghost of the figure.

A layer of under 500 particles is a handful of sprites. Its seed is left as it falls, and it gets the second part on the finest grid, so its sprites come out as pairs facing each other across the turning point. Two hops and their images are four sprites in a square: one layer of 4 at the squareMandala knobs is exactly that. Sprite layers are written from the turning point, because the fit to the screen takes the box of everything written plus the origin, and a few sprites sit off to one side of it.

Results on the built-in presets (`docs/screenshots/hopalong-symmetry-square-mandala.png`, `docs/screenshots/hopalong-symmetry-presets.png`, `docs/screenshots/hopalong-symmetry-sprites.png`, flat plots of the real generator):

- squareMandala drew four circles in every layer in 500 sampled loads, and no layer was left astray in 300.
- edgeChaseSpin gains its eighth oval. circles loses the larger rings a stray layer drew on some loads.
- default, sideSwirl, crossheirSpin, pointerz, colorPortal and eyePortal look the same.
- The sprite presets (garbageMonsters, garbageMan, slimeHands, notes, honeycomb, shlumpSkull and the others under 500 particles per layer) change: about half of each layer's sprites move to face the other half.

Cost, for a whole regenerate (the generator, the visualizer's bounds and its scaling pass) on a cloud CPU:

| Preset | Points | Plain attractor | First version of the fix | Now |
| --- | --- | --- | --- | --- |
| default | 30,000 | 0.6 ms | 1.8 ms | 0.95 ms |
| squareMandala | 96,640 | 2.1 ms | 4.7 ms | 2.4 ms |
| dispersionTunnelSpin | 121,668 | 2.4 ms | 6.3 ms | 3.3 ms |

What made it cheaper: four layers are traced side by side (`traceFour`; one orbit is a chain of square roots where each hop waits for the last, and four chains don't wait for each other), the grid is read as bits so a cell and its eight neighbours are one lookup, and a stray layer continues a good layer's orbit in one trace where it used to try up to eight seeds. It runs on a shape change and on each Switcheroo beat.

## Open

- Not checked in the running app: depth copies, Rotation and Cyclone, how the fuller figures read with the default particle counts, and how the sprite presets read now that their sprites are paired.
- The filled part holds half the particles of the part it mirrors, and that part keeps the other half, so those two are thinner than the rest.
- The default preset is the furthest from the plain attractor's cost (about 1.5 times), since reading the grid costs the same per particle whatever the figure. Getting closer would mean keeping the grid between Switcheroo beats.
