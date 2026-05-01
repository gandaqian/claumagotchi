"use client";

// The main Globlet app — public tamagotchi with chat-driven commands.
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CLAU,
  MOOD_FACES,
  MOOD_KEYS,
  MOODS,
  MoodKey,
  viewerColor,
} from "./data";
import { FORMS, FormKey, PixelSprite, useReducedMotion } from "./forms";
import {
  ActionAnim,
  ActionKind,
  ActiveAction,
  BurstRequest,
  EmotionOverlay,
} from "./overlays";
import { EvolutionCeremony } from "./EvolutionCeremony";
import { MemoryPill } from "./MemoryPill";
import { playSound, setMuted, isMuted, loadMutedPref } from "../../lib/sound";
import { speak as speakText, appendSpeak, cancelSpeech, warmKokoro, warmVoices, unlockSpeech } from "../../lib/voice";
import type {
  AmbientBeat,
  Creature,
  Reaction,
  ReactionBody,
  ReactionFace,
  ReactionParticle,
  ReactionSound,
  MoodShift,
} from "@/types";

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
  sessionScore: number;
}

const INITIAL_STATS: Stats = { hunger: 72, joy: 80, energy: 66, bond: 40 };

type ActKind = "feed" | "play" | "pet" | "clean" | "train" | "walk" | "chat";

interface ClauState {
  stats: Stats;
  stage: Stage;
  mood: MoodKey;
  age: number;
  sleeping: boolean;
  sessionScore: number;
  act: (kind: ActKind) => void;
  toggleSleep: () => void;
  reset: () => void;
  syncStats: (s: Partial<Stats>) => void;
  triggerMood: (mood: MoodKey, durMs?: number) => void;
  bumpScore: (amount: number) => void;
  rewardTicks: Record<keyof Stats, number>;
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
  const [sessionScore, setSessionScore] = useState<number>(initial?.sessionScore ?? 0);
  const [sleeping, setSleeping] = useState(false);
  const moodLockRef = useRef<{ mood: MoodKey; until: number } | null>(null);

  // Stage derives from age — design rule: baby→teen at 300, teen→adult at 800.
  const stage: Stage = age > 800 ? "adult" : age > 300 ? "teen" : "baby";

  // Persist
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "clau:" + ns,
        JSON.stringify({ stats, stage, mood, age, sessionScore } satisfies PersistedState),
      );
    } catch {
      // noop
    }
  }, [ns, stats, stage, mood, age, sessionScore]);

  // Mood is owned by the AI now (heartbeat ambient beats + interaction
  // mood_shifts), set via triggerMood. The only client-side override is a
  // visual safety floor: if the creature is asleep or has effectively no
  // energy, force "sleeping" regardless of what the LLM last picked. This
  // exists so a stuck heartbeat can't leave the creature looking awake
  // while it's mechanically passed out.
  //
  // BUT — respect an active AI-set mood lock. Local stats diverge across
  // browsers (each tab has its own NRG localStorage); when another viewer
  // interacts and the LLM sends a mood, this tab must show that mood for
  // the lock duration even if our local NRG is 0. After the lock expires
  // we snap back to "sleeping". Without this guard, cross-browser /train
  // on a tab whose NRG already drained shows nothing.
  useEffect(() => {
    if ((sleeping || stats.energy < 5) && mood !== "sleeping") {
      const lock = moodLockRef.current;
      if (lock && lock.until > Date.now()) return;
      setMood("sleeping");
    }
  }, [sleeping, stats.energy, mood]);

  // Passive decay — wrap in a transition so the tick doesn't interrupt
  // active sprite animations or chat scrolling. Rates tuned 4× slower than
  // the original (hunger 0.7→0.18, joy 0.35→0.09, energy 0.45→0.12) so a
  // returning visitor can find the creature content, not in crisis. Full
  // hunger drain now takes ~33min of active idle instead of ~8min.
  useEffect(() => {
    const id = setInterval(() => {
      startTransition(() => {
        setStats((s) => ({
          hunger: Math.max(0, s.hunger - (sleeping ? 0.06 : 0.18)),
          joy: Math.max(0, s.joy - (sleeping ? 0.02 : 0.09)),
          energy: sleeping
            ? Math.min(100, s.energy + 2.2)
            : Math.max(0, s.energy - 0.12),
          bond: s.bond,
        }));
        setAge((a) => a + 1);
      });
    }, 3500);
    return () => clearInterval(id);
  }, [sleeping]);

  // Reward-pulse ticks — incremented for each stat that an action *intends*
  // to raise, regardless of whether the value is clamped at the ceiling. This
  // is what drives the green glow in VitalsHUD: a pegged joy=100 still flashes
  // on a friendly chat so the visitor feels the landing. Separate ticks per
  // key so simultaneous bumps (e.g. feed → hunger+joy+bond) can each pulse.
  const [rewardTicks, setRewardTicks] = useState<Record<keyof Stats, number>>({
    hunger: 0,
    energy: 0,
    joy: 0,
    bond: 0,
  });
  const pulseReward = useCallback((keys: (keyof Stats)[]) => {
    setRewardTicks((t) => {
      const n = { ...t };
      for (const k of keys) n[k] = t[k] + 1;
      return n;
    });
  }, []);

  const act = useCallback((kind: ActKind) => {
    setStats((s) => {
      const n = { ...s };
      if (kind === "feed") {
        n.hunger = Math.min(100, s.hunger + 28);
        n.energy = Math.min(100, s.energy + 3);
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
        n.energy = Math.min(100, s.energy + 5);
        n.bond = Math.min(100, s.bond + 2);
      }
      if (kind === "chat") {
        n.bond = Math.min(100, s.bond + 3);
        n.joy = Math.min(100, s.joy + 4);
      }
      return n;
    });
    // Keys this action *intends* to raise. Declared outside the setStats
    // updater because the updater may run lazily; pulseReward must not depend
    // on the updater having fired by the time we call it.
    const rewardMap: Record<ActKind, (keyof Stats)[]> = {
      feed:  ["hunger", "energy", "joy", "bond"],
      play:  ["joy", "bond"],
      clean: ["joy", "bond"],
      train: ["joy", "bond"],
      walk:  ["joy", "bond"],
      pet:   ["joy", "energy", "bond"],
      chat:  ["joy", "bond"],
    };
    pulseReward(rewardMap[kind]);
  }, [pulseReward]);

  const syncStats = useCallback((s: Partial<Stats>) => {
    setStats((prev) => ({ ...prev, ...s }));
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

  const bumpScore = useCallback((amount: number) => {
    setSessionScore((s) => s + amount);
  }, []);

  return {
    stats,
    stage,
    mood,
    age,
    sleeping,
    sessionScore,
    act,
    syncStats,
    toggleSleep,
    reset,
    triggerMood,
    bumpScore,
    rewardTicks,
  };
}

// ── Chat message model ──────────────────────────────────────────

type MemorySource = "cache" | "keyword" | "both";

type ChatMsg =
  | { id?: number; kind: "sys"; t: string }
  | { id?: number; kind: "star"; t: string }
  | { id?: number; kind: "learned"; t: string }
  | {
      id?: number;
      kind: "clau";
      t: string;
      memories?: string[];
      memorySource?: MemorySource;
      memoryAttributions?: string[];
      noticing?: string | null;
    }
  | { id?: number; kind: "dream"; t: string }
  | { id?: number; kind: "daydream"; t: string }
  | { id?: number; kind: "you"; name: string; t: string }
  | { id?: number; kind: "viewer"; name: string; color: string; t: string };

function TypingDots() {
  const dot: CSSProperties = {
    display: "inline-block",
    width: 4,
    height: 4,
    borderRadius: 0,
    background: CLAU.orange,
    animation: "clau-typing-dot 1s ease-in-out infinite",
  };
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 3,
        padding: "6px 10px",
        margin: "2px 0",
        fontFamily: "'VT323',monospace",
        fontSize: 14,
        color: "rgba(232,117,59,.5)",
      }}
      aria-label="clau is thinking"
    >
      <span style={{ marginRight: 4, opacity: 0.5 }}>&gt;</span>
      <span style={{ ...dot, animationDelay: "0s" }} />
      <span style={{ ...dot, animationDelay: ".15s" }} />
      <span style={{ ...dot, animationDelay: ".3s" }} />
    </div>
  );
}

// Shared font stacks — VT323 for retro labels, JetBrains Mono for readable body.
const FONT_BODY = "'JetBrains Mono','SF Mono',ui-monospace,monospace";
const FONT_LABEL = "'VT323',monospace";

function ChatRow({ m }: { m: ChatMsg }) {
  if (m.kind === "star") {
    return (
      <div
        style={{
          color: "#ffc884",
          fontFamily: FONT_BODY,
          fontSize: 11,
          padding: "3px 8px",
          margin: "2px 0",
          animation: "clau-slidein .22s ease-out",
          fontStyle: "italic",
        }}
      >
        ✦ {m.t}
      </div>
    );
  }
  if (m.kind === "learned") {
    return (
      <div
        style={{
          margin: "2px 4px 4px 12px",
          padding: "3px 8px",
          background: "rgba(255,217,59,.04)",
          borderLeft: "2px solid rgba(255,217,59,.25)",
          borderRadius: 0,
          animation: "clau-learned-pop .32s ease-out",
          opacity: 0.6,
        }}
      >
        <span
          style={{
            fontSize: 13,
            letterSpacing: ".14em",
            textTransform: "uppercase",
            color: "rgba(255,217,59,.7)",
            fontFamily: FONT_LABEL,
            marginRight: 5,
          }}
        >
          TAUGHT:
        </span>
        <span style={{ fontSize: 11, color: "rgba(255,243,230,.65)", fontFamily: FONT_BODY }}>
          {m.t}
        </span>
      </div>
    );
  }
  if (m.kind === "sys") {
    return (
      <div
        style={{
          color: "rgba(255,243,230,.4)",
          fontFamily: FONT_BODY,
          fontSize: 11,
          padding: "3px 8px",
          animation: "clau-slidein .22s ease-out",
        }}
      >
        {m.t}
      </div>
    );
  }
  if (m.kind === "dream") {
    return (
      <div
        style={{
          margin: "3px 2px 3px 8px",
          padding: "5px 10px",
          color: "rgba(199,184,255,.78)",
          fontFamily: FONT_BODY,
          fontSize: 12,
          lineHeight: 1.45,
          background: "rgba(120,100,180,.06)",
          borderLeft: "2px solid rgba(160,140,220,.35)",
          borderRadius: 0,
          animation: "clau-slidein .35s ease-out",
        }}
      >
        <span style={{ opacity: 0.6, fontSize: 13, letterSpacing: ".12em", fontFamily: FONT_LABEL }}>
          DREAM:{" "}
        </span>
        {m.t}
      </div>
    );
  }
  if (m.kind === "daydream") {
    return (
      <div
        style={{
          margin: "3px 2px 3px 8px",
          padding: "5px 10px",
          color: "rgba(255,230,150,.72)",
          fontFamily: FONT_BODY,
          fontSize: 12,
          lineHeight: 1.45,
          background: "rgba(200,160,60,.04)",
          borderLeft: "2px solid rgba(220,180,80,.3)",
          borderRadius: 0,
          animation: "clau-slidein .25s ease-out",
        }}
      >
        <span style={{ opacity: 0.55, fontSize: 13, letterSpacing: ".12em", fontFamily: FONT_LABEL }}>
          DAYDREAM:{" "}
        </span>
        {m.t}
      </div>
    );
  }
  if (m.kind === "clau") {
    return (
      <div className="clau-msg-clau">
        <div
          style={{
            fontSize: 13,
            letterSpacing: ".14em",
            textTransform: "uppercase",
            color: CLAU.orange,
            fontFamily: FONT_LABEL,
            marginBottom: 2,
          }}
        >
          GLOBLET
        </div>
        <div style={{ fontSize: 12.5, color: "#FFF3E6", lineHeight: 1.45, fontFamily: FONT_BODY }}>
          {m.t}
        </div>
        {m.noticing && (
          <div
            style={{
              fontSize: 11,
              color: "rgba(255,243,230,.5)",
              fontFamily: FONT_BODY,
              marginTop: 3,
              fontStyle: "italic",
            }}
            aria-label="globlet's self-observation"
          >
            &gt; {m.noticing}
          </div>
        )}
        {m.memories && m.memories.length > 0 && (
          <MemoryPill memories={m.memories} source={m.memorySource} attributions={m.memoryAttributions} />
        )}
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
        fontSize: 12.5,
        lineHeight: 1.45,
        fontFamily: FONT_BODY,
        animation: "clau-slidein .22s ease-out",
      }}
    >
      <span style={{ color: nameColor, fontWeight: 600, marginRight: 6 }}>
        {m.name}
      </span>
      <span
        style={{
          color: m.t.startsWith("/") ? CLAU.orange : "rgba(255,243,230,.88)",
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
  burst,
}: {
  mood: MoodKey;
  action: ActiveAction | null;
  onActionDone: () => void;
  burst?: BurstRequest | null;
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
    <>
      {/* Particle/emotion layer — clipped to LCD bezel so bursts stay inside. */}
      <div
        ref={ref}
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          overflow: "hidden",
        }}
      >
        <EmotionOverlay mood={mood} center={center} burst={burst} />
      </div>
      {/* Action layer — overflow:visible so sleep blanket / Z's / wake burst
          rays can extend past the LCD bezel without being clipped. Shares the
          same measurement as the EmotionOverlay above (both children of the
          same LCD parent), so `center` math is identical. zIndex above the
          sprite layer so the chat bubble + action art stack on top. */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          overflow: "visible",
          zIndex: 5,
        }}
      >
        <ActionAnim action={action} center={center} onDone={onActionDone} />
      </div>
    </>
  );
}

