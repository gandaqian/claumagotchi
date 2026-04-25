import { NextRequest, NextResponse } from "next/server";
import {
  countDistinctVisitorsLastHour,
  getCreature,
  getRecentInteractions,
} from "@/lib/db";
import {
  dreamInternal,
  getFreshestDaydream,
  getFreshestRemDream,
  shouldIdleDream,
} from "@/lib/dream";
import { startHeartbeatOnce } from "@/lib/heartbeat";
import { warmSessionCache } from "@/lib/memory-cache";

export const dynamic = "force-dynamic";

function ipFrom(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "unknown";
  const real = req.headers.get("x-real-ip");
  if (real) return real;
  return "unknown";
}

// Build a warm-cache seed from recent visitor activity. Hindsight semantic
// recall does best on sentence-shaped input, so we join the actual messages
// rather than dumping bag-of-words. Caps at ~600 chars (enforced in the
// cache module anyway) so the embedder doesn't get drowned.
function seedFromRecent(): string {
  const recent = getRecentInteractions(3);
  return recent
    .map((i) => [i.message, i.creature_response].filter(Boolean).join(" — "))
    .filter(Boolean)
    .join(" · ");
}

export async function GET(req: NextRequest) {
  // First viewer who opens the page boots the ambient heartbeat. Idempotent.
  startHeartbeatOnce();

  const creature = getCreature();
  const viewers_last_hour = countDistinctVisitorsLastHour();

  // Warm the per-visitor memory cache. Fire-and-forget; if Hindsight is
  // offline this resolves to [] without touching the response. warmSessionCache
  // internally throttles so hammering /api/state can't pile up recalls.
  const visitor = req.nextUrl.searchParams.get("visitor")?.trim();
  const visitorKey = visitor && visitor.length > 0 ? visitor : ipFrom(req);
  const seed = seedFromRecent();
  if (seed) warmSessionCache(visitorKey, seed);

  // Idle-dream trigger: if nobody has talked to the creature for >4h and the
  // creature hasn't dreamed within the cooldown, fire a dream cycle in the
  // background. Dream is NOT awaited — response returns immediately with
  // whatever dream is currently freshest. The fresh dream from this trigger
  // will appear on the NEXT /api/state poll.
  if (shouldIdleDream(creature.last_interaction_at)) {
    void dreamInternal("idle").catch((err) =>
      console.error("[state] idle dreamInternal failed:", err),
    );
  }

  const last_dream = getFreshestRemDream();
  const last_daydream = getFreshestDaydream();
  return NextResponse.json({ creature, viewers_last_hour, last_dream, last_daydream });
}
