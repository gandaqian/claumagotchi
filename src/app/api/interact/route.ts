import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
  getCreature,
  insertInteraction,
  updateCreature,
} from "@/lib/db";
import {
  buildInteractionSystemPrompt,
  buildInteractionUserPrompt,
} from "@/lib/prompts";
import {
  applyMoodShift,
  applyPersonalityDeltas,
  nextStage,
  shouldReflect,
} from "@/lib/creature";
import { callLLM } from "@/lib/llm";
import { reflectInternal } from "@/lib/reflect";
import { BLOCKED_CANNED_RESPONSE, isBlocked } from "@/lib/moderation";
import type {
  ActionType,
  Creature,
  CreatureResponsePayload,
  Mood,
  MoodShift,
} from "@/types";

export const dynamic = "force-dynamic";

const MAX_MESSAGE_LEN = 500;
const MAX_VISITOR_NAME_LEN = 40;
const RATE_LIMIT_MS = 3000;

// Per-IP rate limit — in-memory, single-instance only. Fly.io with
// `scale count=1` satisfies this. Do not scale horizontally without moving
// the limiter out of process.
const lastRequestByIp = new Map<string, number>();

function ipFrom(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "unknown";
  const real = req.headers.get("x-real-ip");
  if (real) return real;
  return "unknown";
}

function pruneRateLimitMap(now: number) {
  // Cheap amortized cleanup so the Map doesn't grow unbounded over a long
  // uptime. Only runs occasionally; O(n) scan is fine at hackathon scale.
  if (lastRequestByIp.size < 500) return;
  for (const [k, t] of lastRequestByIp) {
    if (now - t > RATE_LIMIT_MS * 20) lastRequestByIp.delete(k);
  }
}
const VALID_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>([
  "talk",
  "feed",
  "play",
  "poke",
  "ignore",
]);
const VALID_MOOD_SHIFTS: ReadonlySet<MoodShift> = new Set<MoodShift>([
  "none",
  "happier",
  "sadder",
  "more_excited",
  "more_anxious",
  "more_chaotic",
]);

interface InteractBody {
  action: ActionType;
  message?: string;
  visitor_name?: string;
}

function validateBody(
  raw: unknown,
): InteractBody | { error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { error: "body must be an object" };
  }
  const b = raw as Record<string, unknown>;

  if (typeof b.action !== "string" || !VALID_ACTIONS.has(b.action as ActionType)) {
    return { error: "invalid action" };
  }
  const action = b.action as ActionType;

  let message: string | undefined;
  if (b.message !== undefined && b.message !== null) {
    if (typeof b.message !== "string") return { error: "message must be string" };
    if (b.message.length > MAX_MESSAGE_LEN) {
      return { error: `message exceeds ${MAX_MESSAGE_LEN} chars` };
    }
    message = b.message;
  }

  let visitor_name: string | undefined;
  if (b.visitor_name !== undefined && b.visitor_name !== null) {
    if (typeof b.visitor_name !== "string") return { error: "visitor_name must be string" };
    visitor_name = b.visitor_name.slice(0, MAX_VISITOR_NAME_LEN);
  }

  return { action, message, visitor_name };
}

