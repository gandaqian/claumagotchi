#!/usr/bin/env node
// Id-diff backfill: retain any SQLite interaction rows whose ids aren't
// already in the Hindsight bank. Idempotent — safe to rerun on every deploy
// or before a demo. Replaces the marker-file gate used by backfill-hindsight.mjs
// (which is still kept for the initial one-shot + re-tag).
//
// Usage:
//   node scripts/sync-hindsight.mjs
//
// Env: HINDSIGHT_BASE_URL (required), HINDSIGHT_BANK_ID, HINDSIGHT_API_KEY.

import Database from "better-sqlite3";
import { HindsightClient } from "@vectorize-io/hindsight-client";
import fs from "node:fs";
import path from "node:path";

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

const DB_PATH = path.join(process.cwd(), "data", "globlet.db");
const baseUrl = process.env.HINDSIGHT_BASE_URL;
const bankId = process.env.HINDSIGHT_BANK_ID || "globlet-global";

if (!baseUrl) {
  console.error("[sync] HINDSIGHT_BASE_URL is not set.");
  process.exit(1);
}
if (!fs.existsSync(DB_PATH)) {
  console.error(`[sync] no database at ${DB_PATH}`);
  process.exit(1);
}

const client = new HindsightClient({
  baseUrl,
  apiKey: process.env.HINDSIGHT_API_KEY || undefined,
  userAgent: "globlet-sync/1.0",
});

// Paginate through the bank's *documents* (not memories) to collect every
// document_id we've retained. listMemories returns Hindsight's consolidated
// memory units, which have their own ids; listDocuments is the source of
// truth for retain-time document ids.
async function collectBankIds() {
  const ids = new Set();
  let offset = 0;
  const limit = 200;
  while (true) {
    const resp = await client.listDocuments(bankId, { limit, offset });
    const items = (resp && resp.items) || [];
    for (const item of items) {
      const docId =
        (typeof item.id === "string" && item.id) ||
        (typeof item.document_id === "string" && item.document_id) ||
        null;
      if (docId) ids.add(docId);
    }
    if (items.length < limit) break;
    offset += limit;
    if (offset > 50_000) break; // safety
  }
  return ids;
}

function formatContent(i) {
  const who = i.visitor_name || "anonymous";
  const parts = [`[${who}] ${i.action_type}`];
  if (i.message) parts.push(`said: ${i.message}`);
  if (i.creature_response) parts.push(`clau replied: ${i.creature_response}`);
  return parts.join(" — ");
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

console.log(`[sync] DB interactions: ${rows.length}`);
console.log(`[sync] scanning bank "${bankId}" at ${baseUrl}…`);
const bankIds = await collectBankIds();
console.log(`[sync] bank already contains ${bankIds.size} documents`);

const missing = rows.filter((r) => !bankIds.has(r.id));
console.log(`[sync] gap = ${missing.length} interactions to retain`);

let ok = 0;
let fail = 0;
for (const row of missing) {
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
    if (ok % 25 === 0) console.log(`[sync] ${ok}/${missing.length}`);
  } catch (err) {
    fail++;
    console.warn(`[sync] failed for ${row.id}:`, err?.message ?? err);
  }
}

console.log(`[sync] done. retained=${ok} failed=${fail}`);
if (fail > 0) process.exit(2);
