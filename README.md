# Fractaleyez

Fractaleyez is a new way to visualize your music. It stacks mathematical fractals, particle attractors, video and a logo on a single three.js canvas and drives them with your microphone in real time.

The visualizer runs without any music, but it gets much better when your microphone picks up background audio. Audio analysis happens live, so the visuals respond to the beat of whatever is playing around you.

## How it differs from other visualizers

Most live visuals come from one of two places. VJ tools like Resolume are built around clips: you load video files and mix and trigger them to the music. Preset visualizers like MilkDrop and projectM run small scripts of per-frame equations and shaders, mostly waveforms warped through feedback.

Fractaleyez generates its picture from math instead:

- **Fractals and attractors at the core.** The Fractal layer renders Julia sets live in a shader and zooms into them endlessly. The Orbit layer flies you through particles placed by a strange attractor (Barry Martin's Hopalong). Nothing is pre-rendered.
- **A real 3D space you fly through.** The particles sit at depth in a three.js scene and stream past the camera as you travel, steered with the mouse and arrow keys, and the logo has real thickness. Clip mixers stack flat layers, and MilkDrop warps a flat image, so neither has a camera moving through the visuals.
- **Video is a layer, not the show.** Clips and the live camera sit in the same stack as everything else, with their own opacity and blend mode. Video can be the whole picture, a backdrop, or a mask the fractal shows through.
- **It listens for structure, not just volume.** Beyond the spectrum, the audio analysis tracks beats, tempo, the bar grid, song sections, drum hits and risers ([beatsense](packages/beatsense)), and Auto mode uses them to change the visuals with the song.
- **Every control is live.** Each slider reshapes the visuals as you move it, and any look can be saved as a preset and shared in packs.
- **It runs in the browser.** No install, no media library, just a microphone.

## Controls

- **Arrow keys** control your speed and rotation.
- **Click or drag** on the visual to steer your path of travel, and **scroll** to zoom (Scale).
- **1 to 9** load the first nine presets of the open pack.
- **A / Z / G / V** toggle the Fractal, Orbit, Logo and Video layers.
- **Q W E R T Y U I** toggle the effects, in the order the Effects section lists them: Kaleidoscope, Wob Wob, Switcheroo, Color Shift, Glow, Cyclone, Shockwave and RGB Shift.
- **C** switches the Video layer between the live camera and the clips (and turns the layer on if it was off).
- **M** opens and closes the expanded config window, and **N** opens and closes the sidebar.
- **Ctrl+C** (Cmd+C on a Mac) copies the current config as preset JSON and logs it to the console, like the copy button in the expanded config. Selected text and text fields still copy as usual.
- **Drag the logo** to move it around the screen.

On desktop, small key badges show each hotkey on its preset and effect and beside its layer's name. Hotkeys also work while the pop-out config window has focus. On a phone, touch gestures steer and a long press opens the menu.

## Layers

What you see is a stack of layers, composited back to front. Each layer has an on/off switch (with a fade in and out), an opacity slider and a blend mode. All four are in the stack and on by default.

The sidebar's Layers section lists the stack, front first. **Add layer** lists the layer types by category; adding one puts it at the front and opens its controls. Drag a row by its handle to reorder it (or use the up and down arrows with the handle focused), and press × to remove it. Undo brings it back for a few seconds, and a removed layer keeps its values for the next time you add it.

| Layer | Hotkey | What it is |
|-------|--------|------------|
| Video | V | Looping video clips (galaxy, earth) or a live camera feed (realtime). Pick clips in the Video section. Clips crossfade as you change them. |
| Fractal | A | A Julia set rendered in a fragment shader, zooming endlessly toward its center. See [The Fractal Layer](#the-fractal-layer). |
| Orbit | Z | Layers of particles placed by Barry Martin's Hopalong attractor, which you fly through, with beat-reactive effects. |
| Logo | G | An image that sits on screen, spins on its vertical axis, swells with the beat and can shake. Drag it, or use the Logo pad, to place it. In 3D it has thickness: walls traced from the image's outline join the front and back, each in the color of the edge it stands on. |

Blend modes decide how a layer combines with what is behind it. Pick one per layer from the dropdown in the layer's header (in the pop-out it sits above the header, between the opacity and the reset button). A preset stores a layer's blend mode when it differs from that layer's default.

- **mask**: the layer's dark areas are transparent, so lower layers show through. This is how the fractal and video can reveal each other. The default for Video and Fractal.
- **over**: like mask, but the layer also covers what is behind it wherever it is drawn. The default for Logo.
- **screen**: brightens by adding light without hiding anything behind it. Mask and Over layers in front of it still cover it. The default for Orbit.
- **difference**: subtracts one picture from the other, so bright over bright goes dark and colors invert where layers cross. Like screen, it stays behind the Mask and Over layers in front of it.

## The Fractal Layer

The Fractal layer shows a Julia set that you fall into forever. The shape of the set comes from a point `c` on the complex plane, and Morph moves `c` along a path through that type's best shapes (for Classic: Airplane, Basilica, Rabbit, Dendrite, Siegel disk and more) so neighboring positions look related.

- **Type** picks which kind of fractal is drawn (still in development: add `?flags=fractalTypes` to the address to try it). Each has its own path of shapes, shape map and named shapes:
  - **Classic**: `z² + c`, mapped by the Mandelbrot set. Spirals, seahorses and lightning.
  - **Triad**: `z³ + c`, three-fold shapes from trefoils to pinwheels.
  - **Quad**: `z⁴ + c`, four-fold crosses, snowflakes and vortices.
  - **Rings**: McMullen maps, `z³ + c / z³`. Rings and carpets of round holes, each hole another copy of the outside.
  - **Bouquet**: the exponential map, `c·eᶻ`. Plumes, feathers and hairs that reach out forever (a "Cantor bouquet").
  - **Ribbon**: the sine map, `c·sin z`. A band of ferns and spiral flowers, repeating left and right forever.
  - **Bubbles**: an Apollonian packing, inversions in mirrors and a circle. Rings of bubbles streaming out of a black hole, with triangle, square and hex cells.
  - **Tie Dye**: a pleated, dyed cloth, not a formula's set. Rings, a sunburst, spiral arms, a mandala or crumpled blotches. Each comes in four looks: soft or jagged pleats, and evenly dyed or with black where the folds kept the dye out (so the layers behind show through). A pattern's named shape, in the middle of its share of the Morph slider, is soft with no black; just left of it the pleats sharpen, just right of it the black comes in and then the pleats sharpen. On the Shape pad the middle is soft, left is jagged and right is black.
  - **Nebula**: a 3D shape, folded one to eight times and lit along each ray, seen from a camera that circles it. A fold or two is a few marbles on black, the middle counts are bubbles and cells, and the most are soft cloud. Up the Shape pad is the fold count, across it the two angles the folds turn by. Morph goes from 1 fold at the bottom to 8 at the top, and fewer folds are lighter to draw.
- **Morph** slider morphs the fractal along its path of shapes.
- **Shape pad** shows the Type's map (the Mandelbrot set for Classic). Drag on it to pick any `c` yourself, and double-click to hand control back to the Morph slider. The Julia set for the point you pick is the one the main view shows, and it is saved with your preset.
- **Lock Layout** (on by default) turns the view with the fractal's spiral as it zooms, so the dark areas hold their place on screen and the detail swirls out around them. Off, the view dives straight in and the whole layout turns instead.
- **Scale** (in the User section) zooms the whole view. Low values show the full set, higher values dive in.
- The zoom loops seamlessly, and the spin and zoom speed follow the music.

## Menu Options

A sidebar menu is hidden by default. Hover the left side of the screen and click the "menu" tab to open it, or press N. It can also pop out into its own window (M), which gives you an expanded view for tweaking in real time without covering the visuals: a column per global section, then one per layer in the stack, front first. There, **Add layer** opens the list over the columns, the handle in a layer's header drags its column to reorder the stack, and past four layers the columns scroll sideways.

The menu has two sections: Configuration and Presets.

### Configuration

Configuration is split into global sections that cut across layers and one section per layer. Most options change live. The exception is the Particle config (see below).

Each layer's header has its icon (in the layer's color while it is on, grey while it is off; click it to toggle the layer), opacity and a reset button. Double-click any slider to reset it, or use a section's reset button to restore the whole section to where it was when you loaded or last saved the preset. The Copy config button, or Ctrl+C (Cmd+C on a Mac), copies your current settings in the slim preset format.

#### User

Adjust your travel and perspective: Speed, Rotation, Scale and Sway. The camera pad shows where your steering currently points, and Reverse Lean flips which way the view and the logo lean as you steer.

#### Color

Pick a palette (or build your own from custom colors) for the particles and the fractal, then shape it: Range picks which part of the palette is used, Cycles repeats it, Phase shifts it, Saturation sets how strong the colors are, and Reverse and Hard Edge flip it or turn its blends into bands. Palette changes ease over the crossfade time.

#### Audio

Adjust how the visual detects beats from your microphone: Threshold and Ignore Time. In the pop-out, the Audio column also shows what the analysis hears: the Frequency HUD (the bands that can set off a beat, which you can switch on and off), the Beat HUD (beats, tempo and drum hits) and the Section HUD (the part of the song and how intense it is).

#### Effects

Preconfigured effects that change how the visuals respond to a beat. They can affect individual particles, layers of particles, or the whole scene.

| Effect | Description |
|--------|-------------|
| Kaleidoscope | Mirrors the whole picture: radial wedges around the center, or a horizontal or vertical mirror, with the wedge count and the slice it mirrors set from its dial. |
| Wob Wob | On each beat, pushes particles backward along the z-axis opposite to the direction of travel, producing a surging pulse toward and away from the camera. |
| Switcheroo | On each beat, regenerates the fractal orbit geometry for every other particle layer, causing sudden shape-shifts that alternate across layers. With the Golden orbit type it kicks the spiral arms to alternate sides instead, and they ease back. |
| Color Shift | On each beat, re-applies each layer's randomly assigned hue, flashing colors in sync with audio peaks. Colors are re-randomized whenever orbit parameters change. |
| Glow | Scales the bloom post-processing effect proportionally to audio peak energy, making the entire scene glow brighter on louder sounds. It also makes the Logo glow. |
| Cyclone | Splits particle layers into groups that rotate in alternating directions, creating a cyclone-like spin rather than uniform rotation. |
| Shockwave | Triggers a radial shockwave post-processing effect from the center of the scene whenever the audio peak exceeds a high threshold. |
| RGB Shift | Each beat throws red, green and blue copies of the picture out from it in three directions (red up, green and blue down to either side), further the harder the hit, the louder the music, the higher the Speed and toward the edges of the screen; they come back in and fade within half a second. Between beats the picture is untouched. |

**Auto** hands the kaleidoscope to the song: mirrors build up through a buildup, land big on a drop (with one shockwave as they land) and go away in a groove or a break, switching on the beat. Changing the kaleidoscope yourself turns Auto off.

#### Video

Choose which clips play and how they blend. Enabling, disabling or changing clips fades over the crossfade duration. **realtime** plays the live feed from a webcam or capture card in place of the clips: the browser asks for camera access the first time, a picker appears when more than one camera is plugged in (the choice is kept per browser, not in the preset), and turning it off brings back the clips that were on before. The camera turns off as soon as realtime is unselected or the layer is disabled. If the feed drops (a cable pulled, a capture card reset), the last frame stays up and it reconnects on its own once the camera is back. In the pop-out, the performance HUD (FPS, quality tier, video jumps per minute, smoothness and estimated audio-to-visual lag; click its title for the debugging rows) lives in this section.

#### Fractal

The Morph slider and the Shape pad, described above.

#### Orbit

Variables in the algorithm that generates each layer of particles. Adjust them live to create unique visual progressions.

**Type** (still in development: add `?flags=orbitTypes` to the address to try it) picks the shape the particles are placed in, each with a dot picture of it. The five knobs below are shared, but each type reads and names them its own way. Switching keeps the knobs both types name the same (Radius, Sharpness, Drift) and sets the others to the new type's defaults, and the old shape crossfades into the new one.

- **Hopalong**: Barry Martin's attractor, described below. Knob changes crossfade, and Switcheroo reshapes on the beat.
- **Golden**: a tunnel of golden spirals, its seeds turning the golden angle like a sunflower's. **Radius** is the opening in the middle, **Arms** the number of spiral arms (always a Fibonacci number, 1 to 55), **Sharpness** how exactly the particles follow the arms, **Seeds** how far they gather into dots along them, and **Drift** how far the turn is detuned from the golden angle (the arms curl, straighten into spokes, then turn the other way). Its knobs morph live, and Switcheroo kicks the arms to alternate sides on each beat, harder the faster you travel, before they ease back.

Cycles above 1 in the Color settings bands each layer of particles into that many palette colors.

The Hopalong orbit is generated by Barry Martin's algorithm, an iterative equation that produces fractal attractor patterns. Five parameters control the shape and character of the result:

| Parameter | Name | Description |
|-----------|------|-------------|
| A | Radius | Controls the overall size and spread of the attractor. Higher values expand the fractal outward. |
| B | Spread | Scales the x-axis contribution inside the fold function, affecting how densely or loosely the pattern is distributed. |
| C | Sharpness | Offsets the fold's inflection point. Low values produce soft, gradual transitions between arms; high values produce sharper, more defined edges. |
| D | Shift | Raises the baseline of the fold function uniformly each iteration, pulling more particles toward the center at higher values. |
| E | Drift | Biases which branch of the fold gets applied each iteration. At 0 the orbit is most symmetric; higher values favor one branch, gradually shifting the overall shape and density of the pattern. |

##### Particle

Sits inside the Orbit layer. Modify the particles and layers of particles: Size, Count, Layers, Levels and the sprite each particle uses. You can upload your own sprite when signed in, by picking a file or dropping it on the image picker. Changing settings here forces a re-render of the whole particle system.
*WARNING: Increasing values too much in this category can seriously impact performance and overload your GPU, causing the application to crash.*

The Count, Layers, Levels and Size sliders are painted green, yellow and red to show how heavy the combined load is (total particles, nudged up by size). Each slider's colors shift as the others change. Dragging past the red zone stops at its edge and asks you to confirm first. Thresholds live in `src/config/particleLoad.config.ts`.

#### Logo

Pick the logo's Type and image (or upload one), then set Size, Spin Speed (0 is still) and Shake. 3D gives it thickness, Lean tilts it toward where you steer, and the Logo pad (or dragging the logo itself) places it on screen. With Wob Wob on, it swells on each beat. The Type is Single (the logo alone), Zoom (an endless zoom into it) or a Bloom shape: Ring, Edge, Tree or Spiral, where every copy of the logo spawns smaller copies by the shape's rule, set by Copies, Shrink, Reach and Twist (Ring at 3 copies is a Sierpinski triangle). A bloom swells with the music, fully only on the biggest hits; with Cycle on it grows a generation per beat to fully grown, then back in a generation per beat. With Zoom, Spin Speed also twists the endless zoom into a spiral: each copy of the logo sits turned a little past the one around it, more the faster it spins, and the spiral stays seamless as it dives.

### Presets

Presets are saved visual setups, so anyone can jump straight into something good. They are grouped into packs, and some packs are premium: anyone can preview a premium preset for 15 seconds once a day, with its controls locked. Signed-in users can save their own presets and upload their own sprites and logos, and each account has a settings page for the crossfade duration, the frequency bands shown in the HUD, a personal logo and the quality tier (Auto by default, which steps down when frames run slow).

Dream is the free plan. The paid plans, Lucid and Third Eye, raise the limits on saved presets and uploads and unlock premium packs, every fractal, orbit and logo Type, and every effect on the people in the Video or around the logo. The free plan has some of each (of those effects Color, Glow and Third eye). The rest have a rainbow outline and can be previewed for 15 seconds once a day, and a preset that uses them plays in full for everyone.

Presets store bare values only, so older presets keep working as new options are added. Missing options fall back to the defaults, and out-of-range values are kept as saved rather than clamped. If the API is unreachable, the app shows the preset lists and presets it last loaded in this browser.

## Development

```sh
pnpm dev            # client (:3000) and API (:8080) together
pnpm build          # production build to public/app.js
pnpm lint
pnpm typecheck
pnpm test           # vitest, app and packages
pnpm seed           # seed the default preset into MongoDB
pnpm seed-packs     # seed packs into MongoDB
```

You need `MONGO_URI`, `CLERK_SECRET_KEY` and `CLERK_PUBLISHABLE_KEY` in `.env`. Billing also needs `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (see `docs/stripe-setup.md`); without them the Plan tab shows the tiers without buttons. See `CLAUDE.md` for the architecture and `docs/` for design notes.

## Credits and Resources

- **The idea behind the fractal layer**: the zoom into a Julia set, with a Mandelbrot inset to choose which Julia set you are looking at, comes from [Mandelbrot Maps by jmaio](https://jmaio.dev/mandelbrot-maps/#/m@-1.2537433,-0.3789756,14248274.52,0/j@0.4364131,-0.6468786,2000,0). Fractaleyez does its own thing with it: an audio-reactive endless dive, a path that morphs through famous shapes and layers composited with video, particles and a logo.
- **r/fractals** on Reddit, for the inspiration and endless supply of beautiful fractals.
- Barry Martin's Hopalong Orbits Visualizer by Iacopo Sassarini: http://iacopoapps.appspot.com/hopalongwebgl/
