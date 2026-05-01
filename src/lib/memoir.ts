import {
  getAllMemoirChapters,
  getCreature,
  getLatestMemoirChapter,
  getRecentDreams,
  getRecentInteractions,
  getSoulDiffsSince,
  insertMemoirChapter,
  updateCreature,
} from "@/lib/db";
import { callLLM, MODELS } from "@/lib/llm";
import { buildMemoirPrompt } from "@/lib/prompts";
import { formatInteractions } from "@/lib/reflect";
import { publish } from "@/lib/broadcast";
import { appendMemoryTrailEntries } from "@/lib/soul";
import type { Stage } from "@/types";

// In-process re-entry guard. Stage transitions can fire on rapid-fire
// interactions if a threshold is crossed exactly; a second concurrent
// memoir call would double-write the chapter.
let _writingMemoir = false;

function buildDiffsBlock(sinceIso: string): string {
  const rows = getSoulDiffsSince(sinceIso);
  if (rows.length === 0) return "";
  return rows
    .map((r, i) => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(r.diff_json);
      } catch {
        // ignore malformed
      }
      const summary: string[] = [];
      const fields = [
        ["memoryTrailAppend", "remembered"],
        ["newOpinion", "new opinion"],
        ["newCatchphrase", "new catchphrase"],
        ["newFear", "new fear"],
        ["newJoy", "new joy"],
        ["voiceEdit", "voice shifted"],
        ["selfModelEdit", "self-model edited"],
        ["moodNote", "mood"],
      ] as const;
      for (const [key, label] of fields) {
        const v = parsed[key];
        if (typeof v === "string" && v.trim()) {
          summary.push(`${label}: ${v.slice(0, 80)}`);
        }
      }
      const head = `${i + 1}. (${r.applied_at}) ${r.rationale ?? "(no rationale)"}`;
      return summary.length > 0 ? `${head}\n   - ${summary.join("\n   - ")}` : head;
    })
    .join("\n");
}

function parseMemoir(raw: string): {
  chapter: string;
  name: string | null;
  preoccupation: string | null;
  memoryTrailAdds: string[];
} | null {
  if (!raw || !raw.trim()) return null;
  let body = raw.trim();
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) body = fence[1].trim();
  const first = body.indexOf("{");
  const last = body.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) return null;
  try {
    const obj = JSON.parse(body.slice(first, last + 1)) as Record<string, unknown>;
    const chapter =
      typeof obj.chapter === "string" && obj.chapter.trim()
        ? obj.chapter.trim()
        : null;
    if (!chapter) return null;
    const name =
      typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : null;
    const preoccupation =
      typeof obj.preoccupation === "string" && obj.preoccupation.trim()
        ? obj.preoccupation.trim()
        : null;
    const trailRaw = obj.memoryTrailAdds;
    const memoryTrailAdds = Array.isArray(trailRaw)
      ? trailRaw
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .slice(0, 3)
      : [];
    return { chapter, name, preoccupation, memoryTrailAdds };
  } catch {
    return null;
  }
}

// Sanitise a self-given name. Lowercase, single token, alpha + a few common
// chars only, length-capped. Empty string after cleaning → null.
function sanitiseName(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9' \-]/g, "")
    .split(/\s+/)
    .filter(Boolean)[0];
  if (!cleaned) return null;
  return cleaned.slice(0, 24);
}

// Called from /api/interact when the stage field actually changes. Reads
// the accumulated SOUL + dreams + diffs + interactions of the just-finished
// stage, asks Opus 4.7 to author the chapter, persists it, optionally
// renames the creature, and broadcasts a "memoir" SSE event for the live
// EvolutionCeremony.
export async function maybeWriteMemoirChapter(input: {
  previousStage: Stage;
  newStage: Stage;
}): Promise<void> {
  if (_writingMemoir) {
    console.log("[memoir] already in flight — skipping duplicate trigger");
    return;
  }
  if (input.previousStage === input.newStage) return;
  _writingMemoir = true;
  try {
    const creature = getCreature();
    const previousChapter = getLatestMemoirChapter();
    const sinceIso =
      previousChapter?.written_at ?? creature.created_at ?? new Date(0).toISOString();

    const recentDreams = getRecentDreams(20, "rem");
    const recentDreamsText = recentDreams.length > 0
      ? recentDreams
          .slice()
          .reverse()
          .map((d, i) => `${i + 1}. (${d.created_at}) "${d.content}"`)
          .join("\n")
      : "";

    const recentDiffsText = buildDiffsBlock(sinceIso);
    const recentInteractionsText = formatInteractions(getRecentInteractions(30));

    const system = buildMemoirPrompt({
      currentSoul: creature.personality_document ?? "",
      stageFrom: input.previousStage,
      stageTo: input.newStage,
      recentDreamsText,
      recentDiffsText,
      recentInteractionsText,
      previousChapter: previousChapter?.chapter_text ?? null,
      currentName: creature.name,
    });

    let raw = "";
    try {
      raw = await callLLM({
        system,
        user: "Output the JSON memoir chapter now.",
        mode: "deep",
        temperature: 0.75,
      });
    } catch (err) {
      console.error("[memoir] Opus call failed:", err);
      return;
    }

    const parsed = parseMemoir(raw);
    if (!parsed) {
      console.warn(
        "[memoir] could not parse memoir JSON — skipping. raw:",
        raw.slice(0, 200),
      );
      return;
    }

    const givenName = sanitiseName(parsed.name);
    const chapter = insertMemoirChapter({
      stage_from: input.previousStage,
      stage_to: input.newStage,
      chapter_text: parsed.chapter.slice(0, 1600),
      given_name: givenName,
      preoccupation: parsed.preoccupation?.slice(0, 200) ?? null,
      model: MODELS.deep,
    });

    if (givenName && givenName !== creature.name) {
      updateCreature({ name: givenName });
      console.log(`[memoir] creature self-named: "${givenName}"`);
    }

    // Memoir → memory-trail forward path: splice the visitors Opus called
    // out as memorable into the live SOUL. Idempotent + capped inside
    // appendMemoryTrailEntries. No-op when SOUL is empty (the seed loader
    // owns bootstrap; we don't write into a vacuum here).
    //
    // Re-read the creature row here — the `creature` snapshot above is
    // stale by the duration of the memoir Opus call (~3-30s on stage
    // transitions). A parallel sleep cycle's applyOpusSoulDiff could have
    // landed in that window, and using the stale snapshot would clobber it.
    if (parsed.memoryTrailAdds.length > 0) {
      const freshCreature = getCreature();
      const currentSoul = freshCreature.personality_document ?? "";
      if (currentSoul.trim()) {
        const nextSoul = appendMemoryTrailEntries(
          currentSoul,
          parsed.memoryTrailAdds,
        );
        if (nextSoul !== currentSoul) {
          updateCreature({ personality_document: nextSoul });
          console.log(
            `[memoir] appended ${parsed.memoryTrailAdds.length} memory-trail entries (Δchars=${nextSoul.length - currentSoul.length})`,
          );
        }
      } else {
        console.warn(
          "[memoir] memoryTrailAdds skipped — SOUL is empty, run scripts/seed-soul-from-memoir.mjs first",
        );
      }
    }

    publish({ type: "memoir", chapter });
    console.log(
      `[memoir] chapter written (${input.previousStage}→${input.newStage}, ${parsed.chapter.length} chars, name=${givenName ?? "—"})`,
    );
  } finally {
    _writingMemoir = false;
  }
}

// Convenience read used by the /memoir page and the live UI.
export function listMemoirChapters() {
  return getAllMemoirChapters();
}
