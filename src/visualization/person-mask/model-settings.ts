// How the people model is run, by the app's worker and by scripts/clip-outlines.js alike.

/** The side of the square the model takes a frame as, in pixels. */
export const INPUT_SIZE = 312
/** How sure the model must be that it sees a person (docs/prd/people-regions.md, Model). */
export const CUTOFF = 0.3
