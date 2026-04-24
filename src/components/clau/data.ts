// Shared data + helpers for the Claumagotchi UI.
// Ported from the design prototype's shared.jsx.

import type { ReactionFace } from "@/types";

export const CLAU = {
  orange: "#E8753B",
  orangeLo: "#F4A77A",
  orangeHi: "#D15A1E",
  peach: "#FFD9B8",
  cream: "#FFF3E6",
  inkWarm: "#2A1D14",
  inkMid: "#5A4334",
  paper: "#FBF7F1",
  lcd: "#b8c48a",
  lcdDeep: "#7a8556",
  lcdInk: "#2e3a1f",
} as const;

export type FaceKey =
  | "content"
  | "joyful"
  | "affectionate"
  | "hungry"
  | "tired"
  | "sad"
  | "sleeping";

export type MoodKey =
  | "content"
  | "joyful"
  | "affectionate"
  | "hungry"
  | "tired"
  | "sad"
  | "sleeping"
  | "bored"
  | "curious"
  | "feral"
  | "thoughtful"
  | "vibing"
  | "smug"
  | "melancholy"
  | "plotting"
  | "dissociating"
  | "cozy"
  | "cranky";

export interface MoodMeta {
  face: FaceKey;
  label: string;
  vibe: string;
}

export const MOODS: Record<MoodKey, MoodMeta> = {
  content:      { face: "content",      label: "content",      vibe: "#d98a3e" },
  joyful:       { face: "joyful",       label: "gleeful",      vibe: "#ffc03b" },
  affectionate: { face: "affectionate", label: "in love",      vibe: "#ff8a9f" },
  hungry:       { face: "hungry",       label: "starving",     vibe: "#c44e12" },
  tired:        { face: "tired",        label: "low battery",  vibe: "#8a6334" },
  sad:          { face: "sad",          label: "unwell",       vibe: "#6b4a8a" },
  sleeping:     { face: "sleeping",     label: "asleep",       vibe: "#4a4a6b" },
  bored:        { face: "tired",        label: "bored",        vibe: "#8a7a5a" },
  curious:      { face: "content",      label: "curious",      vibe: "#6fb05a" },
  feral:        { face: "hungry",       label: "feral",        vibe: "#b8410e" },
  thoughtful:   { face: "content",      label: "thinking",     vibe: "#5a7a8a" },
  vibing:       { face: "affectionate", label: "vibing",       vibe: "#e8a35b" },
  smug:         { face: "content",      label: "smug",         vibe: "#d98a3e" },
  melancholy:   { face: "sad",          label: "melancholy",   vibe: "#8a6b9a" },
  plotting:     { face: "hungry",       label: "plotting",     vibe: "#5a3a3a" },
  dissociating: { face: "tired",        label: "dissociating", vibe: "#6a6a7a" },
  cozy:         { face: "affectionate", label: "cozy",         vibe: "#e8b35b" },
  cranky:       { face: "sad",          label: "cranky",       vibe: "#a04a2a" },
};

export const MOOD_KEYS = Object.keys(MOODS) as MoodKey[];

// Assign consistent pastel colors to viewer names (stable hash).
export function viewerColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `oklch(0.78 0.09 ${h})`;
}

