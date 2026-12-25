# PRD: Auto Director

Status: draft, 2026-12-24. Owner: Dakota.
Replaces `docs/implementation-plans/auto-mode.md` (removed; its built parts are described under Today).
Inputs: the section tracker (`packages/beatsense/src/sections/`, plan in `docs/implementation-plans/song-sections.md`), Auto today (`src/automode/`, `AutoConfigSection` in `src/config/configDefaults.ts`), the preset outline and hover summary (`src/components/presets/presetSummary.ts`).

## Summary

Auto keeps the visuals changing with nobody touching anything, at the scale of the whole look, the way a person running visuals at a show would. One director decides what changes and when. Within a preset it runs **flows**: named recipes that carry the energy through one buildup, drop and break, each claiming the controls it moves so two never fight. Between flows it may switch **presets**, picked by an energy rating, at moments where a change feels natural. The audio reactivity keeps running underneath, unchanged.

The goal is a show that feels cohesive through a song and different from one song to the next: someone opens the site, plays music, and gets a changing show with no setup.

## Problem

Auto today steers one thing, the kaleidoscope. Adding more behaviors as independent rules would not scale: two rules would move the same control in opposite directions, or five would fire on the same drop and the look turns to mush. There is also no notion of a song's arc, so nothing can choose to hold a preset through a buildup and push it, then change it once the energy resets.

## Goals

1. The look follows the song's structure: rising through buildups, peaking at drops, settling in breaks.
2. Behaviors never conflict: no control is moved by two of them at once, and only a small number run at a time.
3. Variety across a song and across songs, with repetition used on purpose (a second drop that echoes the first).
4. The loaded preset stays recognizable: Auto pushes from its values and returns to them.
5. Anything Auto drives goes back to the user the moment they touch it, per area.
6. Every change still reads well if it lands a few seconds late or on a false drop.

## Non-goals

- Retuning the audio reactivity (beat pulses, band levels, the audio multipliers). It keeps running under Auto. The one exception is the tempo scaling of the speed boost (see Tempo and speed).
- Automating the Audio section. It is the input everything listens through.
- Learning from what users pick. Flows, weights and ratings are authored and tuned by hand.
- Beat-exact structure. Sections are reported a little after they start, so Auto plans for that.

## Today

What is built, and stays:

