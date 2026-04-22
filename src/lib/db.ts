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
  `);
}

function seedIfEmpty(db: Database.Database) {
  const row = db.prepare("SELECT COUNT(*) as c FROM creature").get() as {
    c: number;
  };
  if (row.c === 0) {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO creature (id, created_at, last_interaction_at)
       VALUES (1, ?, ?)`,
    ).run(now, now);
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
