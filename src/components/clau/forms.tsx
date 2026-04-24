// Creature forms — each inspired by a real animal. All share the same
// palette + face system so personality reads across sprites.
// Ported from the design prototype's forms.jsx.

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { FaceKey, MoodKey } from "./data";
import { moodBodyAnim, moodPosture, moodBreathMs, moodEarTwitchMs } from "./data";
import type { ActionKind } from "./overlays";
import type { ReactionBody, ReactionFace } from "@/types";

// Map a one-shot LLM reaction body to a short, non-infinite keyframe.
// Unlike actionBodyAnim (which loops for the action's duration), reactions are
// brief gestures that play once and get out of the way so the creature can
// return to its mood anim. Every entry MUST terminate (1-2 iterations, no
// infinite loops) — the client pins this anim for ~1.5s and expects it to end
// cleanly.
export function reactionBodyAnim(body: ReactionBody): string | undefined {
  switch (body) {
    case "hop":     return "clau-reaction-hop 800ms ease-in-out 1";
    case "lean_in": return "clau-body-lean-up 700ms ease-in-out";
    case "bow":     return "clau-body-bow 750ms ease-out";
    case "spin":    return "clau-spin 900ms linear";
    case "shiver":  return "clau-shiver 260ms ease-in-out 4";
    case "wiggle":  return "clau-body-shimmy 320ms ease-in-out 3";
    case "nuzzle":  return "clau-body-nuzzle 900ms ease-in-out";
  }
}

// Map an in-progress action to a body-level keyframe. When present, this
// REPLACES the mood's outer anim so the creature actually responds to what's
// happening to it (chews during /feed, leans into hand during /pet, etc.).
export function actionBodyAnim(kind: ActionKind): string | undefined {
  switch (kind) {
    // feed: 200ms pre-roll body-bow lean, then chew loop t=800ms..2500ms
    // (chew runs 4 iterations × 420ms = 1680ms inside that window).
    case "feed":  return "clau-body-bow 250ms ease-out 0ms 1, clau-body-chew 420ms ease-in-out 800ms 4";
    // play: shimmy synced to ball bounce period (350ms × 4 = 1400ms loop) so
    // creature anticipates each landing. Starts after the ball-drop (400ms).
    case "play":  return "clau-body-shimmy 350ms ease-in-out 400ms infinite";
    // pet: nuzzle into hand twice during the slow-pat phase (matches .85s × 2).
    case "pet":   return "clau-body-nuzzle 850ms ease-in-out 700ms 2, clau-pat-contact 450ms ease-in-out 1300ms 1";
    case "clean": return "clau-body-shimmy 350ms ease-in-out infinite";
    // train: listen tilt on each letter beat; nod on the final "!" snap.
    case "train": return "clau-body-listen 250ms ease-in-out 0ms 4, clau-body-bow 400ms ease-out 750ms 1";
    case "walk":  return "clau-body-walk 600ms ease-in-out infinite";
    // sleep: one-shot settle into a slumped sleep posture.
    case "sleep": return "clau-sleep-settle 1.5s ease-out forwards";
    // wake: startle hard up front, then a yawn-stretch settle (clau-body-bow rises).
    case "wake":  return "clau-body-startle 180ms ease-in-out 3, clau-body-bow 600ms ease-out 540ms 1";
    case "chat":  return "clau-body-listen 1.2s ease-in-out infinite";
  }
}

export type FormKey = "claumagotchi";

interface FormDef {
  name: FormKey;
  label: string;
  subtitle: string;
  // Number of top rows that are "ears/antennae" — these render on their own
  // layer with clau-ear-twitch. Axolotl has no ears so it's 0.
  earRows: number;
  pixel: (face: FaceKey, frame: number) => string[];
}

