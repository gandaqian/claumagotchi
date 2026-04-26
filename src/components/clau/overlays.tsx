// Emotion overlays + slash-command action animations for the LCD.
// Ported from the design prototype's shared.jsx.

import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { MoodKey } from "./data";
import type { ReactionParticle } from "@/types";

const BURST_DURATION_MS = 1500;

interface IconProps { style: CSSProperties; color?: string }

function Heart({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 14" style={{ display: "block", ...style }}>
      <path
        d="M8 13 L1.5 6.5 A3.5 3.5 0 0 1 8 3 A3.5 3.5 0 0 1 14.5 6.5 Z"
        fill="#ff6b8a"
        stroke="#3a0e1a"
        strokeWidth="1"
      />
    </svg>
  );
}

function Spark({ style, color = "#ffd93b" }: IconProps) {
  return (
    <svg viewBox="0 0 12 12" style={{ display: "block", ...style }}>
      <path
        d="M6 0 L7.2 4.8 L12 6 L7.2 7.2 L6 12 L4.8 7.2 L0 6 L4.8 4.8 Z"
        fill={color}
        stroke="#2e3a1f"
        strokeWidth=".6"
      />
    </svg>
  );
}

function Drop({ style, color = "#6fb5ff" }: IconProps) {
  return (
    <svg viewBox="0 0 10 14" style={{ display: "block", ...style }}>
      <path
        d="M5 1 C5 1 1 7 1 10 A4 4 0 0 0 9 10 C9 7 5 1 5 1 Z"
        fill={color}
        stroke="#1a2a44"
        strokeWidth=".8"
      />
      <ellipse cx="3.6" cy="9" rx="1.1" ry="1.6" fill="#fff" opacity=".55" />
    </svg>
  );
}

