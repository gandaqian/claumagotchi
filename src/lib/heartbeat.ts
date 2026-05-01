import { randomUUID } from "node:crypto";
import { getCreature, getRecentInteractions, insertInteraction, updateCreature } from "./db";
import { callLLM } from "./llm";
import { buildAmbientSystemPrompt, buildAmbientUserPrompt, buildMechanicalStateLine } from "./prompts";
import { interactInFlight, publish } from "./broadcast";
import type {
  AmbientBeat,
  AmbientMood,
  Creature,
  Interaction,
  ReactionBody,
  ReactionFace,
  ReactionParticle,
  ReactionSound,
} from "@/types";

// Server-side ambient generator. Lazily started on first /api/state,
// /api/interact, or /api/stream hit. One process = one loop = same beat
// goes to every viewer (matches the "single creature shared by all" thesis).
//
// Failure policy: GO QUIET. If the LLM call throws, returns malformed JSON,
// or rate-limits, we log + skip the tick. No canned fallback — viewers see
// the creature visibly stop until the next successful call. This is the
// honest signal the user explicitly chose during brainstorming.
//
// Dev-mode fallback: when MINIMAX_API_KEY is unset, callLLM falls back to
// the interact-stub bank in llm.ts. We don't have an ambient stub bank,
// so without a key the loop just goes quiet (which is fine for dev — you
// can still test the UI by hitting POST /api/interact).

const TICK_MS = 45_000;
// Number of recent ambient beats to feed back into the prompt so the model
// can avoid repeating itself. Small — these inflate every prompt.
const RECENT_BEATS_WINDOW = 6;
// Recent visitor interactions to include for context.
const RECENT_INTERACTIONS_WINDOW = 5;

// Stop-words and common creature-voice tokens we don't treat as "topic" signal
// when detecting repetition. Everything else is fair game.
const AMBIENT_STOPWORDS = new Set<string>([
  "about","above","after","again","against","also","always","and","any","are","aren","because","been","before","being","below","between","both","could","does","doing","down","each","feel","feels","felt","from","have","having","here","itself","just","keep","kind","know","like","little","more","most","much","never","only","other","over","same","slow","slowly","small","some","somehow","something","still","such","sure","taste","tastes","that","their","them","then","there","these","they","thing","things","think","thought","this","those","through","today","together","very","want","warm","were","what","when","where","which","while","will","with","would","your","yours",
]);

function tokenize(line: string): string[] {
  return line
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !AMBIENT_STOPWORDS.has(w));
}

