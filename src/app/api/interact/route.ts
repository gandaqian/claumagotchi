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
  buildWakeBiasLine,
} from "@/lib/prompts";
import {
  applyMoodShift,
  applyPersonalityDeltas,
  nextStage,
  shouldReflect,
} from "@/lib/creature";
import { callLLM, callLLMStream } from "@/lib/llm";
import { reflectInternal } from "@/lib/reflect";
import {
  countInteractionsSinceLastDream,
  getRecentDreams,
  minutesSinceLastDream,
} from "@/lib/db";
import { dreamInternal, shouldDream } from "@/lib/dream";
import { BLOCKED_CANNED_RESPONSE, isBlocked } from "@/lib/moderation";
import { beginInteract, endInteract, publish } from "@/lib/broadcast";
import { startHeartbeatOnce } from "@/lib/heartbeat";
import {
  recallMemoriesWithTimeout,
  retainInteraction,
  type RecalledMemory,
} from "@/lib/memory";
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
const MAX_VISITOR_NAME_LEN = 40;
const RATE_LIMIT_MS = 3000;

// Hard deadline for per-interaction semantic recall. Kept short on purpose:
// Hindsight recall runs 2-3s under load, which we can't afford on the hot
// path. The real Hindsight value is in the async paths (reflection,
// dream consolidation) which run without this timeout. Hot-path wins here
// are a bonus when Hindsight is idle and recall lands fast.
const MEMORY_RECALL_TIMEOUT_MS = 300;
const MEMORY_RECALL_LIMIT = 3;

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
    visitor_name = b.visitor_name.slice(0, MAX_VISITOR_NAME_LEN);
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
    case "pet":
      return { happiness: clamp(c.happiness + 6) };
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
  const { action, message, interaction_id: clientId } = parsed;
  const visitor_name =
    parsed.visitor_name && parsed.visitor_name.trim().length > 0
      ? parsed.visitor_name.trim()
      : "anonymous";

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
        // Kick off semantic recall early so it's already in flight by the
        // time we need it. 250ms race timeout in the wrapper bounds added
        // latency. Skip when there's no message (pure actions like feed/play).
        const recallQuery = (message ?? "").trim();
        const recallPromise: Promise<RecalledMemory[]> = recallQuery
          ? recallMemoriesWithTimeout(
              recallQuery,
              MEMORY_RECALL_LIMIT,
              MEMORY_RECALL_TIMEOUT_MS,
            )
          : Promise.resolve([]);

        // Short read: snapshot for prompt building.
        const snapshot = getCreature();
        const mood_before: Mood = snapshot.mood;

        // Tell the client we've got the request + the id so it can attach
        // the interaction_id to its ghost bubble immediately.
        send("meta", { interaction_id });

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
          // Await whatever Hindsight returned in our overlap window.
          const recalled = await recallPromise;
          const memoryTexts = recalled.map((m) => m.text);
          if (memoryTexts.length > 0) {
            console.log(`[memory:recall] injected ${memoryTexts.length} memories`);
          }

          const system = buildInteractionSystemPrompt(snapshot, memoryTexts);
          let user = buildInteractionUserPrompt(
            action,
            message ?? null,
            visitor_name,
            snapshot,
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
            const iter = callLLMStream({ system, user, mode: "interact" });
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
                user,
                mode: "interact",
              });
              payload = parsePayload(retry);
            }
          } catch (err) {
            console.error("[interact] callLLMStream failed:", err);
          }
        }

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
        void retainInteraction(persistedInteraction);
        publish({
          type: "interaction",
          interaction: persistedInteraction,
          reaction: payload.reaction ?? null,
          mood_shift: payload.mood_shift,
          mood: finalMood as AmbientMood,
        });

        if (shouldReflect(total_interactions)) {
          void reflectInternal().catch((err) =>
            console.error("[interact] reflectInternal failed:", err),
          );
        }

        const sinceDream = countInteractionsSinceLastDream();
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
        send("done", {
          response: payload.response,
          mood_shift: payload.mood_shift,
          learned_something: payload.learned_something,
          reaction: payload.reaction ?? null,
          interaction_id,
          creature: nextCreature,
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