// Pick a body-level animation for expressive moods.
// Runs on the OUTER wrapper in PixelSprite. The inner wrapper always runs
// clau-breathe as a baseline so breath composites with every mood.
export function moodBodyAnim(mood: MoodKey): string | undefined {
  switch (mood) {
    case "joyful":       return "clau-hop 900ms ease-in-out infinite";
    case "feral":        return "clau-shiver .22s ease-in-out infinite";
    case "cranky":       return "clau-shiver .45s ease-in-out infinite";
    case "vibing":       return "clau-groove 1.2s ease-in-out infinite";
    case "cozy":         return "clau-nod-cozy 2.4s ease-in-out infinite";
    case "affectionate": return "clau-puff 1.6s ease-in-out infinite";
    case "sad":          return "clau-nod-sad 3.2s ease-in-out infinite";
    case "melancholy":   return "clau-drift-melancholy 4s ease-in-out infinite";
    case "dissociating": return "clau-dissoc 2.8s ease-in-out infinite";
    case "smug":         return "clau-smug 2.4s ease-in-out infinite";
    case "plotting":     return "clau-wobble 1.6s ease-in-out infinite";
    // Bored: yawn-on-loop — most of the cycle is still, with rare jaw drops.
    case "bored":        return "clau-bored-yawn 8s ease-in-out infinite";
    // Thoughtful: slow contemplative tilt — distinct from idle-fidget's
    // weight-shifts. Reads as "considering...".
    case "thoughtful":   return "clau-thoughtful-tilt 5s ease-in-out infinite";
    // Curious: long still stretches punctuated by quick darts — alert pulse.
    case "curious":      return "clau-curious-peek 7s ease-in-out infinite";
    case "sleeping":     return undefined;
    // Tired sits still on the outer layer — fall-through to idle-fidget would
    // give it an energetic side-shift that contradicts the "low battery" vibe.
    // The slow inner breath (3800ms) is enough motion to keep it alive-looking.
    case "tired":        return undefined;
    // Default: idle fidget on the outer layer (breath runs on inner always)
    default:             return "clau-idle-fidget 6s ease-in-out infinite";
  }
}

// For each mood, a small pool of face variants the sub-emotion cycler picks
// from. This is how the creature "always feels something" — even while idling
// in one mood, its face drifts across these variants every 12-30s so it never
// looks frozen. Variants chosen to fit each mood's emotional character.
// Bias AWAY from "soft" in most moods — a resting face that's distinctly
// content / joyful / feral / etc. reads as personality, while "soft" is
// ambiguous. "soft" stays in the pool for brief neutral beats between
// emotional ones, but it's no longer the dominant pick in any mood except
// sleeping. Each mood here reads like a micro-monologue the face is having.
export const MOOD_FACES: Record<MoodKey, ReactionFace[]> = {
  content:      ["smile", "wink_l", "smile", "soft", "wink_r"],
  joyful:       ["starry", "smile", "wide", "starry", "smile"],
  affectionate: ["smile", "blush", "starry", "wink_l", "blush"],
  hungry:       ["wide", "frown", "squint", "frown"],
  tired:        ["squint", "squint", "soft"],
  sad:          ["frown", "tear", "frown", "tear"],
  sleeping:     ["soft"],
  bored:        ["squint", "unamused", "scrunch", "soft"],
  // Curious peers and squints — winking reads as flirty, not inquisitive.
  curious:      ["wide", "squint", "wide", "soft"],
  // Feral pinned to squint with one wide beat for a startled flash —
  // alternating squint/wide every cycle made the face flicker, not feral.
  feral:        ["squint", "squint", "wide", "squint"],
  thoughtful:   ["squint", "swirl", "squint", "soft"],
  // Vibing keeps a single wink direction so the cycler doesn't toggle
  // wink_l ↔ wink_r and look like a twitch.
  vibing:       ["smile", "starry", "smile", "wink_r"],
  // Smug works better with squint half-lids than an open wink. Add unamused
  // for the dry "really?" beat.
  smug:         ["squint", "unamused", "wink_r", "smile"],
  melancholy:   ["tear", "frown", "tear", "soft"],
  // Plotting trades the playful wink_r for frown — sinister lip curl reads
  // as scheming, not flirty.
  plotting:     ["squint", "swirl", "frown", "squint"],
  dissociating: ["swirl", "swirl", "soft"],
  cozy:         ["smile", "blush", "wink_l", "soft"],
  cranky:       ["squint", "scrunch", "frown", "unamused"],
};

// Per-mood static posture — a transform applied on an outer-OUTER wrapper
// above the looping mood animation. This is what makes tired vs joyful
// read differently in silhouette (joyful stands tall, tired slumps).
// Intentionally small deltas — posture should feel like body language,
// not pose-swapping. Combined with moodBodyAnim they give each mood a
// recognizable rest shape.
export interface MoodPosture {
  translateY: number; // px
  translateX: number; // px
  rotate: number;     // deg
  scaleX: number;
  scaleY: number;
  filter?: string;
  opacity?: number;
}

