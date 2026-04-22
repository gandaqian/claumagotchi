import { NextRequest, NextResponse } from "next/server";
import { getInteractionsSince, getRecentInteractions } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const since = req.nextUrl.searchParams.get("since");
  if (since) {
    // ISO string guard — reject garbage to avoid SQL surprises.
    const t = Date.parse(since);
    if (Number.isNaN(t)) {
      return NextResponse.json({ error: "invalid since" }, { status: 400 });
    }
    const interactions = getInteractionsSince(since);
    return NextResponse.json({ interactions });
  }
  const interactions = getRecentInteractions(30);
  return NextResponse.json({ interactions });
}