const PIXEL_COLORS: Record<string, string> = {
  O: "#E8753B",
  d: "#C44E12",
  c: "#8A2E05",
  l: "#FFD9B8",
  e: "#1a1008",
  w: "#FFF3E6",
  p: "#ff8a9f",
  m: "#1a1008",
  "~": "#1a1008",
  // Face-patch chars — applied by FACE_PATCHES to override eye pixels per
  // ReactionFace. All dark variants inherit the eye palette (#1a1008) so the
  // override is shape-level, not color-level, except where a color swap is
  // deliberately expressive (starry → yellow, tear → pale blue, swirl → lilac).
  "*": "#ffd93b",
  "-": "#1a1008",
  "@": "#1a1008",
  "%": "#8a6b9a",
  T: "#aee4ff",
  v: "#1a1008",
};

// Eye positions per form. Used by face patches to swap eye pixels or place
// nearby decorations (tears, cheek highlights).
const FORM_EYE_POSITIONS: Record<FormKey, { row: number; leftCol: number; rightCol: number }> = {
  claumagotchi: { row: 6, leftCol: 3, rightCol: 8 },
};

// Char each form uses to "close" (blink/sleep) the eye — matches the
// surrounding face color so the eye disappears into the skin.
const FORM_CLOSED_EYE: Record<FormKey, string> = {
  claumagotchi: "O",
};

// Mouth position per form — where to draw the lip-sync open-mouth cell when
// the creature is speaking. Tuned to each form's face proportions so the
// "beep beep" mouth sits naturally under the eyes.
const FORM_MOUTH_POS: Record<FormKey, { row: number; col: number }> = {
  claumagotchi: { row: 7, col: 5 },
};

// Row each form's mouth lives on. Used by smile/frown to paint a mouth curve.
// Some forms have no explicit mouth in the base grid — we paint onto the
// nearest face row; setChar bails safely on "." cells.
const FORM_MOUTH_ROW: Record<FormKey, number> = {
  claumagotchi: 7,
};

// Replace a single char in a grid row. Keeps string length identical (12 cols).
function setChar(row: string, col: number, ch: string): string {
  if (col < 0 || col >= row.length) return row;
  return row.slice(0, col) + ch + row.slice(col + 1);
}

