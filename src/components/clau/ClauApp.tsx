"use client";

// The main Claumagotchi app — public tamagotchi with chat-driven commands.
// Left: big LCD screen with pixel pet + stats + live indicator + real viewer count.
// Right: chat feed (real cross-visitor interactions polled from /api/feed +
// your messages + clau utterances) + input that accepts slash commands
// (/feed /play /pet /clean /train /walk /sleep /wake /help /reset /stats,
// all UI-local, no LLM) or plain text (real POST /api/interact → Claude).

import {
  CSSProperties,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CLAU,
  DialogueBucket,
  MOOD_KEYS,
  MOODS,
  MoodKey,
  Personality,
  PERSONALITIES,
  QUIRKY_MOODS,
  STAR_ACTIONS,
  pickFrom,
  pickLine,
  viewerColor,
} from "./data";
import { FORM_KEYS, FORMS, FormKey, PixelSprite } from "./forms";
import {
  ActionAnim,
  ActionKind,
  ActiveAction,
  EmotionOverlay,
} from "./overlays";
import { EvolutionCeremony } from "./EvolutionCeremony";
import { playSound, setMuted, isMuted, loadMutedPref } from "../../lib/sound";

// ── State model ─────────────────────────────────────────────────

type Stage = "baby" | "teen" | "adult";

interface Stats {
  hunger: number;
  joy: number;
  energy: number;
  bond: number;
}

interface PersistedState {
  stats: Stats;
  stage: Stage;
  mood: MoodKey;
  age: number;
}

const INITIAL_STATS: Stats = { hunger: 72, joy: 80, energy: 66, bond: 40 };

type ActKind = "feed" | "play" | "pet" | "clean" | "train" | "walk" | "chat";

interface ClauState {
  stats: Stats;
  stage: Stage;
  mood: MoodKey;
  age: number;
  sleeping: boolean;
  act: (kind: ActKind) => void;
  toggleSleep: () => void;
  reset: () => void;
  triggerMood: (mood: MoodKey, durMs?: number) => void;
}

function useClau(ns: string): ClauState {
  // Load persisted state once after mount to avoid SSR/hydration mismatch.
  const initial = useMemo<PersistedState | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const r = window.localStorage.getItem("clau:" + ns);
      if (r) return JSON.parse(r) as PersistedState;
    } catch {
      // noop
    }
    return null;
  }, [ns]);

  const [stats, setStats] = useState<Stats>(initial?.stats ?? INITIAL_STATS);
  const [mood, setMood] = useState<MoodKey>(initial?.mood ?? "content");
  const [age, setAge] = useState<number>(initial?.age ?? 0);
  const [sleeping, setSleeping] = useState(false);
  const moodLockRef = useRef<{ mood: MoodKey; until: number } | null>(null);

  // Stage derives from age — design rule: baby→teen at 300, teen→adult at 800.
  const stage: Stage = age > 800 ? "adult" : age > 300 ? "teen" : "baby";

  // Persist
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "clau:" + ns,
        JSON.stringify({ stats, stage, mood, age } satisfies PersistedState),
      );
    } catch {
      // noop
    }
  }, [ns, stats, stage, mood, age]);

  // Derive mood from stats unless locked by a quirky event.
  useEffect(() => {
    const lock = moodLockRef.current;
    if (lock && lock.until > Date.now()) {
      setMood(lock.mood);
      return;
    }
    if (sleeping) {
      setMood("sleeping");
      return;
    }
    const { hunger, joy, energy, bond } = stats;
    // Priority: crisis hunger first, then joyful/cozy bonds (so hop-squash is
    // reachable even after /play drains energy), then energy/joy gates, then
    // softer bond states, then content.
    if (hunger < 18) setMood("feral");
    else if (hunger < 30) setMood("hungry");
    else if (joy > 90 && bond > 70) setMood("joyful");
    else if (bond > 80) setMood("cozy");
    else if (energy < 15) setMood("dissociating");
    else if (energy < 25) setMood("tired");
    else if (joy < 25) setMood("melancholy");
    else if (joy < 40) setMood("bored");
    else if (bond > 65) setMood("affectionate");
    else setMood("content");
  }, [stats, sleeping]);

  // Passive decay — wrap in a transition so the tick doesn't interrupt
  // active sprite animations or chat scrolling.
  useEffect(() => {
    const id = setInterval(() => {
      startTransition(() => {
        setStats((s) => ({
          hunger: Math.max(0, s.hunger - (sleeping ? 0.25 : 0.7)),
          joy: Math.max(0, s.joy - (sleeping ? 0.08 : 0.35)),
          energy: sleeping
            ? Math.min(100, s.energy + 2.2)
            : Math.max(0, s.energy - 0.45),
          bond: s.bond,
        }));
        setAge((a) => a + 1);
      });
    }, 3500);
    return () => clearInterval(id);
  }, [sleeping]);

  const act = useCallback((kind: ActKind) => {
    setStats((s) => {
      const n = { ...s };
      if (kind === "feed") {
        n.hunger = Math.min(100, s.hunger + 28);
        n.joy = Math.min(100, s.joy + 4);
        n.bond = Math.min(100, s.bond + 2);
      }
      if (kind === "play") {
        n.joy = Math.min(100, s.joy + 22);
        n.energy = Math.max(0, s.energy - 10);
        n.hunger = Math.max(0, s.hunger - 6);
        n.bond = Math.min(100, s.bond + 4);
      }
      if (kind === "clean") {
        n.joy = Math.min(100, s.joy + 8);
        n.bond = Math.min(100, s.bond + 2);
      }
      if (kind === "train") {
        n.joy = Math.min(100, s.joy + 10);
        n.energy = Math.max(0, s.energy - 14);
        n.bond = Math.min(100, s.bond + 6);
      }
      if (kind === "walk") {
        n.joy = Math.min(100, s.joy + 16);
        n.energy = Math.max(0, s.energy - 18);
        n.hunger = Math.max(0, s.hunger - 10);
        n.bond = Math.min(100, s.bond + 3);
      }
      if (kind === "pet") {
        n.joy = Math.min(100, s.joy + 6);
        n.bond = Math.min(100, s.bond + 2);
      }
      if (kind === "chat") {
        n.bond = Math.min(100, s.bond + 3);
        n.joy = Math.min(100, s.joy + 4);
      }
      return n;
    });
  }, []);

  const toggleSleep = useCallback(() => setSleeping((v) => !v), []);

  const reset = useCallback(() => {
    setStats(INITIAL_STATS);
    setAge(0);
    setSleeping(false);
    moodLockRef.current = null;
    try {
      window.localStorage.removeItem("clau:" + ns);
    } catch {
      // noop
    }
  }, [ns]);

  const triggerMood = useCallback((m: MoodKey, durMs = 5000) => {
    moodLockRef.current = { mood: m, until: Date.now() + durMs };
    setMood(m);
    setTimeout(() => {
      const lock = moodLockRef.current;
      if (lock && lock.until <= Date.now()) moodLockRef.current = null;
    }, durMs + 50);
  }, []);

  return {
    stats,
    stage,
    mood,
    age,
    sleeping,
    act,
    toggleSleep,
    reset,
    triggerMood,
  };
}

