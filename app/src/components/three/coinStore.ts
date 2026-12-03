/**
 * Mutable state shared by the landing sections and the WebGL coin stage.
 * Sections write; the stage reads it once per frame. Kept outside React so
 * per-frame updates never trigger renders.
 */
export const coinStore = {
  /** Category whose art is on the coin. */
  skin: 0,
  /** Extra spin (deg) played on category changes in the hero. */
  heroSpin: 0,
  /** Flip angle (deg) set by the pinned "how it works" steps. */
  howFlip: 0,
  /** Extra spin (deg) through the ticket storm. */
  stormSpin: 0,
  /** Pointer tilt over the landing card, each in [-0.5, 0.5]. */
  tiltX: 0,
  tiltY: 0,
  /** Squash on click, [sx, sy]. */
  squash: [1, 1] as [number, number],
  /** Set false to hide the coin entirely (e.g. intro overlay). */
  visible: true,
};

export type CoinStore = typeof coinStore;
