# PRD: Glitch Effects

Status: draft, 2026-12-31. Owner: Dakota. This holds what is decided so far. Which effects are built, their controls and milestones still need writing before any work starts, except RGB Shift, which is built.
Inputs: `src/config/effects.ts` (the effects and their keys), `src/visualization/layers/post-effects.ts` (the effect pass), `docs/prd/auto-director.md` (Auto turning effects on)

## Summary

A family of effects that break the finished picture up the way a bad signal does: colors pulled apart, bands torn sideways, blocks stuck on an old frame, tape wobble. They are regular effects like Shockwave, so they work on any visual with no person or layer needed, and they suit beats and drops.

## Effects

| Effect | What people see | State |
|---|---|---|
| RGB Shift | Red, green and blue pulled a little apart in three directions that slowly turn, further apart toward the edges and on each beat | Built (`rgb-shift.ts`), chip on the I key |
| Tears | Horizontal slices of the picture jump sideways for a moment | Idea |
| Cuts | The picture is cut into bands that slide opposite ways, and the cut lines turn | Idea |
| Datamosh | Blocks hold their last frame and drag it along while the rest moves on | Idea, needs the previous frame kept |
| Tape | Wobble, a rolling bar, noise and color bleed, like worn VHS | Idea |
| Mosaic | The picture drops to large pixels on a hit and sharpens again | Idea |

## References

Checked on 2026-12-31. Both are read for the method only, and each effect is written as our own shader in the effect pass.

- **Canvas UI** (`canvasui.dev`): Glitch (tears, color split, datamosh, pixel stretch, mosaic, dropout bars, ten presets that bundle them) and VHS. MIT with a Commons Clause. Glitch is the one component that accepts a canvas as its picture, but it copies that canvas into a second WebGL context every frame and sits outside our effect order (kaleidoscope, shockwave, glow), so it is not installed.
- **WebGL shader examples** (`webgl-shaders.com`): RGB shift, Bad TV, Cuts and Pixelated, 20 to 30 lines each. LGPL-3.0 in the repo and CC BY-SA on the site.

## Open questions

1. One chip per effect, or one Glitch chip with a Type picker. The Effects row has eight chips with RGB Shift, and the phone dock fits eight at 320px only by shrinking them.
2. Whether these fire on every beat, only on loud ones, or only on drops (through Auto).
3. Flash safety: Tears, Datamosh and Mosaic change large areas at once, so they need the same limit as the Elements flashes (3 large changes a second).
4. Which are free. `docs/prd/monetization.md` holds the split.
