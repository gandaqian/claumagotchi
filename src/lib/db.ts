import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  Creature,
  Dream,
  DreamPhase,
  DreamTriggerReason,
  Interaction,
  MemoirChapter,
  PersonalityTraits,
  SoulDiff,
  SoulDiffRow,
  Stage,
  Mood,
} from "@/types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "globlet.db");
// Candidate paths for the seed SOUL — tried in order. Source-relative comes
// first so cwd-surprises (PM2/Docker run from a different dir) can't silently
// kill bootstrap; cwd-relative is the historical fallback.
const SEED_SOUL_CANDIDATES = [
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/seed/soul.md"),
  path.join(process.cwd(), "data", "seed", "soul.md"),
];

let _db: Database.Database | null = null;

function openDb(): Database.Database {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  seedIfEmpty(db);
  return db;
}

export function getDb(): Database.Database {
  if (!_db) _db = openDb();
  return _db;
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS creature (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT,
      stage TEXT NOT NULL DEFAULT 'egg',
      age_hours INTEGER NOT NULL DEFAULT 0,
      total_interactions INTEGER NOT NULL DEFAULT 0,
      mood TEXT NOT NULL DEFAULT 'neutral',
      hunger INTEGER NOT NULL DEFAULT 50,
      energy INTEGER NOT NULL DEFAULT 80,
      happiness INTEGER NOT NULL DEFAULT 50,
      personality TEXT NOT NULL DEFAULT '{"curious":50,"humorous":50,"philosophical":50,"chaotic":50,"affectionate":50}',
      personality_document TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_interaction_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS interactions (
      id TEXT PRIMARY KEY,
      visitor_name TEXT NOT NULL,
      action_type TEXT NOT NULL,
      message TEXT,
      creature_response TEXT,
      mood_before TEXT NOT NULL,
      mood_after TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_interactions_created_at
      ON interactions (created_at DESC);

    -- Dreams: sleep/consolidation output. Sidecar to the SOUL — dreams don't
    -- directly edit personality_document; they flow into reflection on the
    -- next 30-interaction tick. Two phases per sleep: 'consolidation' (a
    -- factual summary of recent events) and 'rem' (the surreal narrative
    -- shown to the user).
    CREATE TABLE IF NOT EXISTS dreams (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      phase TEXT NOT NULL,
      content TEXT NOT NULL,
      trigger_reason TEXT NOT NULL,
      inspired_by_interaction_ids TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_dreams_created_at
      ON dreams (created_at DESC);

    -- Soul diffs: bounded JSON edits emitted by Opus 4.7 at the end of every
    -- sleep cycle. Each row links to the dream that triggered it so the
    -- memoir page can render dream → diff → effect as one timeline.
    CREATE TABLE IF NOT EXISTS soul_diffs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dream_id TEXT REFERENCES dreams(id),
      diff_json TEXT NOT NULL,
      rationale TEXT,
      applied_at TEXT NOT NULL,
      model TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_soul_diffs_applied_at
      ON soul_diffs (applied_at DESC);

    -- Memoir chapters: one per stage transition (baby→child→teen→adult).
    -- First-person retrospective written by Opus 4.7. Optional given_name
    -- mirrors creature.name so the timeline records when the creature
    -- named itself.
    CREATE TABLE IF NOT EXISTS memoir_chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stage_from TEXT NOT NULL,
      stage_to TEXT NOT NULL,
      chapter_text TEXT NOT NULL,
      given_name TEXT,
      preoccupation TEXT,
      written_at TEXT NOT NULL,
      model TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_memoir_chapters_written_at
      ON memoir_chapters (written_at DESC);
  `);

  // Drop the legacy FTS5 artifacts from DBs that predate the Hindsight swap.
  // Semantic recall now lives in Hindsight; the virtual table and its trigger
  // are dead weight that would otherwise keep writing to a shadow index on
  // every interaction insert. Safe to run unconditionally.
  db.exec(`
    DROP TRIGGER IF EXISTS interactions_ai;
    DROP TABLE IF EXISTS interactions_fts;
  `);
}

function readSeedSoul(): string {
  for (const candidate of SEED_SOUL_CANDIDATES) {
    try {
      const contents = fs.readFileSync(candidate, "utf8").trim();
      if (contents) return contents;
    } catch {
      // try next candidate
    }
  }
  console.error(
    `[db] CRITICAL: could not read seed soul from any candidate path — bootstrap will leave personality_document empty. Tried: ${SEED_SOUL_CANDIDATES.join(", ")}`,
  );
  return "";
}

function seedIfEmpty(db: Database.Database) {
  const row = db.prepare("SELECT COUNT(*) as c FROM creature").get() as {
    c: number;
  };
  const seedSoul = readSeedSoul();
  if (row.c === 0) {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO creature (id, personality_document, created_at, last_interaction_at)
       VALUES (1, ?, ?, ?)`,
    ).run(seedSoul, now, now);
    return;
  }

  // Backfill path: if the creature row exists but personality_document is
  // empty (e.g. DB predates this seed), seed it now. One-shot; once the
  // reflection loop writes a real SOUL this branch never fires again.
  const existing = db
    .prepare("SELECT personality_document FROM creature WHERE id = 1")
    .get() as { personality_document: string };
  if (seedSoul && !existing.personality_document?.trim()) {
    db.prepare(
      "UPDATE creature SET personality_document = ? WHERE id = 1",
    ).run(seedSoul);
  }
  patchVoiceAwareness(db);
}

const VOICE_AWARENESS_LINE =
  "You have a voice. When you speak, visitors hear you — your words are sounds, not just text on a page. Speak the way a small creature speaks: short, warm, no emojis, no symbols, just words that sit nicely in the air.";

function patchVoiceAwareness(db: Database.Database) {
  const row = db
    .prepare("SELECT personality_document FROM creature WHERE id = 1")
    .get() as { personality_document: string } | undefined;
  if (!row) return;
  const doc = row.personality_document ?? "";
  if (!doc.trim()) return;
  if (doc.includes("visitors hear you")) return; // idempotent marker

  const lines = doc.split("\n");
  let voiceStart = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().toLowerCase() === "## voice") { voiceStart = i; break; }
  }
  if (voiceStart === -1) return;

  let voiceEnd = lines.length;
  for (let i = voiceStart + 1; i < lines.length; i++) {
    if (lines[i].startsWith("## ")) { voiceEnd = i; break; }
  }
  let insertAt = voiceEnd;
  while (insertAt > voiceStart + 1 && lines[insertAt - 1].trim() === "") insertAt--;
  lines.splice(insertAt, 0, VOICE_AWARENESS_LINE);

  db.prepare("UPDATE creature SET personality_document = ? WHERE id = 1")
    .run(lines.join("\n"));
  console.log("[db] patched live SOUL with voice-awareness line");
}