- **Areas.** `auto` holds one switch per area (`AUTO_AREAS`, only `effects` so far), saved with presets; the root Auto switch is read from the areas (on, off or mixed) and is never stored. Touching a control Auto is steering turns its area off; today that is only the kaleidoscope switch and mirror count (`autoAreaOf` in `src/automode/auto-mode.ts`), so changing Glow, the mirror direction or the source leaves Auto Effects on.
- **Kaleidoscope.** With `auto.effects` on, `post-effects.ts` asks `autoMode` for the fold each frame instead of the stored settings: off in groove, break, intro, outro and quiet; in a buildup 2, 4, 6 then 8 mirrors as the snare roll goes quarters, eighths, sixteenths (falling back to the buildup's progress with no roll), only ever up within a buildup; 8 through a turnaround; 16 on a drop, settling to 8 after 6 s. Changes wait for the next beat (or 600 ms), morph over 250 ms and respect a dwell (2.5 s) between them; a drop skips the dwell, and so does a rise in the mirror count while the fold is on (it still waits for the beat), so the snare-roll ramp is never held back; a new song resets it.
- **Ghosts.** Auto never writes the stored config. It publishes what it is doing to `ghostStore`, and controls show it as green outlines and ghost handles (`useGhost`, the `ghostKey` on every config row).
- **Signal.** `window.getSongSection` gives the section, its intensity, the buildup's progress, the drop count, the song index and timing. Buildups are caught before about 80% of drops; a single drop cue is right about 4 times in 10.

## Model

### Three timescales

| Scale | Decides | Changes when |
|---|---|---|
| Song | which preset is on | only at safe boundaries (below) |
| Arc | which flow carries the energy | at the start of each buildup |
| Beat | pulses, kicks, shockwave hits | every beat, as today |

An **arc** runs from a buildup through its turnaround and drop to the next break (or the next buildup). Through a buildup the preset holds and the flow pushes it; the preset can change once the energy has reset.

### Flows

A flow is a named recipe for one arc. It declares:

- **Controls:** the config items it moves (its claim).
- **Curve:** how far each control moves with the section: rising with the buildup's progress (and the snare roll where it has one), holding through a turnaround, a peak or release on the drop, easing home in the break.
- **Fit:** which presets it suits (the layers it needs, and values that make it pointless, such as a kaleidoscope already at many mirrors).
- **Weight:** how often the director picks it relative to the others.

Flows move values **relative to the preset's own**, as offsets or multipliers, within each control's range, and ease back to the preset's values when the arc ends. The preset's energy rating scales how far a flow pushes: a calm preset has room to climb a lot, an intense one only a little.

### Claiming

- A flow owns the controls it claims while it runs. Two flows that claim a shared control cannot run together.
- Per arc: one **main** flow, the arc's big move, plus at most one **accent** flow: a small second flow on controls disjoint from the main's, at a fraction of the strength and often only at one moment (a slight saturation bump on the drop, a slow color drift through the break). Some arcs get no accent.
- Beat reactions are not flows and claim nothing; a flow that moves the same parameter as a beat reaction moves its base value, and the reaction rides on top.
- A control the user touches is released at once: its area turns off (as today) and no flow claims it until the area is back on.

### Picking a flow

At each new buildup the director picks the main flow, then maybe an accent:

1. Only flows that fit the preset on screen and whose controls belong to areas that are on.
2. Not one used in the last arc or two, so a song gets variety.
3. Except an **echo**: with some chance, the second drop of a song reuses the first drop's flow at a higher intensity, the way songs repeat their structure. A new song starts fresh.
4. Among what is left, by weight, at random.

If a drop cue comes with no buildup before it (the tracker missed it), the director plays a short drop-only version of a flow rather than nothing.

### Starter flows

| Flow | Controls | Arc |
|---|---|---|
| Kaleido build | kaleidoscope on and count | today's behavior, unchanged |
| Spin-up | speed, cyclone | climb through the buildup, slam on the drop, settle after |
| Zoom breath | camera zoom, particle count | zoom out through the buildup and turnaround, back in with more particles on the drop (fits any preset with a fractal or an orbit; not a logo or video alone) |
| Color surge | saturation, color cycles | climb to a peak on the drop, ease back in the break |
| Layer swell | layer opacity | a back layer fades in through the buildup and is full on the drop; out again in the break (the old plan's "layers fade with the section") |

More flows follow once the engine is in; adding one should be a single descriptor plus its curve.

### Presets

Each preset gets an **energy rating** from 1 (calmest) to 5, worked out on the client from values the preset list already carries in each preset's outline (no new data, no database change): pace (Speed, strong Rotation), the effects that are on (the kaleidoscope with its mirror count and the shockwave count most) and Saturation. It shows in the preset hover line (`Energy 4/5`) so ratings can be tuned against the real presets before anything switches on them.

With `auto.presets` on, the director switches presets only at **safe boundaries**: a break, the end of a drop's stretch, an intro or outro, a new song. Never during a buildup or turnaround. Rules:

- The next preset is the best **match** for what the music is doing (below); the arc's flow supplies the rise, so a buildup is not a reason to switch.
- A preset holds for a minimum time (start at 30 s, or a number of bars once tested) and none of the last few (start at 3) repeats while others are available.
- Silence does not switch; the next section after it may.
- The pool is the open pack, or all packs when All is open, and only presets the viewer can use, so Auto never starts a premium preview.
- The change uses the existing preset crossfade. A new preset starts its arc at home.

### Matching a preset to the song

Picking is matching: each preset and the music are described by the same few traits, and the director takes the closest preset that has not played recently. Everything is computed; there are no hand tags for now.

| Trait | Music (from the analysis) | Preset (from its outline) | Weight |
|---|---|---|---|
| Energy | the section and its intensity: low for breaks, intros and outros, mid for grooves, high after drops | the energy rating | most |
| Pace | the tempo | Speed (and strong Rotation): drifting for slow music, fast for drum and bass | second |
| Sharpness | the rhythm (four on the floor reads smooth; breakbeat and two-step read hard) and how busy the drums are | high contrast, Hard Edge banding and a busy kaleidoscope read hard; smooth, flowing presets read soft | a nudge |

- **A color family per song.** Once a song's first preset is chosen, later switches in that song prefer presets with a similar palette, so each song has its own identity; a new song is free to change everything. This gives cohesion within a song and variety across songs.
- **Start small.** The first version matches on energy, pace and the color family. Sharpness joins once the first three feel right on the real presets.
- **Mood is not detected.** Dark, euphoric or chill cannot be read reliably from the music, so it is left out rather than guessed. Hand-tagging presets with a mood is the way in if it is ever needed.
- **Later: learning.** Which presets people pick by hand for which kinds of songs could be logged to tune the weights. Not part of this PRD.

### Tempo and speed

The music's speed multiplier (`getMusicSpeedMultiplier` in `src/visualization/music-speed.ts`, read by the orbit's travel and the logo's spin and zoom) is `1 + (energyAverage + energy) / 10`. It was written before there was a steady tempo to read, so a slow song and a fast one of the same loudness move at the same pace. The tempo should scale the boost:

`1 + boost × tempoFactor`, where `boost` is today's `(energyAverage + energy) / 10`

- **The floor stays at 1.** Only the boost scales, never the base, so silence is never faster than a slow song. A slow song adds a little less on top, a fast one a little more.
- **A small range.** Start at 0.85 for slow songs, 1 around 125 BPM (today's speed) and 1.15 for fast ones, then tune by eye. The difference should be noticeable, not drastic: Speed 2 is already fairly fast, and it has to stay usable on a fast song and leave room for slow visuals.
- **Half and double time.** The tempo tracker can read the same song at half or double its tempo. A move to about half or double (or 3:2, 4:3 and their inverses, the ratios `tempo-change.ts` already ignores) within a song keeps the factor it had. A song read at the wrong level from its first reading still gets the wrong factor, and the small range is what keeps that from showing much.
- **No jumps.** The factor eases over a few seconds when it changes. With no tempo it is 1, so the speed is what it is today.

### Areas as permissions

The areas say which controls the director may claim; the flows do not know about areas, only which controls they need.

| Area | Lets the director |
|---|---|
| `effects` | move effect controls (kaleidoscope, cyclone, glow, ...) |
| `presets` | switch presets at safe boundaries |
| `motion` | move speed, rotation, zoom and particle count |
| `color` | move saturation, color cycles and phase |
| `layers` | move layer opacity (never add or remove layers) |

Areas arrive with the flows that need them. Picking a preset by hand turns off `presets` only; the other areas keep running on the new preset. Guests start with every area on and Essentials (or All packs) open.

### Ghosts and controls

Every value a flow moves is published as a ghost, so the user always sees where Auto has taken a control and where it will return. The sidebar and expanded view get one Auto switch per area beside the root switch (design to follow; the root switch stays under the Effects card until then).

## Milestones

1. **Engine.** The director, the flow descriptor, claiming and picking, pure and unit tested against section logs recorded with `pnpm lab`. Kaleido build moves into it as the only flow, with no visible change.
2. **Second flow.** Spin-up and the `motion` area, so picking and claiming run for real; checked on real songs.
3. **Energy rating.** The score and the hover line, tuned on the real presets.
4. **Presets.** `auto.presets`, safe boundaries, matching on energy, pace and the color family, the pool and hold rules, the switch beside the pack tabs.
5. **More flows.** Zoom breath, Color surge (`color`), Layer swell (`layers`), and echoes.
6. **Defaults.** Guests land with Auto on across areas; per-area switches in the sidebar and expanded view.
7. **Tempo and speed.** The tempo factor on the music's speed boost. It needs nothing from the engine, so it can ship at any point. Acceptance: the multiplier is 1 in silence at any tempo; a tempo reading that flips to half or double mid-song leaves the factor unchanged; Speed 2 stays comfortable on a fast song (checked by eye).

## Later: AI visuals

Generated imagery is planned separately (research and plan in `docs/research/ai-visuals.md`: logo sprites from a prompt, song match with timed lyrics, live imagery from the vocals) and gets its own PRD when it is built. Two hooks into the director:

- **Song match tells Auto the structure ahead of time.** A known song brings its tempo and sections, so the director can plan arcs and preset changes instead of reacting to the tracker's live calls (where a single drop cue is right about 4 times in 10).
- **Generated images are content the director can use.** A song's generated image (on the logo layer, for example) can appear, swell and hand off with the sections like any other flow, and its colors can seed the song's color family.

## Open questions

- Hold times in seconds or bars, for flows' dwell and for presets.
- How strong an echo should be, and how often.
- Whether a preset with a very different layer stack may follow in the middle of a song, or only after it.
- Essentials or All packs as the guest default.
- Whether a manual energy override per preset is needed after tuning, and who sets it.
- How close two palettes must be to count as one color family.
- Whether the tempo scales the speed boost all the time, or only with Auto's `motion` area on.
- Whether the tempo should also count toward the music's energy when matching presets, or only toward pace as now.
- How the tracker's late or false calls show up in practice: measure how long a wrong label lasts (replaying the tracker over recorded songs) and set the holds from that.