function stripJsonFences(raw: string): string {
  return raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

function parsePayload(raw: string): CreatureResponsePayload | null {
  try {
    const obj = JSON.parse(stripJsonFences(raw)) as unknown;
    if (typeof obj !== "object" || obj === null) return null;
    const p = obj as Record<string, unknown>;
    if (typeof p.response !== "string" || p.response.length === 0) return null;
    const mood_shift: MoodShift =
      typeof p.mood_shift === "string" &&
      VALID_MOOD_SHIFTS.has(p.mood_shift as MoodShift)
        ? (p.mood_shift as MoodShift)
        : "none";
    const learned_something =
      typeof p.learned_something === "string" ? p.learned_something : null;
    const deltas = (p.personality_deltas ?? {}) as Record<string, unknown>;
    const num = (k: string): number => {
      const v = deltas[k];
      return typeof v === "number" && Number.isFinite(v) ? v : 0;
    };
    return {
      response: p.response,
      mood_shift,
      learned_something,
      personality_deltas: {
        curious: num("curious"),
        humorous: num("humorous"),
        philosophical: num("philosophical"),
        chaotic: num("chaotic"),
        affectionate: num("affectionate"),
      },
    };
  } catch {
    return null;
  }
}

const FALLBACK_PAYLOAD: CreatureResponsePayload = {
  response: "…the creature stares blankly for a long moment.",
  mood_shift: "none",
  learned_something: null,
  personality_deltas: {
    curious: 0,
    humorous: 0,
    philosophical: 0,
    chaotic: 0,
    affectionate: 0,
  },
};

function applyActionStats(c: Creature, action: ActionType): Partial<Creature> {
  const clamp = (n: number) => Math.max(0, Math.min(100, n));
  switch (action) {
    case "feed":
      return { hunger: clamp(c.hunger + 20) };
    case "play":
      return { happiness: clamp(c.happiness + 10), energy: clamp(c.energy - 5) };
    case "poke":
      return { happiness: clamp(c.happiness - 2) };
    case "talk":
    case "ignore":
    default:
      return {};
  }
}

export async function POST(req: NextRequest) {
  // Rate limit first — before any JSON parsing so spam-bots can't burn CPU.
  const nowMs = Date.now();
  const ip = ipFrom(req);
  const last = lastRequestByIp.get(ip) ?? 0;
  if (nowMs - last < RATE_LIMIT_MS) {
    return NextResponse.json(
      { error: "rate_limited", retry_after_ms: RATE_LIMIT_MS - (nowMs - last) },
      { status: 429 },
    );
  }
  lastRequestByIp.set(ip, nowMs);
  pruneRateLimitMap(nowMs);

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const parsed = validateBody(rawBody);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { action, message } = parsed;
  const visitor_name =
    parsed.visitor_name && parsed.visitor_name.trim().length > 0
      ? parsed.visitor_name.trim()
      : "anonymous";

  // Short read: snapshot for prompt building.
  const snapshot = getCreature();
  const mood_before: Mood = snapshot.mood;

  // Moderation gate: if the message hits the hardcoded blocklist, skip the
  // LLM entirely. We still record the interaction (sanitized) + canned reply
  // so the feed shows the creature's refusal without ever sending slurs to Claude.
  let payload: CreatureResponsePayload | null = null;
  if (action === "talk" && isBlocked(message ?? null)) {
    console.log("[interact] blocked term from", ip);
    payload = {
      response: BLOCKED_CANNED_RESPONSE,
      mood_shift: "sadder",
      learned_something: null,
      personality_deltas: {
        curious: 0,
        humorous: 0,
        philosophical: 0,
        chaotic: 0,
        affectionate: -1,
      },
    };
  } else {
    // Async LLM call — outside any DB lock.
    const system = buildInteractionSystemPrompt(snapshot);
    const user = buildInteractionUserPrompt(
      action,
      message ?? null,
      visitor_name,
    );
    try {
      const raw = await callLLM({ system, user, mode: "interact" });
      payload = parsePayload(raw);
      if (!payload) {
        const retry = await callLLM({
          system:
            system +
            "\n\nIMPORTANT: respond ONLY with valid JSON in the exact shape described. No prose, no markdown fences.",
          user,
          mode: "interact",
        });
        payload = parsePayload(retry);
      }
    } catch (err) {
      console.error("[interact] callLLM failed:", err);
    }
  }
  if (!payload) payload = FALLBACK_PAYLOAD;

  // Short write: re-read fresh, apply commutative deltas + action effects, write.
  //
  // Concurrency invariant: Node.js is single-threaded and better-sqlite3 is
  // synchronous. Everything between this re-read and `updateCreature()` runs
  // without an `await`, so no other request handler can interleave. If two
  // POSTs resolve from Claude at the same tick, the event loop runs the first
  // continuation's sync block to completion (including its write) before the
  // second's continuation runs its re-read — so the second sees the first's
  // write. This is why we don't need explicit SQL locks or transactions here.
  //
  // Defensive patch scope: we pass ONLY the fields this handler owns to
  // `updateCreature`. `personality_document` and `name` are owned by the
  // reflection/evolution paths; omitting them means a reflection that lands
  // between our re-read and write cannot be clobbered by a stale spread.
  const fresh = getCreature();
  const nextPersonality = applyPersonalityDeltas(
    fresh.personality,
    payload.personality_deltas,
  );
  const moodAfterShift = applyMoodShift(fresh.mood, payload.mood_shift);
  const statPatch = applyActionStats(fresh, action);
  const total_interactions = fresh.total_interactions + 1;
  const stage = nextStage(total_interactions);
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const computedAgeHours = Math.floor(
    (nowDate.getTime() - new Date(fresh.created_at).getTime()) / 3_600_000,
  );
  // Guard against clock skew / seed-row weirdness — age must never go down.
  const age_hours = Math.max(fresh.age_hours, computedAgeHours);

  updateCreature({
    ...statPatch,
    personality: nextPersonality,
    mood: moodAfterShift,
    total_interactions,
    stage,
    age_hours,
    last_interaction_at: now,
  });

  // Build the response-shaped creature for the client (mirrors what we wrote
  // merged with the fields we did NOT touch, read from `fresh`).
  const nextCreature: Creature = {
    ...fresh,
    ...statPatch,
    personality: nextPersonality,
    mood: moodAfterShift,
    total_interactions,
    stage,
    age_hours,
    last_interaction_at: now,
  };

  const interaction_id = randomUUID();
  // Never persist blocked messages to the public feed — replace with a
  // placeholder so visitors see that something was refused, not the slur itself.
  const wasBlocked =
    action === "talk" && isBlocked(message ?? null);
  const messageForLog = wasBlocked ? "[removed]" : message ?? null;
  insertInteraction({
    id: interaction_id,
    visitor_name,
    action_type: action,
    message: messageForLog,
    creature_response: payload.response,
    mood_before,
    mood_after: moodAfterShift,
    created_at: now,
  });

  if (shouldReflect(total_interactions)) {
    void reflectInternal().catch((err) =>
      console.error("[interact] reflectInternal failed:", err),
    );
  }

  return NextResponse.json({
    response: payload.response,
    mood_shift: payload.mood_shift,
    learned_something: payload.learned_something,
    interaction_id,
    creature: nextCreature,
  });
}
