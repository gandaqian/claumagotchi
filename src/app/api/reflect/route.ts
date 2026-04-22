import { NextResponse } from "next/server";
import { reflectInternal } from "@/lib/reflect";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const personality_document = await reflectInternal();
    return NextResponse.json({ ok: true, personality_document });
  } catch (err) {
    console.error("[reflect] failed:", err);
    return NextResponse.json({ ok: false, error: "reflection_failed" }, { status: 500 });
  }
}