// Apply a ReactionFace overlay to an already-generated 12×12 grid. `soft` is
// the no-op default. Each non-soft variant paints multiple cells so the
// expression is readable at a glance — single-pixel swaps are too subtle on
// a 12×12 face to register as emotion.
// We do NOT touch eye cells during an active blink (frame === 1) so the blink
// driver always wins; the variant resumes after blink.
function applyFacePatch(
  grid: string[],
  form: FormKey,
  variant: ReactionFace,
  blinkActive: boolean,
): string[] {
  if (variant === "soft") return grid;
  const pos = FORM_EYE_POSITIONS[form];
  const closed = FORM_CLOSED_EYE[form];
  const out = grid.slice();
  const eyeRow = out[pos.row];
  if (!eyeRow) return grid;

  // Only touch eye cells when the blink driver isn't actively closing them.
  const touchEyes = !blinkActive;
  // Helpers for multi-cell patches. Safe no-op if the row/col is out of grid.
  const patch = (row: number, col: number, ch: string) => {
    const r = out[row];
    if (!r) return;
    if (col < 0 || col >= r.length) return;
    // Don't paint into empty (transparent) cells — would float outside the body.
    if (r[col] === ".") return;
    out[row] = setChar(r, col, ch);
  };
  const patchOverwrite = (row: number, col: number, ch: string) => {
    // Like patch() but allows overwriting empty cells (for particles that
    // should extend beyond the silhouette — tears, sparkles).
    const r = out[row];
    if (!r) return;
    if (col < 0 || col >= r.length) return;
    out[row] = setChar(r, col, ch);
  };

  switch (variant) {
    case "starry": {
      // Big yellow eyes + twinkle dots above each eye. Reads as "!!!".
      if (!touchEyes) return out;
      let r = eyeRow;
      r = setChar(r, pos.leftCol, "*");
      r = setChar(r, pos.rightCol, "*");
      out[pos.row] = r;
      // Twinkles above — paint into the eye row minus one, outside eye cols.
      patch(pos.row - 1, pos.leftCol - 1, "*");
      patch(pos.row - 1, pos.rightCol + 1, "*");
      return out;
    }
    case "wink_l": {
      if (!touchEyes) return out;
      out[pos.row] = setChar(eyeRow, pos.leftCol, closed);
      // Eyelash crease above the closed eye — small dark pixel.
      patch(pos.row - 1, pos.leftCol, "e");
      return out;
    }
    case "wink_r": {
      if (!touchEyes) return out;
      out[pos.row] = setChar(eyeRow, pos.rightCol, closed);
      patch(pos.row - 1, pos.rightCol, "e");
      return out;
    }
    case "squint": {
      // Long horizontal slits — 3 cells wide per eye. Reads as "—  —".
      if (!touchEyes) return out;
      let r = eyeRow;
      r = setChar(r, pos.leftCol - 1, "-");
      r = setChar(r, pos.leftCol, "-");
      r = setChar(r, pos.leftCol + 1, "-");
      r = setChar(r, pos.rightCol - 1, "-");
      r = setChar(r, pos.rightCol, "-");
      r = setChar(r, pos.rightCol + 1, "-");
      out[pos.row] = r;
      return out;
    }
    case "wide": {
      // Eyes grow horizontally to 3 cells wide — saucer pupils, reads as shock.
      // Stays on the eye row only so the second pupil row doesn't bleed into
      // the cream belly (which would read as low-face pupils, not big eyes).
      if (!touchEyes) return out;
      let r = eyeRow;
      r = setChar(r, pos.leftCol - 1, "@");
      r = setChar(r, pos.leftCol, "@");
      r = setChar(r, pos.leftCol + 1, "@");
      r = setChar(r, pos.rightCol - 1, "@");
      r = setChar(r, pos.rightCol, "@");
      r = setChar(r, pos.rightCol + 1, "@");
      out[pos.row] = r;
      return out;
    }
    case "swirl": {
      // Lilac dizzy eyes PLUS secondary swirl pixels offset diagonally.
      if (!touchEyes) return out;
      let r = eyeRow;
      r = setChar(r, pos.leftCol, "%");
      r = setChar(r, pos.rightCol, "%");
      out[pos.row] = r;
      patch(pos.row + 1, pos.leftCol - 1, "%");
      patch(pos.row + 1, pos.rightCol + 1, "%");
      return out;
    }
    case "tear": {
      // Two-streak full cry: tear streaks run from each eye downward.
      // Start at the eye row itself (replacing the dark eye pixel with the
      // pale-blue tear color) so the streak originates from the eye, not
      // floating below it inside the cream belly.
      if (touchEyes) {
        let r = eyeRow;
        r = setChar(r, pos.leftCol, "T");
        r = setChar(r, pos.rightCol, "T");
        out[pos.row] = r;
      }
      patchOverwrite(pos.row + 1, pos.leftCol, "T");
      patchOverwrite(pos.row + 1, pos.rightCol, "T");
      return out;
    }
    case "smile": {
      // Cheeks on the eye row, lateral to eyes (cols leftCol-1 / rightCol+1
      // are body orange, not shading); mouth on belly row. Two separate rows
      // so the cheeks don't merge with the mouth arc into one pink stripe.
      // Pink-on-orange has slightly less contrast than pink-on-cream but is
      // still readable, and the row separation reads as cheeks-then-mouth
      // instead of one wide blush band.
      const mouthRow = FORM_MOUTH_ROW[form];
      patch(pos.row, pos.leftCol - 1, "p");
      patch(pos.row, pos.rightCol + 1, "p");
      patch(mouthRow, 4, "p");
      patch(mouthRow, 5, "p");
      patch(mouthRow, 6, "p");
      patch(mouthRow, 7, "p");
      return out;
    }
    case "scrunch": {
      // Disgust: thick brow above each eye + eyes pressed to vertical slits.
      // The brow pixels (one row above each eye) plus the narrowed eye chars
      // distinguish this from `squint` which has no brow pressure.
      if (!touchEyes) return out;
      let r = eyeRow;
      r = setChar(r, pos.leftCol, "v");
      r = setChar(r, pos.rightCol, "v");
      out[pos.row] = r;
      patch(pos.row - 1, pos.leftCol, "e");
      patch(pos.row - 1, pos.rightCol, "e");
      return out;
    }
    case "blush": {
      // Shy / flustered: pink cheeks below the eyes, NO mouth arc. The
      // absence of a smile differentiates it from `smile` — same pink dots
      // but the lack of mouth pink reads as bashful, not happy.
      patch(pos.row + 1, pos.leftCol - 1, "p");
      patch(pos.row + 1, pos.rightCol + 1, "p");
      return out;
    }
    case "unamused": {
      // Deadpan: eyes become flat lids (horizontal dash) with tiny pupil
      // dots in the row below, plus a 2-pixel flat mouth dash. Reads as
      // "really?" — distinct from squint (no mouth) and frown (curved).
      if (!touchEyes) return out;
      let r = eyeRow;
      r = setChar(r, pos.leftCol, "-");
      r = setChar(r, pos.rightCol, "-");
      out[pos.row] = r;
      patch(pos.row + 1, pos.leftCol, "e");
      patch(pos.row + 1, pos.rightCol, "e");
      const mouthRow = FORM_MOUTH_ROW[form];
      patch(mouthRow, 5, "-");
      patch(mouthRow, 6, "-");
      return out;
    }
    case "frown": {
      // Droopy eyes (drop one row) PLUS a dark downward-curved mouth.
      // 4-pixel mouth arc at mouthRow+1 reads clearly as sad/pouty.
      if (!touchEyes) return out;
      const belowRow = out[pos.row + 1];
      if (!belowRow) return out;
      let top = eyeRow;
      top = setChar(top, pos.leftCol, closed);
      top = setChar(top, pos.rightCol, closed);
      out[pos.row] = top;
      let bot = belowRow;
      bot = setChar(bot, pos.leftCol, "e");
      bot = setChar(bot, pos.rightCol, "e");
      out[pos.row + 1] = bot;
      const mouthRow = FORM_MOUTH_ROW[form];
      // Downturned mouth — 4 dark pixels one row below the natural mouth
      patch(mouthRow + 1, 4, "e");
      patch(mouthRow + 1, 5, "e");
      patch(mouthRow + 1, 6, "e");
      patch(mouthRow + 1, 7, "e");
      return out;
    }
  }
}