// ── Chat message model ──────────────────────────────────────────

type ChatMsg =
  | { id?: number; kind: "sys"; t: string }
  | { id?: number; kind: "star"; t: string }
  | { id?: number; kind: "clau"; t: string }
  | { id?: number; kind: "you"; name: string; t: string }
  | { id?: number; kind: "viewer"; name: string; color: string; t: string };

function ChatRow({ m }: { m: ChatMsg }) {
  if (m.kind === "star") {
    return (
      <div
        style={{
          color: "#ffc884",
          fontFamily: "'JetBrains Mono',monospace",
          fontSize: 11.5,
          padding: "5px 8px",
          margin: "2px 0",
          animation: "clau-slidein .22s ease-out",
          letterSpacing: ".02em",
          fontStyle: "italic",
        }}
      >
        ✦ {m.t}
      </div>
    );
  }
  if (m.kind === "sys") {
    return (
      <div
        style={{
          color: "rgba(255,243,230,.35)",
          fontFamily: "'JetBrains Mono',monospace",
          fontSize: 11,
          padding: "4px 8px",
          animation: "clau-slidein .22s ease-out",
        }}
      >
        {m.t}
      </div>
    );
  }
  if (m.kind === "clau") {
    return (
      <div
        style={{
          padding: "8px 12px",
          margin: "4px 0",
          background:
            "linear-gradient(90deg, rgba(232,117,59,.18), rgba(232,117,59,.04))",
          borderLeft: `3px solid ${CLAU.orange}`,
          borderRadius: "0 10px 10px 0",
          animation: "clau-slidein .22s ease-out",
        }}
      >
        <div
          style={{
            fontSize: 10,
            letterSpacing: ".18em",
            textTransform: "uppercase",
            color: CLAU.orange,
            fontWeight: 700,
            marginBottom: 2,
          }}
        >
          clau
        </div>
        <div style={{ fontSize: 13.5, color: CLAU.paper, lineHeight: 1.35 }}>
          {m.t}
        </div>
      </div>
    );
  }
  const isYou = m.kind === "you";
  const nameColor = isYou
    ? "#ffc884"
    : m.kind === "viewer"
      ? m.color
      : "#9fb8ff";
  return (
    <div
      style={{
        padding: "3px 6px",
        fontSize: 13,
        lineHeight: 1.4,
        animation: "clau-slidein .22s ease-out",
      }}
    >
      <span style={{ color: nameColor, fontWeight: 600, marginRight: 6 }}>
        {m.name}
      </span>
      <span
        style={{
          color: m.t.startsWith("/") ? CLAU.orange : "rgba(255,243,230,.85)",
        }}
      >
        {m.t}
      </span>
    </div>
  );
}

// ── LCD overlay wrapper ─────────────────────────────────────────

function LCDOverlays({
  mood,
  action,
  onActionDone,
}: {
  mood: MoodKey;
  action: ActiveAction | null;
  onActionDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 680, h: 425 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const p = el.parentElement;
      if (p) setSize({ w: p.clientWidth, h: p.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);

  const center = { x: size.w / 2, y: size.h / 2 };

  return (
    <div
      ref={ref}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        overflow: "hidden",
      }}
    >
      <EmotionOverlay mood={mood} center={center} />
      <ActionAnim action={action} center={center} onDone={onActionDone} />
    </div>
  );
}

// ── Tweaks (form + personality picker) ──────────────────────────