interface CreatureRow {
  id: number;
  name: string | null;
  stage: string;
  age_hours: number;
  total_interactions: number;
  mood: string;
  hunger: number;
  energy: number;
  happiness: number;
  personality: string;
  personality_document: string;
  created_at: string;
  last_interaction_at: string;
}

function rowToCreature(row: CreatureRow): Creature {
  return {
    ...row,
    stage: row.stage as Stage,
    mood: row.mood as Mood,
    personality: JSON.parse(row.personality) as PersonalityTraits,
  };
}

// Passive decay/regen applied between interactions. Called from getCreature
// so every read sees a settled view, but NOT persisted on read — the next
// updateCreature will persist whatever state the caller built on top.
//
// Mechanic: stats DECAY while the creature is awake (the gameplay-tension
// loop — leave the creature alone and it gets hungry/tired/sad). Energy
// REGENS only while mood === "sleeping" — the explicit /sleep path is the
// only route back to full rest. Hunger and happiness always decay; only
// actions (/feed, /play, /pet, etc.) restore them. Rates are tuned so an
// idle creature visibly drifts within a few minutes but doesn't crash
// during a single conversation.
const ENERGY_DECAY_PER_MIN = 0.8;      // awake: -0.8/min → 100→0 in ~2h
const ENERGY_REGEN_PER_MIN = 8;        // sleeping: +8/min → 0→100 in ~12min
const HUNGER_DECAY_PER_MIN = 1.2;      // 100 → 0 in ~80 minutes idle
const HAPPINESS_DECAY_PER_MIN = 0.4;   // slow drain
function settleStats(c: Creature): Creature {
  if (!c.last_interaction_at) return c;
  const msSince = Date.now() - new Date(c.last_interaction_at).getTime();
  if (!Number.isFinite(msSince) || msSince <= 0) return c;
  const minutes = msSince / 60_000;
  if (minutes < 0.05) return c; // <3s, don't bother
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  // c.mood is typed Mood (legacy) but the DB column is TEXT and routinely
  // holds AmbientMood values like "sleeping" — compare as string.
  const sleeping = (c.mood as string) === "sleeping";
  const energyDelta = sleeping
    ? minutes * ENERGY_REGEN_PER_MIN
    : -minutes * ENERGY_DECAY_PER_MIN;
  return {
    ...c,
    energy: clamp(c.energy + energyDelta),
    hunger: clamp(c.hunger - minutes * HUNGER_DECAY_PER_MIN),
    happiness: clamp(c.happiness - minutes * HAPPINESS_DECAY_PER_MIN),
  };
}