// Returns tokens that appear in ≥2 of the last N beats — these are the
// topics the creature is fixating on and should cool off.
function findOverusedTerms(recentLines: string[]): string[] {
  const freq = new Map<string, number>();
  for (const line of recentLines) {
    const unique = new Set(tokenize(line));
    for (const t of unique) freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  return Array.from(freq.entries())
    .filter(([, n]) => n >= 2)
    .map(([t]) => t);
}

declare global {
  var __claumaHeartbeat:
    | {
        timer: ReturnType<typeof setTimeout> | null;
        recentLines: string[];
        lastMood: AmbientMood | null;
      }
    | undefined;
}

const VALID_MOODS: ReadonlySet<AmbientMood> = new Set<AmbientMood>([
  "content", "joyful", "affectionate", "hungry", "tired", "sad", "sleeping",
  "bored", "curious", "feral", "thoughtful", "vibing", "smug", "melancholy",
  "plotting", "dissociating", "cozy", "cranky",
]);
const VALID_FACES: ReadonlySet<ReactionFace> = new Set<ReactionFace>([
  "soft", "starry", "wink_l", "wink_r", "squint", "wide", "swirl", "tear", "smile", "frown",
]);
const VALID_BODIES: ReadonlySet<ReactionBody> = new Set<ReactionBody>([
  "hop", "lean_in", "bow", "spin", "shiver", "wiggle", "nuzzle",
]);
const VALID_PARTICLES: ReadonlySet<ReactionParticle> = new Set<ReactionParticle>([
  "hearts", "sparks", "confetti", "question_marks", "exclaim", "zzz",
]);
const VALID_SOUNDS: ReadonlySet<ReactionSound> = new Set<ReactionSound>([
  "chirp", "purr", "sigh", "giggle", "gasp",
]);

function pickEnum<T extends string>(v: unknown, set: ReadonlySet<T>): T | null {
  return typeof v === "string" && set.has(v as T) ? (v as T) : null;
}

function stripJsonFences(raw: string): string {
  return raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

function extractJsonObject(s: string): string {
  const first = s.indexOf("{");
  const last = s.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) return s;
  return s.slice(first, last + 1);
}

interface ParsedAmbientPayload {
  line: string;
  mood: AmbientMood;
  mood_hold_ms: number;
  face: ReactionFace | null;
  body: ReactionBody | null;
  particles: ReactionParticle | null;
  sound: ReactionSound | null;
}

function parseAmbientPayload(raw: string): ParsedAmbientPayload | null {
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
  if (typeof obj !== "object" || obj === null) return null;
  const p = obj as Record<string, unknown>;
  if (typeof p.line !== "string" || p.line.trim().length === 0) return null;
  const mood = pickEnum(p.mood, VALID_MOODS);
  if (!mood) return null;
  const rawHold =
    typeof p.mood_hold_ms === "number" && Number.isFinite(p.mood_hold_ms)
      ? p.mood_hold_ms
      : 5000;
  const mood_hold_ms = Math.max(2000, Math.min(12000, Math.round(rawHold)));
  return {
    line: p.line.trim(),
    mood,
    mood_hold_ms,
    face: pickEnum(p.face, VALID_FACES),
    body: pickEnum(p.body, VALID_BODIES),
    particles: pickEnum(p.particles, VALID_PARTICLES),
    sound: pickEnum(p.sound, VALID_SOUNDS),
  };
}

// Guardrail: the ambient LLM sometimes picks "heavy" moods (sad, melancholy,
// feral, etc.) from narrative drift even when the creature is mechanically
// fine. Clamp those to a lighter mood unless stats actually justify them.
// This is the server-side sanity net that keeps one vibe-drifted beat from
// locking the visual into UNWELL over a healthy creature.
function clampMoodByStats(
  mood: AmbientMood,
  c: { hunger: number; energy: number; happiness: number },
): AmbientMood {
  const { hunger, energy, happiness } = c;
  switch (mood) {
    case "sad":
      return happiness < 30 ? mood : "thoughtful";
    case "melancholy":
      return happiness < 40 ? mood : "thoughtful";
    case "hungry":
      return hunger < 40 ? mood : "content";
    case "feral":
      return hunger < 20 ? mood : "curious";
    case "tired":
      return energy < 40 ? mood : "bored";
    case "sleeping":
      return energy < 10 ? mood : "tired";
    case "cranky":
      return hunger < 40 || happiness < 40 ? mood : "bored";
    case "dissociating":
      return hunger < 20 && energy < 30 ? mood : "thoughtful";
    default:
      // content / joyful / affectionate / curious / thoughtful / vibing /
      // smug / plotting / cozy / bored — unrestricted.
      return mood;
  }
}

function recentInteractionsForPrompt(): string {
  const items = getRecentInteractions(RECENT_INTERACTIONS_WINDOW);
  if (items.length === 0) return "";
  // getRecentInteractions returns DESC; show oldest-first so the model reads
  // them as a timeline.
  return items
    .slice()
    .reverse()
    .map((it) => {
      const who = it.visitor_name || "anonymous";
      const said = it.message ? ` said: "${it.message}"` : "";
      const reply = it.creature_response ? ` → you replied: "${it.creature_response}"` : "";
      return `- ${who} [${it.action_type}]${said}${reply}`;
    })
    .join("\n");
}

// When the creature is sleeping, most ticks should stay silent (mimics actual
// rest). Occasional "zzz" beats are fine, but constant chirpy ambient over
// a snoring sprite reads broken. Probability tuned so a sleeping creature
// emits roughly one beat per minute instead of one every 12s.
const SLEEPING_SKIP_PROBABILITY = 0.8;

// Give visitor interactions breathing room — skip ambient ticks that land
// within this window of a visitor's last message. Without this, ambient
// beats fire on top of active chat and drown the user's moment.
const POST_INTERACTION_QUIET_MS = 15_000;

// Ambient beats are atmosphere, not monologue — but the creature's natural
// poetic style runs 70–105 chars and the previous 80-char ceiling dropped
// most ticks (log shows ~70% cull rate). The sparse-beats playtest finding
// was rooted here, not in TICK_MS. Bumped to let typical beats through
// while still cutting actual paragraphs.
const AMBIENT_MAX_WORDS = 22;
const AMBIENT_MAX_CHARS = 120;

async function generateBeat(): Promise<void> {
  const state = globalThis.__claumaHeartbeat;
  if (!state) return;

  // Don't talk over an active visitor reply. If a /api/interact request is
  // streaming right now (or even just waiting on the LLM), stay quiet — an
  // ambient beat landing mid-reply stomps the visitor's moment. The
  // POST_INTERACTION_QUIET_MS window below catches the after-gap; this
  // catches the during-gap (the LLM can take 1–15s and last_interaction_at
  // isn't updated until the reply persists).
  if (interactInFlight() > 0) {
    return;
  }

  // Sleep-aware skip: if the creature was sleeping at the last beat, mostly
  // stay quiet. The LLM still gets the occasional sleepy beat through.
  if (state.lastMood === "sleeping" && Math.random() < SLEEPING_SKIP_PROBABILITY) {
    return;
  }

  const creature = getCreature();

  // Only spend API tokens when a real user is active (interacted in the last 5 min).
  // Also skip the brief quiet window right after each interaction.
  if (!creature.last_interaction_at) return;
  const msSinceInteract = Date.now() - new Date(creature.last_interaction_at).getTime();
  if (msSinceInteract > 5 * 60_000) return;        // no user in last 5 min → silent
  if (msSinceInteract < POST_INTERACTION_QUIET_MS) return; // just interacted → quiet
  const system = buildAmbientSystemPrompt(creature);
  const systemVariable = buildMechanicalStateLine(creature);
  const overused = findOverusedTerms(state.recentLines);
  const user = buildAmbientUserPrompt(
    state.recentLines,
    recentInteractionsForPrompt(),
    overused,
  );

  let raw: string;
  try {
    raw = await callLLM({ system, systemVariable, user, mode: "interact" });
  } catch (err) {
    console.error("[heartbeat] callLLM failed — going quiet this tick:", err);
    return;
  }
  if (!raw || raw.length === 0) {
    console.warn("[heartbeat] empty LLM response — skipping tick");
    return;
  }
  const parsed = parseAmbientPayload(raw);
  if (!parsed) {
    console.warn("[heartbeat] malformed payload — skipping tick:", raw.slice(0, 200));
    return;
  }

  // Length cap: ambient is atmosphere. Anything longer than this is a
  // monologue stealing the feed. Drop silently — a missed beat is fine.
  const wordCount = parsed.line.trim().split(/\s+/).length;
  if (parsed.line.length > AMBIENT_MAX_CHARS || wordCount > AMBIENT_MAX_WORDS) {
    console.log(`[heartbeat] dropping overly long beat (${parsed.line.length} chars, ${wordCount} words):`, parsed.line.slice(0, 80));
    return;
  }

  // Topic-fixation guard: if the new beat re-uses a token that already
  // appeared in ≥2 of the recent beats, the creature is looping. Drop this
  // tick and let the next one try a different subject. A missed beat is
  // always better than a stuck groove.
  if (overused.length > 0) {
    const newTokens = new Set(tokenize(parsed.line));
    const hit = overused.find((t) => newTokens.has(t));
    if (hit) {
      console.log(`[heartbeat] dropping beat — topic fixation on "${hit}" (overused: ${overused.join(",")})`);
      return;
    }
  }

  // Stats clamp: if the LLM picked a heavy mood but mechanical stats don't
  // support it, downgrade to a lighter contextually-appropriate mood. This
  // breaks the narrative-drift loop where one "sad" beat biases the next.
  const clampedMood = clampMoodByStats(parsed.mood, creature);
  if (clampedMood !== parsed.mood) {
    console.log(`[heartbeat] clamped mood ${parsed.mood} → ${clampedMood} (stats hunger=${creature.hunger} energy=${creature.energy} happiness=${creature.happiness})`);
    parsed.mood = clampedMood;
  }

  // Re-check for in-flight interacts before publishing. The LLM call above
  // can take 10-15s; a visitor can fire /api/interact during that window,
  // and if we publish now the ambient beat lands on top of their reply.
  // Silent drop — a missed beat is always better than stomping a reply.
  if (interactInFlight() > 0) {
    console.log("[heartbeat] dropping beat — interact became in-flight mid-generation");
    return;
  }
  // Mirror the POST_INTERACTION_QUIET_MS window at publish time too. The
  // top-of-tick check catches ticks that START inside the window; this
  // catches ticks whose own LLM call completes AFTER a visitor's reply
  // landed (inFlight back to 0 by then, so the inFlight gate lets us
  // through — but the reply is still fresh and a beat now would stomp it).
  const freshForQuiet = getCreature();
  if (freshForQuiet.last_interaction_at) {
    const msSinceReply =
      Date.now() - new Date(freshForQuiet.last_interaction_at).getTime();
    if (msSinceReply < POST_INTERACTION_QUIET_MS) {
      console.log(
        `[heartbeat] dropping beat — reply landed ${msSinceReply}ms ago, within quiet window`,
      );
      return;
    }
  }

  const id = randomUUID();
  const created_at = new Date().toISOString();
  const beat: AmbientBeat = {
    id,
    created_at,
    line: parsed.line,
    mood: parsed.mood,
    mood_hold_ms: parsed.mood_hold_ms,
    face: parsed.face,
    body: parsed.body,
    particles: parsed.particles,
    sound: parsed.sound,
  };

  // Persist to interactions table so the beat lives in history. Filtered out
  // of /api/feed and reflection by getRecentInteractions; surfaces only via
  // SSE in real time. Same `as unknown as` cast pattern dream rows use —
  // ActionType doesn't include 'ambient' on purpose (it's not a client action).
  insertInteraction({
    id,
    visitor_name: "__heartbeat__",
    action_type: "ambient" as unknown as Interaction["action_type"],
    message: null,
    creature_response: parsed.line,
    mood_before: creature.mood,
    mood_after: creature.mood,
    created_at,
  });

  publish({ type: "ambient", beat });

  // Persist the beat's mood onto the creature so the next prompt and the
  // next reflection see continuity (otherwise creature.mood only moves on
  // /api/interact replies, which can be 30 interactions apart). The DB
  // column is TEXT and accepts any string; the cast is needed because the
  // narrow `Mood` type pre-dates AmbientMood.
  updateCreature({ mood: parsed.mood as unknown as Creature["mood"] });

  // Update recent-beats window so the next prompt avoids repetition.
  state.recentLines.push(parsed.line);
  if (state.recentLines.length > RECENT_BEATS_WINDOW) {
    state.recentLines.shift();
  }
  state.lastMood = parsed.mood;
}

function scheduleNext(): void {
  const state = globalThis.__claumaHeartbeat;
  if (!state) return;
  state.timer = setTimeout(async () => {
    try {
      await generateBeat();
    } catch (err) {
      console.error("[heartbeat] generateBeat threw:", err);
    } finally {
      scheduleNext();
    }
  }, TICK_MS);
}

export function startHeartbeatOnce(): void {
  if (globalThis.__claumaHeartbeat) return;
  globalThis.__claumaHeartbeat = { timer: null, recentLines: [], lastMood: null };
  console.log("[heartbeat] starting ambient loop, tick =", TICK_MS, "ms");
  scheduleNext();
}
