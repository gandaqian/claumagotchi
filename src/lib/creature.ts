import type { Creature, Mood, MoodShift, PersonalityTraits, Stage } from "@/types";

// Egg stage retired (no art / no hatching animation). Creature starts as baby.
// Child stage retained server-side but maps to baby visually on the client
// until we add a dedicated child sprite.
export const STAGE_THRESHOLDS: Record<Stage, number> = {
  egg: 0,
  baby: 0,
  child: 100,
  teen: 300,
  adult: 800,
};

export function nextStage(totalInteractions: number): Stage {
  if (totalInteractions >= STAGE_THRESHOLDS.adult) return "adult";
  if (totalInteractions >= STAGE_THRESHOLDS.teen) return "teen";
  if (totalInteractions >= STAGE_THRESHOLDS.child) return "child";
  return "baby";
}

export function applyMoodShift(current: Mood, shift: MoodShift): Mood {
  switch (shift) {
    case "happier":
      return "happy";
    case "sadder":
      return "sad";
    case "more_excited":
      return "excited";
    case "more_anxious":
      return "anxious";
    case "more_chaotic":
      return "chaotic";
    case "none":
    default:
      return current;
  }
}

export function isAsleep(c: Creature): boolean {
  return c.energy <= 0 || (c.mood === "sleepy" && c.energy < 20);
}

export function shouldReflect(totalInteractions: number): boolean {
  return totalInteractions > 0 && totalInteractions % 30 === 0;
}

const TRAIT_KEYS: (keyof PersonalityTraits)[] = [
  "curious",
  "humorous",
  "philosophical",
  "chaotic",
  "affectionate",
];

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function applyPersonalityDeltas(
  current: PersonalityTraits,
  delta: Partial<PersonalityTraits>,
): PersonalityTraits {
  const out = { ...current };
  for (const k of TRAIT_KEYS) {
    const d = delta[k];
    if (typeof d === "number" && Number.isFinite(d)) {
      out[k] = clamp(current[k] + d, 0, 100);
    }
  }
  return out;
}
