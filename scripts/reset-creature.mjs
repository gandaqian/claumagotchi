#!/usr/bin/env node
// Full creature reset. Wipes interactions, FTS index, dreams, and resets the
// creature row to seed values. Next dev-server request will reload the seed
// SOUL from data/seed/soul.md via seedIfEmpty().
//
// Usage: npm run reset
// After running: restart the dev server to clear in-memory heartbeat state.

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";

const DB_PATH = path.join(process.cwd(), "data", "claumagotchi.db");
const SEED_SOUL_PATH = path.join(process.cwd(), "data", "seed", "soul.md");

if (!fs.existsSync(DB_PATH)) {
  console.error(`[reset] no database at ${DB_PATH} — nothing to reset.`);
  process.exit(1);
}

// Safety backup — wipe is irreversible otherwise.
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `${DB_PATH}.backup-${stamp}`;
fs.copyFileSync(DB_PATH, backupPath);
console.log(`[reset] backup written to ${backupPath}`);

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

const tx = db.transaction(() => {
  const interactionsBefore = db
    .prepare("SELECT COUNT(*) AS c FROM interactions")
    .get().c;
  const dreamsBefore = db
    .prepare("SELECT COUNT(*) AS c FROM dreams")
    .get().c;
  const creatureBefore = db
    .prepare(
      "SELECT total_interactions, age_hours, length(personality_document) AS soul_len FROM creature WHERE id = 1",
    )
    .get();

  // FTS5 recall was removed when memory moved to Hindsight. No virtual table
  // to clean up — just drop rows. (Running against an older DB? The table is
  // dropped idempotently at app startup by migrate().)
  db.exec("DELETE FROM interactions;");
  db.exec("DELETE FROM dreams;");

  // Load the seed SOUL directly so the running dev server picks it up without
  // a restart. (seedIfEmpty() only runs on openDb(), which is cached per
  // process — without this step the live server would keep personality_document
  // as "" until restart.)
  let seedSoul = "";
  try {
    seedSoul = fs.readFileSync(SEED_SOUL_PATH, "utf8").trim();
  } catch (err) {
    console.warn(`[reset] could not read ${SEED_SOUL_PATH}:`, err.message);
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE creature SET
       name = NULL,
       stage = 'baby',
       age_hours = 0,
       total_interactions = 0,
       mood = 'neutral',
       hunger = 50,
       energy = 80,
       happiness = 50,
       personality = '{"curious":50,"humorous":50,"philosophical":50,"chaotic":50,"affectionate":50}',
       personality_document = ?,
       created_at = ?,
       last_interaction_at = ?
     WHERE id = 1`,
  ).run(seedSoul, now, now);

  return { interactionsBefore, dreamsBefore, creatureBefore, seedLen: seedSoul.length };
});

const before = tx();
db.close();

console.log(`[reset] wiped ${before.interactionsBefore} interactions, ${before.dreamsBefore} dreams.`);
console.log(`[reset] previous creature: total_interactions=${before.creatureBefore?.total_interactions} age_hours=${before.creatureBefore?.age_hours} soul_len=${before.creatureBefore?.soul_len}`);
console.log(`[reset] creature row reset to seed values. stage=baby, seed SOUL loaded (${before.seedLen} chars).`);
console.log(`[reset] dev server keeps running — next /api/state call will read the fresh state.`);
console.log(`[reset] in the browser: DevTools → Application → Local Storage → clear localhost:3100 keys, then reload. (Or just hard-reload twice.)`);
