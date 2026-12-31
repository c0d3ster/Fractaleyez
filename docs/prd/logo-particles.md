# PRD: Particles Logo Type

Status: draft, 2026-12-31. Owner: Dakota. This holds what is decided so far. Knobs and milestones still need writing before any work starts.
Inputs: `src/config/logo.config.ts` (the logo Types), `docs/prd/people-effects.md` (Disperse on the logo)

## Summary

A logo Type, next to Single, Zoom, Ring, Edge, Tree and Spiral, that draws the logo out of thousands of small glowing dots. Each dot sits where a pixel of the image is and carries its color, so from a distance it reads as the logo. The dots can be pushed away and spring back.

## What people see

- **At rest:** the logo in dots, with a slight shimmer.
- **On a beat:** the dots are kicked outward and spring back, harder on louder hits.
- **On a drop:** they blow fully apart, then reform.

## How it differs from what exists

- **Disperse** (the logo's outline effect) breaks a solid logo into sharp pieces of its picture on a hit. Here the logo is made of dots all the time.
- **The Orbit layer** is where the particle look lives today. A dotted logo sits in that style, so the two read as one scene.

## How it draws

- The dots' home positions and colors come from the logo's image, sampled once when it loads (opaque pixels only), the way the logo's walls are traced.
- The spring and the kick run in the vertex shader from a few uniforms (kick strength, time since the kick, a seed per dot), so CPU cost does not grow with the dot count.
- It works with any uploaded logo, since it only needs the image.

## Reference

Canvas UI's Particle Object (`canvasui.dev`, checked 2026-12-31) rebuilds a model, SVG or image from particles that flee the cursor and spring home, with a curl so they spiral, damping and an idle shimmer. It draws in its own canvas and reacts to the mouse, not to sound, so it is read for the method and the Type is written in the logo layer. MIT with a Commons Clause.

## Open questions

1. How 3D, Lean, Spin and Shake apply to it, and whether the outline effects (Contours, Shockwave, Glow, Disperse) stay available on this Type.
2. The dot count per quality tier, and whether dot size follows the logo's Size.
3. The four Shape knobs every logo Type shares, and what each means here.
4. Whether it is free or Lucid (`docs/prd/monetization.md`).
