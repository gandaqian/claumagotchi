import { NextRequest, NextResponse } from "next/server";
import { dreamInternal } from "@/lib/dream";
import { getCreature } from "@/lib/db";

export const dynamic = "force-dynamic";

// POST /api/reflect — manual debug trigger. Requires X-Admin-Secret header
// matching the ADMIN_SECRET env var. Not for public use.
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-admin-secret");
  if (!process.env.ADMIN_SECRET || secret !== process.env.ADMIN_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  try {
    await dreamInternal("manual");
    const creature = getCreature();
    return NextResponse.json({
      ok: true,
      personality_document: creature.personality_document,
    });
  } catch (err) {
    console.error("[reflect] manual sleep cycle failed:", err);
    return NextResponse.json(
      { ok: false, error: "sleep_cycle_failed" },
      { status: 500 },
    );
  }
}