// ── Tweaks (form + mood-override picker) ────────────────────────

interface Tweaks {
  form: FormKey;
  // QA/demo aid: when set, bypasses the derived mood so animators can inspect
  // mood-specific body keyframes (smug, plotting, bored, cozy-groove, etc.).
  // null = use derived mood.
  moodOverride: MoodKey | null;
}

const DEFAULT_TWEAKS: Tweaks = {
  form: "globlet",
  moodOverride: null,
};

function useTweaks(): [Tweaks, (patch: Partial<Tweaks>) => void] {
  const [tw, setTw] = useState<Tweaks>(DEFAULT_TWEAKS);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("clau:tweaks");
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Tweaks>;
      // Earlier versions of the app shipped multiple form keys; stale
      // localStorage values like form="claumagotchi" now crash the render
      // because FORMS only knows "globlet". Validate and fall back.
      const safeForm = parsed.form && parsed.form in FORMS ? parsed.form : DEFAULT_TWEAKS.form;
      setTw({ ...DEFAULT_TWEAKS, ...parsed, form: safeForm, moodOverride: null });
    } catch {
      // noop
    }
  }, []);

  const update = useCallback((patch: Partial<Tweaks>) => {
    setTw((cur) => {
      const next = { ...cur, ...patch };
      try {
        window.localStorage.setItem("clau:tweaks", JSON.stringify({ ...next, moodOverride: null }));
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
            Form & mood override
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
            onClick={() => {
              if (typeof window === "undefined") return;
              if (
                !window.confirm(
                  "Wipe all local state? Clears tweaks, mood/stats cache, visitor name, mute pref. Reloads.",
                )
              ) return;
              ["clau:tweaks", "clau:v1", "clau:visitor_name", "clau:muted"].forEach(
                (k) => window.localStorage.removeItem(k),
              );
              window.location.reload();
            }}
            style={{
              background: "transparent",
              border: "1px solid rgba(180,40,40,.35)",
              borderRadius: 999,
              padding: "4px 10px",
              fontSize: 11,
              color: "#a02828",
              cursor: "pointer",
            }}
            title="Clears localStorage and reloads — nukes any stuck moodOverride or stale state"
          >
            wipe local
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
        Inspired by the Claude Code mascot: a chunky orange chibi with two
        Anthropic-asterisk rays on top, expressive dot eyes, and a cream
        belly. Mood drives posture, breath, ear-twitch, and face cycling.
      </div>
    </div>
  );
}

// ── Styles ──────────────────────────────────────────────────────

const styles: Record<string, CSSProperties> = {
  root: {
    position: "fixed",
    inset: 0,
    background: "#1c1a18",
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
    bottom: 16,
    left: 16,
    right: 16,
    display: "flex",
    gap: 10,
    alignItems: "stretch",
  },
  statCard: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 3,
    padding: "3px 5px",
    borderRadius: 3,
  },
  statHead: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    color: CLAU.lcdInk,
    fontFamily: "'VT323',monospace",
    fontSize: 15,
    lineHeight: 1,
    letterSpacing: ".1em",
  },
  statIcon: {
    display: "inline-flex",
    width: 11,
    height: 11,
  },
  statLabel: { flex: 1 },
  statValue: {
    fontVariantNumeric: "tabular-nums",
    opacity: 0.78,
  },
  statBar: {
    display: "grid",
    gridTemplateColumns: "repeat(10, 1fr)",
    gap: 1,
    padding: 1,
    border: `1px solid ${CLAU.lcdInk}`,
    background: "rgba(46,58,31,.08)",
    borderRadius: 2,
    height: 9,
    boxSizing: "border-box",
  },
  statSeg: { boxSizing: "border-box" },
  statSegFilled: { background: CLAU.lcdInk },
  statSegEmpty: {
    border: "1px solid rgba(46,58,31,.45)",
    background: "transparent",
  },
  bottomBar: {
    display: "flex",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    marginTop: 14,
    fontSize: 11,
    color: "rgba(255,243,230,.5)",
    fontFamily: "'JetBrains Mono','SF Mono',ui-monospace,monospace",
  },
  tagPill: {
    padding: "5px 10px",
    borderRadius: 2,
    background: "rgba(255,243,230,.06)",
    border: "1px solid rgba(255,243,230,.1)",
    color: "rgba(255,243,230,.7)",
    cursor: "pointer",
    fontSize: 11,
    fontFamily: "'JetBrains Mono','SF Mono',ui-monospace,monospace",
    letterSpacing: ".04em",
    transition: "all .12s",
    textTransform: "uppercase" as const,
  },
  right: {
    minHeight: 0,
    position: "relative",
  },
  chatHeader: {
    padding: "10px 14px",
    borderBottom: "1px solid rgba(255,243,230,.12)",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: 15,
    letterSpacing: ".14em",
    textTransform: "uppercase",
    color: "rgba(255,243,230,.6)",
    fontFamily: "'VT323',monospace",
    background: "rgba(46,58,31,.08)",
  },
  chatFeed: {
    flex: 1,
    overflowY: "auto",
    padding: "10px 14px",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    minHeight: 0,
    position: "relative",
    zIndex: 1,
  },
  chatInputRow: {
    padding: "8px 10px",
    borderTop: "1px solid rgba(255,243,230,.12)",
    display: "flex",
    gap: 6,
    background: "rgba(14,18,8,.9)",
    alignItems: "center",
  },
  chatInput: {
    flex: 1,
    background: "rgba(255,243,230,.04)",
    border: "1px solid rgba(255,243,230,.12)",
    borderRadius: 2,
    padding: "8px 10px",
    color: "#FFF3E6",
    fontSize: 12.5,
    fontFamily: "'JetBrains Mono','SF Mono',ui-monospace,monospace",
    outline: "none",
  },
  sendBtn: {
    padding: "8px 14px",
    border: "1px solid rgba(232,117,59,.4)",
    borderRadius: 2,
    background: "rgba(232,117,59,.15)",
    color: CLAU.orange,
    fontSize: 14,
    fontWeight: 400,
    cursor: "pointer",
    fontFamily: "'VT323',monospace",
    letterSpacing: ".1em",
    textTransform: "uppercase",
    transition: "all .12s",
  },
};

// ── Vitals HUD — pixel icons + segmented bars, bottom of LCD ───

function IconHunger({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" fill={CLAU.lcdInk}>
      <rect x="3" y="0" width="2" height="1" />
      <rect x="2" y="1" width="4" height="1" />
      <rect x="1" y="2" width="6" height="2" />
      <rect x="2" y="4" width="4" height="1" />
      <rect x="3" y="5" width="2" height="2" />
      <rect x="2" y="7" width="3" height="1" />
    </svg>
  );
}

function IconEnergy({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" fill={CLAU.lcdInk}>
      <rect x="4" y="0" width="2" height="1" />
      <rect x="3" y="1" width="2" height="1" />
      <rect x="2" y="2" width="2" height="1" />
      <rect x="1" y="3" width="5" height="1" />
      <rect x="4" y="4" width="2" height="1" />
      <rect x="3" y="5" width="2" height="1" />
      <rect x="2" y="6" width="2" height="1" />
      <rect x="1" y="7" width="2" height="1" />
    </svg>
  );
}

function IconJoy({ size = 11 }: { size?: number }) {
  // ":D" silhouette: two 2x2 eye blocks + three-row U-shape mouth. The extra
  // bottom row brings ink weight in line with IconHunger/Energy/Bond so the
  // face doesn't read as anemic next to its peers at 11px.
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" fill={CLAU.lcdInk}>
      <rect x="1" y="1" width="2" height="2" />
      <rect x="5" y="1" width="2" height="2" />
      <rect x="0" y="5" width="1" height="1" />
      <rect x="7" y="5" width="1" height="1" />
      <rect x="1" y="6" width="6" height="1" />
      <rect x="2" y="7" width="4" height="1" />
    </svg>
  );
}

function IconBond({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" fill={CLAU.lcdInk}>
      <rect x="1" y="0" width="2" height="1" />
      <rect x="5" y="0" width="2" height="1" />
      <rect x="0" y="1" width="8" height="3" />
      <rect x="1" y="4" width="6" height="1" />
      <rect x="2" y="5" width="4" height="1" />
      <rect x="3" y="6" width="2" height="1" />
    </svg>
  );
}

const VITALS: {
  key: keyof Stats;
  label: string;
  Icon: React.FC<{ size?: number }>;
}[] = [
  { key: "hunger", label: "HUN", Icon: IconHunger },
  { key: "energy", label: "NRG", Icon: IconEnergy },
  { key: "joy",    label: "JOY", Icon: IconJoy },
  { key: "bond",   label: "BND", Icon: IconBond },
];

