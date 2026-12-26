# PRD: Frequency Layer

Status: draft, 2026-12-23. Owner: Dakota. This holds what is decided so far. Goals, knobs and milestones still need writing before any work starts.
Inputs: `docs/prd/layer-picker.md` (registry, category, icon, hotkey), `docs/prd/people-regions.md` (the people mask, for the Outline type)

## Summary

A new layer for visuals drawn straight from the sound's frequency bands. It is one layer type with a Type picker, and covers every band-based visual, from a classic bar chart to the outline of a person moving with the music.

## Types

| Type | What people see | Needs |
|---|---|---|
| Bars | A classic frequency display as a bar chart | The bands |
| Wave | A double waveform, mirrored above and below a center line | The waveform |
| Ring | The circular visualizer known from YouTube music videos: a circle in the middle with the bands standing out around it | The bands |
| Sine | Smooth, flowing sine-like lines that swell and ripple with the music | The bands |
| Outline | The outline of each person in the Video moves like a waveform, with bass and highs in different spots along it | The bands, the people mask, and the distance from its edge |

**Outline** was listed under Later in the people regions PRD as "Frequency outline". It belongs here because it is another shape to draw the bands on, like Ring, and can share its settings with the other types.

- It comes after the outline effects in `docs/prd/people-effects.md`, which work out how far each spot is from a person's edge. Outline reuses that.
- The band toggles in the Audio section should decide which bands count, as they do for beats.
- It outlines whatever the Video layer shows. Once the mask follows Video's picture (M3 in `docs/prd/people-effects.md`), a clip outlines the people in the clip. Until then it outlines the people on the camera.

## Already decided elsewhere

- One Frequency layer at a time for now, with one Type (layer picker PRD).
- Sound category, a bars icon, and hotkey F (layer picker PRD).

## Open questions

1. What Outline shows with no person in frame, or when the people mask can't run. Options: nothing, or fall back to Ring.
2. Which types are free. `docs/prd/monetization.md` (Free and Lucid options) holds the split for every group; the types join it once this layer has milestones.
3. Whether Wave also needs a single, unmirrored version, as a setting or not at all.
4. The shared knobs, and what each one means per type.
