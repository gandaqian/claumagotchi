import {
  recallMemories,
  TAG_INTERACTION,
  type RecalledMemory,
} from "@/lib/memory";

// Per-visitor warm cache of semantically-recalled memories. Hindsight's
// recall() takes 5-6s end to end (LLM-aided re-ranking on a throttled local
// sidecar), which is way too slow to block the chat hot path. The fix is
// architectural: kick off recalls asynchronously on idle signals
// (/api/state, /api/stream open, end of each interaction) and keep the top
// result handy so the NEXT turn gets memories for free.
//
// Keyed by visitorKey (= visitor_name if known, else ip). The same browser
// tab talking to /api/state and /api/interact shares an IP, so warming in
// one path pays off in the other.
//
// HMR safety: the map lives on globalThis so saving a file during dev
// doesn't blow away the cache.

const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes
const WARM_LIMIT = 5;
const SEED_MAX_CHARS = 600;
// Minimum time between two warm requests for the same key. Hindsight's LLM
// is throttled to MAX_CONCURRENT=1; spamming warm requests just queues pain.
const MIN_REWARM_INTERVAL_MS = 45 * 1000;

interface CacheEntry {
  memories: RecalledMemory[];
  updatedAt: number;
  inFlight: boolean;
  lastWarmStartedAt: number;
}

declare global {
  var __claumaMemoryCache: Map<string, CacheEntry> | undefined;
}

function cache(): Map<string, CacheEntry> {
  if (!globalThis.__claumaMemoryCache) {
    globalThis.__claumaMemoryCache = new Map();
  }
  return globalThis.__claumaMemoryCache;
}

export function readSessionCache(key: string): RecalledMemory[] {
  const entry = cache().get(key);
  if (!entry) return [];
  if (Date.now() - entry.updatedAt > MAX_AGE_MS) return [];
  return entry.memories;
}

// Fire-and-forget: triggers an async semantic recall and stashes the result.
// Does not await. Subsequent calls within MIN_REWARM_INTERVAL_MS for the
// same key are skipped (with a fresh entry in the map) to avoid piling up
// serialised Hindsight requests.
export function warmSessionCache(key: string, seed: string): void {
  if (!key || !seed.trim()) return;
  const c = cache();
  const now = Date.now();
  const existing = c.get(key);
  if (existing?.inFlight) return;
  if (existing && now - existing.lastWarmStartedAt < MIN_REWARM_INTERVAL_MS) {
    // Still fresh enough — no need to rewarm.
    if (now - existing.updatedAt < MAX_AGE_MS / 2) return;
  }
  const entry: CacheEntry = existing ?? {
    memories: [],
    updatedAt: 0,
    inFlight: false,
    lastWarmStartedAt: 0,
  };
  entry.inFlight = true;
  entry.lastWarmStartedAt = now;
  c.set(key, entry);

  const query = seed.slice(0, SEED_MAX_CHARS);
  void recallMemories(query, WARM_LIMIT, {
    tags: [TAG_INTERACTION],
    // "any" = match docs carrying doc_type:interaction OR docs with no
    // tags at all (legacy untagged docs from before tagging landed). Keeps
    // the warm cache useful before the one-time re-tag backfill completes.
    // Dreams carry doc_type:dream, so they won't leak into chat recall.
    tagsMatch: "any",
  })
    .then((memories) => {
      const latest = c.get(key) ?? entry;
      latest.memories = memories;
      latest.updatedAt = Date.now();
      latest.inFlight = false;
      c.set(key, latest);
      if (memories.length > 0) {
        console.log(`[memory:cache] warmed ${key} with ${memories.length} memories`);
      }
    })
    .catch((err) => {
      const latest = c.get(key) ?? entry;
      latest.inFlight = false;
      c.set(key, latest);
      console.warn(`[memory:cache] warm failed for ${key}:`, err);
    });
}

// Called after a visitor's interaction is retained. Clears the freshness
// stamp so the next warm trigger actually rewarms (instead of skipping due
// to MIN_REWARM_INTERVAL_MS). We don't empty memories here — the old
// snapshot is still useful until the new one lands.
export function invalidateSessionCache(key: string): void {
  const entry = cache().get(key);
  if (!entry) return;
  entry.updatedAt = 0;
  entry.lastWarmStartedAt = 0;
  cache().set(key, entry);
}

// Debug-only: dump cache contents for /api/memory/stats or similar. Not
// wired yet, but cheap to leave here.
export function cacheSnapshot(): Array<{
  key: string;
  count: number;
  ageMs: number;
  inFlight: boolean;
}> {
  const now = Date.now();
  return Array.from(cache().entries()).map(([key, e]) => ({
    key,
    count: e.memories.length,
    ageMs: now - e.updatedAt,
    inFlight: e.inFlight,
  }));
}