interface Tweaks {
  form: FormKey;
  personality: Personality;
  // QA/demo aid: when set, bypasses the derived mood so animators can inspect
  // mood-specific body keyframes (smug, plotting, bored, cozy-groove, etc.).
  // null = use derived mood.
  moodOverride: MoodKey | null;
}

const DEFAULT_TWEAKS: Tweaks = {
  form: "fennec",
  personality: "cheerful",
  moodOverride: null,
};

function useTweaks(): [Tweaks, (patch: Partial<Tweaks>) => void] {
  const [tw, setTw] = useState<Tweaks>(DEFAULT_TWEAKS);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("clau:tweaks");
      if (raw) setTw({ ...DEFAULT_TWEAKS, ...JSON.parse(raw) });
    } catch {
      // noop
    }
  }, []);

  const update = useCallback((patch: Partial<Tweaks>) => {
    setTw((cur) => {
      const next = { ...cur, ...patch };
      try {
        window.localStorage.setItem("clau:tweaks", JSON.stringify(next));
      } catch {
        // noop
      }
      return next;
    });
  }, []);

  return [tw, update];
}

// ── Visitor identity (optional handle, remembered in localStorage) ────
// Used in `visitor_name` on POST /api/interact so the creature can
// attribute learned-things to real people ("Marco taught me 'defenestrate'").
function useVisitorName(): [string, (n: string) => void] {
  const [n, setN] = useState<string>("");
  useEffect(() => {
    try {
      const r = window.localStorage.getItem("clau:visitor_name");
      if (r) setN(r);
    } catch {
      // noop
    }
  }, []);
  const update = useCallback((val: string) => {
    const trimmed = val.slice(0, 40);
    setN(trimmed);
    try {
      if (trimmed) window.localStorage.setItem("clau:visitor_name", trimmed);
      else window.localStorage.removeItem("clau:visitor_name");
    } catch {
      // noop
    }
  }, []);
  return [n, update];
}

function TweaksPanel({
  tw,
  setTw,
  onClose,
}: {
  tw: Tweaks;
  setTw: (patch: Partial<Tweaks>) => void;
  onClose: () => void;
}) {
  return (
    <div
      style={{
        position: "fixed",
        right: 18,
        bottom: 18,
        zIndex: 10000,
        width: 380,
        maxHeight: "80vh",
        overflowY: "auto",
        background: "#FBF7F1",
        color: "#2A1D14",
        borderRadius: 16,
        border: "1px solid rgba(42,29,20,.12)",
        boxShadow: "0 30px 60px -20px rgba(0,0,0,.4)",
        fontFamily: "'Space Grotesk',-apple-system,sans-serif",
        padding: 18,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 14,
        }}
      >
        <div>
          <div
            style={{
              fontFamily: "'Fraunces',serif",
              fontSize: 20,
              fontWeight: 600,
              lineHeight: 1,
            }}
          >
            Tweaks
          </div>
          <div
            style={{
              fontSize: 11,
              opacity: 0.6,
              marginTop: 3,
              letterSpacing: ".08em",
              textTransform: "uppercase",
            }}
          >
            Form & personality
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => setTw(DEFAULT_TWEAKS)}
            style={{
              background: "transparent",
              border: "1px solid rgba(42,29,20,.15)",
              borderRadius: 999,
              padding: "4px 10px",
              fontSize: 11,
              color: "#2A1D14",
              cursor: "pointer",
            }}
          >
            reset
          </button>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "1px solid rgba(42,29,20,.15)",
              borderRadius: 999,
              padding: "4px 10px",
              fontSize: 11,
              color: "#2A1D14",
              cursor: "pointer",
            }}
          >
            close
          </button>
        </div>
      </div>

      <div
        style={{
          fontSize: 11,
          letterSpacing: ".14em",
          textTransform: "uppercase",
          opacity: 0.55,
          marginBottom: 8,
        }}
      >
        Form
      </div>
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 6,
        }}
      >
        {FORM_KEYS.map((f) => (
          <FormThumb
            key={f}
            form={f}
            selected={tw.form === f}
            onClick={() => setTw({ form: f })}
          />
        ))}
      </div>
      <div
        style={{
          fontSize: 11,
          fontStyle: "italic",
          opacity: 0.7,
          marginBottom: 18,
        }}
      >
        {FORMS[tw.form].subtitle}
      </div>

      <div
        style={{
          fontSize: 11,
          letterSpacing: ".14em",
          textTransform: "uppercase",
          opacity: 0.55,
          marginBottom: 8,
        }}
      >
        Personality
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {PERSONALITIES.map((p) => (
          <button
            key={p}
            onClick={() => setTw({ personality: p })}
            style={{
              padding: "7px 12px",
              borderRadius: 999,
              border:
                tw.personality === p
                  ? "1.5px solid #E8753B"
                  : "1px solid rgba(42,29,20,.15)",
              background: tw.personality === p ? "#E8753B" : "#fff",
              color: tw.personality === p ? "#fff" : "#2A1D14",
              fontSize: 12,
              cursor: "pointer",
              fontWeight: 500,
              transition: "all .12s",
            }}
          >
            {p}
          </button>
        ))}
      </div>

      <div
        style={{
          fontSize: 11,
          letterSpacing: ".14em",
          textTransform: "uppercase",
          opacity: 0.55,
          marginTop: 18,
          marginBottom: 8,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
        }}
      >
        <span>Mood override</span>
        <span style={{ fontSize: 10, opacity: 0.7, letterSpacing: 0 }}>
          QA / demo
        </span>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          onClick={() => setTw({ moodOverride: null })}
          style={{
            padding: "6px 10px",
            borderRadius: 999,
            border:
              tw.moodOverride == null
                ? "1.5px solid #E8753B"
                : "1px solid rgba(42,29,20,.15)",
            background: tw.moodOverride == null ? "#E8753B" : "#fff",
            color: tw.moodOverride == null ? "#fff" : "#2A1D14",
            fontSize: 11,
            cursor: "pointer",
            fontWeight: 600,
            fontStyle: "italic",
          }}
        >
          derived
        </button>
        {MOOD_KEYS.map((m) => (
          <button
            key={m}
            onClick={() => setTw({ moodOverride: m })}
            style={{
              padding: "6px 10px",
              borderRadius: 999,
              border:
                tw.moodOverride === m
                  ? "1.5px solid #E8753B"
                  : "1px solid rgba(42,29,20,.15)",
              background: tw.moodOverride === m ? "#E8753B" : "#fff",
              color: tw.moodOverride === m ? "#fff" : "#2A1D14",
              fontSize: 11,
              cursor: "pointer",
              fontWeight: 500,
              transition: "all .12s",
            }}
          >
            {m}
          </button>
        ))}
      </div>

      <div
        style={{
          marginTop: 16,
          padding: 10,
          background: "rgba(232,117,59,.08)",
          borderRadius: 8,
          fontSize: 11,
          opacity: 0.8,
          lineHeight: 1.4,
        }}
      >
        Inspirations: fennec fox (alert ears), owlet (thoughtful), red panda
        (fluffy), axolotl (smiley amphibian), sprite (Ghibli-ish antennae).
        All share the same orange palette + face system so personality reads
        across forms.
      </div>
    </div>
  );
}

