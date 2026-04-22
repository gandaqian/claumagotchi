import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type {
  Creature,
  Interaction,
  PersonalityTraits,
  Stage,
  Mood,
} from "@/types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "claumagotchi.db");
const SEED_SOUL_PATH = path.join(DATA_DIR, "seed", "soul.md");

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

    -- FTS5 virtual table for memory recall. External-content mode: the FTS
    -- table is a searchable index over the real interactions table and is
    -- kept in sync by the trigger below. This gives us keyword recall during
    -- reflection with zero extra deps (better-sqlite3 bundles FTS5).
    CREATE VIRTUAL TABLE IF NOT EXISTS interactions_fts USING fts5(
      message, creature_response, visitor_name,
      content='interactions', content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS interactions_ai AFTER INSERT ON interactions BEGIN
      INSERT INTO interactions_fts(rowid, message, creature_response, visitor_name)
      VALUES (new.rowid, new.message, new.creature_response, new.visitor_name);
    END;
  `);

  // One-time backfill of the FTS index for DBs that existed before the index
  // did. Cheap safety net; idempotent because we only backfill when empty.
  const ftsCount = db
    .prepare("SELECT COUNT(*) AS c FROM interactions_fts")
    .get() as { c: number };
  if (ftsCount.c === 0) {
    const interactionsCount = db
      .prepare("SELECT COUNT(*) AS c FROM interactions")
      .get() as { c: number };
    if (interactionsCount.c > 0) {
      db.exec(`
        INSERT INTO interactions_fts(rowid, message, creature_response, visitor_name)
        SELECT rowid, message, creature_response, visitor_name FROM interactions;
      `);
    }
  }
}

function readSeedSoul(): string {
  try {
    return fs.readFileSync(SEED_SOUL_PATH, "utf8").trim();
  } catch (err) {
    console.warn(
      `[db] could not read seed soul at ${SEED_SOUL_PATH} — starting creature with empty personality_document (prompts.ts will generate a default). Error:`,
      err,
    );
    return "";
  }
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

export function getCreature(): Creature {
  const row = getDb()
    .prepare("SELECT * FROM creature WHERE id = 1")
    .get() as CreatureRow;
  return rowToCreature(row);
}

export function updateCreature(patch: Partial<Creature>): Creature {
  const current = getCreature();
  const next: Creature = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE creature SET
        name = ?, stage = ?, age_hours = ?, total_interactions = ?,
        mood = ?, hunger = ?, energy = ?, happiness = ?,
        personality = ?, personality_document = ?, last_interaction_at = ?
       WHERE id = 1`,
    )
    .run(
      next.name,
      next.stage,
      next.age_hours,
      next.total_interactions,
      next.mood,
      next.hunger,
      next.energy,
      next.happiness,
      JSON.stringify(next.personality),
      next.personality_document,
      next.last_interaction_at,
    );
  return next;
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
  const rows = getDb()
    .prepare(
      `SELECT * FROM interactions ORDER BY created_at DESC LIMIT ?`,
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
       ORDER BY created_at ASC
       LIMIT ?`,
    )
    .all(sinceIso, limit) as Interaction[];
  return rows;
}

// FTS5 recall: returns older interactions whose message/response/visitor
// matches any of the given keywords. Used by reflection to pull in "echoes"
// beyond the last-30 recency window — this is what lets the creature still
// remember Marco on day 30.
//
// `query` is passed through with each term OR'd together. We quote-wrap each
// term to neutralize FTS5 operator characters ("*", ":", "-", etc.) that
// would otherwise blow up the parser.
export function searchInteractions(
  keywords: string[],
  limit = 20,
): Interaction[] {
  const cleaned = keywords
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length > 1)
    .map((k) => `"${k.replace(/"/g, '""')}"`);
  if (cleaned.length === 0) return [];
  const query = cleaned.join(" OR ");
  try {
    return getDb()
      .prepare(
        `SELECT i.* FROM interactions i
         JOIN interactions_fts f ON f.rowid = i.rowid
         WHERE interactions_fts MATCH ?
         ORDER BY i.created_at DESC
         LIMIT ?`,
      )
      .all(query, limit) as Interaction[];
  } catch (err) {
    console.warn("[db] searchInteractions FTS MATCH failed:", err);
    return [];
  }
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
       WHERE created_at > ?`,
    )
    .get(cutoff) as { c: number };
  return row.c ?? 0;
}