export function getCreature(): Creature {
  const row = getDb()
    .prepare("SELECT * FROM creature WHERE id = 1")
    .get() as CreatureRow;
  return settleStats(rowToCreature(row));
}

// Columns that can be patched. Keep in sync with the Creature type, minus
// `id` (always 1) and `created_at` (immutable).
const PATCHABLE_COLUMNS = [
  "name", "stage", "age_hours", "total_interactions",
  "mood", "hunger", "energy", "happiness",
  "personality", "personality_document", "last_interaction_at",
] as const;

export function updateCreature(patch: Partial<Creature>): Creature {
  // Partial update: ONLY write the columns present in `patch`. This is
  // critical because `getCreature()` returns a settled view — if we spread
  // `{...current, ...patch}` and persist all columns, a heartbeat call
  // that only wants to change `mood` would end up writing the settled
  // hunger/energy/happiness too. Without also resetting last_interaction_at,
  // the next settlement re-applies the full-time decay from the original
  // baseline → compound decay on every heartbeat tick (observed: NRG
  // dropping 5 pts per 30s instead of the configured 0.4).
  const entries: [string, unknown][] = [];
  const p = patch as Record<string, unknown>;
  for (const col of PATCHABLE_COLUMNS) {
    if (!(col in p)) continue;
    let v = p[col];
    if (col === "personality") v = JSON.stringify(v);
    entries.push([col, v]);
  }
  if (entries.length > 0) {
    const setClause = entries.map(([k]) => `${k} = ?`).join(", ");
    const values = entries.map(([, v]) => v);
    getDb()
      .prepare(`UPDATE creature SET ${setClause} WHERE id = 1`)
      .run(...values);
  }
  // Return the post-write view (re-read, settled).
  return getCreature();
}

