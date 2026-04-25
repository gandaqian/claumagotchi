export type Stage = "egg" | "baby" | "child" | "teen" | "adult";

export type Mood =
  | "happy"
  | "sad"
  | "excited"
  | "anxious"
  | "sleepy"
  | "chaotic"
  | "neutral";

export type ActionType =
  | "talk"
  | "feed"
  | "play"
  | "poke"
  | "ignore"
  | "pet"
  | "clean"
  | "walk"
  | "train"
  | "sleep";

export type MoodShift =
  | "none"
  | "happier"
  | "sadder"
  | "more_excited"
  | "more_anxious"
  | "more_chaotic";

export interface PersonalityTraits {
  curious: number;
  humorous: number;
  philosophical: number;
  chaotic: number;
  affectionate: number;
}

export interface Creature {
  id: number;
  name: string | null;
  stage: Stage;
  age_hours: number;
  total_interactions: number;
  mood: Mood;
  hunger: number;
  energy: number;
  happiness: number;
  personality: PersonalityTraits;
  personality_document: string;
  created_at: string;
  last_interaction_at: string;
}

export interface Interaction {
  id: string;
  visitor_name: string;
  action_type: ActionType;
  message: string | null;
  creature_response: string | null;
  mood_before: Mood;
  mood_after: Mood;
  created_at: string;
}

// Animated reaction the creature performs alongside its text reply.
// Each channel is independent and optional; the client treats null as "skip".
export type ReactionFace =
  | "soft"
  | "starry"
  | "wink_l"
  | "wink_r"
  | "squint"
  | "wide"
  | "swirl"
  | "tear"
  | "smile"
  | "frown"
  | "scrunch"   // disgust / "ew" — pressed brow + narrow eye slits
  | "blush"     // shy / embarrassed — pink cheeks, no mouth
  | "unamused"; // deadpan dry — half-lidded eyes + flat mouth

export type ReactionBody =
  | "hop"
  | "lean_in"
  | "bow"
  | "spin"
  | "shiver"
  | "wiggle"
  | "nuzzle";

export type ReactionParticle =
  | "hearts"
  | "sparks"
  | "confetti"
  | "question_marks"
  | "exclaim"
  | "zzz";

export type ReactionSound =
  | "chirp"
  | "purr"
  | "sigh"
  | "giggle"
  | "gasp";

export interface Reaction {
  face: ReactionFace | null;
  body: ReactionBody | null;
  particles: ReactionParticle | null;
  sound: ReactionSound | null;
}

export interface CreatureResponsePayload {
  response: string;
  // Absolute mood the LLM picks for its reply. When present, server uses it
  // directly and skips applyMoodShift. Keeps interaction + ambient on one
  // mood vocabulary so the client doesn't have to map deltas.
  mood?: AmbientMood | null;
  mood_shift: MoodShift;
  learned_something: string | null;
  personality_deltas: PersonalityTraits;
  reaction?: Reaction;
  // Higher-Order Thought (Rosenthal): a brief first-person observation about
  // the creature's own state, populated sparingly (~1 turn in 4) when it
  // genuinely notices something about itself shifting. Null on most turns to
  // avoid meta-fatigue. NEVER commentary on the visitor — observation of
  // SELF only. Surfaces under the reply bubble as a faint italic sub-line.
  noticing?: string | null;
}

// Sleep / dream cycle. Each sleep event produces a consolidation row (factual
// summary) and an REM row (surreal narrative shown to the user). Dreams
// accumulate as a sidecar to the SOUL; reflection reads them on the next
// 30-interaction tick, and the wake-bias mechanic appends the latest REM
// narrative to the next interaction's user prompt.
export type DreamPhase = "consolidation" | "rem" | "daydream";

export type DreamTriggerReason =
  | "energy"   // client-side: creature fell asleep from 0 energy
  | "idle"     // server-side: no interaction for ~4h
  | "burst"    // server-side: many interactions since last dream — cognitive load
  | "manual";  // /api/sleep POST or /sleep slash command

export interface Dream {
  id: string;
  created_at: string;
  phase: DreamPhase;
  content: string;
  trigger_reason: DreamTriggerReason;
  // IDs of interactions that seeded this dream (consolidation + echoes used
  // for REM). Optional — helpful for debugging, not load-bearing.
  inspired_by_interaction_ids: string[];
}

// Shape of GET /api/state — creature state + ambient metadata. last_dream is
// the most recent REM dream within the last 24h (null otherwise), so the
// client can surface it on wake without a second round-trip.
export interface StateResponse {
  creature: Creature;
  viewers_last_hour: number;
  last_dream: Dream | null;
  last_daydream: Dream | null;
}

// Mood vocabulary the LLM speaks for ambient beats. Mirrors the frontend's
// MoodKey exactly — kept here because the backend generates these and the
// types layer is the only place both sides are allowed to share.
export type AmbientMood =
  | "content"
  | "joyful"
  | "affectionate"
  | "hungry"
  | "tired"
  | "sad"
  | "sleeping"
  | "bored"
  | "curious"
  | "feral"
  | "thoughtful"
  | "vibing"
  | "smug"
  | "melancholy"
  | "plotting"
  | "dissociating"
  | "cozy"
  | "cranky";

// Bounded JSON contract emitted by Opus 4.7 at the end of a sleep cycle.
// All fields nullable except `rationale` so a "nothing to add" sleep is a
// valid no-op. Diffs are additive by default — only voice/self-model/mood
// can replace existing content, and they are length-capped in applySoulDiff.
// One weird dream cannot blow up the character.
export interface SoulDiff {
  memoryTrailAppend?: string | null;
  voiceEdit?: string | null;
  newOpinion?: string | null;
  newCatchphrase?: string | null;
  newFear?: string | null;
  newJoy?: string | null;
  selfModelEdit?: string | null;
  moodNote?: string | null;
  rationale: string;
}

// Persisted alongside the dream that produced it so the memoir page can
// render the chain dream → diff → effect in one timeline view.
export interface SoulDiffRow {
  id: number;
  dream_id: string | null;
  diff_json: string;
  rationale: string | null;
  applied_at: string;
  model: string;
}

// Written by Opus 4.7 at every stage transition (baby→child→teen→adult).
// First-person retrospective + an optional self-given name + a one-line
// preoccupation that becomes the creature's theme for the next stage.
export interface MemoirChapter {
  id: number;
  stage_from: Stage;
  stage_to: Stage;
  chapter_text: string;
  given_name: string | null;
  preoccupation: string | null;
  written_at: string;
  model: string;
}

// One unprompted "thought" the creature has while idle. Drives a single chat
// line plus a coordinated reaction (face/body/particles/sound) plus a mood
// lock. Generated server-side every ~12s by the heartbeat loop and broadcast
// to every connected viewer over SSE.
export interface AmbientBeat {
  id: string;
  created_at: string;
  line: string;
  mood: AmbientMood;
  mood_hold_ms: number;
  face: ReactionFace | null;
  body: ReactionBody | null;
  particles: ReactionParticle | null;
  sound: ReactionSound | null;
}