function FormThumb({
  form,
  selected,
  onClick,
}: {
  form: FormKey;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        width: 82,
        height: 96,
        border: "none",
        cursor: "pointer",
        background: selected ? "#2A1D14" : "#fff",
        color: selected ? "#FFE1C2" : "#2A1D14",
        borderRadius: 10,
        padding: 6,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        boxShadow: selected
          ? "0 0 0 2px #E8753B, 0 6px 14px -6px rgba(0,0,0,.3)"
          : "0 1px 2px rgba(0,0,0,.1)",
        transition: "all .15s",
      }}
    >
      <div
        style={{
          width: 60,
          height: 60,
          background: selected ? "#3a2a1c" : "#FFF3E6",
          borderRadius: 6,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        <PixelSprite form={form} face="content" frame={0} scale={4.5} />
      </div>
      <div
        style={{
          fontFamily: "'Space Grotesk',sans-serif",
          fontSize: 10,
          letterSpacing: ".05em",
          fontWeight: 600,
        }}
      >
        {FORMS[form].label}
      </div>
    </button>
  );
}

// ── Styles ──────────────────────────────────────────────────────

const styles: Record<string, CSSProperties> = {
  root: {
    position: "fixed",
    inset: 0,
    background: "#1c1a18",
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr) 400px",
    fontFamily: "'Space Grotesk', -apple-system, sans-serif",
    color: CLAU.paper,
    overflow: "hidden",
  },
  left: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    padding: "28px 32px",
    background: `
      radial-gradient(ellipse at 50% 120%, #3a2a1e 0%, #1c1a18 55%),
      linear-gradient(180deg, #241f1a 0%, #1c1a18 100%)`,
    overflow: "hidden",
  },
  topRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 16,
    zIndex: 2,
  },
  brand: { display: "flex", alignItems: "center", gap: 10 },
  wordmark: {
    fontFamily: "'Fraunces', serif",
    fontSize: 26,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    color: CLAU.orange,
    lineHeight: 1,
  },
  sub: {
    fontSize: 10,
    letterSpacing: ".18em",
    textTransform: "uppercase",
    color: "rgba(255,243,230,.5)",
    marginTop: 4,
  },
  liveRow: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    fontSize: 11,
    letterSpacing: ".1em",
    textTransform: "uppercase",
    color: "rgba(255,243,230,.7)",
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "#ff4e3e",
    animation: "clau-live 1.4s ease-in-out infinite",
    boxShadow: "0 0 10px rgba(255,78,62,.7)",
  },
  pill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    borderRadius: 999,
    background: "rgba(255,243,230,.07)",
    border: "1px solid rgba(255,243,230,.12)",
    fontSize: 11,
  },
  stage: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  lcd: {
    width: "min(680px, 100%)",
    aspectRatio: "16/10",
    background: "linear-gradient(180deg,#b8c48a 0%, #9ca87a 100%)",
    borderRadius: 22,
    boxShadow: `
      inset 0 4px 14px rgba(0,0,0,.35), inset 0 -2px 4px rgba(255,255,255,.2),
      0 0 0 10px #3a1f0e, 0 0 0 12px #1a0d04,
      0 30px 60px -20px rgba(232,117,59,.3)`,
    position: "relative",
    overflow: "hidden",
  },
  scan: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    background:
      "repeating-linear-gradient(0deg, rgba(0,0,0,.035) 0px, rgba(0,0,0,.035) 1px, transparent 1px, transparent 3px)",
  },
  scanGlow: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    background:
      "linear-gradient(180deg, transparent, rgba(255,255,255,.07) 50%, transparent)",
    animation: "clau-scan 6s linear infinite",
  },
  moodBadge: {
    position: "absolute",
    top: 14,
    left: "50%",
    transform: "translateX(-50%)",
    padding: "4px 12px",
    borderRadius: 999,
    background: "rgba(46,58,31,.15)",
    border: "1.5px solid rgba(46,58,31,.35)",
    fontFamily: "'VT323',monospace",
    fontSize: 18,
    color: CLAU.lcdInk,
    letterSpacing: ".14em",
    textTransform: "uppercase",
  },
  statsRow: {
    position: "absolute",
    bottom: 14,
    left: 16,
    right: 16,
    display: "flex",
    justifyContent: "space-between",
    fontFamily: "'VT323',monospace",
    fontSize: 16,
    color: CLAU.lcdInk,
    opacity: 0.75,
  },
  bottomBar: {
    display: "flex",
    gap: 10,
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    marginTop: 16,
    fontSize: 11,
    color: "rgba(255,243,230,.55)",
  },
  tagPill: {
    padding: "5px 10px",
    borderRadius: 999,
    background: "rgba(255,243,230,.06)",
    border: "1px solid rgba(255,243,230,.1)",
    color: "rgba(255,243,230,.75)",
    cursor: "pointer",
    fontSize: 11,
    fontFamily: "'JetBrains Mono',monospace",
    transition: "all .12s",
  },
  right: {
    display: "flex",
    flexDirection: "column",
    background: "#111",
    borderLeft: "1px solid rgba(255,243,230,.08)",
    minHeight: 0,
  },
  chatHeader: {
    padding: "16px 20px",
    borderBottom: "1px solid rgba(255,243,230,.08)",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: 11,
    letterSpacing: ".16em",
    textTransform: "uppercase",
    color: "rgba(255,243,230,.5)",
  },
  chatFeed: {
    flex: 1,
    overflowY: "auto",
    padding: "12px 18px",
    display: "flex",
    flexDirection: "column",
    gap: 2,
    minHeight: 0,
  },
  chatInputRow: {
    padding: 12,
    borderTop: "1px solid rgba(255,243,230,.08)",
    display: "flex",
    gap: 8,
    background: "#0c0a08",
  },
  chatInput: {
    flex: 1,
    background: "rgba(255,243,230,.05)",
    border: "1px solid rgba(255,243,230,.1)",
    borderRadius: 10,
    padding: "10px 12px",
    color: CLAU.paper,
    fontSize: 13,
    fontFamily: "'Space Grotesk',sans-serif",
    outline: "none",
  },
  sendBtn: {
    padding: "10px 14px",
    border: "none",
    borderRadius: 10,
    background: CLAU.orange,
    color: "#fff",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    fontFamily: "'Space Grotesk',sans-serif",
  },
};

