// Shared motion timing, matching the CSS --ease-out token: quick and ease-out.
export const EASE = [0.16, 1, 0.3, 1] as const;

export const DUR = {
  fast: 0.15,
  base: 0.22,
  slow: 0.3,
} as const;

/** Fade and slide up slightly: used for page and panel swaps. */
export const fadeUp = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: DUR.base, ease: EASE },
} as const;
