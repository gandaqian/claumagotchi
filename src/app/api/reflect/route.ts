import { NextResponse } from "next/server";

// TODO: implement personality reflection
// - load creature + last 30 interactions
// - call Claude via MODELS.reflection with buildReflectionPrompt
// - write result back to creature.personality_document
export async function POST() {
  return NextResponse.json(
    { error: "not_implemented" },
    { status: 501 },
  );
}
