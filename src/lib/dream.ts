import { randomUUID } from "node:crypto";
import {
  countDreamsToday,
  countInteractionsSinceLastDream,
  getFreshestDaydream,
  getCreature,
  getRecentDreams,
  getRecentInteractions,
  insertDream,
  insertInteraction,
  insertSoulDiff,
  minutesSinceLastDaydream,
  minutesSinceLastDream,
  updateCreature,
} from "@/lib/db";
import {
  extractKeywords,
  formatInteractions,
  softTruncate,
  stripPreamble,
} from "@/lib/reflect";
import {
  buildConsolidationPrompt,
  buildDaydreamPrompt,
  buildDreamPrompt,
  buildSoulDiffPrompt,
} from "@/lib/prompts";
import { callLLM, MODELS } from "@/lib/llm";
import {
  formatRecalledEchoes,
  recallMemories,
  retainDream,
  type RecalledMemory,
} from "@/lib/memory";
import { applySoulDiff, isEmptyDiff, parseSoulDiff } from "@/lib/soul";
import { publish } from "@/lib/broadcast";
import type { Dream, DreamTriggerReason, Interaction } from "@/types";

// Thresholds are module-level constants so they can be tuned in one place.
// Burst = "cognitive load" — many interactions piled up without consolidation.
// Idle  = "dream while nobody is here" — keeps the creature evolving offline.
// Cooldown prevents two concurrent dream cycles from firing on overlapping
// fire-and-forget triggers; 60s is well below every real trigger threshold.
const BURST_THRESHOLD = 15;
// Lowered from 240 (4 hours) to 30 minutes for hackathon demo cadence —
// the "lazy catch-up" path on /api/state needs idle dreams to fire reliably
// when a returning visitor wakes the server. Production-grade scaling would
// pair this with a real cron (Vercel Cron / external pinger) — see the
// "Scaling the unconscious" section in ARCHITECTURE.md.
const IDLE_MINUTES = 30;
const COOLDOWN_SECONDS = 60;
const DAYDREAM_COOLDOWN_SECONDS = 120; // 2 min — daydreams fire mid-conversation
// Opus 4.7 is expensive (~$0.18/dream). Cap at 48 REM cycles/day ≈ $8.64/day ceiling.
const MAX_DREAMS_PER_DAY = 48;
const CONSOLIDATION_MAX_INTERACTIONS = 20;
const CONSOLIDATION_MAX_CHARS = 800;
const DREAM_MAX_CHARS = 500;

export interface ShouldDreamInput {
  interactionsSinceDream: number;
  minutesSinceLastInteraction: number;
}

// Central trigger policy. Kept pure + synchronous so it can be called from
// any route handler without cost. Manual triggers bypass this (they call
// dreamInternal('manual') directly).
export function shouldDream(input: ShouldDreamInput): boolean {
  if (input.interactionsSinceDream >= BURST_THRESHOLD) return true;
  if (input.minutesSinceLastInteraction >= IDLE_MINUTES) return true;
  return false;
}

// Drain-guard: returns true if a REM dream happened very recently, in which
// case we short-circuit dreamInternal to avoid piling up calls when multiple
// triggers fire close together (e.g. burst + idle on the same /api/state).
function inCooldown(): boolean {
  const mins = minutesSinceLastDream();
  return mins * 60 < COOLDOWN_SECONDS;
}

// In-process re-entry guard. The DB-based `inCooldown()` reads the last REM
// row's timestamp, but a cycle that's mid-flight hasn't written that row yet
// — two fire-and-forget triggers arriving in the same tick would both pass
// the cooldown check and run the full 2×LLM cycle. This module-level flag
// blocks the second entry for as long as the first is running. Single-
// instance only; for multi-instance deploys the DB cooldown is the fallback.
let _dreaming = false;
let _daydreaming = false;

function inDaydreamCooldown(): boolean {
  return minutesSinceLastDaydream() * 60 < DAYDREAM_COOLDOWN_SECONDS;
}

// Pick up to 2 echoes via Hindsight semantic recall on the dream seed text.
// Returns an empty array on failure — dream prompt handles the "(none)" case.
// The seed is whatever the caller thinks captures the current vibe of the
// dream (keywords joined, consolidation summary, etc.). Shuffled so dreams
// don't always replay the same echoes when the seed barely moves.
async function fetchEchoes(seed: string): Promise<RecalledMemory[]> {
  if (!seed.trim()) return [];
  const candidates = await recallMemories(seed, 8);
  if (candidates.length === 0) return [];
  const shuffled = candidates.slice().sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 2);
}

