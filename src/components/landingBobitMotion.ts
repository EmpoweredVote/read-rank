import { CFG } from '@empoweredvote/ev-ui/bobit';
import type { Animation, Cfg, Pose } from '@empoweredvote/ev-ui/bobit';

/** What the landing Bobit does on each of the three "How it works" steps. */
export interface StepMotion {
  x: number;
  /** CSS custom property holding this step's color. */
  color: string;
  pose: (A: Record<string, Animation>, t: number) => Pose;
  book?: string;
  board?: boolean;
}

function wave(t: number, hz: number) { return Math.sin(t * hz * Math.PI * 2); }

export const MOTION: StepMotion[] = [
  { x: 0.3, color: '--text-link', pose: (A, t) => A.greet.frame(t) },
  {
    x: 0.62, color: '--color-ev-yellow', book: '--text-link',
    pose: (A, t) => {
      const p = A.present.frame(t), r = A.read.frame(t);
      return { ...p, lean: 2, hunch: -10, headTilt: r.headTilt, bob: r.bob,
        armRU: r.armRU, armRF: r.armRF, armLU: r.armLU, armLF: r.armLF };
    },
  },
  {
    x: 0.36, color: '--color-ev-coral', board: true,
    // Ranking board held out to the side at shoulder height.
    pose: (A, t) => ({ ...A.present.frame(t),
      armRU: 62 + wave(t, 0.6) * 3, armRF: 150 + wave(t, 0.6) * 4,
      headTilt: -12 + wave(t, 0.3) * 3, bob: 1 + wave(t, 0.9) * 1.5 }),
  },
];

/** Each step's still pose time (s) under reduced motion; at 2.0 the board is fully ranked.
 *  From the ev-ui still-pose contact sheet (provisional until the product owner confirms it). */
export const STILL_T = [1.09, 0.9, 2.0];

/** A slightly thinner Bobit than the engine's default. */
export const BOBIT_CFG: Cfg = { ...CFG, R: 28, torsoW: 21, neckW: 19, armW: 10.5, legW: 12.5 };

/** Seconds on each step, walking speed (px/s), hop length (s). */
export const HOLD = 3.5, SPEED = 130, HOP = 0.38;
