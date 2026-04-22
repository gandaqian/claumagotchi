import type { Creature, Mood, MoodShift, Stage } from "@/types";

export const STAGE_THRESHOLDS: Record<Stage, number> = {
  egg: 0,
  baby: 20,
  child: 100,
  teen: 300,
  adult: 800,
};

export function nextStage(totalInteractions: number): Stage {
  if (totalInteractions >= STAGE_THRESHOLDS.adult) return "adult";
  if (totalInteractions >= STAGE_THRESHOLDS.teen) return "teen";
  if (totalInteractions >= STAGE_THRESHOLDS.child) return "child";
  if (totalInteractions >= STAGE_THRESHOLDS.baby) return "baby";
  return "egg";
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
