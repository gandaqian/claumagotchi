import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
  countInteractionsToday,
  getCreature,
  getRecentExchanges,
  getRecentStatShift,
  getVisitorContext,
  insertInteraction,
  updateCreature,
} from "@/lib/db";
import {
  buildConversationalBuffer,
  buildInteractionSystemPrompt,
  buildInteractionUserPrompt,
  buildMechanicalStateLine,
  buildMemoriesBlock,
  buildVisitorContextBlock,
  buildWakeBiasLine,
} from "@/lib/prompts";
import {
  applyMoodShift,
  applyPersonalityDeltas,
  nextStage,
} from "@/lib/creature";
import { callLLM, callLLMStream } from "@/lib/llm";
import { softTruncate } from "@/lib/reflect";
import { maybeWriteMemoirChapter } from "@/lib/memoir";
import {
  countInteractionsSinceBurstEvent,
  getRecentDreams,
  minutesSinceLastDream,
} from "@/lib/db";
import { dreamInternal, shouldDream } from "@/lib/dream";
import { BLOCKED_CANNED_RESPONSE, isBlocked } from "@/lib/moderation";
import { beginInteract, endInteract, publish } from "@/lib/broadcast";
import { startHeartbeatOnce } from "@/lib/heartbeat";
import {
  dedupeMemories,
  listMemoriesKeyword,
  retainInteraction,
  sanitizeAttribution,
  type RecalledMemory,
} from "@/lib/memory";
import {
  invalidateSessionCache,
  readSessionCache,
  warmSessionCache,
} from "@/lib/memory-cache";
import type {
  ActionType,
  AmbientMood,
  Creature,
  CreatureResponsePayload,
  Interaction,
  Mood,
  MoodShift,
  Reaction,
  ReactionBody,
  ReactionFace,
  ReactionParticle,
  ReactionSound,
} from "@/types";

export const dynamic = "force-dynamic";

const MAX_MESSAGE_LEN = 500;
const MAX_DAILY_INTERACTIONS = 3000;
const MAX_VISITOR_NAME_LEN = 40;
const FLOOD_GATE_MS = 1000;  // fast IP-level check — stops floods before JSON parsing
const RATE_LIMIT_MS = 3000;  // per-visitor throttle — keyed by name so shared-IP offices don't block each other

// Hot-path memory budget. Semantic recall() is 5-6s on the live sidecar so
// we never block on it; instead we:
//   1. fire a fast keyword/substring lookup (25-200ms) against listMemories
//      to catch named-entity hits this turn ("Marco", "pizza")
//   2. read the warm session cache (populated async on prior turns and on
//      /api/state / /api/stream opens) for semantic echoes from last turn
// The merged top-3 go into the uncached memories system block and are also
// emitted to the client as an SSE "memory" event so the UI can render the
// "🧠 remembered …" pill.
const MEMORY_KEYWORD_TIMEOUT_MS = 400;
const MEMORY_KEYWORD_LIMIT = 3;
const MEMORY_CAP = 3;

