import { NextResponse } from "next/server";

// TODO: implement interaction handler
// - read { action, message, visitor_name } from request body
// - load creature state, build prompt (lib/prompts.ts)
// - call Claude via lib/claude.ts (MODELS.fast)
// - parse JSON response, apply mood/personality deltas (lib/creature.ts)
// - insert row into interactions, update creature
// - trigger reflection if shouldReflect(total_interactions)
export async function POST() {
  return NextResponse.json(
    { error: "not_implemented" },
    { status: 501 },
  );
}