export function insertInteraction(i: Interaction): Interaction {
  getDb()
    .prepare(
      `INSERT INTO interactions
        (id, visitor_name, action_type, message, creature_response,
         mood_before, mood_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      i.id,
      i.visitor_name,
      i.action_type,
      i.message,
      i.creature_response,
      i.mood_before,
      i.mood_after,
      i.created_at,
    );
  return i;
}

export function getRecentInteractions(limit = 30): Interaction[] {
  // Exclude synthetic rows: 'dream' (SOUL sidecar — surfaces via getRecentDreams)
  // and 'ambient' (heartbeat beats — surfaces live via SSE; not real visitor
  // activity). Including either would double-render in the public feed and
  // pollute reflection with the creature's own inner monologue.
  const rows = getDb()
    .prepare(
      `SELECT * FROM interactions
       WHERE action_type NOT IN ('dream', 'ambient')
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(limit) as Interaction[];
  return rows;
}

export function getInteractionsSince(
  sinceIso: string,
  limit = 100,
): Interaction[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM interactions
       WHERE created_at > ?
         AND action_type NOT IN ('dream', 'ambient')
       ORDER BY created_at ASC
       LIMIT ?`,
    )
    .all(sinceIso, limit) as Interaction[];
  return rows;
}

// ── Dreams ────────────────────────────────────────────────────────────
// Sidecar to the SOUL. Dreams don't directly mutate personality_document;
// they accumulate in this table and are read by reflection + the wake-bias
// mechanic. Each sleep produces two rows: consolidation (factual summary)
// and rem (surreal narrative, shown to the user).

interface DreamRow {
  id: string;
  created_at: string;
  phase: DreamPhase;
  content: string;
  trigger_reason: DreamTriggerReason;
  inspired_by_interaction_ids: string | null;
}

function dreamFromRow(row: DreamRow): Dream {
  return {
    id: row.id,
    created_at: row.created_at,
    phase: row.phase,
    content: row.content,
    trigger_reason: row.trigger_reason,
    inspired_by_interaction_ids: row.inspired_by_interaction_ids
      ? (JSON.parse(row.inspired_by_interaction_ids) as string[])
      : [],
  };
}

export function insertDream(d: Dream): Dream {
  getDb()
    .prepare(
      `INSERT INTO dreams
        (id, created_at, phase, content, trigger_reason, inspired_by_interaction_ids)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      d.id,
      d.created_at,
      d.phase,
      d.content,
      d.trigger_reason,
      d.inspired_by_interaction_ids.length > 0
        ? JSON.stringify(d.inspired_by_interaction_ids)
        : null,
    );
  return d;
}

export function getRecentDreams(limit = 3, phase?: DreamPhase): Dream[] {
  const db = getDb();
  const rows = phase
    ? (db
        .prepare(
          `SELECT * FROM dreams WHERE phase = ? ORDER BY created_at DESC LIMIT ?`,
        )
        .all(phase, limit) as DreamRow[])
    : (db
        .prepare(`SELECT * FROM dreams ORDER BY created_at DESC LIMIT ?`)
        .all(limit) as DreamRow[]);
  return rows.map(dreamFromRow);
}

// Count interactions that have happened since the creature last had a REM
// dream. Feeds `shouldDream('burst')` — when this exceeds a threshold the
// creature is considered "full" and needs to consolidate. The left-outer
// default ('1970-01-01') makes the first-ever sleep correctly count all
// prior interactions.
export function countInteractionsSinceLastDream(): number {
  // Exclude synthetic dream rows (action_type='dream') — they should never
  // count toward "cognitive load" since they ARE the creature's own output.
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS c FROM interactions
       WHERE action_type != 'dream'
         AND created_at > COALESCE(
           (SELECT created_at FROM dreams
            WHERE phase = 'rem' ORDER BY created_at DESC LIMIT 1),
           '1970-01-01'
         )`,
    )
    .get() as { c: number };
  return row.c ?? 0;
}

// Count interactions since the later of the most recent rem OR daydream.
// Resets the burst gate after either path fires, preventing infinite re-fire.
export function countInteractionsSinceBurstEvent(): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS c FROM interactions
       WHERE action_type != 'dream'
         AND created_at > COALESCE(
           (SELECT MAX(created_at) FROM dreams WHERE phase IN ('rem', 'daydream')),
           '1970-01-01'
         )`,
    )
    .get() as { c: number };
  return row.c ?? 0;
}