// Race a promise against a timeout that resolves to an empty array. Used to
// cap the keyword-lookup wait without adding a new dependency. Clears the
// timer in finally so we don't leave a dangling setTimeout on the hot path.
async function raceWithTimeout<T>(
  p: Promise<T[]>,
  timeoutMs: number,
): Promise<T[]> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<T[]>((resolve) => {
    timeoutId = setTimeout(() => resolve([] as T[]), timeoutMs);
  });
  try {
    return await Promise.race([p, timer]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

// Two-tier rate limiting:
//   1. IP flood gate (FLOOD_GATE_MS) — fast check before JSON parsing, stops bots
//   2. Per-visitor throttle (RATE_LIMIT_MS) — keyed by visitor_name so multiple
//      judges at the same office NAT IP each get their own independent window
// Single-instance only — do not scale horizontally without moving limiters out of process.
const lastRequestByIp = new Map<string, number>();
const lastRequestByVisitor = new Map<string, number>();

function ipFrom(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "unknown";
  const real = req.headers.get("x-real-ip");
  if (real) return real;
  return "unknown";
}

function pruneRateLimitMap(now: number) {
  if (lastRequestByIp.size < 500) return;
  for (const [k, t] of lastRequestByIp) {
    if (now - t > FLOOD_GATE_MS * 20) lastRequestByIp.delete(k);
  }
  for (const [k, t] of lastRequestByVisitor) {
    if (now - t > RATE_LIMIT_MS * 20) lastRequestByVisitor.delete(k);
  }
}
const VALID_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>([
  "talk",
  "feed",
  "play",
  "poke",
  "ignore",
  "pet",
  "clean",
  "walk",
  "train",
  "sleep",
]);
const VALID_MOOD_SHIFTS: ReadonlySet<MoodShift> = new Set<MoodShift>([
  "none",
  "happier",
  "sadder",
  "more_excited",
  "more_anxious",
  "more_chaotic",
]);
const VALID_AMBIENT_MOODS: ReadonlySet<AmbientMood> = new Set<AmbientMood>([
  "content", "joyful", "affectionate", "hungry", "tired", "sad", "sleeping",
  "bored", "curious", "feral", "thoughtful", "vibing", "smug", "melancholy",
  "plotting", "dissociating", "cozy", "cranky",
]);
const VALID_REACTION_FACES: ReadonlySet<ReactionFace> = new Set<ReactionFace>([
  "soft", "starry", "wink_l", "wink_r", "squint", "wide", "swirl", "tear", "smile", "frown",
  "scrunch", "blush", "unamused",
]);
const VALID_REACTION_BODIES: ReadonlySet<ReactionBody> = new Set<ReactionBody>([
  "hop", "lean_in", "bow", "spin", "shiver", "wiggle", "nuzzle",
]);
const VALID_REACTION_PARTICLES: ReadonlySet<ReactionParticle> = new Set<ReactionParticle>([
  "hearts", "sparks", "confetti", "question_marks", "exclaim", "zzz",
]);
const VALID_REACTION_SOUNDS: ReadonlySet<ReactionSound> = new Set<ReactionSound>([
  "chirp", "purr", "sigh", "giggle", "gasp",
]);

function parseReaction(raw: unknown): Reaction | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, set: ReadonlySet<T>): T | null =>
    typeof v === "string" && set.has(v as T) ? (v as T) : null;
  return {
    face: pick(r.face, VALID_REACTION_FACES),
    body: pick(r.body, VALID_REACTION_BODIES),
    particles: pick(r.particles, VALID_REACTION_PARTICLES),
    sound: pick(r.sound, VALID_REACTION_SOUNDS),
  };
}

interface InteractBody {
  action: ActionType;
  message?: string;
  visitor_name?: string;
  // Optional client-minted UUID. When the sender mints the ID before POSTing
  // and adds it to selfSentIds, the SSE handler can recognize the broadcast
  // echo and skip rendering it — closing the duplicate-message race that
  // would otherwise show the message + reply twice in the sender's tab.
  interaction_id?: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    visitor_name = b.visitor_name
      .slice(0, MAX_VISITOR_NAME_LEN)
      .replace(/[\x00-\x1F\x7F<>'"]/g, "")
      .trim();
  }

  let interaction_id: string | undefined;
  if (b.interaction_id !== undefined && b.interaction_id !== null) {
    if (typeof b.interaction_id !== "string" || !UUID_RE.test(b.interaction_id)) {
      return { error: "interaction_id must be a UUID" };
    }
    interaction_id = b.interaction_id;
  }

  return { action, message, visitor_name, interaction_id };
}

function stripJsonFences(raw: string): string {
  return raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

// Defensive extractor for reasoning models that sometimes wrap the JSON reply
// in preamble ("Here's the JSON:") or postamble ("Hope that helps!"). Returns
// the substring from the first `{` to the last `}` — good enough because our
// payload is always one object.
function extractJsonObject(s: string): string {
  const first = s.indexOf("{");
  const last = s.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) return s;
  return s.slice(first, last + 1);
}

// Defensive stripper for bracketed stage directions and asterisk-italic
// narration that the LLM sometimes puts in the user-visible response string
// despite the prompt telling it to use body/face channels instead. Examples:
//   "something crunchy. [you are very soft, very dazed] um."
//   "*leans in* have you tried the quiet place?"
// These leak model-roleplay aesthetics into the creature's voice. Remove them
// server-side before persisting/broadcasting. If the clean pass empties the
// response entirely, keep the original — a bracketed line is still better than
// blank.
function stripStageDirections(raw: string): string {
  const cleaned = raw
    .replace(/\[[^\]]*\]/g, "")      // [bracketed stage directions]
    .replace(/\*[^*\n]+\*/g, "")     // *asterisk italics*
    .replace(/\s{2,}/g, " ")         // collapse runs of spaces left behind
    .replace(/\s+([,.!?;:])/g, "$1") // close space before punctuation
    .trim();
  return cleaned.length > 0 ? cleaned : raw;
}

