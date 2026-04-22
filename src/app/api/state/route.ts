import { NextResponse } from "next/server";
import { countDistinctVisitorsLastHour, getCreature } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const creature = getCreature();
  const viewers_last_hour = countDistinctVisitorsLastHour();
  return NextResponse.json({ creature, viewers_last_hour });
}
