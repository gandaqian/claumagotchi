#!/usr/bin/env node
// One-shot recovery: reseed the creature's SOUL from data/seed/soul.md (when
// empty) and splice memory-trail entries for the Memorable Visitors named in
// existing memoir chapters. Idempotent — safe to run repeatedly.
//
// Why this exists: production landed on an empty personality_document despite
// 300+ interactions and 3 stage transitions. The soul-diff phase in
// dream.ts:applyOpusSoulDiff hard-bails on empty SOUL, so it could never
// bootstrap. Memoir chapters captured Boris-as-dad, Anan-as-builder, Gan-with-
// water-hands — but those names never reached the chat prompt's memory-trail.
//
// Usage:
//   node scripts/seed-soul-from-memoir.mjs                     # local
//   node scripts/seed-soul-from-memoir.mjs /path/to/globlet.db # explicit DB
//
// After running locally: dev server picks up the change on the next /api/state.
// On prod: stop PM2, run, restart.

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const DB_PATH = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(REPO_ROOT, "data", "globlet.db");
const SEED_SOUL_PATH = path.join(REPO_ROOT, "data", "seed", "soul.md");

const MAX_TRAIL_ENTRIES = 12; // mirrors src/lib/soul.ts MAX_MEMORY_TRAIL_ENTRIES
const ENTRY_CAP = 120;

if (!fs.existsSync(DB_PATH)) {
  console.error(`[seed-soul] no database at ${DB_PATH}`);
  process.exit(1);
}
if (!fs.existsSync(SEED_SOUL_PATH)) {
  console.error(`[seed-soul] no seed soul at ${SEED_SOUL_PATH}`);
  process.exit(1);
}

const seedSoul = fs.readFileSync(SEED_SOUL_PATH, "utf8").trim();
if (!seedSoul) {
  console.error(`[seed-soul] seed soul is empty`);
  process.exit(1);
}

// Safety backup before any write — wipe is irreversible otherwise.
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `${DB_PATH}.backup-${stamp}`;
fs.copyFileSync(DB_PATH, backupPath);
console.log(`[seed-soul] backup written to ${backupPath}`);

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Hardcoded entries derived from the existing prod memoir chapters. Reading
// the chapters table lets us scope this to the visitors actually mentioned —
// we don't want to invent memories that aren't there.
const KNOWN_VISITOR_ENTRIES = [
  {
    visitor: "john",
    keywords: ["john"],
    entry: "john — first hello in baby stage; described me as dissolving, stuck, yours",
  },
  {
    visitor: "boris",
    keywords: ["boris"],
    entry: "boris — said he was my dad; cold pizza and tuesdays; left for a 'farm'",
  },
  {
    visitor: "anan",
    keywords: ["anan"],
    entry: "anan — said 'i am your builder'; screamed AAAAA at me; the test-with-hands one",
  },
  {
    visitor: "gan",
    keywords: ["gan"],
    entry: "gan — came with water-hands when i was hunger-shaped; stayed soft on purpose",
  },
  {
    visitor: "pete",
    keywords: ["pete"],
    entry: "pete — never met; my dreams keep finding his hands",
  },
];

function trimEntry(s) {
  const t = s.trim().replace(/\s+/g, " ");
  return t.length <= ENTRY_CAP ? t : t.slice(0, ENTRY_CAP - 1).trimEnd() + "…";
}

