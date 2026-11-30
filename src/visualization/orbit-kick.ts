/** How hard a beat kicks a smooth orbit type at full strength (the signed amount OrbitType.kick gets on the beat). */
export const KICK_DEPTH = 0.36

/** The final travel speed (Speed × the music's speed multiplier) at which a kick reaches full strength. */
export const KICK_FULL_SPEED = 24

/**
 * How strong a beat's kick is at a final travel speed (Speed × the music's speed multiplier): in proportion to it, full from KICK_FULL_SPEED
 * up and none when standing still, so a slow dive bends gently and a fast one hard.
 */
export const kickStrength = (finalSpeed: number): number => Math.min(1, Math.max(0, finalSpeed) / KICK_FULL_SPEED)
