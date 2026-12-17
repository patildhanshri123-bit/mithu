import {
  IDLE_BEHAVIORS,
  IDLE_TIMELINE_CONFIG,
  type IdleBehaviorConfig,
} from '../config';

export interface PickIdleBehaviorOptions {
  blinkAvailable?: boolean;
  rng?: () => number;
}

/**
 * Picks the next weighted idle behavior for Mithu based on elapsed learner silence:
 * - 0-20s: lively cheerful behaviors
 * - 20-45s: calmer, slower behaviors (more looking around & thinking)
 * Never picks the same behavior twice in a row, and skips fake_blink when no blink image exists.
 */
export function pickNextIdleBehavior(
  silenceMs: number,
  lastBehaviorName: string | null,
  opts?: PickIdleBehaviorOptions
): IdleBehaviorConfig | null {
  const rng = opts?.rng ?? Math.random;
  const isCalm = silenceMs >= IDLE_TIMELINE_CONFIG.livelyEndMs;
  const blinkAvailable = opts?.blinkAvailable ?? false;

  const eligible = IDLE_BEHAVIORS.filter((b) => {
    if (b.mood === 'always') return false;
    if (b.type === 'fake_blink' && !blinkAvailable) return false;
    const w = isCalm ? b.calmWeight : b.weight;
    return w > 0;
  });

  if (eligible.length === 0) return null;

  const nonRepeating =
    lastBehaviorName && eligible.length > 1
      ? eligible.filter((b) => b.name !== lastBehaviorName)
      : eligible;

  const pool = nonRepeating.length > 0 ? nonRepeating : eligible;
  const totalWeight = pool.reduce(
    (sum, b) => sum + (isCalm ? b.calmWeight : b.weight),
    0
  );
  if (totalWeight <= 0) return pool[0];

  let target = rng() * totalWeight;
  for (const item of pool) {
    target -= isCalm ? item.calmWeight : item.weight;
    if (target <= 0) return item;
  }
  return pool[pool.length - 1];
}

/**
 * Computes randomized delay (3 to 7 seconds) until the next idle behavior.
 */
export function getNextIdleDelayMs(
  silenceMs: number,
  rng: () => number = Math.random
): number {
  const isCalm = silenceMs >= IDLE_TIMELINE_CONFIG.livelyEndMs;
  const min = isCalm
    ? IDLE_TIMELINE_CONFIG.calmIntervalMinMs
    : IDLE_TIMELINE_CONFIG.intervalMinMs;
  const max = isCalm
    ? IDLE_TIMELINE_CONFIG.calmIntervalMaxMs
    : IDLE_TIMELINE_CONFIG.intervalMaxMs;
  return Math.round(min + rng() * (max - min));
}

/**
 * Adds organic timing jitter (+/- 12%) and calmer pacing after 20s of silence.
 * Pose swaps stay within 1,000 - 2,500 ms.
 */
export function computeBehaviorDurationMs(
  behavior: IdleBehaviorConfig,
  silenceMs: number,
  rng: () => number = Math.random
): number {
  if (behavior.type === 'fake_blink') {
    return behavior.duration;
  }
  const isCalm = silenceMs >= IDLE_TIMELINE_CONFIG.livelyEndMs;
  const calmScale = isCalm ? 1.2 : 1;
  const jitter = 0.88 + rng() * 0.24; // 0.88 .. 1.12
  const raw = Math.round(behavior.duration * calmScale * jitter);
  if (behavior.type === 'pose_swap') {
    return Math.max(1000, Math.min(2500, raw));
  }
  return raw;
}
