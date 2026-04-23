import { NextResponse } from "next/server";
import { countDistinctVisitorsLastHour, getCreature } from "@/lib/db";
import {
  dreamInternal,
  getFreshestRemDream,
  shouldIdleDream,
} from "@/lib/dream";
import { startHeartbeatOnce } from "@/lib/heartbeat";

export const dynamic = "force-dynamic";

export async function GET() {
  // First viewer who opens the page boots the ambient heartbeat. Idempotent.
  startHeartbeatOnce();

  const creature = getCreature();
  const viewers_last_hour = countDistinctVisitorsLastHour();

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
  return NextResponse.json({ creature, viewers_last_hour, last_dream });
}
