import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";

/** Must match --grid-size in styles.css (the background grid's cell size). */
const CELL_PX = 32;
/** How many lights are on the move at once. */
const COUNT = 7;
/** Start after the hero and list have animated in. */
const START_DELAY_MS = 2500;
/** After the start, the lights begin one by one over this many seconds. */
const STAGGER_S = 6;

type LightConfig = {
  id: number;
  x: number; // px from the left: always on a vertical grid line
  length: number; // px, the streak's length
  duration: number; // s, top to bottom
  delay: number; // s, before this run starts
};

let nextId = 0;

function pickConfig(delay: number): LightConfig {
  const columns = Math.max(2, Math.floor(window.innerWidth / CELL_PX));
  const column = 1 + Math.floor(Math.random() * (columns - 1));
  return {
    id: nextId++,
    // The grid is drawn with background-position -1px, so lines sit at k*32 - 1.
    x: column * CELL_PX - 1,
    length: 40 + Math.random() * 50,
    duration: 5 + Math.random() * 4,
    delay,
  };
}

/**
 * Small lights falling down the background grid's vertical lines. Starts after
 * a delay, each light on its own random line and speed, reappearing elsewhere
 * after each run. Purely decorative: behind everything, ignores the pointer,
 * and is not rendered at all with reduced motion.
 */
export function GridLights() {
  const reduce = useReducedMotion();
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (reduce) return;
    const t = setTimeout(() => setOn(true), START_DELAY_MS);
    return () => clearTimeout(t);
  }, [reduce]);

  if (reduce || !on) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      {Array.from({ length: COUNT }, (_, i) => (
        <Light key={i} firstDelay={(i / COUNT) * STAGGER_S} />
      ))}
    </div>
  );
}

function Light({ firstDelay }: { firstDelay: number }) {
  const [cfg, setCfg] = useState(() => pickConfig(firstDelay));

  return (
    <span
      // A new key restarts the CSS animation from the top for each run.
      key={cfg.id}
      className="grid-light"
      style={{
        left: cfg.x,
        height: cfg.length,
        animationDuration: `${cfg.duration}s`,
        animationDelay: `${cfg.delay}s`,
      }}
      onAnimationEnd={() => setCfg(pickConfig(1 + Math.random() * 3))}
    />
  );
}
