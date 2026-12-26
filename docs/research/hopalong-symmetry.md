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

One orbit has a single mirror, across the diagonal `x + y = constant`. It has no four fold symmetry. For squareMandala the mirror runs from the top left to the bottom right, through the empty top left quarter. The three circle chain is the whole orbit: no seed draws four circles in a square.

## Fix

`layerSeeds` (`orbit-types/hopalong.ts`) draws the seeds as before, then measures each layer's box. When more than half of the layers after the first cover the same box (within 2% of its larger side), a layer outside it gets up to eight new seeds until it draws the shared figure. Layer 0 (always on the origin), layers of under 500 particles (sprites, not a figure) and settings where the layers share no box (most chaotic ones) are left alone, and the random draws are unchanged whenever nothing strays.

Measured over the built-in presets, 40 loads each: squareMandala, circles and edgeChaseSpin had every layer on the shared figure on every load. Presets that sometimes have a shared figure (default, crossheirSpin, pointerz, sideSwirl) are reseeded on those loads only. Cost: the seeds are tested in a pass of their own, so generating takes about twice as long (3.5 ms for squareMandala's 96,640 points, on a cloud CPU).

## Open

After the fix squareMandala is the three circle chain on every load, with the top left quarter empty (bottom row of the screenshot). Filling it needs a decision, since no single orbit covers it:

- Leave it: the chain is what the setting draws.
- Share the layers between the chain and the ring on purpose (say every fourth layer on the ring), so the ten circle figure appears on every load with several layers on each circle.
- Add a symmetry option that turns alternate layers a quarter turn, which gives four circles in a square but is no longer the plain attractor and would change other presets if on by default.