async function runDaydreamCycle(
  triggerReason: DreamTriggerReason,
): Promise<Dream | null> {
  const creature = getCreature();
  const recent = getRecentInteractions(10);
  if (recent.length === 0) {
    console.log(`[daydream] nothing to seed, skipping`);
    return null;
  }

  const seed = recent.slice(0, 3)
    .map((r) => r.message ?? r.creature_response ?? "")
    .filter(Boolean)
    .join(" ");
  const echoes = await fetchEchoes(seed);
  const echoText = formatRecalledEchoes(echoes);

  const system = buildDaydreamPrompt(
    formatInteractions(recent.slice(0, 5)),
    echoText,
    creature.mood,
  );

  let content = "";
  let succeeded = true;
  try {
    const raw = await callLLM({
      system,
      user: "Have your wandering thought now.",
      mode: "interact",
      temperature: 0.9,
    });
    content = softTruncate(stripPreamble(raw.trim()), 280);
  } catch (err) {
    console.error("[daydream] LLM call failed:", err);
    content = "something slipped through — a color, a sound, gone.";
    succeeded = false;
  }

  const daydream: Dream = {
    id: randomUUID(),
    created_at: new Date().toISOString(),
    phase: "daydream",
    content,
    trigger_reason: triggerReason,
    inspired_by_interaction_ids: recent.slice(0, 5).map((r) => r.id),
  };
  insertDream(daydream);

  if (succeeded) {
    void retainDream(daydream);
    try {
      insertInteraction({
        id: randomUUID(),
        visitor_name: "globlet",
        action_type: "dream" as unknown as Interaction["action_type"],
        message: null,
        creature_response: content,
        mood_before: creature.mood,
        mood_after: creature.mood,
        created_at: daydream.created_at,
      });
    } catch (err) {
      console.warn("[daydream] feed row failed:", err);
    }
  }

  console.log(`[daydream] complete (trigger=${triggerReason}, echoes=${echoes.length})`);
  return daydream;
}

export async function dreamInternal(
  triggerReason: DreamTriggerReason,
): Promise<{ consolidation: Dream; rem: Dream } | Dream | null> {
  if (triggerReason === "burst") {
    if (_daydreaming) {
      console.log(`[daydream] in-flight, skipping`);
      return null;
    }
    if (inDaydreamCooldown()) {
      console.log(`[daydream] cooldown active, skipping`);
      return null;
    }
    _daydreaming = true;
    try {
      return await runDaydreamCycle(triggerReason);
    } finally {
      _daydreaming = false;
    }
  }

  if (_dreaming) {
    console.log(`[dream] cycle in-flight (trigger=${triggerReason}), skipping`);
    return null;
  }
  if (inCooldown()) {
    console.log(`[dream] cooldown active (trigger=${triggerReason}), skipping`);
    return null;
  }
  if (countDreamsToday() >= MAX_DREAMS_PER_DAY) {
    console.log(`[dream] daily cap reached (${MAX_DREAMS_PER_DAY}/day), skipping`);
    return null;
  }
  _dreaming = true;
  try {
    return await runDreamCycle(triggerReason);
  } finally {
    _dreaming = false;
  }
}

