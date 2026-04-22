import { NextResponse } from "next/server";
import { getCreature } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const creature = getCreature();
  return NextResponse.json({ creature });
}