// ── Main app ───────────────────────────────────────────────────

function Inner() {
  const [tw, setTw] = useTweaks();
  const clau = useClau("v1");
  const { personality, form, moodOverride } = tw;
  // Override is a visual-only QA/demo hook — it swaps the rendered mood so
  // animators can inspect mood-specific body keyframes without grinding stats.
  // Actual state-driven logic (dialogue bucket, stat decay) still uses clau.mood.
  const effectiveMood: MoodKey = moodOverride ?? clau.mood;

  // Keep the latest reactive values in a ref so mount-once intervals don't
  // thrash on each re-render (useClau returns a fresh object each render).
  const latest = useRef({ clau, personality, form });
  useEffect(() => {
    latest.current = { clau, personality, form };
  });

  // PixelSprite now drives its own random blink (4–7s cadence, 140ms flick).
  // We no longer push a global frame tick — it made every mood look half-blinked.

  // Optional visitor handle (localStorage) + ref so run() sees latest without
  // forcing its useCallback to retake a dep.
  const [visitorName, setVisitorName] = useVisitorName();
  const visitorNameRef = useRef(visitorName);
  useEffect(() => {
    visitorNameRef.current = visitorName;
  }, [visitorName]);

  // Real cross-visitor counts, polled from /api/state.
  const [viewersLastHour, setViewersLastHour] = useState<number>(0);
  const [totalInteractions, setTotalInteractions] = useState<number>(0);
  useEffect(() => {
    let mounted = true;
    const pull = async () => {
      try {
        const r = await fetch("/api/state");
        if (!r.ok) return;
        const d = await r.json();
        if (!mounted) return;
        setViewersLastHour(d.viewers_last_hour ?? 0);
        setTotalInteractions(d.creature?.total_interactions ?? 0);
      } catch {
        // offline — keep last value
      }
    };
    void pull();
    const id = setInterval(pull, 7000);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, []);

  // Refs for feed dedupe + idle-utterance gating.
  const selfSentIds = useRef<Set<string>>(new Set());
  const seenFeedIds = useRef<Set<string>>(new Set());
  const lastFeedMsgAt = useRef<number>(0);
  // Shared between run() and the feed poller so POST can advance the
  // watermark before the next poll fires — closes the self-echo race.
  const sinceIsoRef = useRef<string>(new Date().toISOString());

  const rememberSelfId = useCallback((id: string) => {
    const s = selfSentIds.current;
    s.add(id);
    // FIFO cap at 50 (Set preserves insertion order).
    if (s.size > 50) {
      const first = s.values().next().value;
      if (first !== undefined) s.delete(first);
    }
  }, []);

  const [msgs, setMsgs] = useState<ChatMsg[]>(() => [
    { kind: "sys", t: "you joined the stream. clau doesn't notice yet." },
    { kind: "sys", t: "type /help for commands, or just say something." },
    { kind: "clau", t: pickLine("cheerful", "idle") },
  ]);

  const push = useCallback((m: ChatMsg) => {
    setMsgs((ms) => {
      const next = [...ms, { ...m, id: Date.now() + Math.random() }];
      return next.length > 80 ? next.slice(-80) : next;
    });
  }, []);

  const feedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [msgs]);

  const [action, setAction] = useState<ActiveAction | null>(null);
  const actionIdRef = useRef(0);
  const playAction = useCallback((kind: ActionKind, duration = 2200) => {
    const id = ++actionIdRef.current;
    setAction({ kind, duration, id });
    playSound(kind);
  }, []);
  const clearAction = useCallback(() => setAction(null), []);

  // Mute toggle — persisted to localStorage
  const [muted, setMutedState] = useState(false);
  useEffect(() => { setMutedState(loadMutedPref()); }, []);
  const toggleMute = useCallback(() => {
    setMutedState((v) => {
      setMuted(!v);
      return !v;
    });
  }, []);

  // Evolution ceremony — fires when stage advances
  const prevStageRef = useRef<Stage>(clau.stage);
  const [ceremonyStageName, setCeremonyStageName] = useState<string | null>(null);
  useEffect(() => {
    const prev = prevStageRef.current;
    const next = clau.stage;
    if (next !== prev) {
      prevStageRef.current = next;
      if (
        (prev === "baby" && next === "teen") ||
        (prev === "teen" && next === "adult")
      ) {
        setCeremonyStageName(next);
        playSound("evolution");
      }
    }
  }, [clau.stage]);

  // Mount-once intervals:
  // - feed poller: real cross-visitor chat (3s) — the Thesis-B source of truth.
  // - star actions: ambient narrator (kept — theater, not faked users).
  // - idle clau utterance: only fires when the real feed has been silent >30s.
  useEffect(() => {
    const feedId = setInterval(async () => {
      try {
        const r = await fetch(
          "/api/feed?since=" + encodeURIComponent(sinceIsoRef.current),
        );
        if (!r.ok) return;
        const d = (await r.json()) as {
          interactions?: Array<{
            id: string;
            visitor_name: string;
            action_type: string;
            message: string | null;
            creature_response: string | null;
            created_at: string;
          }>;
        };
        const items = d.interactions ?? [];
        for (const it of items) {
          // ISO-8601 timestamps sort lexicographically, so > is a valid
          // watermark comparison (no Date parsing needed).
          if (it.created_at > sinceIsoRef.current) sinceIsoRef.current = it.created_at;
          if (seenFeedIds.current.has(it.id)) continue;
          seenFeedIds.current.add(it.id);
          // Cap seen-set to avoid unbounded growth over long sessions.
          if (seenFeedIds.current.size > 200) {
            const first = seenFeedIds.current.values().next().value;
            if (first !== undefined) seenFeedIds.current.delete(first);
          }
          // Skip our own echoed messages.
          if (selfSentIds.current.has(it.id)) continue;
          const name = it.visitor_name || "anonymous";
          const msgText = it.message ?? `[${it.action_type}]`;
          push({ kind: "viewer", name, color: viewerColor(name), t: msgText });
          if (it.creature_response) {
            push({ kind: "clau", t: it.creature_response });
          }
          lastFeedMsgAt.current = Date.now();
        }
      } catch {
        // offline — skip this tick
      }
    }, 3000);

    const starId = setInterval(() => {
      if (Math.random() < 0.75) {
        push({ kind: "star", t: pickFrom(STAR_ACTIONS) });
        if (Math.random() < 0.4) {
          latest.current.clau.triggerMood(pickFrom(QUIRKY_MOODS), 6000);
        }
      }
    }, 8500);

    const utterId = setInterval(() => {
      // Only fill silence — if a real message arrived recently, stay quiet.
      if (Date.now() - lastFeedMsgAt.current < 30000) return;
      const { clau: c, personality: p } = latest.current;
      const bucket: DialogueBucket =
        c.mood === "hungry" || c.mood === "feral"
          ? "hungry"
          : c.mood === "tired" || c.mood === "dissociating"
            ? "tired"
            : c.mood === "sad" || c.mood === "melancholy"
              ? "sad"
              : c.mood === "joyful"
                ? "joyful"
                : "idle";
      push({ kind: "clau", t: pickLine(p, bucket) });
    }, 13000);

    return () => {
      clearInterval(feedId);
      clearInterval(starId);
      clearInterval(utterId);
    };
  }, [push]);

  const [input, setInput] = useState("");
  const [tweaksOpen, setTweaksOpen] = useState(false);

  const run = useCallback(
    async (raw: string) => {
      const cmd = raw.trim();
      if (!cmd) return;
      push({ kind: "you", name: "you", t: cmd });

      const slash = cmd.match(/^\/(\w+)(?:\s+(.+))?$/);
      if (slash) {
        const verb = slash[1].toLowerCase();
        const actMap: Record<string, ActKind & ActionKind> = {
          feed: "feed",
          play: "play",
          pet: "pet",
          clean: "clean",
          tidy: "clean",
          train: "train",
          teach: "train",
          walk: "walk",
        };
        if (verb === "help") {
          push({
            kind: "sys",
            t: "commands: /feed /play /pet /clean /train /walk /sleep /wake /stats /reset · plain text talks to clau",
          });
        } else if (verb === "stats") {
          const { hunger, joy, energy, bond } = clau.stats;
          push({
            kind: "sys",
            t: `hunger ${Math.round(hunger)} · joy ${Math.round(joy)} · energy ${Math.round(energy)} · bond ${Math.round(bond)} · mood ${clau.mood}`,
          });
        } else if (verb === "reset") {
          clau.reset();
          push({ kind: "sys", t: "pet reset. it forgives you. probably." });
        } else if (verb === "sleep") {
          if (!clau.sleeping) clau.toggleSleep();
          playAction("sleep", 2600);
          push({ kind: "clau", t: pickLine(personality, "tired") });
        } else if (verb === "wake") {
          if (clau.sleeping) clau.toggleSleep();
          playAction("wake", 1800);
          push({ kind: "clau", t: "fine fine FINE i'm up." });
        } else if (actMap[verb]) {
          const mapped = actMap[verb];
          clau.act(mapped);
          playAction(mapped, mapped === "feed" ? 2800 : mapped === "play" ? 2800 : mapped === "pet" ? 3600 : 2400);
          const bucket: DialogueBucket =
            verb === "feed" ? "fed" : verb === "play" ? "played" : "idle";
          push({ kind: "clau", t: pickLine(personality, bucket) });
        } else {
          push({ kind: "sys", t: `unknown command: /${verb}. try /help.` });
        }
        return;
      }

      // Plain chat → real POST /api/interact. Creature response comes from Claude.
      clau.act("chat");
      playSound("chat");
      push({ kind: "sys", t: "clau is thinking…" });
      try {
        const r = await fetch("/api/interact", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "talk",
            message: cmd,
            visitor_name: visitorNameRef.current || "anonymous",
          }),
        });
        setMsgs((ms) => ms.filter((m) => m.t !== "clau is thinking…"));
        if (!r.ok) {
          push({ kind: "sys", t: `(clau is napping — status ${r.status})` });
          push({ kind: "clau", t: pickLine(personality, "idle") });
          return;
        }
        const d = (await r.json()) as {
          response: string;
          interaction_id?: string;
          creature?: { last_interaction_at?: string };
        };
        // Advance the feed watermark past our just-sent row BEFORE the next
        // poll fires — otherwise the poller races and echoes our own message.
        const writtenAt = d.creature?.last_interaction_at;
        if (writtenAt && writtenAt > sinceIsoRef.current) {
          sinceIsoRef.current = writtenAt;
        }
        if (d.interaction_id) rememberSelfId(d.interaction_id);
        push({ kind: "clau", t: d.response });
        lastFeedMsgAt.current = Date.now();
      } catch {
        setMsgs((ms) => ms.filter((m) => m.t !== "clau is thinking…"));
        push({ kind: "sys", t: "(offline — scripted fallback)" });
        push({ kind: "clau", t: pickLine(personality, "idle") });
      }
    },
    [clau, personality, playAction, push, rememberSelfId],
  );

  const quickCmds = ["/feed", "/play", "/pet", "/clean", "/walk", "/train", "/sleep"];

  return (
    <div style={styles.root}>
      <div style={styles.left}>
        <div style={styles.topRow}>
          <div>
            <div style={styles.brand}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  background: CLAU.orange,
                  boxShadow: `0 0 18px ${CLAU.orange}60, inset 0 -4px 0 ${CLAU.orangeHi}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: "'Fraunces',serif",
                  fontWeight: 700,
                  fontSize: 16,
                  color: "#fff",
                }}
              >
                c
              </div>
              <div>
                <div style={styles.wordmark}>claumagotchi</div>
                <div style={styles.sub}>public pet · 24/7 · always orange</div>
              </div>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 8,
            }}
          >
            <div style={styles.liveRow}>
              <div style={styles.liveDot} />
              <span>LIVE</span>
              <span style={{ color: "rgba(255,243,230,.9)" }}>
                {viewersLastHour} raising it
              </span>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <span style={styles.pill}>{FORMS[form].label}</span>
              <span style={styles.pill}>{clau.stage}</span>
              <span style={styles.pill}>
                day {Math.floor(clau.age / 24) + 1}
              </span>
              <button
                onClick={toggleMute}
                title={muted ? "unmute" : "mute"}
                style={{
                  ...styles.pill,
                  cursor: "pointer",
                  background: muted ? "rgba(255,78,62,.15)" : "rgba(255,243,230,.07)",
                  border: muted ? "1px solid #ff4e3e" : "1px solid rgba(255,243,230,.12)",
                  color: muted ? "#ff4e3e" : "rgba(255,243,230,.75)",
                  fontSize: 14,
                  padding: "3px 8px",
                }}
              >
                {muted ? "🔇" : "🔊"}
              </button>
              <button
                onClick={() => setTweaksOpen((v) => !v)}
                style={{
                  ...styles.pill,
                  cursor: "pointer",
                  background: tweaksOpen
                    ? "rgba(232,117,59,.2)"
                    : "rgba(255,243,230,.07)",
                  border: tweaksOpen
                    ? `1px solid ${CLAU.orange}`
                    : "1px solid rgba(255,243,230,.12)",
                  color: tweaksOpen
                    ? CLAU.orange
                    : "rgba(255,243,230,.75)",
                }}
              >
                tweaks
              </button>
            </div>
          </div>
        </div>

        <div style={styles.stage}>
          <div style={styles.lcd}>
            <div style={styles.scan} />
            <div style={styles.scanGlow} />
            <div
              style={{
                position: "absolute",
                top: 10,
                left: 14,
                fontFamily: "'VT323',monospace",
                color: CLAU.lcdInk,
                fontSize: 18,
                letterSpacing: ".12em",
                opacity: 0.7,
              }}
            >
              CLAU · v0.4
            </div>
            <div
              style={{
                position: "absolute",
                top: 10,
                right: 14,
                fontFamily: "'VT323',monospace",
                color: CLAU.lcdInk,
                fontSize: 18,
                letterSpacing: ".12em",
                opacity: 0.7,
              }}
            >
              AGE {Math.floor(clau.age / 10)}
            </div>

            <div style={styles.moodBadge}>
              <span
                style={{
                  display: "inline-block",
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: MOODS[effectiveMood].vibe,
                  marginRight: 8,
                  verticalAlign: "middle",
                }}
              />
              {MOODS[effectiveMood].label}
            </div>

            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <PixelSprite
                form={form}
                face={MOODS[effectiveMood].face}
                moodKey={effectiveMood}
                scale={18}
                cheeks={
                  effectiveMood === "affectionate" ||
                  effectiveMood === "vibing" ||
                  effectiveMood === "cozy"
                }
                actionKind={action?.kind}
              />
            </div>

            <LCDOverlays
              mood={effectiveMood}
              action={action}
              onActionDone={clearAction}
            />

            {ceremonyStageName && (
              <EvolutionCeremony
                stage={ceremonyStageName}
                onDone={() => setCeremonyStageName(null)}
              />
            )}

            <div style={styles.statsRow}>
              <span>HUN {Math.round(clau.stats.hunger)}</span>
              <span>JOY {Math.round(clau.stats.joy)}</span>
              <span>NRG {Math.round(clau.stats.energy)}</span>
              <span>BND {Math.round(clau.stats.bond)}</span>
            </div>
          </div>
        </div>

        <div style={styles.bottomBar}>
          <span style={{ opacity: 0.55 }}>quick:</span>
          {quickCmds.map((c) => (
            <button
              key={c}
              style={styles.tagPill}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "rgba(232,117,59,.15)";
                e.currentTarget.style.borderColor = CLAU.orange;
                e.currentTarget.style.color = CLAU.orange;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "rgba(255,243,230,.06)";
                e.currentTarget.style.borderColor = "rgba(255,243,230,.1)";
                e.currentTarget.style.color = "rgba(255,243,230,.75)";
              }}
              onClick={() => run(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div style={styles.right}>
        <div style={styles.chatHeader}>
          <span>public chat</span>
          <span>
            {viewersLastHour} raising · {totalInteractions} interactions
          </span>
        </div>
        <div
          style={{
            padding: "8px 12px",
            borderBottom: "1px solid rgba(255,243,230,.08)",
            display: "flex",
            gap: 8,
            alignItems: "center",
            background: "#0a0a0a",
          }}
        >
          <span
            style={{
              fontSize: 10,
              opacity: 0.5,
              letterSpacing: ".14em",
              textTransform: "uppercase",
              color: "rgba(255,243,230,.55)",
            }}
          >
            call me
          </span>
          <input
            value={visitorName}
            onChange={(e) => setVisitorName(e.target.value)}
            placeholder="(optional — credits your teachings)"
            maxLength={40}
            style={{
              flex: 1,
              background: "rgba(255,243,230,.04)",
              border: "1px solid rgba(255,243,230,.08)",
              borderRadius: 6,
              padding: "4px 8px",
              color: "rgba(255,243,230,.85)",
              fontSize: 12,
              fontFamily: "'JetBrains Mono',monospace",
              outline: "none",
            }}
          />
        </div>
        <div style={styles.chatFeed} ref={feedRef}>
          {msgs.map((m) => (
            <ChatRow key={m.id ?? m.t} m={m} />
          ))}
        </div>
        <div style={styles.chatInputRow}>
          <input
            style={styles.chatInput}
            placeholder="say something… or type /help"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const v = input;
                setInput("");
                void run(v);
              }
            }}
          />
          <button
            style={styles.sendBtn}
            onClick={() => {
              const v = input;
              setInput("");
              void run(v);
            }}
          >
            send
          </button>
        </div>
      </div>

      {tweaksOpen && (
        <TweaksPanel
          tw={tw}
          setTw={setTw}
          onClose={() => setTweaksOpen(false)}
        />
      )}
    </div>
  );
}

export default function ClauApp() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return <Inner />;
}
