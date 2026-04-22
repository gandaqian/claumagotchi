import { NextResponse } from "next/server";
import { getRecentInteractions } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const interactions = getRecentInteractions(30);
  return NextResponse.json({ interactions });
}
