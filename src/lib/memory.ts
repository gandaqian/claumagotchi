import { HindsightClient, type RecallResult } from "@vectorize-io/hindsight-client";
import type { Dream, Interaction } from "@/types";

// Hindsight-backed episodic memory. Retain on every interaction (and every
// REM dream) into a local Hindsight bank; recall semantically during
// reflection/dream consolidation and (via a warm session cache + keyword
// fallback) during chat.
//
// Mock mode: when HINDSIGHT_BASE_URL is unset, retain/recall become no-ops
// — retain silently succeeds, recall returns []. Mirrors the llm.ts pattern
// so the UI works offline without running the Hindsight sidecar.
//
// Tags: documents carry a doc_type tag so the hot chat path can filter to
// interactions only (dreams are surreal and would pollute recall). Reflection
// pulls untagged so it sees both layers.
export const TAG_INTERACTION = "doc_type:interaction";
export const TAG_DREAM = "doc_type:dream";

const DEFAULT_BANK_ID = "globlet-global";

let _client: HindsightClient | null = null;
let _mockLogged = false;

function getClient(): HindsightClient | null {
  const baseUrl = process.env.HINDSIGHT_BASE_URL;
  if (!baseUrl) {
    if (!_mockLogged) {
      console.log("[memory:mock] HINDSIGHT_BASE_URL unset — retain/recall are no-ops");
      _mockLogged = true;
    }
    return null;
  }
  if (!_client) {
    _client = new HindsightClient({
      baseUrl,
      apiKey: process.env.HINDSIGHT_API_KEY || undefined,
      userAgent: "globlet/1.0",
    });
  }
  return _client;
}

function bankId(): string {
  return process.env.HINDSIGHT_BANK_ID || DEFAULT_BANK_ID;
}

export function isMemoryEnabled(): boolean {
  return !!process.env.HINDSIGHT_BASE_URL;
}

export interface RecalledMemory {
  text: string;
  interactionId?: string;
  visitorName?: string;
  createdAt?: string;
  tags?: string[];
}

function formatInteractionContent(i: Interaction): string {
  const who = i.visitor_name || "anonymous";
  const parts: string[] = [`[${who}] ${i.action_type}`];
  if (i.message) parts.push(`said: ${i.message}`);
  if (i.creature_response) parts.push(`clau replied: ${i.creature_response}`);
  return parts.join(" — ");
}

function formatDreamContent(d: Dream): string {
  // First-person present-tense dream narrative is already ideal for embedding;
  // just prefix so recall results read as creature-origin, not visitor-origin.
  return `[clau dreamt — ${d.trigger_reason}] ${d.content}`;
}

// Fire-and-forget retain. Callers should use `void retainInteraction(i)`; any
// failure is logged and swallowed so memory outages can never surface as 5xx
// on the hot chat path.
export async function retainInteraction(i: Interaction): Promise<void> {
  const client = getClient();
  if (!client) return;
  try {
    await client.retain(bankId(), formatInteractionContent(i), {
      timestamp: new Date(i.created_at),
      metadata: {
        interaction_id: i.id,
        visitor_name: i.visitor_name,
        action_type: i.action_type,
        created_at: i.created_at,
      },
      tags: [TAG_INTERACTION],
      documentId: i.id,
    });
  } catch (err) {
    console.warn("[memory:retain] failed:", err);
  }
}

// Fire-and-forget retain for REM dreams. Tagged so hot-path recall can skip
// dreams (they're surreal) while reflection sees both layers.
export async function retainDream(d: Dream): Promise<void> {
  const client = getClient();
  if (!client) return;
  if (d.phase !== "rem") {
    console.log(`[memory:retain-dream] skipping non-REM dream (phase=${d.phase})`);
    return;
  }
  try {
    await client.retain(bankId(), formatDreamContent(d), {
      timestamp: new Date(d.created_at),
      metadata: {
        dream_id: d.id,
        trigger_reason: d.trigger_reason,
        created_at: d.created_at,
      },
      tags: [TAG_DREAM],
      documentId: d.id,
    });
  } catch (err) {
    console.warn("[memory:retain-dream] failed:", err);
  }
}

export interface RecallOptions {
  tags?: string[];
  tagsMatch?: "any" | "all" | "any_strict" | "all_strict";
}

// Semantic recall against the bank. Returns [] on any failure so callers can
// degrade gracefully.
export async function recallMemories(
  query: string,
  limit = 10,
  options: RecallOptions = {},
): Promise<RecalledMemory[]> {
  const client = getClient();
  if (!client) return [];
  if (!query.trim()) return [];
  try {
    const res = await client.recall(bankId(), query, {
      maxTokens: Math.max(256, limit * 80),
      tags: options.tags,
      tagsMatch: options.tagsMatch,
    });
    return res.results.slice(0, limit).map(mapResult);
  } catch (err) {
    console.warn("[memory:recall] failed:", err);
    return [];
  }
}