async function runDreamCycle(
  triggerReason: DreamTriggerReason,
): Promise<{ consolidation: Dream; rem: Dream } | null> {
  const creature = getCreature();
  const allRecent = getRecentInteractions(CONSOLIDATION_MAX_INTERACTIONS);
  // Only consider interactions since the last REM dream — consolidation
  // should not re-chew on stuff that was already dreamed about.
  const sinceCount = countInteractionsSinceLastDream();
  const recent = allRecent.slice(0, Math.min(sinceCount, allRecent.length));

  if (recent.length === 0 && triggerReason !== "manual") {
    // Nothing to consolidate and trigger isn't user-initiated — skip silently.
    console.log(`[dream] nothing to consolidate (trigger=${triggerReason})`);
    return null;
  }

  // ── Phase 1: consolidation (fast model) ──────────────────────────
  const consolidationSystem = buildConsolidationPrompt(
    formatInteractions(recent),
  );
  let consolidationText = "";
  try {
    const raw = await callLLM({
      system: consolidationSystem,
      user: "Output the bullets now.",
      mode: "interact",
    });
    consolidationText = softTruncate(stripPreamble(raw.trim()), CONSOLIDATION_MAX_CHARS);
  } catch (err) {
    console.error("[dream] consolidation LLM call failed:", err);
    // Fall back to a terse auto-summary so the dream phase still has input.
    consolidationText = recent.length > 0
      ? `- ${recent.length} interactions happened, but the details are foggy`
      : "- a quiet stretch";
  }

  const consolidationDream: Dream = {
    id: randomUUID(),
    created_at: new Date().toISOString(),
    phase: "consolidation",
    content: consolidationText,
    trigger_reason: triggerReason,
    inspired_by_interaction_ids: recent.map((r) => r.id),
  };
  insertDream(consolidationDream);

  // ── Phase 2: REM dream (flagship model) ──────────────────────────
  // `keywords` are still handy as the "subconscious words" shown in the dream
  // prompt — that's a display-only use. For the echo fetch, seed semantic
  // recall with the consolidation summary: it's first-person narrative and
  // embedders handle sentence-shaped input far better than bag-of-words.
  const keywords = extractKeywords(recent).slice(0, 3);
  const echoes = await fetchEchoes(consolidationText);
  const echoText = formatRecalledEchoes(echoes);

  const dreamSystem = buildDreamPrompt(
    consolidationText,
    keywords,
    echoText,
    creature.mood,
  );
  let remContent = "";
  let remSucceeded = true;
  try {
    const raw = await callLLM({
      system: dreamSystem,
      user: "Dream now. Output only the dream.",
      mode: "reflect",
      temperature: 0.95,
    });
    remContent = softTruncate(stripPreamble(raw.trim()), DREAM_MAX_CHARS);
  } catch (err) {
    console.error("[dream] REM LLM call failed:", err);
    remContent = "layers. squelch. the dream slipped away before i could hold it.";
    remSucceeded = false;
  }

  const remDream: Dream = {
    id: randomUUID(),
    created_at: new Date().toISOString(),
    phase: "rem",
    content: remContent,
    trigger_reason: triggerReason,
    inspired_by_interaction_ids: [
      consolidationDream.id,
      ...echoes
        .map((e) => e.interactionId)
        .filter((id): id is string => !!id),
    ],
  };
  insertDream(remDream);

  // Retain the REM narrative into Hindsight as its own tagged document so the
  // creature can later recall what it dreamt about, not just what happened.
  // Skip on REM failure (the sentinel "layers. squelch…" isn't a real memory).
  if (remSucceeded) {
    void retainDream(remDream);
  }

  // Emit a synthetic interactions row so the dream surfaces in the public
  // activity feed alongside real interactions. action_type='dream' and
  // visitor_name='clau' mark it as creature-origin rather than visitor-origin.
  // Skip this row on REM failure so an LLM outage doesn't spam the feed
  // with "layers. squelch. the dream slipped away…" sentinels — the dream
  // row stays in the dreams table for debugging, but the public feed stays
  // clean.
  if (remSucceeded) {
    try {
      insertInteraction({
        id: randomUUID(),
        visitor_name: "globlet",
        action_type: "dream" as unknown as Interaction["action_type"],
        message: null,
        creature_response: remContent,
        mood_before: creature.mood,
        mood_after: creature.mood,
        created_at: remDream.created_at,
      });
    } catch (err) {
      console.warn("[dream] failed to emit synthetic feed row:", err);
    }
  }

  // Broadcast a catch-up dream banner when the trigger was idle and the
  // REM landed successfully — i.e. the visitor returned after a quiet
  // period and missed the sleep cycle that fired on their first request.
  // The dream itself also lands in the activity feed via the synthetic
  // interactions row above; the banner is just a "you missed this" hint.
  if (remSucceeded && triggerReason === "idle") {
    try {
      const minutesIdle = Math.max(
        0,
        (Date.now() - new Date(creature.last_interaction_at).getTime()) / 60_000,
      );
      publish({
        type: "catch_up_dream",
        dream_id: remDream.id,
        content: remDream.content,
        created_at: remDream.created_at,
        minutes_idle: minutesIdle,
      });
    } catch (err) {
      console.warn("[dream] catch_up_dream broadcast failed:", err);
    }
  }

  // ── Phase 3: Soul-diff (Opus 4.7 — the unconscious director) ───────
  // Runs only when REM succeeded — a sentinel "layers. squelch…" REM is
  // not a real seed for character change. Fail-soft: if Opus errors, the
  // dream still landed; the SOUL just stays as-is this cycle.
  if (remSucceeded) {
    try {
      await applyOpusSoulDiff({
        dream: remDream,
        consolidationText,
        recentInteractions: recent,
      });
    } catch (err) {
      console.error("[dream] soul-diff phase failed (non-fatal):", err);
    }
  }

  console.log(
    `[dream] cycle complete (trigger=${triggerReason}, interactions=${recent.length}, echoes=${echoes.length})`,
  );
  return { consolidation: consolidationDream, rem: remDream };
}