const ClaumagotchiForm: FormDef = {
  name: "claumagotchi",
  label: "claumagotchi",
  subtitle: "the only pet on the internet",
  // Top 2 rows = antenna region. earRows splits them onto the ear-twitch
  // layer so the 2 dark rays at the top of the head sway with the same
  // cadence the panda's ears used to. Eye position is row 6 — comfortably
  // below earRows so the eye-tracking layer never collides with the rays.
  earRows: 2,
  pixel: (mood, frame) => {
    const sleeping = mood === "sleeping";
    const blink = frame === 1 && !sleeping;
    // Closed eye = surrounding orange ("O") so eye disappears into face.
    const eye = sleeping || blink ? "O" : "e";
    // Claude Code mascot direction: chunky chibi in Anthropic warm-orange,
    // with two dark rays at the top of the head that read as the upper
    // points of the Anthropic asterisk. Cream highlight on the head reads
    // as soft lighting; peach belly + dark-orange edges suggest body
    // curvature; lateral arm-stubs + 4 little legs round out the silhouette.
    return [
      "...c....c...",
      "...c....c...",
      "...wOOOOw...",
      "..wOOOOOOw..",
      ".dOOOOOOOOd.",
      ".dOOOOOOOOd.",
      `.dO${eye}OOOO${eye}Od.`,
      ".OllllllllO.",
      ".OllllllllO.",
      "eOdlllllldOe",
      "..e.e..e.e..",
      "............",
    ];
  },
};

