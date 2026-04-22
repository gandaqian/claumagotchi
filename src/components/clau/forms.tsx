// Creature forms — each inspired by a real animal. All share the same
// palette + face system so personality reads across sprites.
// Ported from the design prototype's forms.jsx.

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { FaceKey, MoodKey } from "./data";
import { moodBodyAnim } from "./data";
import type { ActionKind } from "./overlays";

// Map an in-progress action to a body-level keyframe. When present, this
// REPLACES the mood's outer anim so the creature actually responds to what's
// happening to it (chews during /feed, leans into hand during /pet, etc.).
export function actionBodyAnim(kind: ActionKind): string | undefined {
  switch (kind) {
    case "feed":  return "clau-body-chew 500ms ease-in-out 600ms infinite";
    case "play":  return "clau-body-lean-right 700ms ease-in-out infinite";
    case "pet":   return "clau-body-lean-up 800ms ease-in-out 700ms infinite";
    case "clean": return "clau-body-shimmy 320ms ease-in-out infinite";
    case "train": return "clau-body-alert 900ms ease-in-out infinite";
    case "walk":  return "clau-body-walk 700ms ease-in-out infinite";
    case "sleep": return undefined;
    case "wake":  return "clau-body-startle 180ms ease-in-out 3 forwards";
    case "chat":  return "clau-body-listen 1.2s ease-in-out infinite";
  }
}

export type FormKey = "sprite" | "fennec" | "owlet" | "panda" | "axolotl";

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
};

const FennecForm: FormDef = {
  name: "fennec",
  label: "fennec",
  subtitle: "alert ears, curious",
  earRows: 3,
  pixel: (mood, frame) => {
    const sleeping = mood === "sleeping";
    const blink = frame === 1 && !sleeping;
    // Closed eye = surrounding fur color ("O") so eye disappears into face.
    const eyeChar = sleeping || blink ? "O" : "e";
    const e1 = eyeChar;
    const e2 = eyeChar;
    const m = "m";
    return [
      ".OO......OO.",
      ".OdO....OdO.",
      ".cOO....OOc.",
      "..OOO..OOO..",
      "..OOOOOOOO..",
      `..O${e1}OOOO${e2}O..`,
      "..OOllllOO..",
      "..OOllllOO..",
      "..cOllllOc..",
      `...Oll${m}${m}lOd.`,
      "...cllllllc.",
      "....dd..dd..",
    ];
  },
};

const OwletForm: FormDef = {
  name: "owlet",
  label: "owlet",
  subtitle: "wise, big-eyed",
  earRows: 3,
  pixel: (mood, frame) => {
    const sleeping = mood === "sleeping";
    const blink = frame === 1 && !sleeping;
    // Closed eye = surrounding cream face color ("w") so eye disappears.
    const eye = sleeping || blink ? "w" : "e";
    return [
      "..O......O..",
      "..OO....OO..",
      ".OOOO..OOOO.",
      ".OOOOOOOOOO.",
      `.Oww${eye}ww${eye}wwO.`,
      ".OOwwwwwwOO.",
      ".OdOOccOOdO.",
      ".OOllllllOO.",
      ".OOllllllOO.",
      "..cllllllc..",
      "...ll..ll...",
      "...dd..dd...",
    ];
  },
};

const PandaForm: FormDef = {
  name: "panda",
  label: "red panda",
  subtitle: "fluffy, friendly",
  earRows: 3,
  pixel: (mood, frame) => {
    const sleeping = mood === "sleeping";
    const blink = frame === 1 && !sleeping;
    // Closed eye = surrounding cream face color ("w") so eye disappears.
    const eyes = sleeping || blink ? "ww" : "ee";
    return [
      ".l........l.",
      "lwl......lwl",
      "lOOl....lOOl",
      ".OOOOOOOOOO.",
      ".OOllllllOO.",
      `.Ol${eyes[0]}wwww${eyes[1]}lO.`,
      ".OOwwwwwwOO.",
      ".OOlleellOO.",
      ".OOllllllOO.",
      ".dOllllllOd.",
      "..cOOOOOOc..",
      "...dd..dd...",
    ];
  },
};

