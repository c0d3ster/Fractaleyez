# PRD: Glitch Effects

Status: draft, 2026-12-31. Owner: Dakota. This holds what is decided so far. Which effects are built, their controls and milestones still need writing before any work starts, except RGB Shift, which is built and merged.
Inputs: `src/config/effects.ts` (the effects and their keys), `src/visualization/layers/post-effects.ts` (the effect pass), `docs/prd/auto-director.md` (Auto turning effects on)

## Summary

A family of effects that break the finished picture up the way a bad signal does: colors pulled apart, bands torn sideways, blocks stuck on an old frame, tape wobble. They are regular effects like Shockwave, so they work on any visual with no person or layer needed, and they suit beats and drops.

## Effects

| Effect | What people see | State |
|---|---|---|
| RGB Shift | Between beats the picture is untouched. Each beat throws a red, a green and a blue copy of it out in three fixed directions (red up, green and blue down to either side), further the harder the hit, the louder the music and the higher the Speed; they come back in and fade within half a second | Built (`rgb-shift.ts`, PR #557), chip on the I key |
| Tears | Horizontal slices of the picture jump sideways for a moment | Idea |
| Cuts | The picture is cut into bands that slide opposite ways, and the cut lines turn | Idea |
| Datamosh | Blocks hold their last frame and drag it along while the rest moves on | Idea, needs the previous frame kept |
| Tape | Wobble, a rolling bar, noise and color bleed, like worn VHS | Idea |
| Mosaic | The picture drops to large pixels on a hit and sharpens again | Idea |

## What RGB Shift settled

Tuned by eye on real music (2026-12-31), and worth carrying into the other effects:

- The picture stays sharp. Nothing is drawn between beats, and the copies only add light where they reach past the picture. An always-on split, or moving all three colors, read as blur.
- The distance follows how hard the hit is: about 6 px at 1080p for the softest and 29 px for the hardest, at Speed 2 in quiet music. Louder music and a higher Speed each throw further (3 times as far at Speed 10), 4 times at most together.
- Out in about 30 ms, back in about 250 ms at any Speed, fading over the second half of the way back. A hit that lands on the way in sends the copies out again.
- The colors keep their spots. Each hit only turns a color 5 to 15 degrees and changes its reach by up to 12%. A slow turn of the directions read as random, since the copies show for a quarter second.

## References

Checked on 2026-12-31. Both are read for the method only, and each effect is written as our own shader in the effect pass.

- **Canvas UI** (`canvasui.dev`): Glitch (tears, color split, datamosh, pixel stretch, mosaic, dropout bars, ten presets that bundle them) and VHS. MIT with a Commons Clause. Glitch is the one component that accepts a canvas as its picture, but it copies that canvas into a second WebGL context every frame and sits outside our effect order (kaleidoscope, shockwave, glow), so it is not installed.
- **WebGL shader examples** (`webgl-shaders.com`): RGB shift, Bad TV, Cuts and Pixelated, 20 to 30 lines each. LGPL-3.0 in the repo and CC BY-SA on the site.

## Open questions

1. One chip per effect, or one Glitch chip with a Type picker. The Effects row has eight chips with RGB Shift, and the phone dock fits eight at 320px only by shrinking them.
2. Whether these fire on every beat, only on loud ones, or only on drops (through Auto).
3. Flash safety: Tears, Datamosh and Mosaic change large areas at once, so they need the same limit as the Elements flashes (3 large changes a second).
4. Which are free. `docs/prd/monetization.md` holds the split.
