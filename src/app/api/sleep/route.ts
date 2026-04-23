import { NextRequest, NextResponse } from "next/server";
import { dreamInternal } from "@/lib/dream";
import type { DreamTriggerReason } from "@/types";

export const dynamic = "force-dynamic";

const VALID_REASONS: DreamTriggerReason[] = ["energy", "idle", "burst", "manual"];

// Manual sleep trigger. Called by the client when the creature falls asleep
// from energy exhaustion, from the /sleep slash command, or from a dev-panel
// button. Unlike `shouldReflect()`, sleep doesn't require crossing an
// interaction threshold — the caller decides. The cooldown guard inside
// dreamInternal() prevents spam.
export async function POST(req: NextRequest) {
  let reason: DreamTriggerReason = "manual";
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.reason === "string" && VALID_REASONS.includes(body.reason as DreamTriggerReason)) {
      reason = body.reason as DreamTriggerReason;
    }
  } catch {
    // body is optional — fall back to "manual"
  }

  try {
    const result = await dreamInternal(reason);
    if (!result) {
      return NextResponse.json(
        { ok: false, skipped: true, note: "cooldown or nothing to consolidate" },
        { status: 200 },
      );
    }
    return NextResponse.json({
      ok: true,
      consolidation: result.consolidation,
      rem: result.rem,
    });
  } catch (err) {
    console.error("[sleep] failed:", err);
    return NextResponse.json(
      { ok: false, error: "dream_failed" },
      { status: 500 },
    );
  }
}