// Streaming extractor for the `response` field of the LLM's JSON reply.
// Feed it chunks of raw model output (including <think>...</think> blocks
// and the surrounding JSON envelope); it emits the decoded text of the
// "response" string value as characters stream in. State machine:
//   - "think": inside a <think>…</think> block → discard everything.
//   - "pre"  : looking for `"response"` field. Strip think blocks + fences.
//   - "in"   : inside the response string value → emit decoded chars until
//              an unescaped closing quote, then stop forever.
//   - "post" : response field closed; swallow the rest silently.
export function createResponseFieldExtractor(): (delta: string) => string {
  let state: "pre" | "in" | "post" = "pre";
  // Rolling buffer for "pre" so we can match "response": across chunk boundaries.
  let buf = "";
  let escapeNext = false;
  let inThink = false;

  // Strip <think>...</think> from buf, update inThink.
  const stripThink = (s: string): string => {
    let out = "";
    let i = 0;
    while (i < s.length) {
      if (inThink) {
        const close = s.indexOf("</think>", i);
        if (close === -1) return out;
        i = close + "</think>".length;
        inThink = false;
      } else {
        const open = s.indexOf("<think>", i);
        if (open === -1) {
          out += s.slice(i);
          return out;
        }
        out += s.slice(i, open);
        i = open + "<think>".length;
        inThink = true;
      }
    }
    return out;
  };

  return (delta: string): string => {
    if (state === "post") return "";

    if (state === "pre") {
      buf += delta;
      const cleaned = stripThink(buf);
      // Keep buf as the unconsumed remainder so partial <think tags across
      // chunks still match next time.
      if (inThink) {
        // Everything up to the (still-open) <think> is already emitted
        // from stripThink as `cleaned`. But we need to hold on to the trailing
        // stuff if any. stripThink already returned only the non-think parts.
        buf = "";
      } else {
        buf = cleaned;
      }

      // Look for the response field opener. Accept `"response"` followed by
      // optional whitespace, `:`, optional whitespace, `"`.
      const match = buf.match(/"response"\s*:\s*"/);
      if (!match || match.index === undefined) {
        // Not yet. Hold onto the tail in case a partial key straddles chunks.
        // Keep only the last ~20 chars (max `"response": "` length).
        if (buf.length > 64) buf = buf.slice(-20);
        return "";
      }
      const start = match.index + match[0].length;
      const after = buf.slice(start);
      state = "in";
      buf = "";
      return consumeInString(after);
    }

    // state === "in"
    return consumeInString(delta);
  };

  function consumeInString(s: string): string {
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (escapeNext) {
        // Decode common JSON escapes.
        switch (ch) {
          case "n": out += "\n"; break;
          case "t": out += "\t"; break;
          case "r": out += "\r"; break;
          case '"': out += '"'; break;
          case "\\": out += "\\"; break;
          case "/": out += "/"; break;
          default: out += ch; break;
        }
        escapeNext = false;
        continue;
      }
      if (ch === "\\") {
        escapeNext = true;
        continue;
      }
      if (ch === '"') {
        state = "post";
        return out;
      }
      out += ch;
    }
    return out;
  }
}