// Dev-only guard (runs once per session). Tailwind v4 silently strips bare
// @keyframes clau-* from output unless globals.css has a @theme { } block.
// If that block is removed, the page still renders but the creature becomes
// a statue. This warns loudly so the next dev doesn't lose an afternoon.
let __clauKeyframeGuardRan = false;
// Reads prefers-reduced-motion; returns true when the user has requested
// reduced motion. Used to dampen big animations (reactions collapse to a
// single beat, screen FX skipped, easter eggs disabled). Subtle idle
// animations (eye tracking, breath) stay — they don't cause vestibular
// issues and losing them makes the creature feel dead.
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return reduced;
}

function useKeyframeGuard() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    if (__clauKeyframeGuardRan) return;
    __clauKeyframeGuardRan = true;
    const t = setTimeout(() => {
      let count = 0;
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule instanceof CSSKeyframesRule && rule.name.startsWith("clau-")) count++;
          }
        } catch { /* cross-origin sheet; skip */ }
      }
      if (count === 0) {
        // eslint-disable-next-line no-console
        console.error(
          "[Claumagotchi] CSS @keyframes clau-* were stripped from output. " +
          "Check that src/app/globals.css still contains the `@theme {}` block " +
          "near the top of the file — without it Tailwind v4 tree-shakes our keyframes " +
          "and the creature becomes a silent statue.",
        );
      }
    }, 500);
    return () => clearTimeout(t);
  }, []);
}

export const FORMS: Record<FormKey, FormDef> = {
  claumagotchi: ClaumagotchiForm,
};

export const FORM_KEYS: FormKey[] = ["claumagotchi"];

interface PixelSpriteProps {
  form: FormKey;
  face: FaceKey;
  moodKey?: MoodKey;
  // If provided, overrides the internal blink driver (backward compat with
  // ClauApp's shared frame ticker). Otherwise PixelSprite blinks on its own
  // on a random 2–4s cadence.
  frame?: number;
  scale?: number;
  cheeks?: boolean;
  // When set, drives a body-level animation that REPLACES the mood outer
  // anim for the duration of the action (chew on /feed, lean on /pet, etc.).
  actionKind?: ActionKind;
  // One-shot reaction gesture from the LLM (hop/bow/spin/etc.). Lower priority
  // than actionKind so slash-commands always win. Lives for ~1.5s then clears.
  reactionBody?: ReactionBody | null;
  // Face expression override — applied by FACE_PATCHES on top of the base
  // form grid. When null/undefined, the form's default face renders as-is.
  // Lifecycle is managed by the caller (transient reactions vs drifting
  // sub-emotion beats).
  expressionFace?: ReactionFace | null;
  // Eye translation offset in CSS pixels (not scale-units), typically ±4px.
  // Drives eye tracking (cursor following, input focus). When set, the eye
  // cells render on a separate layer that translates independently from the
  // rest of the sprite, giving the creature that "it's looking at me"
  // feeling. `null` or undefined = eyes render in-place like normal.
  eyeOffset?: { x: number; y: number } | null;
  // When true, render a "mouth open" cell — used for lip-sync. Caller toggles
  // this every ~100ms while the creature is speaking to get the classic
  // Tamagotchi beep-beep mouth motion.
  mouthOpen?: boolean;
}

