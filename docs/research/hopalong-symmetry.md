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

Both parts are in `orbit-types/hopalong.ts` and apply to layers of 500 particles or more. A layer of fewer is a handful of sprites and is placed exactly as before.

1. **Every layer on the same figure** (`placeLayers`). The seeds are drawn as before, then each layer's box is measured. When at least three in four of the layers after the first cover the same box (within 2% of its larger side; two of them when there are only three, as with the default 4 layers), a layer outside it gets up to eight new seeds until it draws the shared figure. They are drawn from the ranges of the layers that already draw it, widest first, since a stray layer's own range can lie wholly on a neighbouring orbit. Layer 0 (always on the origin) and settings whose layers share no box (the chaotic ones, where the spread is the look) are left alone.
2. **The missing part drawn back in** (`completeLayer`). About half of a layer's particles, spread evenly along the orbit, are looked at, and each one whose half-turn image around the turning point lands where the layer has drawn nothing is placed at its image. Parts that already have their partner stay exactly as they were, so a figure that is whole does not change. A setting with no turning point on the right of the flip line is left as traced, since turning it about anything else draws a ghost of the figure.

Results on the built-in presets (`docs/screenshots/hopalong-symmetry-square-mandala.png`, `docs/screenshots/hopalong-symmetry-presets.png`, flat plots of the real generator):

- squareMandala drew four circles in every layer in 2,000 sampled loads.
- edgeChaseSpin gains its eighth oval. circles loses the larger rings a stray layer drew on some loads.
- default, sideSwirl, crossheirSpin, pointerz, colorPortal and eyePortal look the same.
- The sprite presets (under 500 particles per layer) are unchanged point for point.

Cost: generating takes about three times as long (squareMandala's 96,640 points: 1.7 ms before, 4.7 ms now; the default's 30,000: 0.6 ms before, 1.8 ms now, on a cloud CPU). It runs on a shape change and on each Switcheroo beat.

## Open

- Not checked in the running app: depth copies, Rotation and Cyclone, and how the fuller figures read with the default particle counts.
- The filled part holds half the particles of the part it mirrors, and that part keeps the other half, so those two are thinner than the rest.
- Four sprites in a square is still not reachable: a layer of a few sprites is left alone, and layer 0 starts on the origin, which at these settings hops a 3 by 3 grid. It needs its own look (where a sprite layer starts), not this fix.
