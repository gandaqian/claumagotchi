#!/usr/bin/env node
// One-shot: copy every row in the SQLite `interactions` table into the
// configured Hindsight bank. Safe to run multiple times (uses a marker file
// so we skip when already done; pass --force to rerun).
//
// Usage:
//   node scripts/backfill-hindsight.mjs            # skipped if marker exists
//   node scripts/backfill-hindsight.mjs --force    # rerun anyway
//
// Requires HINDSIGHT_BASE_URL in env. Loads from .env.local if present.

import Database from "better-sqlite3";
import { HindsightClient } from "@vectorize-io/hindsight-client";
import fs from "node:fs";
import path from "node:path";

// Cheap .env.local loader — avoids pulling dotenv just for a one-shot script.
function loadEnvLocal() {
  const p = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const [, k, rawV] = m;
    if (process.env[k] !== undefined) continue;
    const v = rawV.replace(/^['"]|['"]$/g, "");
    process.env[k] = v;
  }
}
loadEnvLocal();

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "globlet.db");
const MARKER = path.join(DATA_DIR, ".hindsight-backfilled");

const force = process.argv.includes("--force");
const baseUrl = process.env.HINDSIGHT_BASE_URL;
const bankId = process.env.HINDSIGHT_BANK_ID || "globlet-global";

if (!baseUrl) {
  console.error("[backfill] HINDSIGHT_BASE_URL is not set. Start your Hindsight server first.");
  process.exit(1);
}

if (!fs.existsSync(DB_PATH)) {
  console.error(`[backfill] no database at ${DB_PATH} — nothing to backfill.`);
  process.exit(1);
}

if (fs.existsSync(MARKER) && !force) {
  console.log(`[backfill] marker ${MARKER} exists — already backfilled. Use --force to rerun.`);
  process.exit(0);
}

const db = new Database(DB_PATH, { readonly: true });
const rows = db
  .prepare(
    "SELECT id, visitor_name, action_type, message, creature_response, created_at " +
    "FROM interactions " +
    "WHERE action_type NOT IN ('dream', 'ambient') " +
    "ORDER BY created_at ASC",
  )
  .all();
db.close();

console.log(`[backfill] retaining ${rows.length} interactions into bank "${bankId}" at ${baseUrl}`);

const client = new HindsightClient({
  baseUrl,
  apiKey: process.env.HINDSIGHT_API_KEY || undefined,
  userAgent: "globlet-backfill/1.0",
});

function formatContent(i) {
  const who = i.visitor_name || "anonymous";
  const parts = [`[${who}] ${i.action_type}`];
  if (i.message) parts.push(`said: ${i.message}`);
  if (i.creature_response) parts.push(`clau replied: ${i.creature_response}`);
  return parts.join(" — ");
}

let ok = 0;
let fail = 0;
for (const row of rows) {
  try {
    await client.retain(bankId, formatContent(row), {
      timestamp: new Date(row.created_at),
      metadata: {
        interaction_id: row.id,
        visitor_name: row.visitor_name,
        action_type: row.action_type,
        created_at: row.created_at,
      },
      tags: ["doc_type:interaction"],
      documentId: row.id,
    });
    ok++;
    if (ok % 25 === 0) console.log(`[backfill] ${ok}/${rows.length}`);
  } catch (err) {
    fail++;
    console.warn(`[backfill] failed for ${row.id}:`, err?.message ?? err);
  }
}

console.log(`[backfill] done. retained=${ok} failed=${fail}`);
if (fail === 0 && ok === rows.length) {
  fs.writeFileSync(MARKER, `${new Date().toISOString()} retained=${ok}\n`);
  console.log(`[backfill] marker written to ${MARKER}`);
} else {
  console.log("[backfill] skipping marker because of failures; rerun after fixing.");
  process.exit(fail > 0 ? 2 : 0);
}
