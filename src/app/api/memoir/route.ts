import { NextResponse } from "next/server";
import {
  getAllMemoirChapters,
  getAllSoulDiffs,
  getCreature,
  getRecentDreams,
} from "@/lib/db";

export const dynamic = "force-dynamic";

// GET /api/memoir — read-only autobiography timeline.
//
// Returns chapters, dreams, soul-diffs, and the live SOUL in one payload.
// The /memoir page interleaves them client-side by timestamp; the API
// stays simple (no joined view) because three flat lists are easier to
// re-render than one merged virtual table when entries get added live.
export async function GET() {
  const creature = getCreature();
  const chapters = getAllMemoirChapters();
  // Cap at 200 dreams to keep payload bounded — the memoir page paginates
  // visually anyway; older dreams stay in DB and surface only via reflection.
  const dreams = getRecentDreams(200, "rem")
    .slice()
    .reverse(); // oldest first for the timeline view
  const soulDiffs = getAllSoulDiffs();

  return NextResponse.json({
    creature: {
      name: creature.name,
      stage: creature.stage,
      total_interactions: creature.total_interactions,
      personality_document: creature.personality_document,
    },
    chapters,
    dreams,
    soul_diffs: soulDiffs,
  });
}