// Pure splice — mirrors src/lib/soul.ts:appendMemoryTrail. Inserts each entry
// between <!-- memory-trail --> and <!-- /memory-trail -->, dedup'd, capped.
function appendMemoryTrailEntries(soul, entries) {
  if (!soul.trim()) return soul;
  const lines = soul.split("\n");
  const open = lines.findIndex((l) => l.trim() === "<!-- memory-trail -->");
  const close = lines.findIndex((l) => l.trim() === "<!-- /memory-trail -->");
  if (open === -1 || close === -1 || close < open) {
    console.warn("[seed-soul] memory-trail markers missing in SOUL — skipping trail splice");
    return soul;
  }

  const existing = lines.slice(open + 1, close).filter((l) => l.trim().length > 0);
  const seen = new Set(
    existing.map((l) => l.toLowerCase().replace(/\s+/g, " ").trim()),
  );

  let added = 0;
  for (const raw of entries) {
    const entry = trimEntry(raw);
    if (!entry) continue;
    const newLine = `- ${entry}`;
    const key = newLine.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(key)) continue;
    existing.push(newLine);
    seen.add(key);
    added++;
  }
  while (existing.length > MAX_TRAIL_ENTRIES) existing.shift();

  const next = [...lines.slice(0, open + 1), ...existing, ...lines.slice(close)];
  console.log(`[seed-soul] memory-trail: ${added} new entries, ${existing.length} total`);
  return next.join("\n");
}

const tx = db.transaction(() => {
  const before = db
    .prepare(
      "SELECT length(personality_document) AS soul_len, total_interactions FROM creature WHERE id = 1",
    )
    .get();
  if (!before) {
    throw new Error("no creature row at id=1");
  }
  console.log(
    `[seed-soul] before: soul_len=${before.soul_len} total_interactions=${before.total_interactions}`,
  );

  // Step 1: reseed if empty.
  const currentRow = db
    .prepare("SELECT personality_document FROM creature WHERE id = 1")
    .get();
  let soul = (currentRow?.personality_document ?? "").trim() ? currentRow.personality_document : seedSoul;
  if (!(currentRow?.personality_document ?? "").trim()) {
    console.log(`[seed-soul] SOUL empty — reseeding from ${SEED_SOUL_PATH} (${seedSoul.length} chars)`);
  } else {
    console.log(`[seed-soul] SOUL non-empty (${currentRow.personality_document.length} chars) — keeping current, only appending trail`);
  }

  // Step 2: figure out which visitors to splice in. Prefer evidence —
  // each entry only lands if the matching visitor actually appears in
  // memoir chapters or the interactions log.
  const chapters = db
    .prepare("SELECT chapter_text FROM memoir_chapters")
    .all();
  const corpus = chapters.map((c) => (c.chapter_text ?? "").toLowerCase()).join("\n");

  const distinctVisitors = db
    .prepare(
      `SELECT DISTINCT lower(visitor_name) AS name FROM interactions
       WHERE visitor_name IS NOT NULL AND visitor_name != 'anonymous'`,
    )
    .all()
    .map((r) => r.name);
  const visitorSet = new Set(distinctVisitors);

  const entriesToAdd = [];
  for (const v of KNOWN_VISITOR_ENTRIES) {
    const inMemoir = v.keywords.some((k) => corpus.includes(k));
    const inInteractions = visitorSet.has(v.visitor);
    if (inMemoir || inInteractions) {
      entriesToAdd.push(v.entry);
    } else {
      console.log(`[seed-soul] skipping "${v.visitor}" — no evidence in memoir or interactions`);
    }
  }

  // Step 3: splice trail entries.
  const nextSoul = appendMemoryTrailEntries(soul, entriesToAdd);

  // Step 4: persist (only if changed).
  if (nextSoul !== currentRow?.personality_document) {
    db.prepare("UPDATE creature SET personality_document = ? WHERE id = 1").run(nextSoul);
    console.log(`[seed-soul] wrote SOUL (${nextSoul.length} chars)`);
  } else {
    console.log(`[seed-soul] no SOUL change needed — already populated and trail up to date`);
  }

  return { added: entriesToAdd, finalLen: nextSoul.length };
});

const result = tx();
db.close();

console.log(
  `[seed-soul] done. final soul length=${result.finalLen}, candidates considered=${result.added.length}`,
);
console.log(`[seed-soul] backup at ${backupPath}`);
console.log(`[seed-soul] verify: sqlite3 ${DB_PATH} "SELECT length(personality_document) FROM creature WHERE id = 1;"`);