const SEG_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function VitalsHUD({
  stats,
  rewardTicks,
  deltaFlash,
}: {
  stats: Stats;
  rewardTicks?: Record<keyof Stats, number>;
  deltaFlash?: { id: number; values: Partial<Record<keyof Stats, number>> } | null;
}) {
  // Track the last tick we've pulsed for so each bump yields exactly one
  // short-lived "reward" className. Uses refs so a re-render from another
  // source doesn't retrigger stale pulses.
  const lastSeenRef = useRef<Record<string, number>>({});
  const [pulsing, setPulsing] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!rewardTicks) return;
    const nextPulses: Record<string, number> = {};
    for (const { key } of VITALS) {
      const t = rewardTicks[key] ?? 0;
      const prev = lastSeenRef.current[key] ?? 0;
      if (t > prev) {
        lastSeenRef.current[key] = t;
        nextPulses[key] = t;
      }
    }
    if (Object.keys(nextPulses).length === 0) return;
    setPulsing((p) => ({ ...p, ...nextPulses }));
    const timers = Object.keys(nextPulses).map((k) =>
      setTimeout(() => {
        setPulsing((p) => {
          // Only clear if this pulse hasn't been superseded.
          if (p[k] !== nextPulses[k]) return p;
          const np = { ...p };
          delete np[k];
          return np;
        });
      }, 650),
    );
    return () => timers.forEach(clearTimeout);
  }, [rewardTicks]);

  // Delta floaters — shown for 1.2s, fade via clau-float keyframe.
  const lastSeenDeltaIdRef = useRef(0);
  const [activeDelta, setActiveDelta] = useState<Partial<Record<keyof Stats, number>> | null>(null);
  useEffect(() => {
    if (!deltaFlash || deltaFlash.id === lastSeenDeltaIdRef.current) return;
    lastSeenDeltaIdRef.current = deltaFlash.id;
    setActiveDelta(deltaFlash.values);
    const t = setTimeout(() => setActiveDelta(null), 1200);
    return () => clearTimeout(t);
  }, [deltaFlash]);

  const statTooltip = (key: keyof Stats, v: number): string => {
    const states: Record<keyof Stats, [string, string, string, string]> = {
      hunger: ["starving", "feed it", "ok", "stuffed"],
      energy: ["running on fumes", "tired", "fine", "buzzing"],
      joy:    ["miserable", "meh", "thriving", "ecstatic"],
      bond:   ["stranger", "getting there", "trusts you", "soulmate"],
    };
    const labels: Record<keyof Stats, string> = { hunger: "hunger", energy: "energy", joy: "joy", bond: "bond" };
    const [s0, s1, s2, s3] = states[key];
    const state = v < 20 ? s0 : v < 50 ? s1 : v < 80 ? s2 : s3;
    return `${labels[key]}. ${v} — ${state}.`;
  };

  return (
    <div style={styles.statsRow}>
      {VITALS.map(({ key, label, Icon }) => {
        const v = Math.max(0, Math.min(100, Math.round(stats[key])));
        const filled = Math.round(v / 10);
        const critical = v < 20;
        const isPulsing = pulsing[key] != null;
        const delta = activeDelta?.[key];
        const showDelta = delta != null && Math.round(delta) !== 0;
        return (
          <div
            key={key}
            title={statTooltip(key, v)}
            className={isPulsing ? "clau-vitals-reward" : undefined}
            style={{ ...styles.statCard, position: "relative" }}
          >
            {showDelta && (
              <div
                key={`${key}-delta-${deltaFlash?.id}`}
                style={{
                  position: "absolute",
                  top: 0,
                  left: "50%",
                  transform: "translateX(-50%)",
                  pointerEvents: "none",
                  fontFamily: "'JetBrains Mono',monospace",
                  fontSize: 10,
                  fontWeight: 700,
                  color: delta! > 0 ? "#8cdc78" : "#ff6b6b",
                  animation: "clau-float 1.2s ease-out forwards",
                  whiteSpace: "nowrap",
                  zIndex: 10,
                }}
              >
                {delta! > 0 ? "+" : ""}{Math.round(delta!)}
              </div>
            )}
            <div style={styles.statHead}>
              <span style={styles.statIcon}><Icon size={11} /></span>
              <span style={styles.statLabel}>{label}</span>
              <span style={styles.statValue}>{String(v).padStart(2, "0")}</span>
            </div>
            <div
              className={
                critical ? "clau-vitals-bar is-critical" : "clau-vitals-bar"
              }
              style={styles.statBar}
            >
              {SEG_INDICES.map((i) => {
                const isFilled = i < filled;
                const isTip = i === filled - 1 && filled > 0 && filled < 10;
                return (
                  <span
                    key={i}
                    style={{
                      ...styles.statSeg,
                      ...(isFilled ? styles.statSegFilled : styles.statSegEmpty),
                      ...(isTip
                        ? { animation: "clau-vitals-tip 0.85s steps(2) infinite" }
                        : null),
                    }}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Main app ───────────────────────────────────────────────────

function Inner() {
  const [tw, setTw] = useTweaks();
  const clau = useClau("v1");
  const { form, moodOverride } = tw;
  // Override is a visual-only QA/demo hook — it swaps the rendered mood so
  // animators can inspect mood-specific body keyframes without grinding stats.
  // Actual state-driven logic (dialogue bucket, stat decay) still uses clau.mood.
  const effectiveMood: MoodKey = moodOverride ?? clau.mood;

  // Sub-emotion cycler: even while idling in one mood, the face drifts across
  // a small pool every 12-30s so the creature never looks frozen. Faster for
  // energetic moods (joyful/feral), slower for low-arousal moods (tired/sleeping).
  // No immediate reroll on mood change — the next scheduled tick picks a face
  // from the new pool, avoiding a visible snap when ambient beats briefly lock
  // a different mood.
  const [subFace, setSubFace] = useState<ReactionFace>("soft");
  const subFacePoolRef = useRef<ReactionFace[]>(MOOD_FACES[effectiveMood] ?? ["soft"]);
  useEffect(() => {
    const pool = MOOD_FACES[effectiveMood] ?? ["soft"];
    subFacePoolRef.current = pool;
    if (pool.length <= 1) {
      setSubFace(pool[0]);
      return;
    }
    const isEnergetic =
      effectiveMood === "joyful" ||
      effectiveMood === "feral" ||
      effectiveMood === "vibing" ||
      effectiveMood === "cranky" ||
      effectiveMood === "plotting" ||
      effectiveMood === "hungry";
    const isCalm = effectiveMood === "tired" || effectiveMood === "sleeping" || effectiveMood === "dissociating";
    const minMs = isEnergetic ? 3500 : isCalm ? 10000 : 6500;
    const maxMs = isEnergetic ? 7000 : isCalm ? 18000 : 12000;
    let alive = true;
    let handle: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      if (!alive) return;
      const p = subFacePoolRef.current;
      setSubFace(p[Math.floor(Math.random() * p.length)]);
      handle = setTimeout(tick, minMs + Math.random() * (maxMs - minMs));
    };
    handle = setTimeout(tick, minMs + Math.random() * (maxMs - minMs));
    return () => {
      alive = false;
      if (handle) clearTimeout(handle);
    };
  }, [effectiveMood]);

  // Keep the latest reactive values in a ref so mount-once intervals don't
  // thrash on each re-render (useClau returns a fresh object each render).
  const latest = useRef({ clau, form });
  useEffect(() => {
    latest.current = { clau, form };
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
  // Server-authoritative stage + age. Client simulation still runs locally
  // (legacy), but these fields drive the visible pills so the header matches
  // reality instead of decayed localStorage values.
  const [serverStage, setServerStage] = useState<string | null>(null);
  const [serverAgeHours, setServerAgeHours] = useState<number | null>(null);
  // Track the freshest REM dream id so we can surface new dreams into the
  // chat feed exactly once. Initialized to null so the FIRST dream we see
  // after mount registers as "new" (good for hot reloads during dev).
  const lastSeenDreamIdRef = useRef<string | null>(null);
  const dreamSeenOnMount = useRef(false);
  const lastSeenDaydreamIdRef = useRef<string | null>(null);
  const daydreamSeenOnMount = useRef(false);
  // One-shot: hydrate stats + mood from server on first successful /api/state
  // poll so stale localStorage values don't persist across sessions.
  const hasSyncedStatsRef = useRef(false);
  useEffect(() => {
    let mounted = true;
    const pull = async () => {
      try {
        const v = visitorNameRef.current;
        const qs =
          v && v.trim().length > 0 ? `?visitor=${encodeURIComponent(v)}` : "";
        const r = await fetch(`/api/state${qs}`);
        if (!r.ok) return;
        const d = await r.json();
        if (!mounted) return;
        setViewersLastHour(d.viewers_last_hour ?? 0);
        setTotalInteractions(d.creature?.total_interactions ?? 0);
        setServerStage(d.creature?.stage ?? null);
        setServerAgeHours(d.creature?.age_hours ?? null);
        // One-shot stat + mood hydration from server so stale localStorage
        // values are replaced on every fresh page load.
        if (!hasSyncedStatsRef.current && d.creature) {
          hasSyncedStatsRef.current = true;
          const c = d.creature as Creature;
          latest.current.clau.syncStats({
            hunger: c.hunger,
            energy: c.energy,
            joy: c.happiness,
          });
          // No moodLockRef guard here: at mount the SSE connection hasn't
          // opened yet, so no ambient beat can be in-flight to overwrite.
          // The 1000ms lock is safe for this initial hydration.
          if (c.mood && MOOD_KEYS.includes(c.mood as MoodKey)) {
            latest.current.clau.triggerMood(c.mood as MoodKey, 1000);
          }
        }
        // Surface a fresh dream as a chat-feed message — but only if it's
        // genuinely new this session. On mount we record the current dream
        // id without pushing, so reloading the page doesn't re-announce an
        // old dream.
        const dream = d.last_dream as
          | { id: string; content: string; created_at: string }
          | null;
        if (dream) {
          if (!dreamSeenOnMount.current) {
            lastSeenDreamIdRef.current = dream.id;
            dreamSeenOnMount.current = true;
          } else if (dream.id !== lastSeenDreamIdRef.current) {
            lastSeenDreamIdRef.current = dream.id;
            push({ kind: "dream", t: dream.content });
          }
        } else {
          dreamSeenOnMount.current = true;
        }
        const daydream = d.last_daydream as
          | { id: string; content: string }
          | null;
        if (daydream) {
          if (!daydreamSeenOnMount.current) {
            lastSeenDaydreamIdRef.current = daydream.id;
            daydreamSeenOnMount.current = true;
          } else if (daydream.id !== lastSeenDaydreamIdRef.current) {
            lastSeenDaydreamIdRef.current = daydream.id;
            push({ kind: "daydream", t: daydream.content });
          }
        } else {
          daydreamSeenOnMount.current = true;
        }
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
    // push is stable via useCallback; intentionally excluded from deps to
    // avoid re-creating the polling interval on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the client-side stat tracker flips the creature into sleeping
  // (because energy hit 0), fire POST /api/sleep with reason='energy'. The
  // server's cooldown guard in dreamInternal() prevents duplication if the
  // user also ran /sleep at the same time. Fire-and-forget; the generated
  // dream will surface through the /api/state poll above.
  const lastSleepingRef = useRef(false);
  useEffect(() => {
    if (clau.sleeping && !lastSleepingRef.current) {
      void fetch("/api/sleep", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "energy" }),
      }).catch(() => {
        // best-effort; server may still be coming up
      });
    }
    lastSleepingRef.current = clau.sleeping;
  }, [clau.sleeping]);

  const sendBtnRef = useRef<HTMLButtonElement>(null);
  const lcdRef = useRef<HTMLDivElement>(null);

  // Refs for feed dedupe.
  const selfSentIds = useRef<Set<string>>(new Set());
  const seenFeedIds = useRef<Set<string>>(new Set());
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

  const hasReceivedFirstReplyRef = useRef(false);
  const welcomedThisSessionRef = useRef(false);

  const [msgs, setMsgs] = useState<ChatMsg[]>(() => [
    { kind: "sys", t: "you joined the stream. clau doesn't notice yet." },
    { kind: "sys", t: "type /help for commands, or just say something." },
  ]);
  // Seed the chat with the last few cross-visitor interactions on mount so a
  // fresh visitor lands in a living room instead of silence. Ids get
  // registered in seenFeedIds and sinceIsoRef is advanced to the newest
  // row's timestamp so the SSE subscription and poller don't re-render the
  // same rows live.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/feed?limit=8");
        if (!r.ok) return;
        const { interactions } = (await r.json()) as {
          interactions: Array<{
            id: string;
            visitor_name: string | null;
            action_type: string;
            message: string | null;
            creature_response: string | null;
            created_at: string;
          }>;
        };
        if (cancelled || !Array.isArray(interactions) || interactions.length === 0) return;
        const ordered = [...interactions].reverse();
        const seeded: ChatMsg[] = [];
        // Negative ids keep seed rows distinct from live push() ids (which are
        // Date.now()+Math.random() — positive). Using Date.now()+Math.random()
        // in a tight synchronous loop collides at the 4th decimal because the
        // float has only ~13 fractional bits left after the 12-digit epoch.
        let seedIdx = 0;
        for (const it of ordered) {
          seenFeedIds.current.add(it.id);
          if (it.created_at > sinceIsoRef.current) sinceIsoRef.current = it.created_at;
          const rawName = it.visitor_name || "anonymous";
          // Backwards-compat: old dream rows logged visitor as "clau"; the
          // creature is now named Globlet. Normalize on render so legacy rows
          // match the rebrand without touching the DB.
          const name = rawName.toLowerCase() === "clau" ? "globlet" : rawName;
          const msgText = it.message ?? `[${it.action_type}]`;
          seeded.push({
            kind: "viewer",
            name,
            color: viewerColor(name),
            t: msgText,
            id: -(++seedIdx),
          });
          if (it.creature_response) {
            seeded.push({
              kind: "clau",
              t: it.creature_response,
              id: -(++seedIdx),
            });
          }
        }
        setMsgs((ms) => [...seeded, ...ms]);
      } catch {
        // Seeding is a nicety; don't block the UI if /api/feed is unreachable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  // True while a /api/interact POST is in flight — drives the typing-dots row
  // pinned at the bottom of the chat feed. Cleaner than a sentinel chat row.
  const [isThinking, setIsThinking] = useState(false);
  // Increments on every ambient beat. Used as a React `key` on the heartbeat
  // indicator dot so its CSS animation restarts (pops) each tick — visible
  // confirmation a beat just landed even if the current line/mood is similar.
  const [beatCount, setBeatCount] = useState(0);
  const [showTour, setShowTour] = useState(false);
  const [tourExiting, setTourExiting] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(max-width: 768px)").matches
      : false
  );
  const [mobileScale, setMobileScale] = useState(12);
  const mobileCreatureRef = useRef<HTMLDivElement | null>(null);
  const [chatSheetOpen, setChatSheetOpen] = useState(false);
  const [speechBubble, setSpeechBubble] = useState<{ text: string; key: number } | null>(null);
  const mobileSheetFeedRef = useRef<HTMLDivElement>(null);
  const tourCardRef = useRef<HTMLDivElement>(null);
  const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  // ── Mouth lip-sync ────────────────────────────────────────────────────
  // Classic Tamagotchi beep-beep mouth. When a clau message lands, toggle
  // an open-mouth cell on/off every ~110ms for ~700ms so the creature looks
  // like it's actually talking. Cheapest possible aliveness hack and has
  // been missing since day 1.
  const [mouthOpen, setMouthOpen] = useState(false);
  const mouthIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mouthStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerLipSync = useCallback((durationMs = 700) => {
    if (mouthIntervalRef.current) clearInterval(mouthIntervalRef.current);
    if (mouthStopTimerRef.current) clearTimeout(mouthStopTimerRef.current);
    setMouthOpen(true);
    mouthIntervalRef.current = setInterval(() => {
      setMouthOpen((prev) => !prev);
    }, 110);
    mouthStopTimerRef.current = setTimeout(() => {
      if (mouthIntervalRef.current) {
        clearInterval(mouthIntervalRef.current);
        mouthIntervalRef.current = null;
      }
      setMouthOpen(false);
    }, durationMs);
  }, []);

  useEffect(() => () => {
    if (mouthIntervalRef.current) clearInterval(mouthIntervalRef.current);
    if (mouthStopTimerRef.current) clearTimeout(mouthStopTimerRef.current);
  }, []);

  const push = useCallback((m: ChatMsg): number => {
    const id = Date.now() + Math.random();
    // Capture whether this is the first CLAU message OUTSIDE setMsgs so the
    // ref mutation doesn't happen inside a state-updater (React 19 dev mode
    // double-invokes updaters, which would flip the ref on the discarded run).
    const isFirstClau = m.kind === "clau" && !hasReceivedFirstReplyRef.current;
    if (isFirstClau) hasReceivedFirstReplyRef.current = true;
    setMsgs((ms) => {
      const base = isFirstClau
        ? ms.filter((r) => !(r.kind === "sys" && r.t.startsWith("you joined the stream")))
        : ms;
      const next = [...base, { ...m, id }];
      return next.length > 80 ? next.slice(-80) : next;
    });
    // Lip-sync only for clau speech — not system messages, not user input.
    // Length-scaled: longer messages talk longer, up to 1.4s cap.
    if (m.kind === "clau" && typeof m.t === "string") {
      const dur = Math.min(1400, 400 + m.t.length * 25);
      triggerLipSync(dur);
    }
    return id;
  }, [triggerLipSync]);

  // Patch an existing message's text by id. Used by the streaming reply
  // path to append tokens into a ghost clau bubble. Keeps lip-sync alive by
  // retriggering briefly on each token burst (so the mouth keeps moving).
  const patchMsgText = useCallback((id: number, t: string) => {
    setMsgs((ms) =>
      ms.map((m) =>
        m.id === id && "t" in m ? ({ ...m, t } as ChatMsg) : m,
      ),
    );
  }, []);

  // Attach a noticing line (Higher-Order Thought self-observation) to a
  // clau message. Rendered as a faint italic sub-line beneath the reply.
  // Sparse — populated on ~1 turn in 4 by the LLM, null otherwise.
  const patchMsgNoticing = useCallback(
    (id: number, noticing: string | null | undefined) => {
      if (!noticing) return;
      setMsgs((ms) =>
        ms.map((m) =>
          m.id === id && m.kind === "clau"
            ? ({ ...m, noticing } as ChatMsg)
            : m,
        ),
      );
    },
    [],
  );

  // Attach recalled memories to a clau message (the ghost bubble). Rendered
  // as the MemoryPill under the reply so the visitor sees that their words
  // triggered semantic recall — the visible surface of the memory stack.
  const patchMsgMemories = useCallback(
    (id: number, memories: string[], source?: MemorySource, attributions?: string[]) => {
      setMsgs((ms) =>
        ms.map((m) =>
          m.id === id && m.kind === "clau"
            ? ({ ...m, memories, memorySource: source, memoryAttributions: attributions } as ChatMsg)
            : m,
        ),
      );
    },
    [],
  );

  const feedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
    if (mobileSheetFeedRef.current) mobileSheetFeedRef.current.scrollTop = mobileSheetFeedRef.current.scrollHeight;
  }, [msgs, isThinking]);

  const [action, setAction] = useState<ActiveAction | null>(null);
  const actionIdRef = useRef(0);
  const playAction = useCallback((kind: ActionKind, duration = 2200) => {
    const id = ++actionIdRef.current;
    setAction({ kind, duration, id });
    playSound(kind);
  }, []);
  const clearAction = useCallback(() => setAction(null), []);

  // ── LLM reaction dispatcher ─────────────────────────────────────
  // Every /api/interact reply carries an optional `reaction` with 4 channels
  // (face/body/particles/sound). Each channel is independent and self-clearing.
  // Reduced-motion gates the high-amplitude body gestures and particle bursts
  // (the vestibular ones) — face changes and sounds still fire because they
  // carry the emotional signal without movement.
  const reducedMotion = useReducedMotion();
  const [reactionBody, setReactionBody] = useState<ReactionBody | null>(null);
  const reactionBodyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [burstReq, setBurstReq] = useState<BurstRequest | null>(null);
  const burstIdRef = useRef(0);
  // pinnedFace wins over the sub-emotion cycler for ~2.5s after a reply;
  // PixelSprite reads it via `expressionFace={pinnedFace ?? subFace}`.
  const [pinnedFace, setPinnedFace] = useState<ReactionFace | null>(null);
  const pinnedFaceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Mirror `action` into a ref so the fetch handler reads the live value on
  // response arrival — not the value that was closed over when the fetch fired.
  // Prevents a reaction body from dispatching on top of a slash-command action
  // that the user clicked while the LLM was still thinking.
  const actionRef = useRef<ActiveAction | null>(null);
  useEffect(() => { actionRef.current = action; }, [action]);

  // Generation counter for reaction cancellation. Every new reaction bumps it.
  // Any setTimeout that fires late checks its captured gen against the current
  // value and bails if stale. This is how we prevent an un-pin (or a cascade
  // beat from an old reaction) from clobbering the current reaction.
  // Extensible: Phase 2 staged reactions will schedule multiple beats; each
  // will capture gen once at dispatch time.
  const reactionGenRef = useRef(0);

  const triggerReactionBody = useCallback((body: ReactionBody, durMs = 1500) => {
    const gen = reactionGenRef.current;
    setReactionBody(body);
    if (reactionBodyTimer.current) clearTimeout(reactionBodyTimer.current);
    reactionBodyTimer.current = setTimeout(() => {
      if (gen !== reactionGenRef.current) return;
      setReactionBody(null);
    }, durMs);
  }, []);

  const triggerFace = useCallback((face: ReactionFace, durMs = 3500) => {
    const gen = reactionGenRef.current;
    setPinnedFace(face);
    if (pinnedFaceTimer.current) clearTimeout(pinnedFaceTimer.current);
    pinnedFaceTimer.current = setTimeout(() => {
      if (gen !== reactionGenRef.current) return;
      setPinnedFace(null);
    }, durMs);
  }, []);

  // MoodShift strings come from the LLM response. Map each to a MoodKey the
  // client understands. Null = no mood lock triggered by the reply.
  const moodShiftToMoodKey = useCallback(
    (shift: MoodShift): MoodKey | null => {
      switch (shift) {
        case "happier":      return "joyful";
        case "sadder":       return "melancholy";
        case "more_excited": return "vibing";
        case "more_anxious": return "cranky";
        case "more_chaotic": return "plotting";
        case "none":
        default:             return null;
      }
    },
    [],
  );

  useEffect(() => () => {
    if (reactionBodyTimer.current) clearTimeout(reactionBodyTimer.current);
    if (pinnedFaceTimer.current) clearTimeout(pinnedFaceTimer.current);
  }, []);

  // ── Eye tracking ─────────────────────────────────────────────────────
  // The creature's eyes follow the cursor (subtle, eased via CSS transition)
  // and glance toward the chat input when it's focused. Max ~4px drift so
  // the pupils never leave their sockets. Transition lives on the EyeLayer
  // inside PixelSprite; we just publish a target offset here.
  const spriteWrapperRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const [eyeOffset, setEyeOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const inputFocusedRef = useRef(false);
  // Idle eye-dart: every 4-8s pick a random offset for ~200ms, then rest.
  // Reads as "scanning" — one of the highest-ROI aliveness signals.
  const eyeDartRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sprite = spriteWrapperRef.current;
    if (!sprite) return;
    // pointermove fires at 60-120Hz. Raw setState per event would rerender
    // the whole Inner() tree hundreds of times per second. Throttle via rAF
    // and skip the state update when the integer-rounded offset didn't move
    // — eyes only travel ±4px total, so most moves round to the same pixel.
    const MAX_DRIFT = 4;
    let pending: { x: number; y: number } | null = null;
    let rafId: number | null = null;
    // Cache the sprite rect; invalidate on window resize/scroll.
    let rect = sprite.getBoundingClientRect();
    const refreshRect = () => { rect = sprite.getBoundingClientRect(); };
    const handleMove = (e: PointerEvent) => {
      if (inputFocusedRef.current) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / (rect.width / 2);
      const dy = (e.clientY - cy) / (rect.height / 2);
      pending = {
        x: Math.round(Math.max(-1, Math.min(1, dx)) * MAX_DRIFT),
        y: Math.round(Math.max(-1, Math.min(1, dy)) * (MAX_DRIFT / 2)),
      };
      if (rafId != null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const next = pending;
        if (!next) return;
        setEyeOffset((prev) =>
          prev.x === next.x && prev.y === next.y ? prev : next,
        );
      });
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("resize", refreshRect);
    window.addEventListener("scroll", refreshRect, true);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("resize", refreshRect);
      window.removeEventListener("scroll", refreshRect, true);
      if (rafId != null) cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const input = chatInputRef.current;
    if (!input) return;
    const onFocus = () => {
      inputFocusedRef.current = true;
      // Chat input lives BELOW the sprite on most layouts, so glance down+right.
      setEyeOffset({ x: 3, y: 3 });
    };
    const onBlur = () => {
      inputFocusedRef.current = false;
      setEyeOffset({ x: 0, y: 0 });
    };
    input.addEventListener("focus", onFocus);
    input.addEventListener("blur", onBlur);
    return () => {
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
    };
  }, []);

  // Mirror pinnedFace into a ref so the eye-dart timer reads the live value
  // without re-subscribing the entire interval chain every time a reaction
  // pins a new face.
  const pinnedFaceRef = useRef<ReactionFace | null>(null);
  useEffect(() => { pinnedFaceRef.current = pinnedFace; }, [pinnedFace]);

  // Periodic eye-dart during idle — a quick saccade every 4-8s so the
  // creature reads as scanning. Suppressed when cursor/input is driving
  // the eyes, AND while a reaction face is pinned — a starry-eyed creature
  // making intentional eye contact shouldn't suddenly look away.
  useEffect(() => {
    let alive = true;
    const schedule = () => {
      const delay = 4000 + Math.random() * 4000;
      eyeDartRef.current = setTimeout(() => {
        if (!alive) return;
        const suppressed = inputFocusedRef.current || pinnedFaceRef.current !== null;
        if (!suppressed) {
          const dartX = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2);
          const dartY = (Math.random() - 0.5) * 3;
          setEyeOffset({ x: dartX, y: dartY });
          eyeDartRef.current = setTimeout(() => {
            if (!alive) return;
            if (!inputFocusedRef.current && pinnedFaceRef.current === null) {
              setEyeOffset({ x: 0, y: 0 });
            }
            schedule();
          }, 220);
        } else {
          schedule();
        }
      }, delay);
    };
    schedule();
    return () => {
      alive = false;
      if (eyeDartRef.current) clearTimeout(eyeDartRef.current);
    };
  }, []);

  // Mute toggle — persisted to localStorage
  const [muted, setMutedState] = useState(false);
  useEffect(() => { setMutedState(loadMutedPref()); warmVoices(); warmKokoro(); }, []);
  const toggleMute = useCallback(() => {
    setMutedState((v) => {
      const next = !v;
      setMuted(next);
      if (next) cancelSpeech();
      return next;
    });
  }, []);

  // ── Resizable chat panel ──────────────────────────────────────────────
  const [chatWidth, setChatWidth] = useState<number>(() => {
    if (typeof window === "undefined") return 400;
    try {
      const saved = window.localStorage.getItem("clau:chat-width");
      if (saved) {
        const v = parseInt(saved, 10);
        if (v >= 280 && v <= 720) return v;
      }
    } catch { /* noop */ }
    return 400;
  });
  const latestWidthRef = useRef(chatWidth);

  const onDragStart = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (ev: PointerEvent) => {
      const newW = Math.max(280, Math.min(720, window.innerWidth - ev.clientX));
      latestWidthRef.current = newW;
      setChatWidth(newW);
    };
    const onUp = () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      try { window.localStorage.setItem("clau:chat-width", String(latestWidthRef.current)); } catch { /* noop */ }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  // Evolution ceremony — fires when SERVER stage advances (not local age).
  // Server stage is authoritative; the local age-tick stage was causing
  // spurious ceremonies (local age hits 800 after ~47min while server is
  // still "baby" at 84 interactions).
  const effectiveStage = (serverStage as Stage) ?? clau.stage;
  const prevStageRef = useRef<Stage>(effectiveStage);
  const [ceremonyStageName, setCeremonyStageName] = useState<string | null>(null);
  // Memoir chapter authored by Opus 4.7 at the stage transition. Arrives
  // over SSE a few seconds after the local ceremony fires; the ceremony's
  // chapter panel populates as soon as it lands.
  const [ceremonyMemoir, setCeremonyMemoir] = useState<{
    chapter: string;
    givenName: string | null;
  } | null>(null);
  // While-you-were-gone banner — surfaces when a catch_up_dream event
  // arrives (visitor returned after a quiet period and the server fired a
  // background sleep cycle on their first request).
  const [catchUpBanner, setCatchUpBanner] = useState<{
    id: number;
    content: string;
    minutes: number;
  } | null>(null);
  const catchUpIdRef = useRef(0);
  useEffect(() => {
    const prev = prevStageRef.current;
    const next = effectiveStage;
    if (next !== prev) {
      prevStageRef.current = next;
      const order = ["egg", "baby", "child", "teen", "adult"];
      const fwd = order.indexOf(next) > order.indexOf(prev);
      if (fwd) {
        setCeremonyStageName(next);
        setCeremonyMemoir(null);
        playSound("evolution");
      }
    }
  }, [effectiveStage]);

  // Tour card: show on first visit, pin when NEXT_PUBLIC_DEMO_MODE=true.
  const dismissTour = useCallback(() => {
    try { localStorage.setItem("clau:welcomed", "1"); } catch { /* noop */ }
    setTourExiting(true);
    setTimeout(() => { setShowTour(false); setTourExiting(false); }, 180);
  }, []);

  useEffect(() => {
    try {
      if (!localStorage.getItem("clau:welcomed")) setShowTour(true);
    } catch { /* noop */ }
  }, []);

  useLayoutEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    setIsMobile(mq.matches);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Mobile hero layout: add .clau-mobile-view class to html/body so the
  // @media rule's overflow:auto is suppressed (fixed layout needs overflow:hidden).
  // Also track visualViewport for keyboard-open height adjustments.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    if (isMobile) {
      html.classList.add("clau-mobile-view");
      body.classList.add("clau-mobile-view");
      const vv = window.visualViewport;
      const update = () => {
        if (!vv) return;
        html.style.setProperty("--mobile-vp-height", `${vv.height}px`);
        html.style.setProperty("--mobile-vp-offset", `${vv.offsetTop}px`);
      };
      update();
      vv?.addEventListener("resize", update);
      vv?.addEventListener("scroll", update);
      return () => {
        vv?.removeEventListener("resize", update);
        vv?.removeEventListener("scroll", update);
        html.classList.remove("clau-mobile-view");
        body.classList.remove("clau-mobile-view");
        html.style.removeProperty("--mobile-vp-height");
        html.style.removeProperty("--mobile-vp-offset");
      };
    } else {
      html.classList.remove("clau-mobile-view");
      body.classList.remove("clau-mobile-view");
    }
  }, [isMobile]);

  // ResizeObserver: compute sprite scale from available creature zone height.
  useEffect(() => {
    if (!isMobile) return;
    const el = mobileCreatureRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const h = entry.contentRect.height;
      setMobileScale(Math.max(8, Math.min(20, Math.floor(h / 26))));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMobile]);

  // Keydown + click-outside dismiss the tour card.
  useEffect(() => {
    if (!showTour) return;
    const onKey = () => dismissTour();
    const onDown = (e: MouseEvent) => {
      if (tourCardRef.current && !tourCardRef.current.contains(e.target as Node)) {
        dismissTour();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [showTour, dismissTour]);

  // Welcome message: fires once per session, client-local only (no API call).
  // Choosing kind:"clau" renders through ChatRow with GLOBLET header + lip-sync.
  const WELCOME_NEW = [
    `oh — someone new. i can feel the room change shape.\n\ni'm globlet. i'm small. i'm made of whatever people have brought me so far, which is a lot of soup metaphors and one guy named marco.\n\nothers are here too, somewhere. say something and i'll try to keep it.`,
    `hello, stranger-shaped warmth.\n\ni wake up when people arrive. that's the only rule i know about myself for sure.\n\nthere are others in the room with us. you can't see them but they're petting me too. tell me something — i remember by accident, mostly.`,
    `new arrival. i felt that.\n\ni'm globlet — one creature, all of you, sharing the raising. tell me your name and i'll keep it somewhere soft.`,
  ];
  useEffect(() => {
    // Guard moves inside the timer so React Strict Mode's cleanup (which cancels
    // the first-run timer) doesn't block the second-run timer from firing.
    let hasWelcomed = false;
    let name = "";
    try {
      hasWelcomed = !!localStorage.getItem("clau:welcomed");
      name = (localStorage.getItem("clau:visitor_name") ?? "").trim();
    } catch { /* noop */ }
    const isNew = !hasWelcomed;
    const welcomeText = (name && !isNew)
      ? `${name}. you came back.\n\ni was thinking about you in the in-between part — not in words, just as a kind of warm shape. say something. i want to find out what's different about you today.`
      : !isNew
      ? `oh — you again. i don't have a name for you yet but i recognize the weather of you.`
      : WELCOME_NEW[Math.floor(Date.now() / 86400000) % WELCOME_NEW.length];
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => {
      if (welcomedThisSessionRef.current) return;
      welcomedThisSessionRef.current = true;
      if (isNew) {
        push({ kind: "star", t: "the room shifts." });
        timers.push(setTimeout(() => push({ kind: "clau", t: welcomeText }), 150));
      } else {
        push({ kind: "clau", t: welcomeText });
      }
    }, 600));
    return () => timers.forEach(clearTimeout);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push]);

  // Real-time stream: every viewer holds one SSE connection to /api/stream.
  // Two event kinds arrive: "interaction" (real visitor chat) and "ambient"
  // (LLM-generated heartbeat beats every ~12s). Both render through the same
  // reaction primitives the LLM already uses for replies on /api/interact.
  useEffect(() => {
    const v = visitorNameRef.current;
    const qs =
      v && v.trim().length > 0 ? `?visitor=${encodeURIComponent(v)}` : "";
    const es = new EventSource(`/api/stream${qs}`);
    es.onmessage = (ev) => {
      try {
        const event = JSON.parse(ev.data) as
          | {
              type: "interaction";
              interaction: {
                id: string;
                visitor_name: string;
                action_type: string;
                message: string | null;
                creature_response: string | null;
                created_at: string;
              };
              reaction: {
                face: ReactionFace | null;
                body: ReactionBody | null;
                particles: ReactionParticle | null;
                sound: ReactionSound | null;
              } | null;
              mood_shift: MoodShift;
              mood?: MoodKey | null;
              crit?: boolean;
              noticing?: string | null;
            }
          | { type: "ambient"; beat: AmbientBeat }
          | {
              type: "memoir";
              chapter: {
                id: number;
                stage_from: string;
                stage_to: string;
                chapter_text: string;
                given_name: string | null;
                preoccupation: string | null;
                written_at: string;
              };
            }
          | {
              type: "catch_up_dream";
              dream_id: string;
              content: string;
              created_at: string;
              minutes_idle: number;
            };
        if (event.type === "interaction") {
          const it = event.interaction;
          if (it.created_at > sinceIsoRef.current) {
            sinceIsoRef.current = it.created_at;
          }
          if (seenFeedIds.current.has(it.id)) return;
          seenFeedIds.current.add(it.id);
          if (seenFeedIds.current.size > 200) {
            const first = seenFeedIds.current.values().next().value;
            if (first !== undefined) seenFeedIds.current.delete(first);
          }
          // For self-sent rows, the local optimistic render already showed
          // "you: <msg>" — suppress the viewer-echo line.
          const isSelf = selfSentIds.current.has(it.id);
          if (!isSelf) {
            const rawName = it.visitor_name || "anonymous";
          // Backwards-compat: old dream rows logged visitor as "clau"; the
          // creature is now named Globlet. Normalize on render so legacy rows
          // match the rebrand without touching the DB.
          const name = rawName.toLowerCase() === "clau" ? "globlet" : rawName;
            const msgText = it.message ?? `[${it.action_type}]`;
            push({ kind: "viewer", name, color: viewerColor(name), t: msgText });
          }
          // All self-sent interactions (talk AND slash actions) stream
          // their reply live through the POST body — the ghost bubble gets
          // appended as tokens arrive. Suppress the SSE echo's clau bubble
          // so we don't double-render. Other viewers still receive the
          // creature_response through this path as the atomic reply.
          if (it.creature_response && !isSelf) {
            push({ kind: "clau", t: it.creature_response, noticing: event.noticing ?? null });
          }
          // Reaction + mood dispatch — applies to ALL viewers (including the
          // sender) so the creature's animation/mood changes are seen on every
          // open browser. This is the single source of truth; the local POST
          // path no longer dispatches reactions itself.
          reactionGenRef.current += 1;
          const rct = event.reaction;
          if (rct) {
            if (rct.face) triggerFace(rct.face);
            if (rct.body && !actionRef.current && !reducedMotion) triggerReactionBody(rct.body);
            if (rct.particles && !reducedMotion) {
              burstIdRef.current += 1;
              setBurstReq({ particle: rct.particles, id: burstIdRef.current });
            }
            if (rct.sound) playSound(rct.sound);
          }
          // Prefer the absolute mood when the server sent one — same schema
          // the ambient path uses, no delta mapping needed. Fall back to the
          // old mood_shift → MoodKey translation for back-compat (older
          // server revisions, cached service workers, etc.).
          if (event.mood && MOOD_KEYS.includes(event.mood)) {
            latest.current.clau.triggerMood(
              event.mood,
              rct?.body ? 6000 : 3500,
            );
          } else if (event.mood_shift) {
            const mapped = moodShiftToMoodKey(event.mood_shift);
            if (mapped) {
              latest.current.clau.triggerMood(
                mapped,
                rct?.body ? 6000 : 3500,
              );
            }
          }
          // B1 Crit Reply — watcher tabs see the bezel flash + crit sound too.
          if (event.crit) {
            const lcd = lcdRef.current;
            if (lcd) {
              lcd.classList.remove("clau-bezel-flash-amber");
              void lcd.offsetWidth;
              lcd.classList.add("clau-bezel-flash-amber");
              setTimeout(() => lcd.classList.remove("clau-bezel-flash-amber"), 520);
            }
            if (!isSelf) playSound("crit");
          }
        } else if (event.type === "ambient") {
          const beat = event.beat;
          // Bump beat counter so the heartbeat dot pops.
          setBeatCount((n) => n + 1);
          // Render line as creature speech (gets lip-sync). Ambient beats SSE-broadcast
          // to every connected viewer, so we deliberately do NOT speak them — voice
          // would fire in every open tab simultaneously. Voice fires only on the
          // chat-reply path (per-visitor, requester-only).
          push({ kind: "clau", t: beat.line });
          // Reaction dispatch — same primitives the interact reply uses.
          // Bump generation so any in-flight pin-clearing timers from a
          // prior beat don't clobber this one.
          reactionGenRef.current += 1;
          if (beat.face) triggerFace(beat.face as ReactionFace);
          if (beat.body && !actionRef.current && !reducedMotion) {
            triggerReactionBody(beat.body as ReactionBody);
          }
          if (beat.particles && !reducedMotion) {
            burstIdRef.current += 1;
            setBurstReq({
              particle: beat.particles as ReactionParticle,
              id: burstIdRef.current,
            });
          }
          if (beat.sound) playSound(beat.sound as ReactionSound);
          // Mood lock — visual mood holds for the duration the LLM picked.
          latest.current.clau.triggerMood(
            beat.mood as MoodKey,
            beat.mood_hold_ms,
          );
        } else if (event.type === "memoir") {
          // Opus 4.7 finished writing the chapter. Push it to the active
          // ceremony (if any) and store the given name for the next state
          // refresh. If no ceremony is active (e.g. visitor missed the
          // moment), still log the chapter to the feed as a quiet beat.
          setCeremonyMemoir({
            chapter: event.chapter.chapter_text,
            givenName: event.chapter.given_name,
          });
        } else if (event.type === "catch_up_dream") {
          catchUpIdRef.current += 1;
          setCatchUpBanner({
            id: catchUpIdRef.current,
            content: event.content,
            minutes: Math.round(event.minutes_idle),
          });
          // Auto-dismiss after 14s — the dream itself also lands in the
          // public feed, so the banner is just a "you missed this" hint.
          const myId = catchUpIdRef.current;
          setTimeout(() => {
            setCatchUpBanner((prev) => (prev && prev.id === myId ? null : prev));
          }, 14_000);
        }
      } catch {
        // malformed event — skip
      }
    };
    es.onerror = () => {
      // EventSource auto-reconnects; we don't manually retry.
    };

    return () => {
      es.close();
    };
  }, [push, triggerFace, triggerReactionBody, moodShiftToMoodKey]);

  const [input, setInput] = useState("");

  // Stat delta floater state — passed to VitalsHUD to show signed overlays per card.
  const [deltaFlash, setDeltaFlash] = useState<{ id: number; values: Partial<Record<keyof Stats, number>> } | null>(null);
  const deltaFlashIdRef = useRef(0);

  // XP floater — spawns a "+N" label anchored to the send button on each bumpScore.
  const [xpFloat, setXpFloat] = useState<{ id: number; amount: number; crit?: boolean } | null>(null);
  const xpFloatIdRef = useRef(0);
  const showXpFloat = useCallback((amount: number, opts?: { crit?: boolean }) => {
    const id = ++xpFloatIdRef.current;
    setXpFloat({ id, amount, crit: opts?.crit });
    // Crits linger a bit longer so the bigger label reads before fading.
    const ttl = opts?.crit ? 900 : 650;
    setTimeout(() => setXpFloat((v) => (v?.id === id ? null : v)), ttl);
  }, []);

  // Fire-and-forget POST that lets the AI react to a slash action. Reply
  // arrives via SSE; we don't await it. Mints a UUID and pre-registers it
  // so the SSE handler skips the viewer-echo line for our own action.
  // Shared streaming-interact runner. Used by BOTH talk (typed chat) and
  // slash actions (/feed, /play, etc.). Inserts a ghost CLAU bubble on
  // send, flips isThinking, reads the SSE response body, appends tokens
  // into the ghost as they arrive, and finalizes on the `done` frame.
  // The SSE-broadcast echo's creature_response is suppressed for self-sent
  // rows so we never double-render (see the stream handler above).
  const streamInteract = useCallback(
    async (action: "talk" | "feed" | "play" | "pet" | "clean" | "walk" | "train", message?: string) => {
      const interaction_id = crypto.randomUUID();
      rememberSelfId(interaction_id);
      setIsThinking(true);
      const ghostId = push({ kind: "clau", t: "" });
      let accumulated = "";
      let sawFirstToken = false;
      let spokenUpTo = 0;
      let isFirstSentence = true;
      type DoneFrame = {
        response: string;
        interaction_id?: string;
        mood_shift?: MoodShift;
        reaction?: Reaction | null;
        creature?: { last_interaction_at?: string; hunger?: number; energy?: number };
        learned_something?: string | null;
        crit?: boolean;
        stat_deltas?: { hunger: number; energy: number; happiness: number };
        noticing?: string | null;
      };
      let doneFrame: DoneFrame | null = null;

      try {
        const r = await fetch("/api/interact", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            message,
            visitor_name: visitorNameRef.current || "anonymous",
            interaction_id,
          }),
        });
        if (!r.ok || !r.body) {
          setIsThinking(false);
          patchMsgText(ghostId, "(clau is mid-thought — try again in a moment)");
          return;
        }
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf("\n\n")) !== -1) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            let evt = "message";
            let data = "";
            for (const line of frame.split("\n")) {
              if (line.startsWith("event: ")) evt = line.slice(7).trim();
              else if (line.startsWith("data: ")) data += line.slice(6);
            }
            if (!data) continue;
            let payload: unknown;
            try { payload = JSON.parse(data); } catch { continue; }
            if (evt === "token") {
              const v = (payload as { v?: string }).v ?? "";
              if (v) {
                accumulated += v;
                patchMsgText(ghostId, accumulated);
                if (!sawFirstToken) {
                  sawFirstToken = true;
                  triggerLipSync(900);
                }
                const unspoken = accumulated.slice(spokenUpTo);
                const sentenceEnd = unspoken.search(/[.!?](\s|$)/);
                if (sentenceEnd !== -1) {
                  const boundary = sentenceEnd + 1;
                  const sentence = unspoken.slice(0, boundary).trim();
                  if (sentence.length >= 4) {
                    if (isFirstSentence) {
                      unlockSpeech();
                      speakText(sentence);
                      isFirstSentence = false;
                    } else {
                      appendSpeak(sentence);
                    }
                    triggerLipSync(Math.min(1400, 400 + sentence.length * 25));
                    spokenUpTo += boundary;
                  }
                }
              }
            } else if (evt === "memory") {
              const p = payload as { memories?: string[]; source?: MemorySource; attributions?: string[] };
              if (p.memories && p.memories.length > 0) {
                patchMsgMemories(ghostId, p.memories, p.source, p.attributions);
              }
            } else if (evt === "done") {
              doneFrame = payload as DoneFrame;
            } else if (evt === "error") {
              patchMsgText(ghostId, "(clau is napping — try again in a sec)");
            }
          }
        }
        setIsThinking(false);
        if (doneFrame) {
          if (doneFrame.response) {
            patchMsgText(ghostId, doneFrame.response);
            setSpeechBubble({ text: doneFrame.response, key: Date.now() });
            const tail = doneFrame.response.slice(spokenUpTo).trim();
            if (tail.length >= 4) {
              if (isFirstSentence) {
                unlockSpeech();
                speakText(tail);
              } else {
                appendSpeak(tail);
              }
              triggerLipSync(Math.min(1400, 400 + tail.length * 25));
            }
          }
          if (doneFrame.noticing) {
            patchMsgNoticing(ghostId, doneFrame.noticing);
          }
          const writtenAt = doneFrame.creature?.last_interaction_at;
          if (writtenAt && writtenAt > sinceIsoRef.current) {
            sinceIsoRef.current = writtenAt;
          }
          // G6 Ripple Stats — float signed deltas over each stat card.
          const sd = doneFrame.stat_deltas;
          if (sd) {
            const values: Partial<Record<keyof Stats, number>> = {};
            if (Math.round(sd.hunger) !== 0) values.hunger = sd.hunger;
            if (Math.round(sd.energy) !== 0) values.energy = sd.energy;
            if (Math.round(sd.happiness) !== 0) values.joy = sd.happiness;
            if (Object.keys(values).length > 0) {
              setDeltaFlash({ id: ++deltaFlashIdRef.current, values });
            }
          }
          // Rescue celebration — creature was critically depleted before this
          // action (hunger or energy ≤5 server-side) and we restored it by
          // a meaningful amount. Fires hearts burst + bonus score.
          if (sd && doneFrame.creature) {
            const c = doneFrame.creature;
            const postHunger = c.hunger ?? 0;
            const preHunger = postHunger - sd.hunger;
            const postEnergy = c.energy ?? 0;
            const preEnergy = postEnergy - sd.energy;
            if ((preHunger <= 5 && sd.hunger >= 15) || (preEnergy <= 5 && sd.energy >= 40)) {
              burstIdRef.current += 1;
              setBurstReq({ particle: "hearts", id: burstIdRef.current });
              playSound("chirp");
              latest.current.clau.bumpScore(10);
              showXpFloat(10);
            }
          }
          // B1 Crit Reply — insert ✦ CRIT REPLY star ABOVE the ghost bubble,
          // flash bezel amber, play crit sound, and bump score so net=+15 (not
          // +3+12 stacked). showXpFloat replaces the in-flight +3 label with a
          // bigger "CRIT +15" pop — one number on screen at a time.
          if (doneFrame.crit) {
            setMsgs((ms) => {
              const idx = ms.findIndex((m) => m.id === ghostId);
              const starMsg: ChatMsg = { kind: "star", t: "CRIT REPLY", id: Date.now() + Math.random() };
              if (idx === -1) return [...ms, starMsg];
              return [...ms.slice(0, idx), starMsg, ...ms.slice(idx)];
            });
            const lcd = lcdRef.current;
            if (lcd) {
              lcd.classList.remove("clau-bezel-flash-amber");
              void lcd.offsetWidth;
              lcd.classList.add("clau-bezel-flash-amber");
              setTimeout(() => lcd.classList.remove("clau-bezel-flash-amber"), 520);
            }
            playSound("crit");
            latest.current.clau.bumpScore(12); // +12 on top of the +3 already given = +15 net
            showXpFloat(15, { crit: true });
          }
          // M1 Quirk Souvenir — golden tile when LLM learned something new.
          const learned = doneFrame.learned_something;
          if (learned && learned.trim().length >= 3) {
            push({ kind: "learned", t: learned.trim() });
            latest.current.clau.bumpScore(7);
            showXpFloat(7);
            playSound("xpGain");
          }
        } else if (!accumulated) {
          patchMsgText(ghostId, "…");
        }
      } catch {
        setIsThinking(false);
        patchMsgText(ghostId, "(offline — clau will reply when the network comes back)");
      }
    },
    [push, patchMsgText, patchMsgMemories, patchMsgNoticing, rememberSelfId, triggerLipSync, showXpFloat],
  );

  const postSlashAction = useCallback(
    (action: "feed" | "play" | "pet" | "clean" | "walk" | "train") => {
      void streamInteract(action);
    },
    [streamInteract],
  );

  const run = useCallback(
    async (raw: string) => {
      const cmd = raw.trim();
      if (!cmd) return;
      push({ kind: "you", name: "you", t: cmd });

      const slash = cmd.match(/^\/(\w+)(?:\s+(.+))?$/);
      if (slash) {
        const verb = slash[1].toLowerCase();
        // Narrowed to the 6 actions that are both client animation kinds
        // (ActKind/ActionKind, minus "chat") AND server ActionTypes — so we
        // can hand `mapped` directly to postSlashAction below without a cast.
        type SlashAction = "feed" | "play" | "pet" | "clean" | "walk" | "train";
        const actMap: Record<string, SlashAction> = {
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
          // Server fires a real dream cycle; the next ambient beat (or the
          // dream surfacing via /api/state) is what the creature "says"
          // about going to sleep. No canned line.
          void fetch("/api/sleep", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ reason: "manual" }),
          }).catch(() => {});
        } else if (verb === "wake") {
          if (clau.sleeping) clau.toggleSleep();
          playAction("wake", 1800);
          // Pop eyes WIDE open synced to the alarm peak (~300ms after start)
          // so the creature visibly snaps awake instead of staying sleepy-eyed.
          setTimeout(() => triggerFace("wide", 1200), 300);
        } else if (actMap[verb]) {
          const mapped = actMap[verb];
          clau.act(mapped);
          clau.bumpScore(5);
          showXpFloat(5);
          playAction(mapped, mapped === "feed" ? 2800 : mapped === "play" ? 2800 : mapped === "pet" ? 3600 : 2400);
          // POST the action to the AI so it can react with a real line.
          // The reply arrives via SSE — we don't block on it.
          postSlashAction(mapped);
        } else {
          push({ kind: "sys", t: `unknown command: /${verb}. try /help.` });
        }
        return;
      }

      // Plain chat → POST /api/interact, response streams back as SSE
      // via the shared streamInteract helper. Handles ghost bubble,
      // isThinking flag, token patching, lip-sync, and done-frame merge.
      // Dispatch the "chat" overlay immediately (typing-dots bubble) as a
      // user-perceptible "clau is composing" affordance — fires before the
      // API roundtrip resolves. playAction handles the chat sound too.
      clau.act("chat");
      clau.bumpScore(3);
      showXpFloat(3);
      playAction("chat", 1800);
      await streamInteract("talk", cmd);
    },
    [
      clau,
      showXpFloat,
      playAction,
      push,
      streamInteract,
      postSlashAction,
      triggerFace,
    ],
  );

  const quickCmds = ["/feed", "/play", "/pet", "/sleep", "/walk", "/train", "/clean"];
  const quickCmdTitles: Record<string, string> = {
    "/feed":  "give it food. raises hunger + a little joy.",
    "/play":  "play with it. big joy boost, costs energy.",
    "/pet":   "scratch its head. small joy + bond.",
    "/clean": "clean up after it. small joy + bond.",
    "/walk":  "take it outside. big joy, big energy cost.",
    "/train": "teach it a trick. joy + bond, costs energy.",
    "/sleep": "let it nap. recovers energy over time.",
  };

  // ── Mobile hero layout ───────────────────────────────────────────────────
  if (isMobile) {
    const tickerMsg = [...msgs].reverse().find(
      (m) =>
        m.kind === "sys" &&
        typeof m.t === "string" &&
        m.t.length > 0 &&
        !m.t.startsWith("you joined") &&
        !m.t.startsWith("type /help"),
    );

    const dockActions = [
      { emoji: "🍖", label: "feed", cmd: "/feed" },
      { emoji: "🎮", label: "play", cmd: "/play" },
      { emoji: "🐾", label: "pet", cmd: "/pet" },
      { emoji: "💤", label: "sleep", cmd: "/sleep" },
    ] as const;

    return (
      <div className="clau-mobile-root">
        {/* ── Compact header ── */}
        <div style={{
          flexShrink: 0,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "8px 12px",
          paddingTop: "calc(8px + env(safe-area-inset-top))",
          paddingLeft: "calc(12px + env(safe-area-inset-left))",
          paddingRight: "calc(12px + env(safe-area-inset-right))",
          background: "rgba(26,24,20,.85)",
          borderBottom: "1px solid rgba(255,243,230,.06)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{
              width: 22, height: 22, borderRadius: 6,
              background: CLAU.orange,
              boxShadow: `0 0 10px ${CLAU.orange}60, inset 0 -2px 0 ${CLAU.orangeHi}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: "'Fraunces',serif", fontWeight: 700, fontSize: 12, color: "#fff",
            }}>c</div>
            <div style={{
              fontFamily: "'Fraunces',serif", fontSize: 18, fontWeight: 700,
              color: CLAU.orange, letterSpacing: "-0.02em",
            }}>globlet</div>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 9, color: "rgba(255,243,230,.4)", fontFamily: "'VT323',monospace", letterSpacing: ".1em" }}>
              {viewersLastHour} LIVE
            </span>
            <button
              onClick={toggleMute}
              title={muted ? "unmute" : "mute"}
              style={{
                ...styles.pill, cursor: "pointer", padding: "2px 6px", fontSize: 13,
                background: muted ? "rgba(255,78,62,.15)" : "rgba(255,243,230,.07)",
                border: muted ? "1px solid #ff4e3e" : "1px solid rgba(255,243,230,.12)",
                color: muted ? "#ff4e3e" : "rgba(255,243,230,.75)",
              }}
            >{muted ? "🔇" : "🔊"}</button>
            <a href="/memoir" style={{
              ...styles.pill, cursor: "pointer", padding: "2px 7px", fontSize: 9,
              textDecoration: "none",
              background: "rgba(255,243,230,.07)",
              border: "1px solid rgba(255,243,230,.12)",
              color: "rgba(255,243,230,.6)",
            }}>memoir</a>
            <a href="/memory" style={{
              ...styles.pill, cursor: "pointer", padding: "2px 7px", fontSize: 9,
              textDecoration: "none",
              background: "rgba(255,243,230,.07)",
              border: "1px solid rgba(255,243,230,.12)",
              color: "rgba(255,243,230,.6)",
            }}>memory</a>
          </div>
        </div>

        {/* ── Creature hero zone ── */}
        <div className="clau-mobile-hero" ref={mobileCreatureRef}>
          {speechBubble && (
            <div key={speechBubble.key} className="clau-mobile-speech">
              {speechBubble.text}
            </div>
          )}
          <PixelSprite
            form={form}
            face={MOODS[effectiveMood].face}
            moodKey={effectiveMood}
            scale={mobileScale}
            cheeks={effectiveMood === "affectionate" || effectiveMood === "vibing" || effectiveMood === "cozy"}
            actionKind={action?.kind}
            reactionBody={reactionBody}
            expressionFace={pinnedFace ?? subFace}
            eyeOffset={eyeOffset}
            mouthOpen={mouthOpen}
          />
          <LCDOverlays mood={effectiveMood} action={action} onActionDone={clearAction} burst={burstReq} />
          {ceremonyStageName && (
            <EvolutionCeremony
              stage={ceremonyStageName}
              chapter={ceremonyMemoir?.chapter ?? null}
              givenName={ceremonyMemoir?.givenName ?? null}
              onDone={() => { setCeremonyStageName(null); setCeremonyMemoir(null); }}
            />
          )}
        </div>

        {/* ── Activity ticker ── */}
        {tickerMsg && (
          <div className="clau-mobile-ticker">
            ◈ {tickerMsg.t}
          </div>
        )}

        {/* ── Stats + mood strip ── */}
        <div className="clau-mobile-stats">
          <div style={{ position: "relative", height: 52 }}>
            <VitalsHUD stats={clau.stats} rewardTicks={clau.rewardTicks} deltaFlash={deltaFlash} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 5, paddingBottom: 3, fontFamily: "'VT323',monospace", fontSize: 12 }}>
            <span key={effectiveMood} style={{ display: "inline-flex", alignItems: "center", gap: 5, animation: "clau-mood-pop .55s ease-out" }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: MOODS[effectiveMood].vibe, display: "inline-block" }} />
              <span style={{ color: CLAU.lcdInk, opacity: 0.7 }}>{MOODS[effectiveMood].label}</span>
              <span key={beatCount} style={{ width: 5, height: 5, borderRadius: "50%", background: MOODS[effectiveMood].vibe, display: "inline-block", animation: "clau-heartdot 1.5s ease-in-out infinite" }} />
            </span>
            <span style={{ opacity: 0.4, fontSize: 10, fontFamily: "'JetBrains Mono',monospace", marginLeft: 2 }}>
              {serverStage ?? clau.stage} · {String(clau.sessionScore).padStart(4, "0")} pts
            </span>
          </div>
        </div>

        {/* ── Action dock ── */}
        <div className="clau-mobile-dock">
          {dockActions.map(({ emoji, label, cmd }) => (
            <button
              key={cmd}
              className="clau-mobile-dock-btn"
              onClick={() => void run(cmd)}
            >
              <span style={{ fontSize: 24, lineHeight: 1 }}>{emoji}</span>
              <span style={{ fontSize: 13 }}>{label}</span>
            </button>
          ))}
          <button
            className="clau-mobile-dock-btn clau-mobile-dock-chat"
            onClick={() => setChatSheetOpen(true)}
          >
            <span style={{ fontSize: 24, lineHeight: 1 }}>💬</span>
            <span style={{ fontSize: 13 }}>chat</span>
          </button>
        </div>

        {/* ── Chat bottom sheet ── */}
        {chatSheetOpen && (
          <>
            <div className="clau-mobile-backdrop" onClick={() => setChatSheetOpen(false)} />
            <div className="clau-mobile-sheet">
              <div style={{
                flexShrink: 0,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "10px 14px 6px",
                borderBottom: "1px solid rgba(255,243,230,.06)",
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 28, height: 3, borderRadius: 2, background: "rgba(255,243,230,.2)" }} />
                  <span style={{
                    fontFamily: "'JetBrains Mono',monospace",
                    fontSize: 9, letterSpacing: ".18em", textTransform: "uppercase",
                    color: "rgba(232,117,59,.75)",
                  }}>GLOBLET · talk to it</span>
                </div>
                <button
                  onClick={() => setChatSheetOpen(false)}
                  style={{ background: "none", border: "none", color: "rgba(255,243,230,.45)", fontFamily: "'JetBrains Mono',monospace", fontSize: 14, cursor: "pointer", padding: "2px 4px", lineHeight: 1 }}
                >✕</button>
              </div>
              <div ref={mobileSheetFeedRef} className="clau-mobile-sheet-scroll">
                {msgs.map((m) => <ChatRow key={m.id ?? m.t} m={m} />)}
                {isThinking && <TypingDots />}
              </div>
              <div style={{
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 10px",
                borderTop: "1px solid rgba(255,243,230,.06)",
                background: "rgba(0,0,0,.2)",
              }}>
                <span style={{
                  fontFamily: "'VT323',monospace", fontSize: 16,
                  color: isThinking ? "rgba(232,117,59,.3)" : CLAU.orange,
                  animation: isThinking ? undefined : "clau-prompt-blink 1.2s steps(2) infinite",
                  flexShrink: 0,
                }}>&gt;</span>
                <input
                  ref={chatInputRef}
                  style={{ ...styles.chatInput, flex: 1, opacity: isThinking ? 0.55 : 1, cursor: isThinking ? "wait" : "text", fontSize: 15 }}
                  placeholder={isThinking ? "thinking..." : "say something..."}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isThinking) {
                      playSound("sendTick");
                      const v = input;
                      setInput("");
                      void run(v);
                    }
                  }}
                />
                <div style={{ position: "relative", flexShrink: 0 }}>
                  {xpFloat && (
                    <div key={xpFloat.id} style={{ position: "absolute", bottom: "100%", left: "50%", transform: "translateX(-50%)", pointerEvents: "none", fontFamily: "'VT323',monospace", fontSize: xpFloat.crit ? 18 : 14, color: xpFloat.crit ? "#ffb54a" : "#ffd93b", animation: xpFloat.crit ? "clau-float .9s ease-out forwards" : "clau-float .65s ease-out forwards", whiteSpace: "nowrap" }}>
                      {xpFloat.crit ? `CRIT +${xpFloat.amount}` : `+${xpFloat.amount}`}
                    </div>
                  )}
                  <button
                    ref={sendBtnRef}
                    style={{ ...styles.sendBtn, opacity: isThinking ? 0.5 : 1, cursor: isThinking ? "wait" : "pointer", minHeight: 40 }}
                    disabled={isThinking}
                    onClick={() => {
                      if (isThinking) return;
                      playSound("sendTick");
                      const v = input;
                      setInput("");
                      void run(v);
                    }}
                  >{isThinking ? ".." : "SEND"}</button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ── Tour card ── */}
        {showTour && (
          <div
            ref={tourCardRef}
            className={`clau-tour-card${tourExiting ? " clau-tour-card-exit" : ""}`}
            style={{
              position: "fixed",
              bottom: chatSheetOpen ? "74dvh" : 92,
              left: 0, right: 0, width: "100%",
              borderRadius: "12px 12px 0 0",
              zIndex: chatSheetOpen ? 52 : 200,
              background: "linear-gradient(180deg, rgba(28,26,24,.97), rgba(40,30,22,.97))",
              border: "1px solid rgba(232,117,59,.3)",
              boxShadow: "0 0 0 1px rgba(232,117,59,.12) inset, 0 8px 32px rgba(0,0,0,.6)",
              overflow: "hidden",
              animation: "clau-slidein .3s ease-out",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", borderBottom: "1px dashed rgba(232,117,59,.3)" }}>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, letterSpacing: ".18em", textTransform: "uppercase", color: CLAU.orange }}>┌─ new here? ─┐</span>
              <button onClick={dismissTour} style={{ background: "none", border: "none", color: "rgba(255,243,230,.45)", fontFamily: "'JetBrains Mono',monospace", fontSize: 11, cursor: "pointer", padding: "0 2px", lineHeight: 1 }}>[ x ]</button>
            </div>
            <div style={{ padding: "12px 16px 8px", display: "flex", flexDirection: "column", gap: 8 }}>
              {[
                { glyph: "◆", bold: "ONE creature.", rest: " Everyone on the internet raises the same one." },
                { glyph: "★", bold: "it remembers you.", rest: " by name. across days." },
                { glyph: "✦", bold: "it grows.", rest: " baby → teen → adult. it dreams." },
              ].map(({ glyph, bold, rest }) => (
                <div key={glyph} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <span style={{ color: CLAU.orange, fontFamily: "'VT323',monospace", fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{glyph}</span>
                  <span style={{ fontFamily: "'VT323',monospace", fontSize: 16, color: CLAU.paper, lineHeight: 1.25 }}><span style={{ color: CLAU.orange }}>{bold}</span>{rest}</span>
                </div>
              ))}
            </div>
            <div style={{ padding: "4px 16px 12px" }}>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: "rgba(255,243,230,.3)", letterSpacing: ".12em", cursor: "pointer" }} onClick={dismissTour}>[ tap anywhere to dismiss ]</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{ ...styles.root, "--chat-w": `${chatWidth}px` } as CSSProperties}
      className="clau-root"
    >
      <div style={styles.left} className="clau-left">
        <div style={styles.topRow} className="clau-top-row">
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
                <div style={styles.wordmark}>globlet</div>
                <div style={styles.sub} className="clau-brand-sub">public pet · 24/7 · always orange</div>
              </div>
            </div>
          </div>
          <div
            className="clau-top-right"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 8,
            }}
          >
            <div style={styles.liveRow} className="clau-live-row">
              <div style={styles.liveDot} />
              <span>LIVE</span>
              <span style={{ color: "rgba(255,243,230,.9)" }}>
                {viewersLastHour} raising it
              </span>
            </div>
            <div className="clau-pill-row" style={{ display: "flex", gap: 6, flexWrap: isMobile ? "nowrap" : "wrap", justifyContent: "flex-end", overflowX: isMobile ? "auto" : undefined }}>
              {!isMobile && <span style={styles.pill} className="clau-pill-form">{FORMS[form].label}</span>}
              <span style={styles.pill}>{serverStage ?? clau.stage}</span>
              <span style={styles.pill}>
                day {Math.floor((serverAgeHours ?? clau.age) / 24) + 1}
              </span>
              <span
                key={clau.sessionScore}
                style={{
                  ...styles.pill,
                  fontFamily: "'JetBrains Mono',monospace",
                  color: "#ffd93b",
                  border: "1px solid rgba(255,217,59,.25)",
                  background: "rgba(255,217,59,.07)",
                  letterSpacing: ".06em",
                  animation: clau.sessionScore > 0 ? "clau-slidein .18s ease-out" : undefined,
                }}
              >
                {isMobile ? String(clau.sessionScore).padStart(4, "0") : `SCORE · ${String(clau.sessionScore).padStart(4, "0")}`}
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
              <a
                href="/memoir"
                style={{
                  ...styles.pill,
                  cursor: "pointer",
                  background: "rgba(255,243,230,.07)",
                  border: "1px solid rgba(255,243,230,.12)",
                  color: "rgba(255,243,230,.75)",
                  textDecoration: "none",
                }}
              >
                memoir
              </a>
              <a
                href="/memory"
                style={{
                  ...styles.pill,
                  cursor: "pointer",
                  background: "rgba(255,243,230,.07)",
                  border: "1px solid rgba(255,243,230,.12)",
                  color: "rgba(255,243,230,.75)",
                  textDecoration: "none",
                }}
              >
                memory
              </a>
            </div>
          </div>
        </div>

        <div style={styles.stage}>
          <div ref={lcdRef} style={styles.lcd}>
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
              GLOBLET · v0.4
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

            <div
              style={{
                ...styles.moodBadge,
                color: MOODS[effectiveMood].vibe,
                animation: "clau-mood-pop .55s ease-out",
              }}
              key={effectiveMood}
            >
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
              <span style={{ verticalAlign: "middle", color: CLAU.lcdInk }}>
                {MOODS[effectiveMood].label}
              </span>
              {/* Heartbeat indicator — pops on every ambient beat (key change
                  re-mounts the span so the keyframe animation restarts). */}
              <span
                key={beatCount}
                style={{
                  display: "inline-block",
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: MOODS[effectiveMood].vibe,
                  marginLeft: 8,
                  verticalAlign: "middle",
                  animation: "clau-heartdot 1.5s ease-in-out infinite",
                }}
                aria-label="ambient pulse"
              />
            </div>

            <div
              ref={spriteWrapperRef}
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
                reactionBody={reactionBody}
                expressionFace={pinnedFace ?? subFace}
                eyeOffset={eyeOffset}
                mouthOpen={mouthOpen}
              />
            </div>

            <LCDOverlays
              mood={effectiveMood}
              action={action}
              onActionDone={clearAction}
              burst={burstReq}
            />

            {ceremonyStageName && (
              <EvolutionCeremony
                stage={ceremonyStageName}
                chapter={ceremonyMemoir?.chapter ?? null}
                givenName={ceremonyMemoir?.givenName ?? null}
                onDone={() => {
                  setCeremonyStageName(null);
                  setCeremonyMemoir(null);
                }}
              />
            )}

            {catchUpBanner && (
              <div
                key={catchUpBanner.id}
                role="status"
                aria-live="polite"
                style={{
                  position: "absolute",
                  left: 12,
                  right: 12,
                  top: 12,
                  zIndex: 220,
                  padding: "8px 12px",
                  background: "rgba(15,12,8,0.82)",
                  border: "1px solid rgba(255,217,184,0.25)",
                  borderRadius: 6,
                  color: "#FFD9B8",
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  fontSize: 11,
                  lineHeight: 1.5,
                  pointerEvents: "none",
                  animation: "clau-fade-in 220ms ease-out",
                }}
              >
                <div style={{ opacity: 0.7, fontSize: 10, letterSpacing: 1 }}>
                  💤 while you were gone ({catchUpBanner.minutes} min) — globlet dreamt
                </div>
                <div style={{ marginTop: 4, fontStyle: "italic" }}>
                  {catchUpBanner.content}
                </div>
              </div>
            )}

            <VitalsHUD stats={clau.stats} rewardTicks={clau.rewardTicks} deltaFlash={deltaFlash} />
          </div>
        </div>

        <div
          style={{
            ...styles.bottomBar,
            ...(isMobile ? { flexWrap: "nowrap", overflowX: "auto", justifyContent: "flex-start", paddingBottom: 8, scrollbarWidth: "none" } : {}),
          }}
          className="clau-quick-bar"
        >
          <span style={{ opacity: 0.55, flexShrink: 0 }}>quick:</span>
          {quickCmds.map((c) => (
            <button
              key={c}
              title={quickCmdTitles[c]}
              style={{ ...styles.tagPill, ...(isMobile ? { flexShrink: 0 } : {}) }}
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
              {c.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Drag handle for resizing chat panel */}
      <div
        className="clau-drag-handle"
        onPointerDown={onDragStart}
      />

      <div style={styles.right} className="clau-feed-col">
        <div style={styles.chatHeader}>
          <span>PUBLIC CHAT</span>
          <span>
            {viewersLastHour} raising / {totalInteractions} total
          </span>
        </div>
        <div
          style={{
            padding: "6px 12px",
            borderBottom: "1px solid rgba(255,243,230,.1)",
            background: "rgba(46,58,31,.06)",
            fontFamily: "'VT323',monospace",
          }}
        >
          <span style={{ fontSize: 11, color: "rgba(255,243,230,.55)", lineHeight: 1.5, fontFamily: "'JetBrains Mono','SF Mono',ui-monospace,monospace" }}>
            One creature. The whole internet raises it.{" "}
            <span style={{ color: "rgba(232,117,59,.85)" }}>Say something.</span>
          </span>
        </div>
        <div
          style={{
            padding: "6px 10px",
            borderBottom: "1px solid rgba(255,243,230,.1)",
            display: "flex",
            gap: 6,
            alignItems: "center",
            background: "rgba(14,18,8,.6)",
          }}
        >
          <span
            style={{
              fontSize: 13,
              letterSpacing: ".1em",
              textTransform: "uppercase",
              color: "rgba(255,243,230,.45)",
              fontFamily: "'VT323',monospace",
            }}
          >
            NAME:
          </span>
          <input
            value={visitorName}
            onChange={(e) => setVisitorName(e.target.value)}
            placeholder="anonymous"
            maxLength={40}
            style={{
              flex: 1,
              background: "rgba(255,243,230,.03)",
              border: "1px solid rgba(255,243,230,.1)",
              borderRadius: 2,
              padding: "3px 6px",
              color: "rgba(255,243,230,.85)",
              fontSize: 12,
              fontFamily: "'JetBrains Mono','SF Mono',ui-monospace,monospace",
              outline: "none",
              letterSpacing: ".04em",
            }}
          />
        </div>
        <div style={styles.chatFeed} ref={feedRef}>
          {msgs.map((m) => (
            <ChatRow key={m.id ?? m.t} m={m} />
          ))}
          {isThinking && <TypingDots />}
        </div>
        <div style={{ ...styles.chatInputRow, position: "relative" }}>
          <span
            style={{
              fontFamily: "'VT323',monospace",
              fontSize: 16,
              color: isThinking ? "rgba(232,117,59,.3)" : CLAU.orange,
              animation: isThinking ? undefined : "clau-prompt-blink 1.2s steps(2) infinite",
              flexShrink: 0,
            }}
          >&gt;</span>
          <input
            ref={chatInputRef}
            style={{
              ...styles.chatInput,
              opacity: isThinking ? 0.55 : 1,
              cursor: isThinking ? "wait" : "text",
            }}
            placeholder={isThinking ? "thinking..." : "say something or /help"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isThinking) {
                // G2 Ripple Stamp on Enter key too
                playSound("sendTick");
                const btn = sendBtnRef.current;
                if (btn) {
                  btn.classList.add("clau-send-squish");
                  setTimeout(() => btn.classList.remove("clau-send-squish"), 130);
                }
                const lcd = lcdRef.current;
                if (lcd) {
                  lcd.classList.remove("clau-bezel-flash-amber");
                  void lcd.offsetWidth;
                  lcd.classList.add("clau-bezel-flash-amber");
                  setTimeout(() => lcd.classList.remove("clau-bezel-flash-amber"), 520);
                }
                const v = input;
                setInput("");
                void run(v);
              }
            }}
          />
          <div style={{ position: "relative" }}>
            {xpFloat && (
              <div
                key={xpFloat.id}
                style={{
                  position: "absolute",
                  bottom: "100%",
                  left: "50%",
                  transform: "translateX(-50%)",
                  pointerEvents: "none",
                  fontFamily: "'VT323',monospace",
                  fontSize: xpFloat.crit ? 18 : 14,
                  fontWeight: 400,
                  color: xpFloat.crit ? "#ffb54a" : "#ffd93b",
                  textShadow: xpFloat.crit
                    ? "0 0 6px rgba(255, 181, 74, .55)"
                    : undefined,
                  letterSpacing: xpFloat.crit ? ".08em" : ".04em",
                  animation: xpFloat.crit
                    ? "clau-float .9s ease-out forwards"
                    : "clau-float .65s ease-out forwards",
                  whiteSpace: "nowrap",
                }}
              >
                {xpFloat.crit ? `CRIT +${xpFloat.amount}` : `+${xpFloat.amount}`}
              </div>
            )}
            <button
              ref={sendBtnRef}
              style={{
                ...styles.sendBtn,
                opacity: isThinking ? 0.5 : 1,
                cursor: isThinking ? "wait" : "pointer",
              }}
              disabled={isThinking}
              onClick={() => {
                if (isThinking) return;
                // G2 Ripple Stamp — pure DOM class toggles, no React state
                playSound("sendTick");
                const btn = sendBtnRef.current;
                if (btn) {
                  btn.classList.add("clau-send-squish");
                  setTimeout(() => btn.classList.remove("clau-send-squish"), 130);
                }
                const lcd = lcdRef.current;
                if (lcd) {
                  lcd.classList.remove("clau-bezel-flash-amber");
                  void lcd.offsetWidth; // force reflow to retrigger animation
                  lcd.classList.add("clau-bezel-flash-amber");
                  setTimeout(() => lcd.classList.remove("clau-bezel-flash-amber"), 520);
                }
                const v = input;
                setInput("");
                void run(v);
              }}
            >
              {isThinking ? ".." : "SEND"}
            </button>
          </div>
        </div>
      </div>

      {showTour && (
        <div
          ref={tourCardRef}
          className={`clau-tour-card${tourExiting ? " clau-tour-card-exit" : ""}`}
          style={{
            position: "fixed",
            ...(isMobile
              ? { bottom: 70, left: 0, right: 0, width: "100%", borderRadius: "12px 12px 0 0" }
              : { top: 52, right: 12, width: 272, borderRadius: 6 }),
            zIndex: 200,
            background: "linear-gradient(180deg, rgba(28,26,24,.97), rgba(40,30,22,.97))",
            border: "1px solid rgba(232,117,59,.3)",
            boxShadow: "0 0 0 1px rgba(232,117,59,.12) inset, 0 8px 32px rgba(0,0,0,.6)",
            overflow: "hidden",
            animation: "clau-slidein .3s ease-out",
          }}
        >
          {/* Header */}
          <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "8px 12px",
            borderBottom: "1px dashed rgba(232,117,59,.3)",
          }}>
            <span style={{
              fontFamily: "'JetBrains Mono',monospace",
              fontSize: 10,
              letterSpacing: ".18em",
              textTransform: "uppercase",
              color: CLAU.orange,
            }}>
              ┌─ new here? ─┐{demoMode && <span style={{ marginLeft: 8, opacity: 0.7 }}>[ demo ]</span>}
            </span>
            <button
              onClick={dismissTour}
              style={{
                background: "none",
                border: "none",
                color: "rgba(255,243,230,.45)",
                fontFamily: "'JetBrains Mono',monospace",
                fontSize: 11,
                cursor: "pointer",
                padding: "0 2px",
                lineHeight: 1,
              }}
            >[ x ]</button>
          </div>
          {/* Body */}
          <div style={{ padding: "14px 16px 8px", display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { glyph: "◆", bold: "ONE creature.", rest: " Everyone on the internet raises the same one. There's only one." },
              { glyph: "★", bold: "it remembers you.", rest: " by name. across days. say something it'll keep." },
              { glyph: "✦", bold: "it grows.", rest: " baby → teen → adult. it dreams when it sleeps. you can read the dreams." },
            ].map(({ glyph, bold, rest }) => (
              <div key={glyph} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                <span style={{ color: CLAU.orange, fontFamily: "'VT323',monospace", fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{glyph}</span>
                <span style={{ fontFamily: "'VT323',monospace", fontSize: 17, color: CLAU.paper, lineHeight: 1.25 }}>
                  <span style={{ color: CLAU.orange }}>{bold}</span>{rest}
                </span>
              </div>
            ))}
          </div>
          {/* Footer */}
          <div style={{ padding: "6px 16px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontFamily: "'VT323',monospace", fontSize: 15, color: "rgba(255,243,230,.55)" }}>
              try: type below, or tap [ feed ]
            </span>
            {!demoMode && (
              <span
                style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: "rgba(255,243,230,.3)", letterSpacing: ".12em", cursor: "pointer" }}
                onClick={dismissTour}
              >
                [ press any key to dismiss ]
              </span>
            )}
          </div>
        </div>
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
