#!/usr/bin/env node
// Quick health + size probe for the Hindsight memory bank. Useful before a
// demo or right after a deploy: confirms sidecar is reachable, reports doc
// counts by tag, prints the last retained doc's timestamp.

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
    process.env[k] = rawV.replace(/^['"]|['"]$/g, "");
  }
}
loadEnvLocal();

const baseUrl = process.env.HINDSIGHT_BASE_URL;
const bankId = process.env.HINDSIGHT_BANK_ID || "globlet-global";

if (!baseUrl) {
  console.error("HINDSIGHT_BASE_URL unset — memory in mock mode.");
  process.exit(1);
}

try {
  const health = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(3000) });
  const body = await health.text();
  console.log(`sidecar · ${baseUrl}`);
  console.log(`  health · ${health.status} ${body.slice(0, 120)}`);
} catch (err) {
  console.error(`sidecar unreachable: ${err.message ?? err}`);
  process.exit(2);
}

const client = new HindsightClient({
  baseUrl,
  apiKey: process.env.HINDSIGHT_API_KEY || undefined,
  userAgent: "globlet-status/1.0",
});

const memories = await client.listMemories(bankId, { limit: 1 });
// listDocuments is the source of truth for retain-time doc counts (raw
// retains); listMemories reports consolidated memory units (derived). Both
// are useful to compare — a big gap means background consolidation is still
// catching up.
let docsTotal = null;
try {
  const docs = await client.listDocuments(bankId, { limit: 1 });
  docsTotal = docs?.total ?? null;
} catch {
  docsTotal = null;
}

console.log(`bank · ${bankId}`);
console.log(`  documents (retains) · ${docsTotal ?? "?"}`);
console.log(`  memories (consolidated) · ${memories.total ?? 0}`);

const latest = memories.items?.[0];
if (latest) {
  const ts =
    (typeof latest.created_at === "string" && latest.created_at) ||
    (typeof latest.timestamp === "string" && latest.timestamp) ||
    "(no timestamp)";
  const tags =
    Array.isArray(latest.tags) && latest.tags.length
      ? ` [${latest.tags.join(", ")}]`
      : "";
  console.log(`  latest · ${ts}${tags}`);
}