// Minutes since the most recent REM dream. Returns Infinity if no dream
// has ever happened — first-run triggers correctly without a null check.
export function minutesSinceLastDream(): number {
  const row = getDb()
    .prepare(
      `SELECT created_at FROM dreams WHERE phase = 'rem'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get() as { created_at: string } | undefined;
  if (!row) return Infinity;
  const then = new Date(row.created_at).getTime();
  return (Date.now() - then) / 60_000;
}

export function minutesSinceLastDaydream(): number {
  const row = getDb()
    .prepare(
      `SELECT created_at FROM dreams WHERE phase = 'daydream'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get() as { created_at: string } | undefined;
  if (!row) return Infinity;
  return (Date.now() - new Date(row.created_at).getTime()) / 60_000;
}

export function getFreshestDaydream(): Dream | null {
  const rows = getRecentDreams(1, "daydream");
  if (rows.length === 0) return null;
  const age = (Date.now() - new Date(rows[0].created_at).getTime()) / 3_600_000;
  return age < 24 ? rows[0] : null;
}

// Predictive-processing salience helper. Returns the most recent mood
// crossing from the interactions log (mood_before != mood_after) along with
// minutes-since. Lets the creature say "you feel cranky NOW because your
// mood shifted N minutes ago", grounding affect in observable history.
// Pure SQL, ~5ms.
export function getRecentStatShift(): {
  from: string;
  to: string;
  minutes: number;
} | null {
  const cutoff = new Date(Date.now() - 90 * 60_000).toISOString(); // last 90 min
  const row = getDb()
    .prepare(
      `SELECT mood_before, mood_after, created_at
       FROM interactions
       WHERE created_at > ?
         AND mood_before IS NOT NULL
         AND mood_after IS NOT NULL
         AND mood_before != mood_after
         AND action_type NOT IN ('dream', 'ambient')
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(cutoff) as {
      mood_before: string;
      mood_after: string;
      created_at: string;
    } | undefined;
  if (!row) return null;
  const minutes = Math.max(
    0,
    Math.round((Date.now() - new Date(row.created_at).getTime()) / 60_000),
  );
  return { from: row.mood_before, to: row.mood_after, minutes };
}

// Theory-of-mind helper. Pure SQL; ~5ms. Returns null for the "anonymous"
// pseudonym and for visitors with no prior interactions. Excludes the
// internal pseudo-actions ('dream', 'ambient') so they don't inflate
// turn counts. The hot path uses this alongside Hindsight memory recall to
// give the creature a sense of who it's talking to.
export function getVisitorContext(name: string): {
  is_returning: boolean;
  turns_total: number;
  turns_today: number;
  minutes_since_last: number | null;
  last_topic_summary: string | null;
} | null {
  if (!name || name === "anonymous") return null;
  const dayCutoff = new Date(Date.now() - 86_400_000).toISOString();
  const stats = getDb()
    .prepare(
      `SELECT
         COUNT(*)                                               AS turns_total,
         SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END)        AS turns_today,
         MAX(created_at)                                        AS last_at
       FROM interactions
       WHERE visitor_name = ?
         AND action_type NOT IN ('dream', 'ambient')`,
    )
    .get(dayCutoff, name) as {
      turns_total: number | null;
      turns_today: number | null;
      last_at: string | null;
    };
  const turns_total = stats.turns_total ?? 0;
  if (turns_total === 0) return null;
  const minutes_since_last = stats.last_at
    ? Math.max(0, Math.round((Date.now() - new Date(stats.last_at).getTime()) / 60_000))
    : null;
  const lastExchange = getDb()
    .prepare(
      `SELECT message, creature_response
       FROM interactions
       WHERE visitor_name = ?
         AND creature_response IS NOT NULL
         AND action_type NOT IN ('dream', 'ambient')
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(name) as { message: string | null; creature_response: string | null } | undefined;
  const last_topic_summary = lastExchange
    ? [
        lastExchange.message
          ? `They said: "${lastExchange.message.slice(0, 80).replace(/\s+/g, " ").trim()}"`
          : null,
        lastExchange.creature_response
          ? `You replied: "${lastExchange.creature_response.slice(0, 100).replace(/\s+/g, " ").trim()}"`
          : null,
      ].filter(Boolean).join(". ") || null
    : null;
  return {
    is_returning: true,
    turns_total,
    turns_today: stats.turns_today ?? 0,
    minutes_since_last,
    last_topic_summary,
  };
}

// L2.5 Working Memory — last N visitor↔creature exchanges for the
// conversational buffer. Returns oldest-first so the model reads them
// as a timeline. Only talk actions carry meaningful conversational
// signal; feed/play/poke are one-shot actions without dialogue.
const WORKING_MEMORY_WINDOW_MS = 90 * 60_000; // 90 minutes

export function getRecentExchanges(
  visitorName: string,
  limit = 4,
): { message: string; response: string }[] {
  if (!visitorName || visitorName === "anonymous") return [];
  const cutoff = new Date(Date.now() - WORKING_MEMORY_WINDOW_MS).toISOString();
  const rows = getDb()
    .prepare(
      `SELECT message, creature_response
       FROM interactions
       WHERE visitor_name = ?
         AND action_type = 'talk'
         AND message IS NOT NULL
         AND creature_response IS NOT NULL
         AND created_at > ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(visitorName, cutoff, limit) as { message: string; creature_response: string }[];
  return rows
    .reverse()
    .map((r) => ({ message: r.message, response: r.creature_response }));
}

// ── Soul diffs ────────────────────────────────────────────────────────
// Bounded, append-only log of Opus 4.7 character edits. Linked to the dream
// that produced each diff. The memoir page joins this against `dreams` and
// `memoir_chapters` to render the autobiography timeline.

export function insertSoulDiff(input: {
  dreamId: string | null;
  diff: SoulDiff;
  model: string;
}): SoulDiffRow {
  const applied_at = new Date().toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO soul_diffs (dream_id, diff_json, rationale, applied_at, model)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      input.dreamId,
      JSON.stringify(input.diff),
      input.diff.rationale ?? null,
      applied_at,
      input.model,
    );
  return {
    id: Number(result.lastInsertRowid),
    dream_id: input.dreamId,
    diff_json: JSON.stringify(input.diff),
    rationale: input.diff.rationale ?? null,
    applied_at,
    model: input.model,
  };
}

export function getAllSoulDiffs(): SoulDiffRow[] {
  return getDb()
    .prepare(`SELECT * FROM soul_diffs ORDER BY applied_at ASC`)
    .all() as SoulDiffRow[];
}

export function getSoulDiffsSince(sinceIso: string): SoulDiffRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM soul_diffs
       WHERE applied_at > ?
       ORDER BY applied_at ASC`,
    )
    .all(sinceIso) as SoulDiffRow[];
}

// ── Memoir chapters ───────────────────────────────────────────────────

export function insertMemoirChapter(input: {
  stage_from: Stage;
  stage_to: Stage;
  chapter_text: string;
  given_name: string | null;
  preoccupation: string | null;
  model: string;
}): MemoirChapter {
  const written_at = new Date().toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO memoir_chapters
        (stage_from, stage_to, chapter_text, given_name, preoccupation, written_at, model)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.stage_from,
      input.stage_to,
      input.chapter_text,
      input.given_name,
      input.preoccupation,
      written_at,
      input.model,
    );
  return {
    id: Number(result.lastInsertRowid),
    ...input,
    written_at,
  };
}