export function moodPosture(mood: MoodKey): MoodPosture {
  switch (mood) {
    case "joyful":       return { translateY: -5, translateX: 0, rotate:  0, scaleX: 0.97, scaleY: 1.05 };
    case "tired":        return { translateY:  4, translateX: 0, rotate: -1, scaleX: 1.00, scaleY: 0.96 };
    case "feral":        return { translateY:  1, translateX: 0, rotate: -3, scaleX: 1.04, scaleY: 1.00 };
    case "melancholy":   return { translateY:  3, translateX: 0, rotate:  2, scaleX: 1.00, scaleY: 0.98 };
    // Posture rotate is 0 — clau-smug already provides the asymmetric lean
    // via its own keyframe. Stacking a posture rotate on top would compound
    // with the keyframe and dilute the lean (was netting +1deg, not +3deg).
    case "smug":         return { translateY: -1, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 1.00 };
    case "plotting":     return { translateY:  0, translateX: 3, rotate:  4, scaleX: 1.00, scaleY: 1.00 };
    case "dissociating": return { translateY:  0, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 1.00, filter: "blur(0.6px)", opacity: 0.85 };
    case "cozy":         return { translateY:  1, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 0.97 };
    case "sad":          return { translateY:  3, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 0.97 };
    case "cranky":       return { translateY:  1, translateX: 0, rotate: -2, scaleX: 1.02, scaleY: 0.98 };
    case "hungry":       return { translateY:  2, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 0.97 };
    case "bored":        return { translateY:  2, translateX: 0, rotate:  1, scaleX: 1.00, scaleY: 0.97 };
    case "curious":      return { translateY: -1, translateX: 0, rotate: -1, scaleX: 1.00, scaleY: 1.01 };
    case "thoughtful":   return { translateY:  0, translateX: 0, rotate:  2, scaleX: 1.00, scaleY: 1.00 };
    case "vibing":       return { translateY: -1, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 1.00 };
    case "affectionate": return { translateY:  0, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 1.01 };
    case "sleeping":     return { translateY:  6, translateX: 0, rotate: -2, scaleX: 1.04, scaleY: 0.92 };
    case "content":
    default:             return { translateY:  0, translateX: 0, rotate:  0, scaleX: 1.00, scaleY: 1.00 };
  }
}

// Breath duration per mood — fast when anxious/feral, slow when tired/sleeping.
// Applied to the inner body layer via a CSS custom property (--clau-breath-ms).
export function moodBreathMs(mood: MoodKey): number {
  switch (mood) {
    case "feral":        return 900;   // panting
    case "cranky":       return 1100;
    case "hungry":       return 1400;
    case "curious":      return 1700;
    case "joyful":       return 900;   // hop-squash handles this but keep for symmetry
    case "affectionate": return 2000;
    case "vibing":       return 1800;
    case "smug":         return 2400;
    case "plotting":     return 2200;
    case "content":      return 2200;
    case "bored":        return 2800;
    case "thoughtful":   return 2800;
    case "cozy":         return 3000;
    case "melancholy":   return 3400;
    case "sad":          return 3400;
    case "tired":        return 3800;
    case "dissociating": return 4200;
    case "sleeping":     return 4500;
    default:             return 2200;
  }
}

// Ear-twitch period per mood — faster = more alert/anxious.
// Applied via --clau-ear-ms custom property on the ear layer.
export function moodEarTwitchMs(mood: MoodKey): number {
  switch (mood) {
    case "feral":        return 1200;
    case "cranky":       return 1600;
    case "curious":      return 2400;
    case "hungry":       return 2800;
    case "plotting":     return 2600;
    case "joyful":       return 3200;
    case "vibing":       return 3800;
    case "affectionate": return 4400;
    case "thoughtful":   return 4800;
    case "smug":         return 5000;
    case "content":      return 5500;
    case "cozy":         return 6500;
    case "melancholy":   return 7500;
    case "sad":          return 8000;
    case "bored":        return 8500;
    case "tired":        return 9500;
    case "dissociating": return 10000;
    case "sleeping":     return 20000; // practically off
    default:             return 5500;
  }
}

