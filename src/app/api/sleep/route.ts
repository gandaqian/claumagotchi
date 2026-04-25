import { NextRequest, NextResponse } from "next/server";
import { dreamInternal } from "@/lib/dream";
import { getCreature, updateCreature } from "@/lib/db";
import { publish } from "@/lib/broadcast";
import type { AmbientMood, DreamTriggerReason } from "@/types";
import { makeRateLimiter, ipFromRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const sleepRateLimit = makeRateLimiter(30_000); // max 1 sleep trigger per 30s per IP

const VALID_REASONS: DreamTriggerReason[] = ["energy", "idle", "manual"];

// Manual sleep trigger. Called by the client when the creature falls asleep
// from energy exhaustion, from the /sleep slash command, or from a dev-panel
// button. Unlike `shouldReflect()`, sleep doesn't require crossing an
// interaction threshold — the caller decides. The cooldown guard inside
// dreamInternal() prevents spam.
export async function POST(req: NextRequest) {
  const ip = ipFromRequest(req);
  const { allowed, retryAfterMs } = sleepRateLimit(ip);
  if (!allowed) {
    return NextResponse.json(
      { error: "rate_limited", retry_after_ms: retryAfterMs },
      { status: 429 },
    );
  }

  let reason: DreamTriggerReason = "manual";
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.reason === "string" && VALID_REASONS.includes(body.reason as DreamTriggerReason)) {
      reason = body.reason as DreamTriggerReason;
    }
  } catch {
    // body is optional — fall back to "manual"
  }

  // Restore energy to 100 regardless of whether the dream cycle runs.
  // Even if dreamInternal short-circuits on cooldown, the act of sleeping
  // still rests the creature. This is the user-controlled recovery lever
  // that complements the slow passive regen in settleStats().
  const pre = getCreature();
  const rested = updateCreature({
    energy: 100,
    happiness: Math.min(100, pre.happiness + 3),
    mood: "sleeping" as AmbientMood as unknown as typeof pre.mood,
    last_interaction_at: new Date().toISOString(),
  });
  // Let every viewer see the mood change + stat bump even if nothing else
  // happens this tick (dream may be on cooldown).
  publish({
    type: "ambient",
    beat: {
      id: `sleep-${Date.now()}`,
      created_at: new Date().toISOString(),
      line: "(curls up. the world goes soft.)",
      mood: "sleeping" as AmbientMood,
      mood_hold_ms: 8000,
      face: "soft",
      body: null,
      particles: "zzz",
      sound: "sigh",
    },
  });

  try {
    const result = await dreamInternal(reason);
    if (!result) {
      return NextResponse.json(
        {
          ok: false,
          skipped: true,
          note: "cooldown or nothing to consolidate",
          creature: rested,
        },
        { status: 200 },
      );
    }
    const consolidation = "consolidation" in result ? result.consolidation : null;
    const rem = "rem" in result ? result.rem : result;
    return NextResponse.json({
      ok: true,
      consolidation,
      rem,
      creature: rested,
    });
  } catch (err) {
    console.error("[sleep] failed:", err);
    return NextResponse.json(
      { ok: false, error: "dream_failed" },
      { status: 500 },
    );
  }
}