export function getAllMemoirChapters(): MemoirChapter[] {
  return getDb()
    .prepare(`SELECT * FROM memoir_chapters ORDER BY written_at ASC`)
    .all() as MemoirChapter[];
}

export function getLatestMemoirChapter(): MemoirChapter | null {
  const row = getDb()
    .prepare(`SELECT * FROM memoir_chapters ORDER BY written_at DESC LIMIT 1`)
    .get() as MemoirChapter | undefined;
  return row ?? null;
}

export function countInteractionsToday(): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const row = getDb()
    .prepare(`SELECT COUNT(*) AS c FROM interactions WHERE created_at >= ?`)
    .get(today.toISOString()) as { c: number };
  return row?.c ?? 0;
}

export function countDreamsToday(): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS c FROM dreams
       WHERE phase = 'rem' AND created_at >= ?`,
    )
    .get(today.toISOString()) as { c: number };
  return row?.c ?? 0;
}

export function countDistinctVisitorsLastHour(): number {
  // Compute cutoff in JS as ISO-8601 so it lexicographically matches the
  // `created_at` column (which is populated via `new Date().toISOString()`).
  // SQLite's `datetime('now','-1 hour')` produces a space-separated form
  // (`2026-04-22 09:15:00`) that sorts WRONG against `T`-separated ISO
  // strings and silently inflates the count after ~1h of uptime.
  const cutoff = new Date(Date.now() - 3_600_000).toISOString();
  const row = getDb()
    .prepare(
      `SELECT COUNT(DISTINCT visitor_name) AS c
       FROM interactions
       WHERE created_at > ?
         AND action_type NOT IN ('dream', 'ambient')`,
    )
    .get(cutoff) as { c: number };
  return row.c ?? 0;
}