function parsePayload(raw: string): CreatureResponsePayload | null {
  const stripped = stripJsonFences(raw);
  let obj: unknown;
  try {
    obj = JSON.parse(stripped);
  } catch {
    try {
      obj = JSON.parse(extractJsonObject(stripped));
    } catch {
      return null;
    }
  }
  try {
    if (typeof obj !== "object" || obj === null) return null;
    const p = obj as Record<string, unknown>;
    if (typeof p.response !== "string" || p.response.length === 0) return null;
    const cleanedResponse = stripStageDirections(p.response);
    const mood_shift: MoodShift =
      typeof p.mood_shift === "string" &&
      VALID_MOOD_SHIFTS.has(p.mood_shift as MoodShift)
        ? (p.mood_shift as MoodShift)
        : "none";
    // Absolute mood — when valid, server prefers this over mood_shift.
    // null or missing → fall back to mood_shift.
    const mood: AmbientMood | null =
      typeof p.mood === "string" && VALID_AMBIENT_MOODS.has(p.mood as AmbientMood)
        ? (p.mood as AmbientMood)
        : null;
    const learned_something =
      typeof p.learned_something === "string" ? p.learned_something : null;
    const deltas = (p.personality_deltas ?? {}) as Record<string, unknown>;
    const num = (k: string): number => {
      const v = deltas[k];
      return typeof v === "number" && Number.isFinite(v) ? v : 0;
    };
    // Higher-Order Thought channel. Strict-trim, length-cap, drop empty.
    // Server-side enforcement of "lowercase + no trailing punctuation" is
    // intentionally light — readability over rigidity.
    const noticingRaw =
      typeof p.noticing === "string" && p.noticing.trim().length > 0
        ? softTruncate(p.noticing.trim(), 120)
        : null;
    const noticing = noticingRaw && noticingRaw.length > 1 ? noticingRaw : null;
    return {
      response: cleanedResponse,
      mood,
      mood_shift,
      learned_something,
      personality_deltas: {
        curious: num("curious"),
        humorous: num("humorous"),
        philosophical: num("philosophical"),
        chaotic: num("chaotic"),
        affectionate: num("affectionate"),
      },
      reaction: parseReaction(p.reaction),
      noticing,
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
      return { hunger: clamp(c.hunger + 20), energy: clamp(c.energy + 3) };
    case "play":
      return { happiness: clamp(c.happiness + 10), energy: clamp(c.energy - 5) };
    case "poke":
      return { happiness: clamp(c.happiness - 2) };
    case "pet":
      return { happiness: clamp(c.happiness + 6), energy: clamp(c.energy + 5) };
    case "clean":
      return { happiness: clamp(c.happiness + 4) };
    case "walk":
      return {
        happiness: clamp(c.happiness + 8),
        energy: clamp(c.energy - 10),
        hunger: clamp(c.hunger - 5),
      };
    case "train":
      return {
        happiness: clamp(c.happiness + 5),
        energy: clamp(c.energy - 8),
      };
    case "sleep":
      // Explicit recovery — knocks energy all the way to 100 and nudges
      // happiness up a little for the comfort of rest. Hunger untouched:
      // sleeping doesn't feed you. Pairs with the passive regen in
      // settleStats() — that's slow-drip, this is the user-controlled lever.
      return {
        energy: 100,
        happiness: clamp(c.happiness + 3),
      };
    case "talk":
    case "ignore":
    default:
      return {};
  }
}

export async function POST(req: NextRequest) {
  // First request boots the ambient heartbeat loop. Idempotent.
  startHeartbeatOnce();

  // Tier-1: IP flood gate — fast check before JSON parsing stops bots cold.
  const nowMs = Date.now();
  const ip = ipFrom(req);
  const lastIp = lastRequestByIp.get(ip) ?? 0;
  if (nowMs - lastIp < FLOOD_GATE_MS) {
    return NextResponse.json(
      { error: "rate_limited", retry_after_ms: FLOOD_GATE_MS - (nowMs - lastIp) },
      { status: 429 },
    );
  }
  lastRequestByIp.set(ip, nowMs);
  pruneRateLimitMap(nowMs);

  // Global daily interaction cap — prevents API credit runaway.
  if (countInteractionsToday() >= MAX_DAILY_INTERACTIONS) {
    return NextResponse.json(
      { error: "daily_limit_reached", message: "Globlet needs rest. Come back tomorrow!" },
      { status: 429 },
    );
  }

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
  const { action, message, interaction_id: clientId } = parsed;
  const visitor_name =
    parsed.visitor_name && parsed.visitor_name.trim().length > 0
      ? parsed.visitor_name.trim()
      : "anonymous";

  // Tier-2: per-visitor throttle — keyed by name so multiple visitors behind
  // the same office NAT each get their own independent 3s window.
  const visitorKey = visitor_name !== "anonymous" ? visitor_name : ip;
  const lastVisitor = lastRequestByVisitor.get(visitorKey) ?? 0;
  if (nowMs - lastVisitor < RATE_LIMIT_MS) {
    return NextResponse.json(
      { error: "rate_limited", retry_after_ms: RATE_LIMIT_MS - (nowMs - lastVisitor) },
      { status: 429 },
    );
  }
  lastRequestByVisitor.set(visitorKey, nowMs);

  // Past here we commit to the streaming response path. Register the
  // in-flight interact so the heartbeat loop stays quiet while we work.
  beginInteract();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enc = new TextEncoder();
      let closed = false;
      const send = (kind: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            enc.encode(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          closed = true;
        }
      };
      const interaction_id = clientId ?? randomUUID();
      try {
        // Two fast memory channels, neither of which blocks on semantic recall:
        //   A) keyword lookup with a 400ms timeout (usually 25-200ms),
        //   B) warm session cache (populated async on prior turns / state opens).
        // Semantic recall itself runs in reflection + dream + the post-turn
        // cache warm — not here.
        // Only `talk` carries a query worth recalling against; pure actions
        // like feed/play don't need memory, and emitting a MemoryPill under
        // "clau mlem'd the jam" reads weird.
        const recallQuery = action === "talk" ? (message ?? "").trim() : "";
        const visitorKey = visitor_name !== "anonymous" ? visitor_name : ip;
        const keywordPromise: Promise<RecalledMemory[]> = recallQuery
          ? raceWithTimeout(
              listMemoriesKeyword(recallQuery, MEMORY_KEYWORD_LIMIT),
              MEMORY_KEYWORD_TIMEOUT_MS,
            )
          : Promise.resolve([]);
        const cachedMemories = action === "talk" ? readSessionCache(visitorKey) : [];

        // Short read: snapshot for prompt building.
        const snapshot = getCreature();
        const mood_before: Mood = snapshot.mood;

        // Theory-of-mind: pure SQL, ~5ms. Returns null for anonymous or
        // first-time visitors. The block lives in the uncached system slot
        // alongside memories — keeps the SOUL prefix cache stable.
        const visitorCtx = getVisitorContext(visitor_name);

        // Tell the client we've got the request + the id so it can attach
        // the interaction_id to its ghost bubble immediately. Also ship the
        // visitor sense so the UI can optionally render a "👋 returning" pill.
        send("meta", {
          interaction_id,
          visitor_returning: !!visitorCtx?.is_returning,
          visitor_turns_total: visitorCtx?.turns_total ?? 0,
          visitor_minutes_since_last: visitorCtx?.minutes_since_last ?? null,
        });

        let payload: CreatureResponsePayload | null = null;
        const wasBlocked = action === "talk" && isBlocked(message ?? null);

        if (wasBlocked) {
          console.log("[interact] blocked term from", ip);
          // Stream the canned refusal as if the LLM wrote it — consistent
          // client UX. Tokenize into ~8-char chunks with tiny delays.
          const text = BLOCKED_CANNED_RESPONSE;
          for (let i = 0; i < text.length; i += 8) {
            send("token", { v: text.slice(i, i + 8) });
            await new Promise((r) => setTimeout(r, 15));
          }
          payload = {
            response: text,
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
          // Keyword hits first (they catch named-entity recall this turn),
          // then semantic cache (echoes from prior turns). dedupe merges by
          // interactionId so a memory surfaced by both channels appears once.
          const keywordHits = await keywordPromise;
          const merged = dedupeMemories([keywordHits, cachedMemories], MEMORY_CAP);
          const memoryTexts = merged.map((m) => m.text);
          // Parallel to memoryTexts; sanitizeAttribution returns "" for
          // dev-test handles, anonymous, and the pre-rebrand "clau" self-ref
          // so those never leak into the public "— taught by X" credit.
          const memoryAttributions = merged.map((m) =>
            sanitizeAttribution(m.visitorName),
          );
          if (memoryTexts.length > 0) {
            const source =
              keywordHits.length > 0 && cachedMemories.length > 0
                ? "both"
                : keywordHits.length > 0
                  ? "keyword"
                  : "cache";
            console.log(
              `[memory:recall] injected ${memoryTexts.length} memories (source=${source})`,
            );
            send("memory", { memories: memoryTexts, attributions: memoryAttributions, source });
          }

          // Salience anchor: most recent mood crossing in the last 90 minutes.
          // Pure SQL (~5ms). Lets the creature attribute its current feeling
          // to a concrete recent cause instead of a vague vibe.
          const recentShift = getRecentStatShift();
          const system = buildInteractionSystemPrompt(snapshot);
          // L2.5 Working Memory — last 4 exchanges so the creature can
          // follow a conversation thread. ~5ms SQL, in user prompt so it
          // never invalidates the SOUL prefix cache.
          const recentExchanges = getRecentExchanges(visitor_name, 4);
          const convBuffer = buildConversationalBuffer(recentExchanges, visitor_name);
          // Uncached system slot — combines theory-of-mind (visitor sense)
          // with semantic memory recall. When the conversational buffer is
          // present, suppress last_topic_summary to avoid duplicating the
          // most recent exchange across both prompt slots.
          const hasConvBuffer = convBuffer.length > 0;
          const statBlock = buildMechanicalStateLine(snapshot, recentShift);
          const visitorBlock = buildVisitorContextBlock(visitor_name, visitorCtx, hasConvBuffer);
          const memoriesBlock = buildMemoriesBlock(memoryTexts);
          const systemVariable =
            [statBlock, visitorBlock, memoriesBlock].filter(Boolean).join("\n\n") || undefined;
          let user = buildInteractionUserPrompt(
            action,
            message ?? null,
            visitor_name,
            snapshot,
            convBuffer,
          );
          if (minutesSinceLastDream() < 10) {
            const [latestRem] = getRecentDreams(1, "rem");
            if (latestRem)
              user = `${user}\n\n${buildWakeBiasLine(latestRem.content)}`;
          }

          // Stream the LLM. Pipe each delta through the response-field
          // extractor and flush tokens to the client as they arrive.
          let rawFull = "";
          let visibleSoFar = "";
          const extract = createResponseFieldExtractor();
          try {
            const iter = callLLMStream({ system, systemVariable, user, mode: "interact" });
            while (true) {
              const r = await iter.next();
              if (r.done) {
                rawFull = r.value ?? rawFull;
                break;
              }
              rawFull += r.value.delta;
              const visible = extract(r.value.delta);
              if (visible.length > 0) {
                visibleSoFar += visible;
                send("token", { v: visible });
              }
            }
            payload = parsePayload(rawFull);
            // If parse failed but we already streamed a visible reply to
            // the user, SKIP the retry. The reply is already on screen —
            // firing a second LLM call here just doubles wall-time (was
            // observed turning 8-10s requests into 15-17s ones). Build a
            // payload from the stream instead.
            if (!payload && visibleSoFar.trim().length > 0) {
              console.log(
                "[interact] parse failed but stream captured text — skipping retry",
              );
              payload = {
                response: visibleSoFar.trim(),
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
            }
            // Only retry when we have nothing — no parseable JSON AND no
            // streamed text. This is the pure-reasoning-tokens-only case,
            // where the model burned its entire budget thinking and never
            // emitted the response field.
            if (!payload) {
              console.log("[interact] retry firing — no parseable payload and no streamed text");
              const retry = await callLLM({
                system:
                  system +
                  "\n\nIMPORTANT: respond ONLY with valid JSON in the exact shape described. No prose, no markdown fences.",
                systemVariable,
                user,
                mode: "interact",
              });
              payload = parsePayload(retry);
            }
          } catch (err) {
            console.error("[interact] callLLMStream failed:", err);
          }
        }

        const usedFallback = !payload;
        if (!payload) payload = FALLBACK_PAYLOAD;

        // Short write: re-read fresh, apply commutative deltas + action
        // effects, write. See concurrency note in the non-streaming version
        // below this file's history — same invariant (Node single-threaded,
        // better-sqlite3 sync, no await between re-read and updateCreature).
        const fresh = getCreature();
        const nextPersonality = applyPersonalityDeltas(
          fresh.personality,
          payload.personality_deltas,
        );
        const finalMood: AmbientMood | Mood =
          payload.mood ?? applyMoodShift(fresh.mood, payload.mood_shift);
        const statPatch = applyActionStats(fresh, action);
        const total_interactions = fresh.total_interactions + 1;
        const stage = nextStage(total_interactions);
        const nowDate = new Date();
        const now = nowDate.toISOString();
        const computedAgeHours = Math.floor(
          (nowDate.getTime() - new Date(fresh.created_at).getTime()) /
            3_600_000,
        );
        const age_hours = Math.max(fresh.age_hours, computedAgeHours);

        updateCreature({
          ...statPatch,
          personality: nextPersonality,
          mood: finalMood as Creature["mood"],
          total_interactions,
          stage,
          age_hours,
          last_interaction_at: now,
        });

        const nextCreature: Creature = {
          ...fresh,
          ...statPatch,
          personality: nextPersonality,
          mood: finalMood as Creature["mood"],
          total_interactions,
          stage,
          age_hours,
          last_interaction_at: now,
        };

        const messageForLog = wasBlocked ? "[removed]" : message ?? null;
        const persistedInteraction: Interaction = {
          id: interaction_id,
          visitor_name,
          action_type: action,
          message: messageForLog,
          creature_response: payload.response,
          mood_before,
          mood_after: finalMood as Mood,
          created_at: now,
        };
        insertInteraction(persistedInteraction);
        // Don't seed Hindsight with moderation-blocked rows — they store as
        // "[removed]" and pollute later semantic recall with placeholder text.
        if (!wasBlocked) {
          void retainInteraction(persistedInteraction);
        }

        // Invalidate this visitor's cache stamp so the upcoming warm call
        // actually rewarms (vs. being throttled by MIN_REWARM_INTERVAL_MS),
        // then kick off an async warm seeded by the message that was just
        // said. By the time this visitor sends their next turn (seconds later),
        // the cache will usually be populated from this recall.
        if (recallQuery) {
          invalidateSessionCache(visitorKey);
          warmSessionCache(visitorKey, recallQuery);
        }
        // B1 Crit Reply — server-side 25% roll on talk actions only.
        // Skip on blocked inputs, slash actions, and fallback payloads.
        const crit =
          action === "talk" &&
          !wasBlocked &&
          !usedFallback &&
          Math.random() < 0.25;

        publish({
          type: "interaction",
          interaction: persistedInteraction,
          reaction: payload.reaction ?? null,
          mood_shift: payload.mood_shift,
          mood: finalMood as AmbientMood,
          crit,
          noticing: payload.noticing ?? null,
        });

        // Stage transition → memoir chapter (Opus 4.7). Fire-and-forget;
        // the chapter is published over SSE when it lands so the
        // EvolutionCeremony can pick it up.
        if (fresh.stage !== stage) {
          void maybeWriteMemoirChapter({
            previousStage: fresh.stage,
            newStage: stage,
          }).catch((err) =>
            console.error("[interact] maybeWriteMemoirChapter failed:", err),
          );
        }

        const sinceDream = countInteractionsSinceBurstEvent();
        const minutesIdle =
          (Date.now() - new Date(fresh.last_interaction_at).getTime()) /
          60_000;
        if (
          shouldDream({
            interactionsSinceDream: sinceDream,
            minutesSinceLastInteraction: minutesIdle,
          })
        ) {
          void dreamInternal("burst").catch((err) =>
            console.error("[interact] dreamInternal failed:", err),
          );
        }

        // Final frame — client replaces its streamed ghost bubble's text
        // with `payload.response` (authoritative) and applies creature state
        // + reaction channels.
        const stat_deltas = {
          hunger: nextCreature.hunger - fresh.hunger,
          energy: nextCreature.energy - fresh.energy,
          happiness: nextCreature.happiness - fresh.happiness,
        };
        send("done", {
          response: payload.response,
          mood_shift: payload.mood_shift,
          learned_something: payload.learned_something,
          reaction: payload.reaction ?? null,
          interaction_id,
          creature: nextCreature,
          stat_deltas,
          crit,
          noticing: payload.noticing ?? null,
        });
      } catch (err) {
        console.error("[interact] stream handler threw:", err);
        send("error", { message: "internal_error" });
      } finally {
        endInteract();
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