// Fast keyword / substring fallback. Hindsight's listMemories endpoint runs
// 25-200ms (it's a paginated text search, no LLM in the loop), versus 5-6s
// for semantic recall. Good enough to catch literal name hits ("Marco",
// "pizza") on every chat turn, which is what the demo story needs most.
//
// Tag filtering note: listMemories does NOT accept a `tags` parameter
// (unlike recall()), so we filter client-side after the server returns. The
// filter matches docs carrying any requested tag OR docs with no tags at
// all (legacy pre-tagging retains). warmSessionCache() uses the server-side
// `tagsMatch: "any"` on recall() for the same semantics — the two paths
// land on the same behavior via different mechanisms because Hindsight's
// APIs are asymmetric. Verified empirically that both return equivalent
// tagged-doc results in practice (see advisor notes).
export async function listMemoriesKeyword(
  q: string,
  limit = 3,
  tags: string[] = [TAG_INTERACTION],
): Promise<RecalledMemory[]> {
  const client = getClient();
  if (!client) return [];
  if (!q.trim()) return [];
  try {
    // Hindsight tokenises the query; we pick the longest word as the most
    // distinctive hit. Single-word substring search is what listMemories
    // actually supports — sending a full sentence usually returns nothing.
    const token = pickKeyword(q);
    if (!token) {
      console.log(`[memory:keyword] no extractable keyword from "${q.slice(0, 60)}"`);
      return [];
    }
    const res = await client.listMemories(bankId(), { q: token, limit });
    const items = (res as { items?: Array<Record<string, unknown>> }).items ?? [];
    return items.slice(0, limit).map(mapListItem).filter((m) => {
      if (!tags.length) return true;
      // Match Hindsight's tagsMatch="any" semantics: include docs matching
      // any requested tag OR docs with no tags at all (legacy/untagged docs).
      // Without this the demo falls over until the full re-tag backfill
      // finishes, which at Hindsight's serial throughput is ~90 min for 1.7k
      // docs — too slow for hackathon turnaround.
      if (!m.tags || m.tags.length === 0) return true;
      return tags.some((t) => m.tags!.includes(t));
    });
  } catch (err) {
    console.warn("[memory:keyword] failed:", err);
    return [];
  }
}

function pickKeyword(q: string): string {
  const tokens = q.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
  if (tokens.length === 0) return "";
  // Prefer a proper-noun-ish token (appears capitalized in the original) over
  // bag-of-words stopwords. Simple heuristic: scan original for capitalized
  // tokens longer than 2 chars.
  const cap = q.match(/\b[A-Z][a-zA-Z']{2,}\b/);
  if (cap) return cap[0].toLowerCase();
  // Otherwise longest non-stopword token.
  const STOP = new Set([
    "the","and","you","are","for","with","was","not","but","have","has","this",
    "that","what","when","where","there","here","just","like","your","hey",
  ]);
  const candidates = tokens.filter((t) => t.length >= 4 && !STOP.has(t));
  if (candidates.length === 0) return tokens.slice().sort((a, b) => b.length - a.length)[0] ?? "";
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0];
}

// Dedupe a merged list of memories by interactionId (falling back to text).
// Preserves first-seen order so "keyword first, then cache" keeps the
// keyword hit on top when both channels surfaced it.
export function dedupeMemories(
  lists: RecalledMemory[][],
  cap = 3,
): RecalledMemory[] {
  const seen = new Set<string>();
  const out: RecalledMemory[] = [];
  for (const list of lists) {
    for (const m of list) {
      const key = m.interactionId ?? m.text.slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(m);
      if (out.length >= cap) return out;
    }
  }
  return out;
}

// Present recalled memories chronologically (oldest first if timestamps exist)
// for use inside reflection / dream prompts — the model reads them as a
// timeline rather than a ranked list.
export function formatRecalledEchoes(items: RecalledMemory[]): string {
  if (items.length === 0) return "";
  const sorted = items.slice().sort((a, b) => {
    if (!a.createdAt) return 1;
    if (!b.createdAt) return -1;
    return a.createdAt.localeCompare(b.createdAt);
  });
  return sorted.map((m, idx) => `${idx + 1}. ${m.text}`).join("\n");
}

function mapResult(r: RecallResult): RecalledMemory {
  const meta = r.metadata ?? {};
  const tagsRaw = (r as unknown as { tags?: unknown }).tags;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter((t): t is string => typeof t === "string")
    : undefined;
  return {
    text: r.text,
    interactionId: typeof meta.interaction_id === "string" ? meta.interaction_id : undefined,
    visitorName: typeof meta.visitor_name === "string" ? meta.visitor_name : undefined,
    createdAt: typeof meta.created_at === "string" ? meta.created_at : undefined,
    tags,
  };
}

// listMemories returns MemoryUnit objects with a different shape than
// RecallResult — the fields of interest (content / metadata / tags) live at
// slightly different paths. Normalize into the shared RecalledMemory type.
function mapListItem(item: Record<string, unknown>): RecalledMemory {
  const text =
    (typeof item.content === "string" ? item.content : undefined) ??
    (typeof item.text === "string" ? item.text : undefined) ??
    "";
  const meta = (item.metadata && typeof item.metadata === "object"
    ? (item.metadata as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const tagsRaw = item.tags;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter((t): t is string => typeof t === "string")
    : undefined;
  return {
    text,
    interactionId: typeof meta.interaction_id === "string" ? meta.interaction_id : undefined,
    visitorName: typeof meta.visitor_name === "string" ? meta.visitor_name : undefined,
    createdAt: typeof meta.created_at === "string" ? meta.created_at : undefined,
    tags,
  };
}