const AxolotlForm: FormDef = {
  name: "axolotl",
  label: "axolotl",
  subtitle: "always smiling",
  earRows: 0, // axolotl has no ears — top rows are head, don't split them off
  pixel: (mood, frame) => {
    const sleeping = mood === "sleeping";
    const blink = frame === 1 && !sleeping;
    // Closed eye = surrounding fur color ("O") so eye disappears into face.
    const eye = sleeping || blink ? "O" : "e";
    return [
      "............",
      "....OOOO....",
      "..OOOOOOOO..",
      ".OOOOOOOOOO.",
      "cOOOOOOOOOOc",
      `cOO${eye}OOOO${eye}OOc`,
      "cOOOOmmOOOOc",
      ".cOOOOOOOOc.",
      "..OOOOOOOO..",
      "..dOOllOOd..",
      "...dllllllc.",
      "....dd..dd..",
    ];
  },
};

const SpriteForm: FormDef = {
  name: "sprite",
  label: "sprite",
  subtitle: "classic, antennae",
  earRows: 3,
  pixel: (mood, frame) => {
    const sleeping = mood === "sleeping";
    const blink = frame === 1 && !sleeping;
    // Closed eye = surrounding fur color ("O") so eye disappears into face.
    const eyes = sleeping || blink ? ["O", "O"] : ["e", "e"];
    return [
      "..O......O..",
      "..O......O..",
      ".OOO....OOO.",
      "..OOOOOOOO..",
      ".OOOOOOOOdO.",
      "OOOOOOOOOOdO",
      `O${eyes[0]}OOOOOO${eyes[1]}OdO`,
      "OOOOOmmOOOOd",
      "OOcOOOOOOcOO",
      ".OOOOOOOOOd.",
      "..OOOOOOOO..",
      "....dddd....",
    ];
  },
};

// Dev-only guard (runs once per session). Tailwind v4 silently strips bare
// @keyframes clau-* from output unless globals.css has a @theme { } block.
// If that block is removed, the page still renders but the creature becomes
// a statue. This warns loudly so the next dev doesn't lose an afternoon.
let __clauKeyframeGuardRan = false;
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
  sprite: SpriteForm,
  fennec: FennecForm,
  owlet: OwletForm,
  panda: PandaForm,
  axolotl: AxolotlForm,
};

export const FORM_KEYS: FormKey[] = [
  "sprite",
  "fennec",
  "owlet",
  "panda",
  "axolotl",
];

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
}

// Render a subset of the pixel grid (rows [rowStart, rowEnd)) as absolutely-
// positioned divs. Used to split ears from body onto independent layers.
function renderPixelRows(
  grid: string[],
  scale: number,
  rowStart: number,
  rowEnd: number,
) {
  const out: ReactNode[] = [];
  for (let y = rowStart; y < rowEnd; y++) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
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
  const grid = def.pixel(face, frame);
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
  const actionAnim = actionKind ? actionBodyAnim(actionKind) : undefined;
  const effectiveOuter = actionAnim ?? outerAnim;

  // Inner body layer = constant baseline breath (composites with outer).
  // For joyful we run hop-squash instead of breath so the body squashes on landing.
  const isHopping = moodKey === "joyful" || (!moodKey && face === "joyful");
  const bodyInnerAnim = face === "sleeping"
    ? undefined
    : isHopping
      ? "clau-hop-squash 900ms ease-in-out infinite"
      : "clau-breathe 2.2s ease-in-out infinite";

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

  const bodyRowStart = earRows;
  const hasEars = earRows > 0;

  return (
    <div style={containerStyle}>
      {/* Body layer: rows [earRows..12). Runs breathe (or hop-squash).
          Ears are nested INSIDE this wrapper so they inherit the body's
          breath/squash scale — prevents the seam/gap where ears used to
          sit still while the body bounced during hop/shiver/groove. */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          animation: bodyInnerAnim,
          transformOrigin: "50% 100%",
        }}
      >
        {renderPixelRows(grid, scale, bodyRowStart, 12)}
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

        {/* Ear/antenna layer: rows [0..earRows). Skipped entirely for axolotl
            (earRows=0) so we don't twitch its head. Ear-twitch composites
            ON TOP of the body's breath/squash transform. */}
        {hasEars && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              animation: "clau-ear-twitch 5.5s ease-in-out infinite",
              transformOrigin: "50% 80%",
            }}
          >
            {renderPixelRows(grid, scale, 0, earRows)}
          </div>
        )}
      </div>
    </div>
  );
}