function StormCloud({ style }: IconProps) {
  return (
    <svg viewBox="0 0 30 22" style={{ display: "block", ...style }}>
      <path
        d="M6 12 A5 5 0 0 1 12 7 A6 6 0 0 1 23 8 A4 4 0 0 1 24 16 L7 16 A4 4 0 0 1 6 12 Z"
        fill="#4a4a6b"
        stroke="#1a1a2e"
        strokeWidth="1.2"
      />
      <path
        d="M11 16 L9 22 M16 16 L14 22 M21 16 L19 22"
        stroke="#6fb5ff"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AngryMark({ style }: IconProps) {
  return (
    <svg viewBox="0 0 14 14" style={{ display: "block", ...style }}>
      <path
        d="M1 6 L5 2 L5 5 L9 1 L8 5 L13 3 L10 7 L13 9 L8 9 L9 13 L5 10 L5 13 L1 9 Z"
        fill="#ff4a2a"
        stroke="#5a0a00"
        strokeWidth="1"
      />
    </svg>
  );
}

function ThoughtBubble({
  style,
  text = "?",
}: { style: CSSProperties; text?: string }) {
  return (
    <div style={{ ...style, display: "flex", alignItems: "center", gap: 3 }}>
      <div
        style={{
          width: 4,
          height: 4,
          borderRadius: "50%",
          background: "#fff",
          border: "1px solid #2e3a1f",
        }}
      />
      <div
        style={{
          width: 7,
          height: 7,
          borderRadius: "50%",
          background: "#fff",
          border: "1px solid #2e3a1f",
        }}
      />
      <div
        style={{
          background: "#fff",
          border: "1.5px solid #2e3a1f",
          borderRadius: 12,
          padding: "2px 8px",
          fontFamily: "'VT323',monospace",
          fontSize: 16,
          color: "#2e3a1f",
        }}
      >
        {text}
      </div>
    </div>
  );
}

function Zigzag({ style }: IconProps) {
  return (
    <svg viewBox="0 0 24 14" style={{ display: "block", ...style }}>
      <path
        d="M0 10 L6 2 L10 8 L16 0 L20 6 L24 0"
        fill="none"
        stroke="#2e3a1f"
        strokeWidth="2"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

function Spiral({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" style={{ display: "block", ...style }}>
      <path
        d="M8 8 m-1 0 a1 1 0 1 1 2 0 a2 2 0 1 1 -4 0 a3 3 0 1 1 6 0 a4 4 0 1 1 -8 0"
        fill="none"
        stroke="#2e3a1f"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function SweatBead({ style }: IconProps) {
  return (
    <svg viewBox="0 0 10 14" style={{ display: "block", ...style }}>
      <path
        d="M5 1 C5 1 1 7 1 10 A4 4 0 0 0 9 10 C9 7 5 1 5 1 Z"
        fill="#aee4ff"
        stroke="#1a2a44"
        strokeWidth=".8"
      />
    </svg>
  );
}

function MusicNote({ style }: IconProps) {
  return (
    <svg viewBox="0 0 12 16" style={{ display: "block", ...style }}>
      <path
        d="M4 13 A2 1.5 0 1 0 6 13 L6 3 L11 2 L11 10 A2 1.5 0 1 0 13 10 L13 0 L4 1 Z"
        fill="#2e3a1f"
        stroke="#2e3a1f"
        strokeWidth=".6"
      />
    </svg>
  );
}

interface Center { x: number; y: number }

export interface BurstRequest { particle: ReactionParticle; id: number }

// Renders a one-shot particle burst additively on top of the ambient mood
// overlay. Parent bumps `burst.id` to trigger a new burst; the overlay keeps
// the burst rendered for BURST_DURATION_MS then clears itself.
function renderBurst(particle: ReactionParticle, cx: number, cy: number): ReactNode[] {
  const base: CSSProperties = { position: "absolute", pointerEvents: "none" };
  const nodes: ReactNode[] = [];
  const key = (k: string) => `burst-${particle}-${k}`;
  switch (particle) {
    case "hearts":
      for (let i = 0; i < 3; i++) {
        const dx = (i - 1) * 22;
        nodes.push(
          <Heart
            key={key(`h${i}`)}
            style={{
              ...base,
              left: cx - 10 + dx,
              top: cy - 30,
              width: 20,
              height: 18,
              ["--dx" as string]: `${dx * 0.6}px`,
              animation: "clau-heart 1.4s ease-out forwards",
              animationDelay: `${i * 0.08}s`,
            }}
          />,
        );
      }
      break;
    case "sparks":
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        const dx = Math.cos(angle) * 70;
        const dy = Math.sin(angle) * 50 - 20;
        nodes.push(
          <Spark
            key={key(`s${i}`)}
            style={{
              ...base,
              left: cx + dx - 9,
              top: cy + dy - 9,
              width: 18,
              height: 18,
              animation: "clau-float 1.2s ease-out forwards",
              animationDelay: `${i * 0.04}s`,
            }}
          />,
        );
      }
      break;
    case "confetti": {
      const colors = ["#ffd93b", "#ff6b8a", "#6fb5ff", "#8ee47a", "#E8753B"];
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const dx = Math.cos(angle) * (50 + (i % 2) * 25);
        const dy = Math.sin(angle) * (40 + (i % 2) * 20) - 30;
        const size = 10 + (i % 3) * 3;
        nodes.push(
          <Spark
            key={key(`c${i}`)}
            color={colors[i % colors.length]}
            style={{
              ...base,
              left: cx + dx - size / 2,
              top: cy + dy - size / 2,
              width: size,
              height: size,
              animation: "clau-float 1.3s ease-out forwards",
              animationDelay: `${i * 0.03}s`,
            }}
          />,
        );
      }
      break;
    }
    case "question_marks":
      for (let i = 0; i < 3; i++) {
        nodes.push(
          <ThoughtBubble
            key={key(`q${i}`)}
            text="?"
            style={{
              ...base,
              left: cx + 40 + i * 8,
              top: cy - 120 - i * 10,
              opacity: 1 - i * 0.2,
              animation: "clau-float 1.4s ease-out forwards",
              animationDelay: `${i * 0.1}s`,
            }}
          />,
        );
      }
      break;
    case "exclaim":
      nodes.push(
        <ThoughtBubble
          key={key("e")}
          text="!"
          style={{
            ...base,
            left: cx + 30,
            top: cy - 130,
            animation: "clau-heart 1.2s ease-out forwards",
          }}
        />,
      );
      nodes.push(
        <Spark
          key={key("eb")}
          style={{
            ...base,
            left: cx - 40,
            top: cy - 100,
            width: 14,
            height: 14,
            animation: "clau-float 1.1s ease-out forwards",
            animationDelay: "0.05s",
          }}
        />,
      );
      break;
    case "zzz":
      for (let i = 0; i < 2; i++) {
        nodes.push(
          <div
            key={key(`z${i}`)}
            style={{
              ...base,
              left: cx + 40 + i * 14,
              top: cy - 60 - i * 20,
              fontFamily: "'VT323',monospace",
              fontSize: 24 + i * 4,
              color: "#2e3a1f",
              animation: "clau-zzz 1.4s ease-in-out forwards",
              animationDelay: `${i * 0.15}s`,
            }}
          >
            z
          </div>,
        );
      }
      break;
  }
  return nodes;
}

// Mood-driven particles that float around the pet.
export function EmotionOverlay({
  mood,
  center,
  burst,
}: { mood: MoodKey; center: Center; burst?: BurstRequest | null }) {
  const base: CSSProperties = { position: "absolute", pointerEvents: "none" };
  const cx = center.x;
  const cy = center.y;
  const spriteRadius = 120;
  const items: ReactNode[] = [];

  // Active burst: sync to incoming `burst.id` and auto-clear after duration.
  // Rendering the burst as a separate render pass (not mixed into ambient
  // items) keeps the two channels independent so a mood change doesn't
  // interrupt a mid-flight burst.
  const [activeBurst, setActiveBurst] = useState<BurstRequest | null>(null);
  // Depend on primitive id + particle, not the prop object — otherwise a
  // memoized-but-identity-changed parent render would re-fire the burst timer
  // spuriously. id is monotonic and unique per burst.
  const burstId = burst?.id;
  const burstParticle = burst?.particle;
  useEffect(() => {
    if (burstId === undefined || !burstParticle) return;
    setActiveBurst({ id: burstId, particle: burstParticle });
    const t = setTimeout(
      () => setActiveBurst((cur) => (cur?.id === burstId ? null : cur)),
      BURST_DURATION_MS,
    );
    return () => clearTimeout(t);
  }, [burstId, burstParticle]);

  if (mood === "joyful") {
    for (let i = 0; i < 4; i++) {
      items.push(
        <Spark
          key={`sp${i}`}
          style={{
            ...base,
            left: cx - 90 + i * 50,
            top: cy - spriteRadius - 20,
            width: 18,
            height: 18,
            animation: `clau-float ${1.4 + i * 0.15}s ease-out infinite`,
            animationDelay: `${i * 0.25}s`,
          }}
        />,
      );
    }
  }
  if (mood === "vibing") {
    // Music notes on wavy path — not shared with joyful sparks anymore
    for (let i = 0; i < 4; i++) {
      items.push(
        <MusicNote
          key={`vn${i}`}
          style={{
            ...base,
            left: cx - 60 + i * 40,
            top: cy - 20,
            width: 14,
            height: 20,
            animation: `clau-note-wave 2.2s ease-out infinite`,
            animationDelay: `${i * 0.55}s`,
            animationFillMode: "backwards",
          }}
        />,
      );
    }
  }
  if (mood === "cozy") {
    // Warm radial glow pulsing behind the creature
    items.push(
      <div
        key="cozy-warmth"
        style={{
          ...base,
          left: cx - 110,
          top: cy - 110,
          width: 220,
          height: 220,
          borderRadius: "50%",
          background: "radial-gradient(circle, #ffb088 0%, transparent 65%)",
          animation: "clau-warmth-loop 3.6s ease-in-out infinite",
        }}
      />,
    );
  }
  if (mood === "affectionate" || mood === "cozy") {
    for (let i = 0; i < 3; i++) {
      const dx = (i - 1) * 18;
      items.push(
        <Heart
          key={`h${i}`}
          style={{
            ...base,
            left: cx - 10 + dx,
            top: cy - spriteRadius + 10,
            width: 22,
            height: 20,
            ["--dx" as string]: `${dx}px`,
            animation: "clau-heart 1.8s ease-out infinite",
            animationDelay: `${i * 0.5}s`,
          }}
        />,
      );
    }
  }
  if (mood === "hungry") {
    items.push(
      <Drop
        key="d1"
        style={{
          ...base,
          left: cx - 8,
          top: cy + 40,
          width: 12,
          height: 16,
          animation: "clau-rain 1.2s ease-in infinite",
        }}
        color="#a6c84a"
      />,
    );
    items.push(
      <div
        key="rumble"
        style={{
          ...base,
          left: cx - 30,
          top: cy + 70,
          fontFamily: "'VT323',monospace",
          color: "#2e3a1f",
          fontSize: 18,
          opacity: 0.7,
          animation: "clau-shiver .3s ease-in-out infinite",
        }}
      >
        grrrr...
      </div>,
    );
  }
  if (mood === "feral") {
    items.push(
      <AngryMark
        key="ang1"
        style={{
          ...base,
          left: cx + 60,
          top: cy - 70,
          width: 22,
          height: 22,
          animation: "clau-anger .4s ease-in-out infinite",
        }}
      />,
    );
    items.push(
      <AngryMark
        key="ang2"
        style={{
          ...base,
          left: cx - 82,
          top: cy - 50,
          width: 18,
          height: 18,
          animation: "clau-anger .5s ease-in-out infinite",
          animationDelay: ".1s",
        }}
      />,
    );
  }
  if (mood === "cranky") {
    items.push(
      <AngryMark
        key="ang1"
        style={{
          ...base,
          left: cx + 55,
          top: cy - 80,
          width: 18,
          height: 18,
          animation: "clau-anger .6s ease-in-out infinite",
        }}
      />,
    );
  }
  if (mood === "sad") {
    // Acute distress: active storm cloud sways overhead
    items.push(
      <StormCloud
        key="cloud"
        style={{
          ...base,
          left: cx - 30,
          top: cy - spriteRadius - 18,
          width: 60,
          height: 44,
          animation: "clau-sway 3s ease-in-out infinite",
        }}
      />,
    );
  }
  if (mood === "melancholy") {
    // Resigned quiet sadness: single slow tear drifts down from the cheek.
    // Uses melancholy vibe color from data.ts (#8a6b9a) for the tear stroke.
    items.push(
      <Drop
        key="tear"
        color="#8a6b9a"
        style={{
          ...base,
          left: cx + 22,
          top: cy - 18,
          width: 10,
          height: 14,
          animation: "clau-slow-tear 3.6s ease-in infinite",
          animationDelay: "0.4s",
        }}
      />,
    );
  }
  if (mood === "tired" || mood === "sleeping") {
    const n = mood === "sleeping" ? 3 : 2;
    for (let i = 0; i < n; i++) {
      items.push(
        <div
          key={`z${i}`}
          style={{
            ...base,
            left: cx + 40 + i * 14,
            top: cy - 60 - i * 20,
            fontFamily: "'VT323',monospace",
            fontSize: 24 + i * 4,
            color: "#2e3a1f",
            animation: "clau-zzz 1.8s ease-in-out infinite",
            animationDelay: `${i * 0.45}s`,
          }}
        >
          z
        </div>,
      );
    }
  }
  if (mood === "dissociating") {
    items.push(
      <Spiral
        key="sp1"
        style={{
          ...base,
          left: cx - 50,
          top: cy - 30,
          width: 26,
          height: 26,
          animation: "clau-spin 3s linear infinite",
          opacity: 0.55,
        }}
      />,
    );
    items.push(
      <Spiral
        key="sp2"
        style={{
          ...base,
          left: cx + 30,
          top: cy - 30,
          width: 26,
          height: 26,
          animation: "clau-spin 3s linear infinite reverse",
          opacity: 0.55,
        }}
      />,
    );
  }
  if (mood === "thoughtful" || mood === "curious") {
    items.push(
      <ThoughtBubble
        key="tb"
        style={{
          ...base,
          left: cx + 50,
          top: cy - spriteRadius,
          animation: "clau-warmth-loop 2.4s ease-in-out infinite",
        }}
        text={mood === "curious" ? "?" : "…"}
      />,
    );
  }
  if (mood === "plotting") {
    items.push(
      <ThoughtBubble
        key="tb"
        style={{
          ...base,
          left: cx + 50,
          top: cy - spriteRadius,
          animation: "clau-flicker 1.6s ease-in-out infinite",
        }}
        text="👁"
      />,
    );
    items.push(
      <Zigzag
        key="zz"
        style={{
          ...base,
          left: cx - 70,
          top: cy - 50,
          width: 36,
          height: 20,
          opacity: 0.5,
          animation: "clau-flicker 1.2s ease-in-out infinite",
        }}
      />,
    );
    // Tiny drifting "eye" particles — subtle watching vibe
    const eyeParticles = [
      { dx: -18, dy: -22, delay: 0 },
      { dx: 22, dy: -14, delay: 0.9 },
      { dx: -14, dy: 12, delay: 1.8 },
      { dx: 24, dy: 8, delay: 2.4 },
    ];
    eyeParticles.forEach((p, i) => {
      items.push(
        <div
          key={`eye${i}`}
          style={{
            ...base,
            left: cx + p.dx,
            top: cy + p.dy,
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: "#fff",
            border: "1.5px solid #2e3a1f",
            boxShadow: "inset -2px -1px 0 rgba(0,0,0,.5)",
            // @ts-expect-error CSS custom properties
            "--dx": `${p.dx * 0.6}px`,
            "--dy": `${p.dy * 0.6 - 6}px`,
            animation: `clau-eye-drift 3.2s ease-in-out infinite`,
            animationDelay: `${p.delay}s`,
            animationFillMode: "backwards",
          }}
        />,
      );
    });
  }
  if (mood === "bored") {
    items.push(
      <div
        key="sigh"
        style={{
          ...base,
          left: cx - 20,
          top: cy - spriteRadius - 10,
          fontFamily: "'VT323',monospace",
          fontSize: 20,
          color: "#2e3a1f",
          opacity: 0.7,
          animation: "clau-float 2.6s ease-out infinite",
        }}
      >
        sigh…
      </div>,
    );
  }
  if (mood === "smug") {
    items.push(
      <MusicNote
        key="mn1"
        style={{
          ...base,
          left: cx - 70,
          top: cy - 60,
          width: 14,
          height: 20,
          animation: "clau-float 2.2s ease-out infinite",
        }}
      />,
    );
    items.push(
      <MusicNote
        key="mn2"
        style={{
          ...base,
          left: cx + 60,
          top: cy - 80,
          width: 14,
          height: 20,
          animation: "clau-float 2.2s ease-out infinite",
          animationDelay: ".6s",
        }}
      />,
    );
  }
  if (mood === "cranky" || mood === "hungry") {
    items.push(
      <SweatBead
        key="sw"
        style={{
          ...base,
          left: cx + 60,
          top: cy - 20,
          width: 10,
          height: 14,
          animation: "clau-drop 1.4s ease-in infinite",
        }}
      />,
    );
  }

  const burstNodes = activeBurst ? renderBurst(activeBurst.particle, cx, cy) : null;

  return (
    <>
      {items}
      {burstNodes}
    </>
  );
}

export type ActionKind =
  | "feed"
  | "play"
  | "pet"
  | "clean"
  | "train"
  | "walk"
  | "sleep"
  | "wake"
  | "chat";

export interface ActiveAction {
  kind: ActionKind;
  duration?: number;
  id: number;
}

const SPRITE_TOP_OFFSET = 150;

export function ActionAnim({
  action,
  center,
  onDone,
}: {
  action: ActiveAction | null;
  center: Center;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!action) return;
    const id = setTimeout(onDone, action.duration ?? 2200);
    return () => clearTimeout(id);
  }, [action, onDone]);

  if (!action) return null;

  const cx = center.x;
  const cy = center.y;
  const base: CSSProperties = { position: "absolute", pointerEvents: "none" };

  if (action.kind === "feed") {
    const foods = ["🍎", "🥕", "🍞", "🍊"];
    return (
      <>
        {/* Phase 1: Bowl slides in (0–600ms), then exits at 1.9s with a
            wobblier cubic-bezier so it doesn't slam off-screen. */}
        <div
          style={{
            ...base,
            left: cx - 70,
            top: cy + 50,
            width: 140,
            height: 40,
            animation: "clau-bowl-in 0.6s ease-out both, clau-bowl-out 0.8s cubic-bezier(.4,0,.2,1) 1.9s forwards",
          }}
        >
          <svg viewBox="0 0 140 40" width="140" height="40">
            <ellipse cx="70" cy="8" rx="55" ry="7" fill="#c66b2e" stroke="#3a1f0e" strokeWidth="2" />
            <path d="M15 10 Q70 34 125 10 L118 30 Q70 46 22 30 Z" fill="#8a3a12" stroke="#3a1f0e" strokeWidth="2" />
            <ellipse cx="70" cy="8" rx="50" ry="5" fill="#FFD9B8" />
            <circle cx="55" cy="6" r="3" fill="#E8753B" />
            <circle cx="78" cy="7" r="2.5" fill="#a6c84a" />
            <circle cx="65" cy="9" r="2" fill="#ffd93b" />
          </svg>
        </div>
        {/* Phase 2: Nom text appears at 600ms — chomp wobble removed; the
            body itself chews now (via actionBodyAnim → clau-body-chew). */}
        <div
          style={{
            ...base,
            left: cx - 60,
            top: cy - 80,
            fontFamily: "'VT323',monospace",
            fontSize: 22,
            color: "#2e3a1f",
            animation: "clau-nom-in .3s ease-out 0.6s backwards",
            animationFillMode: "backwards",
            letterSpacing: ".1em",
          }}
        >
          *nom nom nom*
        </div>
        {/* Phase 2b: Food emojis lift from bowl rim toward mouth, hold, fade.
            top set to bowl rim (cy+55); clau-food-rise translates UP from there. */}
        {foods.map((f, i) => (
          <div
            key={i}
            style={{
              ...base,
              left: cx - 36 + i * 24,
              top: cy + 55,
              fontSize: 28,
              animation: `clau-food-rise 1.2s ease-out ${0.8 + i * 0.15}s backwards`,
              animationFillMode: "backwards",
            }}
          >
            {f}
          </div>
        ))}
        {/* Phase 3: Satisfaction sparkles + final belly-pat body-bow at 1.9s. */}
        {[
          { dx: -35, dy: -50, delay: 1.4, size: 16 },
          { dx: 30, dy: -60, delay: 1.55, size: 14 },
          { dx: -5, dy: -70, delay: 1.7, size: 18 },
        ].map((s, i) => (
          <Spark
            key={`sat${i}`}
            color="#E8753B"
            style={{
              ...base,
              left: cx + s.dx,
              top: cy + s.dy,
              width: s.size,
              height: s.size,
              animation: `clau-satisfy 0.9s ease-out ${s.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}
      </>
    );
  }

  if (action.kind === "play") {
    const ballX = cx + 30;
    const ballY = cy + 50;
    // Ball loop: 1.4s = 4 bounces × 350ms. Landings inside clau-ball-hop fire
    // at 30%, 60%, 90% of the loop = 0.42s, 0.84s, 1.26s after loop start
    // (loop starts at 0.4s). Add t=0 first contact at 0.4s.
    const dustPuffs = [
      { dx: -12, dy: -4, delay: 0.40, dur: 0.4 },
      { dx: 10,  dy: -6, delay: 0.41, dur: 0.4 },
      { dx: -10, dy: -3, delay: 0.82, dur: 0.4 },
      { dx: 14,  dy: -5, delay: 0.83, dur: 0.4 },
      { dx: -8,  dy: -4, delay: 1.24, dur: 0.4 },
      { dx: 11,  dy: -3, delay: 1.25, dur: 0.4 },
      { dx: -11, dy: -5, delay: 1.66, dur: 0.4 },
      { dx: 9,   dy: -4, delay: 1.67, dur: 0.4 },
    ];
    const confetti = [
      { dx: -30, dy: -50, delay: 1.8, color: "#E8753B", size: 14 },
      { dx: 20, dy: -60, delay: 1.9, color: "#ffd93b", size: 12 },
      { dx: -10, dy: -65, delay: 1.95, color: "#FFD9B8", size: 16 },
      { dx: 35, dy: -45, delay: 2.0, color: "#E8753B", size: 13 },
      { dx: -25, dy: -55, delay: 2.05, color: "#ffd93b", size: 11 },
      { dx: 5, dy: -70, delay: 2.1, color: "#FFD9B8", size: 15 },
    ];
    return (
      <>
        {/* Phase 1: Ball drops in (0–400ms), then bounces in place (400–1800ms) */}
        <div
          style={{
            ...base,
            left: ballX - 13,
            top: ballY - 13,
            width: 26,
            height: 26,
            animation: "clau-ball-drop 0.4s ease-out both, clau-ball-hop 1.4s ease-in-out 0.4s both",
          }}
        >
          {/* Inner element handles squash-and-stretch */}
          <div
            style={{
              width: 26,
              height: 26,
              transformOrigin: "50% 100%",
              animation: "clau-ball-squash 1.4s ease-in-out 0.4s both",
            }}
          >
            <svg viewBox="0 0 26 26" width="26" height="26">
              <circle cx="13" cy="13" r="12" fill="#E8753B" stroke="#3a1f0e" strokeWidth="2" />
              <path d="M3 13 Q13 8 23 13 M3 13 Q13 18 23 13" stroke="#3a1f0e" strokeWidth="1.4" fill="none" />
              <circle cx="9" cy="9" r="2.5" fill="#FFD9B8" />
            </svg>
          </div>
        </div>

        {/* Phase 2: Dust puffs at each bounce landing */}
        {dustPuffs.map((d, i) => (
          <div
            key={`dust${i}`}
            style={{
              ...base,
              left: ballX + (i % 2 === 0 ? -4 : 4),
              top: ballY + 10,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "rgba(180,170,150,.6)",
              // @ts-expect-error CSS custom properties
              "--dx": `${d.dx}px`,
              "--dy": `${d.dy}px`,
              animation: `clau-play-dust ${d.dur}s ease-out ${d.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}

        {/* Phase 3: Exclamation marks near creature (1000ms) */}
        {[
          { dx: -40, dy: -SPRITE_TOP_OFFSET - 10, delay: 1.0, text: "!" },
          { dx: 35, dy: -SPRITE_TOP_OFFSET - 20, delay: 1.1, text: "!" },
        ].map((e, i) => (
          <div
            key={`bang${i}`}
            style={{
              ...base,
              left: cx + e.dx,
              top: cy + e.dy,
              fontFamily: "'VT323',monospace",
              fontSize: 24,
              fontWeight: "bold",
              color: "#2e3a1f",
              animation: `clau-play-bang 0.6s ease-out ${e.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          >
            {e.text}
          </div>
        ))}

        {/* Phase 4: "wheee!!" text floats up (1400ms) */}
        <div
          style={{
            ...base,
            left: cx - 30,
            top: cy - SPRITE_TOP_OFFSET + 10,
            fontFamily: "'VT323',monospace",
            fontSize: 22,
            color: "#2e3a1f",
            letterSpacing: ".1em",
            animation: "clau-play-text 1.0s ease-out 1.4s backwards",
            animationFillMode: "backwards",
          }}
        >
          wheee!!
        </div>

        {/* Phase 5: Confetti sparks burst (1800–2500ms) */}
        {confetti.map((c, i) => (
          <Spark
            key={`conf${i}`}
            color={c.color}
            style={{
              ...base,
              left: cx + c.dx,
              top: cy + c.dy,
              width: c.size,
              height: c.size,
              animation: `clau-play-pop 0.7s ease-out ${c.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}
      </>
    );
  }

  if (action.kind === "pet") {
    // Narrative arc: approach → gentle pats + blush → faster pats + purr → lift away + big heart burst
    const handSvg = (
      <svg viewBox="0 0 48 60" width="48" height="60" style={{ transform: "scaleY(-1)" }}>
        <rect x="14" y="40" width="20" height="20" rx="3" fill="#FFD9B8" stroke="#3a1f0e" strokeWidth="2" />
        <rect x="8" y="18" width="9" height="26" rx="4" fill="#FFD9B8" stroke="#3a1f0e" strokeWidth="2" />
        <rect x="18" y="10" width="9" height="34" rx="4" fill="#FFD9B8" stroke="#3a1f0e" strokeWidth="2" />
        <rect x="28" y="14" width="9" height="30" rx="4" fill="#FFD9B8" stroke="#3a1f0e" strokeWidth="2" />
        <rect x="36" y="22" width="8" height="22" rx="4" fill="#FFD9B8" stroke="#3a1f0e" strokeWidth="2" />
      </svg>
    );
    // Phase 1 hearts: small, one at a time (0.8s–1.6s)
    const phase1Hearts = [
      { dx: -20, delay: 0.9, size: 14 },
      { dx: 15, delay: 1.3, size: 16 },
    ];
    // Phase 2 hearts: medium, warmer (1.7s–2.4s)
    const phase2Hearts = [
      { dx: -28, delay: 1.7, size: 18 },
      { dx: 8, delay: 1.9, size: 20 },
      { dx: 30, delay: 2.1, size: 18 },
    ];
    // Phase 3 sparkles around the big heart (2.5s–3.0s)
    const sparkles = [
      { dx: -40, dy: -60, delay: 2.6, size: 14 },
      { dx: 35, dy: -70, delay: 2.7, size: 12 },
      { dx: -15, dy: -80, delay: 2.75, size: 16 },
      { dx: 50, dy: -45, delay: 2.85, size: 13 },
      { dx: -50, dy: -50, delay: 2.9, size: 11 },
    ];
    return (
      <>
        {/* Phase 1 (0–700ms): Hand approaches from above */}
        <div
          style={{
            ...base,
            left: cx - 24,
            top: cy - 140,
            width: 48,
            height: 60,
            transformOrigin: "50% 0%",
            animation: "clau-pat-approach .7s ease-out both, clau-pat-slow .85s ease-in-out .7s 2 both, clau-pat-fast .45s ease-in-out 2.4s 1 both, clau-pat-lift .4s ease-in 2.85s forwards",
          }}
        >
          {handSvg}
        </div>

        {/* Blush marks on creature cheeks — fade in during phase 2 */}
        {[
          { dx: -45, delay: 0.8 },
          { dx: 45, delay: 0.9 },
        ].map((b, i) => (
          <div
            key={`blush${i}`}
            style={{
              ...base,
              left: cx + b.dx - 10,
              top: cy - 8,
              width: 20,
              height: 12,
              borderRadius: "50%",
              background: "#ff8a9f",
              animation: `clau-blush-in .6s ease-out ${b.delay}s backwards`,
              animationFillMode: "forwards",
            }}
          />
        ))}

        {/* Phase 1 hearts: small, gentle */}
        {phase1Hearts.map((h, i) => (
          <Heart
            key={`h1-${i}`}
            style={{
              ...base,
              left: cx + h.dx,
              top: cy - 50,
              width: h.size,
              height: h.size - 2,
              // @ts-expect-error CSS custom properties
              "--dx": `${h.dx * 0.3}px`,
              animation: `clau-heart 1.4s ease-out ${h.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}

        {/* "prrr..." text with gentle vibration (phase 2) */}
        <div
          style={{
            ...base,
            left: cx - 22,
            top: cy + 50,
            fontFamily: "'VT323',monospace",
            fontSize: 20,
            color: "#2e3a1f",
            letterSpacing: ".08em",
            animation: "clau-blush-in .5s ease-out 1.6s backwards, clau-purr .3s ease-in-out 1.6s infinite",
            animationFillMode: "forwards, none",
          }}
        >
          prrr...
        </div>

        {/* Phase 2 hearts: medium, more colorful */}
        {phase2Hearts.map((h, i) => (
          <Heart
            key={`h2-${i}`}
            style={{
              ...base,
              left: cx + h.dx,
              top: cy - 55,
              width: h.size,
              height: h.size - 2,
              // @ts-expect-error CSS custom properties
              "--dx": `${h.dx * 0.4}px`,
              animation: `clau-heart 1.2s ease-out ${h.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}

        {/* Warmth glow behind creature (phase 2–3) */}
        <div
          style={{
            ...base,
            left: cx - 60,
            top: cy - 60,
            width: 120,
            height: 120,
            borderRadius: "50%",
            background: "radial-gradient(circle, #ffb088 0%, transparent 70%)",
            animation: "clau-warmth 2s ease-in-out 1.4s backwards",
            animationFillMode: "backwards",
          }}
        />

        {/* Phase 3: BIG heart burst center (2.5s) */}
        <Heart
          key="big-heart"
          style={{
            ...base,
            left: cx - 18,
            top: cy - 75,
            width: 36,
            height: 32,
            animation: "clau-heart-big .8s ease-out 2.5s backwards",
            animationFillMode: "backwards",
          }}
        />

        {/* Phase 3: Sparkle burst around big heart */}
        {sparkles.map((s, i) => (
          <Spark
            key={`sp${i}`}
            color="#E8753B"
            style={{
              ...base,
              left: cx + s.dx,
              top: cy + s.dy,
              width: s.size,
              height: s.size,
              animation: `clau-satisfy .7s ease-out ${s.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}
      </>
    );
  }

  if (action.kind === "clean") {
    const dur = action.duration ?? 2200;
    return (
      <>
        {/* Suds rise ACROSS the body, not under the feet. Sin-jitter on x so
            the 10 bubbles don't collapse onto repeating columns. */}
        {Array.from({ length: 10 }).map((_, i) => {
          const jitter = Math.sin(i * 1.7) * 24;
          const x = cx - 100 + (i * 22) + jitter;
          const seedY = cy - 20 + ((i * 11) % 60); // -20..+40 across body
          const d = 1.4 + (i % 4) * 0.3;
          return (
            <div
              key={i}
              style={{
                ...base,
                left: x,
                top: seedY,
                width: 14 + (i % 3) * 6,
                height: 14 + (i % 3) * 6,
                borderRadius: "50%",
                background: "rgba(255,255,255,.7)",
                border: "1.5px solid #2e3a1f",
                boxShadow: "inset 3px 3px 0 rgba(255,255,255,.9)",
                animation: `clau-bubble ${d}s ease-out infinite`,
                animationDelay: `${i * 0.15}s`,
              }}
            />
          );
        })}
        {/* Initial dust puff on first brush contact */}
        {[
          { dx: -14, dy: -8, delay: 0.05 },
          { dx: 12,  dy: -6, delay: 0.05 },
          { dx: -4,  dy: -10, delay: 0.10 },
        ].map((d, i) => (
          <div
            key={`bdust${i}`}
            style={{
              ...base,
              left: cx - 4,
              top: cy - 20,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "rgba(220,210,180,.7)",
              ["--dx" as string]: `${d.dx}px`,
              ["--dy" as string]: `${d.dy}px`,
              animation: `clau-dust .5s ease-out ${d.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}
        <div
          style={{
            ...base,
            left: cx - 40,
            top: cy - 120,
            width: 80,
            height: 30,
            animation: "clau-pat .5s ease-in-out infinite",
          }}
        >
          <svg viewBox="0 0 80 30" width="80" height="30">
            <rect x="10" y="10" width="60" height="14" rx="3" fill="#c07a3a" stroke="#3a1f0e" strokeWidth="2" />
            <rect x="14" y="22" width="52" height="6" fill="#FFF3E6" stroke="#3a1f0e" strokeWidth="1.4" />
            <line x1="18" y1="28" x2="18" y2="30" stroke="#2e3a1f" strokeWidth="1" />
            <line x1="26" y1="28" x2="26" y2="30" stroke="#2e3a1f" strokeWidth="1" />
            <line x1="34" y1="28" x2="34" y2="30" stroke="#2e3a1f" strokeWidth="1" />
            <line x1="42" y1="28" x2="42" y2="30" stroke="#2e3a1f" strokeWidth="1" />
            <line x1="50" y1="28" x2="50" y2="30" stroke="#2e3a1f" strokeWidth="1" />
            <line x1="58" y1="28" x2="58" y2="30" stroke="#2e3a1f" strokeWidth="1" />
          </svg>
        </div>
        <div
          style={{
            ...base,
            left: cx - 50,
            top: cy - SPRITE_TOP_OFFSET,
            fontFamily: "'VT323',monospace",
            fontSize: 20,
            color: "#2e3a1f",
            letterSpacing: ".1em",
          }}
        >
          *scrub scrub*
        </div>
        {/* After-bath shine: radial flash + 3 sparkles, fires at end. */}
        <div
          style={{
            ...base,
            left: cx - 70,
            top: cy - 70,
            width: 140,
            height: 140,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(255,255,255,.85) 0%, transparent 65%)",
            animation: `clau-shine .4s ease-out ${(dur / 1000) - 0.4}s backwards`,
            animationFillMode: "backwards",
          }}
        />
        {[
          { dx: -36, dy: -50, delay: (dur / 1000) - 0.35 },
          { dx: 32,  dy: -55, delay: (dur / 1000) - 0.30 },
          { dx: -2,  dy: -68, delay: (dur / 1000) - 0.25 },
        ].map((s, i) => (
          <Spark
            key={`sh${i}`}
            color="#FFF3E6"
            style={{
              ...base,
              left: cx + s.dx,
              top: cy + s.dy,
              width: 14,
              height: 14,
              animation: `clau-satisfy .5s ease-out ${s.delay}s backwards`,
              animationFillMode: "backwards",
            }}
          />
        ))}
      </>
    );
  }

  if (action.kind === "train") {
    const letters = ["S", "I", "T", "!"];
    return (
      <>
        {letters.map((l, i) => {
          const isFinal = l === "!";
          return (
            <div
              key={i}
              style={{
                ...base,
                left: cx - 60 + i * 30,
                top: cy - 110,
                fontFamily: "'VT323',monospace",
                fontSize: isFinal ? 56 : 44,
                color: "#2e3a1f",
                fontWeight: 700,
                animation: isFinal
                  ? "clau-letter-snap 1.0s cubic-bezier(.34,1.56,.64,1) forwards"
                  : "clau-letter 1.6s ease-out forwards",
                animationDelay: `${i * 0.25}s`,
                animationFillMode: "backwards",
                opacity: 0,
              }}
            >
              {l}
            </div>
          );
        })}
        {/* Dumbbell hops twice on the letter beats then settles. */}
        <div
          style={{
            ...base,
            left: cx + 70,
            top: cy + 30,
            width: 60,
            height: 30,
            transformOrigin: "50% 100%",
            animation: "clau-train-prop 1.4s ease-out 0.1s 1 forwards",
            animationFillMode: "backwards",
          }}
        >
          <svg viewBox="0 0 60 30" width="60" height="30">
            <rect x="0" y="10" width="10" height="10" rx="2" fill="#2e3a1f" />
            <rect x="10" y="8" width="40" height="14" rx="2" fill="#2e3a1f" />
            <rect x="50" y="10" width="10" height="10" rx="2" fill="#2e3a1f" />
          </svg>
        </div>
      </>
    );
  }

  if (action.kind === "walk") {
    return (
      <>
        {/* Scenery silhouettes drifting right-to-left so direction reads.
            Two stacked SVG layers + brightness filter pull contrast up against
            the LCD green background. top moved to cy+80 to stay in viewport. */}
        <div
          style={{
            ...base,
            left: 0,
            top: cy + 80,
            width: "200%",
            height: 18,
            opacity: 0.55,
            filter: "brightness(0.6)",
            animation: "clau-scenery 6s linear infinite",
          }}
        >
          <svg viewBox="0 0 800 18" width="100%" height="18" preserveAspectRatio="none">
            <path d="M0 18 L40 8 L70 14 L120 4 L160 12 L200 6 L240 14 L300 2 L340 10 L380 14 L440 6 L480 12 L520 4 L560 14 L620 8 L680 12 L720 4 L780 14 L800 10 L800 18 Z" fill="#2e3a1f" />
            <path d="M0 18 L40 8 L70 14 L120 4 L160 12 L200 6 L240 14 L300 2 L340 10 L380 14 L440 6 L480 12 L520 4 L560 14 L620 8 L680 12 L720 4 L780 14 L800 10 L800 18 Z" fill="#2e3a1f" transform="translate(800 0)" />
          </svg>
        </div>
        <div
          style={{
            ...base,
            left: 0,
            top: cy + 80,
            width: "100%",
            height: 2,
            background:
              "repeating-linear-gradient(90deg, #2e3a1f 0 8px, transparent 8px 16px)",
            animation: "clau-leash 1.6s linear infinite",
          }}
        />
        {/* Footprints stamp left-to-right so the trail grows. Each prints
            with clau-step (anticipatory lift then planted contact). */}
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            style={{
              ...base,
              left: cx - 80 + i * 40,
              top: cy + 90,
              width: 14,
              height: 8,
              borderRadius: "60% 60% 30% 30%",
              background: "#2e3a1f",
              opacity: 0,
              animation: "clau-step .6s ease-in-out forwards",
              animationDelay: `${0.1 + i * 0.15}s`,
              animationFillMode: "backwards",
            }}
          />
        ))}
        <div
          style={{
            ...base,
            right: 30,
            top: 30,
            width: 40,
            height: 40,
            animation: "clau-spin 12s linear infinite",
          }}
        >
          <svg viewBox="0 0 40 40" width="40" height="40">
            <circle cx="20" cy="20" r="9" fill="#ffd93b" stroke="#2e3a1f" strokeWidth="2" />
            {Array.from({ length: 8 }).map((_, i) => {
              const a = (i * Math.PI) / 4;
              const x1 = 20 + Math.cos(a) * 12;
              const y1 = 20 + Math.sin(a) * 12;
              const x2 = 20 + Math.cos(a) * 17;
              const y2 = 20 + Math.sin(a) * 17;
              return (
                <line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#2e3a1f"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              );
            })}
          </svg>
        </div>
        <div
          style={{
            ...base,
            left: cx - 40,
            top: cy - SPRITE_TOP_OFFSET,
            fontFamily: "'VT323',monospace",
            fontSize: 22,
            color: "#2e3a1f",
          }}
        >
          *patter patter*
        </div>
      </>
    );
  }

  if (action.kind === "sleep") {
    return (
      <>
        {/* Blanket tucks UP from below over ~2s with a soft cubic-bezier — no
            more guillotine drop. */}
        <div
          style={{
            ...base,
            left: cx - 140,
            top: cy - 10,
            width: 280,
            height: 100,
            animation: "clau-blanket 2.6s cubic-bezier(.4,.1,.2,1) forwards",
          }}
        >
          <svg viewBox="0 0 280 100" width="280" height="100">
            <rect x="0" y="0" width="280" height="100" rx="8" fill="#6b4a8a" stroke="#2e1d3e" strokeWidth="2" />
            <path d="M0 14 L280 14" stroke="#8a6ba8" strokeWidth="3" />
            <path d="M0 22 L280 22" stroke="#8a6ba8" strokeWidth="2" />
            {Array.from({ length: 10 }).map((_, i) => (
              <circle key={i} cx={14 + i * 28} cy="60" r="3" fill="#ffd93b" />
            ))}
          </svg>
        </div>
        {/* Z's drift further (24/-44px) over a longer 3.2s with hold plateau.
            5 Z's on a tighter 0.3s stagger so 2-3 are visible simultaneously;
            smallest bumped to 32 for legibility. */}
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            style={{
              ...base,
              left: cx + 50 + i * 18,
              top: cy - 60 - i * 26,
              fontFamily: "'VT323',monospace",
              fontSize: 32 + i * 6,
              color: "#2e3a1f",
              fontWeight: 700,
              animation: "clau-zzz 3.2s ease-in-out infinite",
              animationDelay: `${i * 0.3}s`,
              animationFillMode: "backwards",
            }}
          >
            Z
          </div>
        ))}
      </>
    );
  }

  if (action.kind === "wake") {
    // Bell sits at cy-130 with center near cy-100. Burst should emanate from
    // the bell, not 50px below it. Anticipation: alarm small for 200ms, then
    // burst+RIIIING fire together at peak, then alarm dampens.
    const bellCx = cx;
    const bellCy = cy - 100;
    return (
      <>
        <div
          style={{
            ...base,
            left: bellCx - 30,
            top: cy - 130,
            width: 60,
            height: 60,
            transformOrigin: "50% 20%",
            // Anticipation tick (small) → loud alarm shake → dampen settle.
            animation:
              "clau-alarm .35s ease-in-out 0s 1, clau-alarm .12s ease-in-out .35s 7, clau-alarm-dampen 1.2s ease-out 1.2s forwards",
          }}
        >
          <svg viewBox="0 0 60 60" width="60" height="60">
            <circle cx="18" cy="10" r="6" fill="none" stroke="#2e3a1f" strokeWidth="2" />
            <circle cx="42" cy="10" r="6" fill="none" stroke="#2e3a1f" strokeWidth="2" />
            <circle cx="30" cy="36" r="18" fill="#E8753B" stroke="#2e3a1f" strokeWidth="2.4" />
            <circle cx="30" cy="36" r="14" fill="#FFF3E6" stroke="#2e3a1f" strokeWidth="1.6" />
            <line x1="30" y1="36" x2="30" y2="24" stroke="#2e3a1f" strokeWidth="2" strokeLinecap="round" />
            <line x1="30" y1="36" x2="38" y2="36" stroke="#2e3a1f" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        {/* Burst rays emanate FROM the bell center; fire on the startle peak,
            then dampen amplitude over the settle. Alternating opacity gives
            the burst a more chaotic, hand-drawn rhythm. */}
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <div
              key={i}
              style={{
                ...base,
                left: bellCx + Math.cos(a) * 28,
                top: bellCy + Math.sin(a) * 28,
                width: 12,
                height: 3,
                background: "#E8753B",
                borderRadius: 2,
                opacity: i % 2 === 0 ? 1 : 0.55,
                transform: `rotate(${a}rad)`,
                animation: "clau-burst .9s ease-out .3s 2 forwards",
                animationFillMode: "backwards",
              }}
            />
          );
        })}
        {/* Yellow bell-center flash — pulses on each .12s alarm beat (7 hits)
            synced to the alarm shake. Soft 24px radial glow. */}
        <div
          style={{
            ...base,
            left: bellCx - 12,
            top: bellCy - 12,
            width: 24,
            height: 24,
            borderRadius: "50%",
            background: "radial-gradient(circle, #ffd93b 0%, transparent 70%)",
            animation: "clau-bell-flash .12s ease-out .35s 7 forwards",
            animationFillMode: "backwards",
          }}
        />
        <div
          style={{
            ...base,
            left: cx - 40,
            top: cy + 100,
            fontFamily: "'VT323',monospace",
            fontSize: 28,
            color: "#c44e12",
            letterSpacing: ".1em",
            fontWeight: 700,
            // RIIIING fires together with burst at the peak (delay .3s).
            animation: "clau-fade-in .15s ease-out .3s backwards, clau-shake .2s ease-in-out .3s 6",
            animationFillMode: "backwards, forwards",
          }}
        >
          RIIIING!!
        </div>
      </>
    );
  }

  if (action.kind === "chat") {
    // Bubble springs from creature mouth (transform-origin lower-left).
    return (
      <div
        style={{
          ...base,
          left: cx + 20,
          top: cy - 80,
          transformOrigin: "0% 100%",
          animation: "clau-bubble-pop .22s cubic-bezier(.34,1.56,.64,1) both, clau-fade-out .15s ease-in 1.55s forwards",
          animationFillMode: "both",
        }}
      >
        <div
          style={{
            background: "#fff",
            border: "2px solid #2e3a1f",
            borderRadius: 14,
            padding: "6px 12px",
            fontFamily: "'VT323',monospace",
            fontSize: 22,
            color: "#2e3a1f",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            position: "relative",
          }}
        >
          {/* Animated typing dots — each span waves on staggered delay. */}
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              style={{
                display: "inline-block",
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: "#2e3a1f",
                animation: "clau-typing-dot 1.2s ease-in-out infinite",
                animationDelay: `${i * 0.15}s`,
              }}
            />
          ))}
          <span style={{ animation: "clau-caret .8s step-end infinite", marginLeft: 2 }}>|</span>
          {/* CSS triangle tail pointing back at the creature's mouth */}
          <div
            style={{
              position: "absolute",
              left: -8,
              bottom: 4,
              width: 0,
              height: 0,
              borderRight: "8px solid #fff",
              borderTop: "6px solid transparent",
              borderBottom: "6px solid transparent",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: -10,
              bottom: 3,
              width: 0,
              height: 0,
              borderRight: "10px solid #2e3a1f",
              borderTop: "7px solid transparent",
              borderBottom: "7px solid transparent",
              zIndex: -1,
            }}
          />
        </div>
      </div>
    );
  }

  return null;
}