// Render a subset of the pixel grid (rows [rowStart, rowEnd)) as absolutely-
// positioned divs. `skip` is a Set of "x,y" strings; those cells are rendered
// elsewhere (e.g., on the EyeLayer) and must be skipped here to avoid double-
// rendering. Used to split ears from body onto independent layers, and to
// split eye cells onto their own tracking layer.
function renderPixelRows(
  grid: string[],
  scale: number,
  rowStart: number,
  rowEnd: number,
  skip?: Set<string>,
) {
  const out: ReactNode[] = [];
  for (let y = rowStart; y < rowEnd; y++) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      if (skip && skip.has(`${x},${y}`)) continue;
      const ch = row[x];
      const c = PIXEL_COLORS[ch];
      if (!c || ch === ".") continue;
      out.push(
        <div
          key={`${x}-${y}`}
          style={{
            position: "absolute",
            left: x * scale,
            top: y * scale,
            width: scale,
            height: scale,
            background: c,
          }}
        />,
      );
    }
  }
  return out;
}

export function PixelSprite({
  form,
  face,
  moodKey,
  frame: frameProp,
  scale = 10,
  cheeks = false,
  actionKind,
  reactionBody,
  expressionFace,
  eyeOffset,
  mouthOpen,
}: PixelSpriteProps) {
  // Internal blink driver: briefly flips frame to 1 every 2–4s for ~140ms.
  // `alive` flag is the real guard against setState-after-unmount;
  // clearTimeout is best-effort (ref only holds the most recent id, can be
  // stale when cleanup runs mid-chain). If a frame prop is provided
  // externally, it overrides this.
  const [internalFrame, setInternalFrame] = useState(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (frameProp !== undefined) return; // external driver wins
    let alive = true;
    const scheduleNext = () => {
      const delay = 2000 + Math.random() * 2000;
      timeoutRef.current = setTimeout(() => {
        if (!alive) return;
        setInternalFrame(1);
        timeoutRef.current = setTimeout(() => {
          if (!alive) return;
          setInternalFrame(0);
          scheduleNext();
        }, 140);
      }, delay);
    };
    scheduleNext();
    return () => {
      alive = false;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [frameProp]);

  useKeyframeGuard();

  const frame = frameProp ?? internalFrame;

  const def = FORMS[form];
  const baseGrid = def.pixel(face, frame);
  // Apply expression patch on top of the base form grid. An actively-pinned
  // expressionFace (e.g. triggerFace("wide") on /wake) wins over the mood face
  // even when mood is still "sleeping" — otherwise the wake-up "eyes pop open"
  // beat is invisible during the brief window before mood updates. Blink is
  // still respected via blinkActive, so eye protection during blinks holds.
  const blinkActive = frame === 1 && face !== "sleeping";
  const grid = expressionFace
    ? applyFacePatch(baseGrid, form, expressionFace, blinkActive)
    : baseGrid;
  const earRows = def.earRows;

  // Outer wrapper = mood/body-level anim (or default idle fidget).
  // face === "joyful" fallback handled via moodKey when provided; when not,
  // we still want joyful to hop.
  const outerAnim = moodKey
    ? moodBodyAnim(moodKey)
    : face === "joyful"
      ? "clau-hop 900ms ease-in-out infinite"
      : face === "sleeping"
        ? undefined
        : "clau-idle-fidget 6s ease-in-out infinite";

  // Action body anim REPLACES the mood outer anim while an action is active.
  // The inner body (breathe / hop-squash) keeps running so the creature still
  // feels alive — we want breathing to continue during chewing, petting, etc.
  // Priority: actionKind (slash command) > reactionBody (LLM one-shot) > mood.
  const actionAnim = actionKind ? actionBodyAnim(actionKind) : undefined;
  const reactionAnim = reactionBody ? reactionBodyAnim(reactionBody) : undefined;
  const effectiveOuter = actionAnim ?? reactionAnim ?? outerAnim;

  // Inner body layer = constant baseline breath (composites with outer).
  // For joyful we run hop-squash instead of breath so the body squashes on landing.
  // Breath duration now varies by mood (feral pants; tired barely breathes).
  const isHopping = moodKey === "joyful" || (!moodKey && face === "joyful");
  const breathMs = moodKey ? moodBreathMs(moodKey) : 2200;
  const earTwitchMs = moodKey ? moodEarTwitchMs(moodKey) : 5500;
  const bodyInnerAnim = face === "sleeping"
    ? undefined
    : isHopping
      ? "clau-hop-squash 900ms ease-in-out infinite"
      : `clau-breathe ${breathMs}ms ease-in-out infinite`;

  // Posture = static transform on a new outer-OUTER wrapper. Gives each mood
  // a distinct rest silhouette (joyful stands tall, tired slumps, plotting
  // leans sneaky). Does NOT replace the looping mood anim — it's a layer
  // ABOVE it. When no mood is set, posture is neutral.
  const posture = moodKey ? moodPosture(moodKey) : null;
  const postureTransform = posture
    ? `translate(${posture.translateX}px, ${posture.translateY}px) rotate(${posture.rotate}deg) scale(${posture.scaleX}, ${posture.scaleY})`
    : undefined;

  const size = 12 * scale;
  // Outer rotates/translates around center (default) — moves like a head.
  // The INNER body wrapper uses 50% 100% so breath/squash anchors at feet.
  const containerStyle: CSSProperties = {
    position: "relative",
    width: size,
    height: size,
    animation: effectiveOuter,
    imageRendering: "pixelated",
  };
  // Sleep-only lateral sway: a third sibling layer that wraps the body+ear
  // siblings so they drift together ~1px horizontally on a slow loop. Only
  // active when mood === "sleeping"; otherwise the layer is absent and other
  // moods render unchanged.
  const isSleeping = moodKey === "sleeping";
  const swayStyle: CSSProperties | undefined = isSleeping
    ? {
        position: "absolute",
        inset: 0,
        animation: "clau-sleep-sway 4.5s ease-in-out infinite",
      }
    : undefined;
  // Posture wrapper: static transform, no animation. Lives above the looping
  // outer so the mood anim composites cleanly on top of the posture pose.
  const postureStyle: CSSProperties = {
    position: "relative",
    width: size,
    height: size,
    transform: postureTransform,
    transformOrigin: "50% 100%",
    filter: posture?.filter,
    opacity: posture?.opacity,
    transition: "transform 400ms cubic-bezier(0.16, 1, 0.3, 1), filter 400ms ease, opacity 400ms ease",
  };

  const bodyRowStart = earRows;
  const hasEars = earRows > 0;

  // Eye tracking: split eye cells out of the main grid render onto a separate
  // translating layer. Only active during blink-open frames — when closed,
  // we let the closed-eye cell render in-place via normal body rendering.
  // When `eyeOffset` is null, we simply don't apply any skip set and the
  // eyes render normally; the separate EyeLayer is absent. This keeps
  // non-tracking consumers (tiny sprite previews, evolution ceremony) free
  // of extra DOM.
  const eyePos = FORM_EYE_POSITIONS[form];
  if (process.env.NODE_ENV === "development" && eyePos.row < earRows) {
    // If a future form places eyes inside the ear-rows band, eye tracking
    // would skip them in the body render AND the ear-twitch layer would
    // re-render them WITH the ear twitch applied — wrong in both places.
    // This guard makes the failure loud instead of subtle.
    // eslint-disable-next-line no-console
    console.error(
      `[Claumagotchi] Form "${form}" has eyePos.row=${eyePos.row} < earRows=${earRows}. ` +
      `Eye tracking will misrender. Either lower earRows or raise eyePos.row.`,
    );
  }
  const eyesMovable = !!eyeOffset && !blinkActive && face !== "sleeping";
  const skipSet = eyesMovable
    ? new Set([
        `${eyePos.leftCol},${eyePos.row}`,
        `${eyePos.rightCol},${eyePos.row}`,
      ])
    : undefined;
  const eyeLeftChar = grid[eyePos.row]?.[eyePos.leftCol];
  const eyeRightChar = grid[eyePos.row]?.[eyePos.rightCol];
  const eyeLeftColor = eyeLeftChar ? PIXEL_COLORS[eyeLeftChar] : undefined;
  const eyeRightColor = eyeRightChar ? PIXEL_COLORS[eyeRightChar] : undefined;

  return (
    <div style={postureStyle}>
    <div style={containerStyle}>
    <div style={swayStyle ?? { position: "absolute", inset: 0 }}>
      {/* Body layer: rows [earRows..12). Runs breathe (or hop-squash).
          Ear layer is now a SIBLING (rendered below) so the ear-twitch
          composites additively rather than being clobbered by the body
          translate. Ears still anchor to the body silhouette via shared
          posture/outer wrappers. */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          animation: bodyInnerAnim,
          transformOrigin: "50% 100%",
        }}
      >
        {renderPixelRows(grid, scale, bodyRowStart, 12, skipSet)}
        {/* Lip-sync mouth cell. Single dark pixel at form-specific mouth
            position, toggled on/off by caller every ~100ms for ~600ms after
            a new CLAU message. Suppressed while sleeping (mouth should be
            closed when asleep). */}
        {mouthOpen && face !== "sleeping" && (() => {
          const m = FORM_MOUTH_POS[form];
          return (
            <div
              style={{
                position: "absolute",
                left: m.col * scale,
                top: m.row * scale,
                width: scale * 2,
                height: scale * 0.6,
                background: "#1a1008",
                borderRadius: scale * 0.3,
                pointerEvents: "none",
              }}
            />
          );
        })()}
        {/* Eye layer: rendered when eye tracking is active and eyes are open.
            Sits inside the body wrapper so it inherits breath/squash, but
            applies its own translate so the eyes drift independently.
            Max offset clamped by caller to ±1 scale-unit so pupils never
            leave their sockets. */}
        {eyesMovable && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              transform: `translate(${eyeOffset?.x ?? 0}px, ${eyeOffset?.y ?? 0}px)`,
              transition: "transform 400ms cubic-bezier(0.16, 1, 0.3, 1)",
              pointerEvents: "none",
            }}
          >
            {eyeLeftColor && (
              <div
                style={{
                  position: "absolute",
                  left: eyePos.leftCol * scale,
                  top: eyePos.row * scale,
                  width: scale,
                  height: scale,
                  background: eyeLeftColor,
                }}
              />
            )}
            {eyeRightColor && (
              <div
                style={{
                  position: "absolute",
                  left: eyePos.rightCol * scale,
                  top: eyePos.row * scale,
                  width: scale,
                  height: scale,
                  background: eyeRightColor,
                }}
              />
            )}
          </div>
        )}
        {cheeks && (
          <>
            <div
              style={{
                position: "absolute",
                left: 2 * scale,
                top: 7 * scale,
                width: scale,
                height: scale,
                background: PIXEL_COLORS.p,
                opacity: 0.8,
              }}
            />
            <div
              style={{
                position: "absolute",
                left: 9 * scale,
                top: 7 * scale,
                width: scale,
                height: scale,
                background: PIXEL_COLORS.p,
                opacity: 0.8,
              }}
            />
          </>
        )}
      </div>

      {/* Ear/antenna layer: SIBLING of body wrapper so ear-twitch composites
          additively with the body's breath/squash (when nested inside, the
          parent's transform overrode the twitch and starved its motion).
          Skipped entirely for axolotl (earRows=0). Cadence varies by mood
          (feral = 1.2s, sleeping = basically off). */}
      {hasEars && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            animation: `clau-ear-twitch ${earTwitchMs}ms ease-in-out infinite`,
            // Pivot at the antenna root (~row 2 of 12 = 17%), not the belly.
            transformOrigin: "50% 17%",
          }}
        >
          {renderPixelRows(grid, scale, 0, earRows)}
        </div>
      )}
    </div>
    </div>
    </div>
  );
}