// Phase 3: ask Opus to read the dream + recent context and emit a bounded
// JSON soul-diff. Apply it in-process to the live SOUL and persist both the
// new SOUL and the diff itself (linked to the dream that produced it).
//
// All edits are bounded by applySoulDiff (length-capped, additive-by-default);
// even a maximally-aggressive Opus output cannot grow the SOUL without bound.
async function applyOpusSoulDiff(input: {
  dream: Dream;
  consolidationText: string;
  recentInteractions: Interaction[];
}): Promise<void> {
  const creature = getCreature();
  const currentSoul = creature.personality_document ?? "";
  if (!currentSoul.trim()) {
    // Soul-diff cannot bootstrap from zero — Opus is asked to DIFF an existing
    // SOUL, not write a fresh one. Once we land here, every subsequent dream
    // cycle is also a no-op until the seed loader reseeds (or the operator
    // runs scripts/seed-soul-from-memoir.mjs). Log loudly so this dead state
    // is visible in prod logs immediately, not silently 30 dreams later.
    console.error(
      "[dream:soul-diff] CRITICAL: SOUL is empty — bootstrap dead, run scripts/seed-soul-from-memoir.mjs to recover",
    );
    return;
  }

  const recentDreams = getRecentDreams(5, "rem");
  const recentDreamsText = recentDreams.length > 0
    ? recentDreams
        .slice()
        .reverse()
        .map((d, i) => `${i + 1}. (${d.created_at}) "${d.content}"`)
        .join("\n")
    : "";

  const system = buildSoulDiffPrompt({
    currentSoul,
    dreamContent: input.dream.content,
    consolidationSummary: input.consolidationText,
    recentInteractionsText: formatInteractions(input.recentInteractions),
    recentDreamsText,
  });

  let raw = "";
  try {
    raw = await callLLM({
      system,
      user: "Output the JSON soul-diff now.",
      mode: "deep",
      temperature: 0.6,
    });
  } catch (err) {
    console.error("[dream:soul-diff] Opus call failed:", err);
    return;
  }

  const diff = parseSoulDiff(raw);
  if (!diff) {
    console.warn("[dream:soul-diff] could not parse diff JSON — leaving SOUL unchanged. raw:", raw.slice(0, 200));
    return;
  }

  // Persist the diff regardless of whether it edits the SOUL — a no-op
  // diff with a real rationale is still a useful timeline entry.
  insertSoulDiff({ dreamId: input.dream.id, diff, model: MODELS.deep });

  if (isEmptyDiff(diff)) {
    console.log(`[dream:soul-diff] no-op diff (rationale="${diff.rationale.slice(0, 80)}")`);
    return;
  }

  const nextSoul = applySoulDiff(currentSoul, diff);
  if (nextSoul === currentSoul) {
    console.log("[dream:soul-diff] diff applied to no effect (likely all dedup hits)");
    return;
  }
  updateCreature({ personality_document: nextSoul });
  console.log(
    `[dream:soul-diff] SOUL updated (Δchars=${nextSoul.length - currentSoul.length}, rationale="${diff.rationale.slice(0, 80)}")`,
  );
}

// Helper for /api/state to decide whether an idle dream is due without the
// caller having to know the two sub-metrics. Returns the same boolean as
// `shouldDream()` but with the signature expected by a GET handler.
export function shouldIdleDream(lastInteractionIso: string): boolean {
  const minutesIdle =
    (Date.now() - new Date(lastInteractionIso).getTime()) / 60_000;
  return shouldDream({
    interactionsSinceDream: 0,
    minutesSinceLastInteraction: minutesIdle,
  });
}

// Returns the most recent REM dream within the last 24h, or null.
// Used by /api/state to surface dreams to the client.
export function getFreshestRemDream(): Dream | null {
  const rems = getRecentDreams(1, "rem");
  if (rems.length === 0) return null;
  const age = (Date.now() - new Date(rems[0].created_at).getTime()) / 3_600_000;
  return age < 24 ? rems[0] : null;
}

// Returns the most recent daydream within the last 24h, or null.
export { getFreshestDaydream } from "@/lib/db";
