import { HindsightClient, type RecallResult } from "@vectorize-io/hindsight-client";
import type { Interaction } from "@/types";

// Hindsight-backed episodic memory. Replaces the previous SQLite FTS5 recall
// with semantic recall so the creature can remember paraphrased echoes, not
// just keyword matches. Retain on every interaction (fire-and-forget); recall
// at reflection time and (opportunistically, with a timeout) during chat.
//
// Mock-mode: when HINDSIGHT_BASE_URL is unset, both operations become no-ops
// — retain silently succeeds, recall returns []. Mirrors the llm.ts pattern
// so the UI works offline without running the Hindsight sidecar.

const DEFAULT_BANK_ID = "claumagotchi-global";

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
      userAgent: "claumagotchi/1.0",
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
}

// Format an interaction as a single searchable content string. Matches the
// three fields FTS5 used to index (message, creature_response, visitor_name)
// so recall behavior stays at least as good as before.
function formatContent(i: Interaction): string {
  const who = i.visitor_name || "anonymous";
  const parts: string[] = [`[${who}] ${i.action_type}`];
  if (i.message) parts.push(`said: ${i.message}`);
  if (i.creature_response) parts.push(`clau replied: ${i.creature_response}`);
  return parts.join(" — ");
}

// Fire-and-forget retain. Callers should use `void retainInteraction(i)`; any
// failure is logged and swallowed so memory outages can never surface as 5xx
// on the hot chat path.
export async function retainInteraction(i: Interaction): Promise<void> {
  const client = getClient();
  if (!client) return;
  try {
    await client.retain(bankId(), formatContent(i), {
      timestamp: new Date(i.created_at),
      metadata: {
        interaction_id: i.id,
        visitor_name: i.visitor_name,
        action_type: i.action_type,
        created_at: i.created_at,
      },
      documentId: i.id,
    });
  } catch (err) {
    console.warn("[memory:retain] failed:", err);
  }
}

// Semantic recall against the bank. Returns [] on any failure so callers can
// degrade gracefully (reflection just runs without echoes).
export async function recallMemories(
  query: string,
  limit = 10,
): Promise<RecalledMemory[]> {
  const client = getClient();
  if (!client) return [];
  if (!query.trim()) return [];
  try {
    const res = await client.recall(bankId(), query, {
      // Keep the token budget modest — we inject these into prompts that
      // already carry the full SOUL. Hindsight will return its best N results
      // within this cap.
      maxTokens: Math.max(256, limit * 80),
    });
    return res.results.slice(0, limit).map(mapResult);
  } catch (err) {
    console.warn("[memory:recall] failed:", err);
    return [];
  }
}

// Recall with a hard deadline. Used on the chat hot path — if Hindsight
// takes longer than timeoutMs, we return [] and the reply proceeds without
// memories. Clears the timer when recall wins the race so we don't leave a
// dangling setTimeout keeping the event loop busy in a hot request flow.
export async function recallMemoriesWithTimeout(
  query: string,
  limit: number,
  timeoutMs: number,
): Promise<RecalledMemory[]> {
  if (!isMemoryEnabled() || !query.trim()) return [];
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<RecalledMemory[]>((resolve) => {
    timeoutId = setTimeout(() => resolve([]), timeoutMs);
  });
  try {
    return await Promise.race([recallMemories(query, limit), timer]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

function mapResult(r: RecallResult): RecalledMemory {
  const meta = r.metadata ?? {};
  return {
    text: r.text,
    interactionId: typeof meta.interaction_id === "string" ? meta.interaction_id : undefined,
    visitorName: typeof meta.visitor_name === "string" ? meta.visitor_name : undefined,
    createdAt: typeof meta.created_at === "string" ? meta.created_at : undefined,
  };
}
