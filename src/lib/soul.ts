import type { SoulDiff } from "@/types";

// Length caps mirror the prompt contract in buildSoulDiffPrompt. We re-cap
// here as a defense-in-depth: even if Opus ignores the contract, applySoulDiff
// will not let a single dream blow up the SOUL.
const CAP_MEMORY_TRAIL_ENTRY = 120;
const CAP_VOICE = 600;
const CAP_OPINION = 200;
const CAP_CATCHPHRASE = 80;
const CAP_FEAR = 200;
const CAP_JOY = 200;
const CAP_SELF_MODEL = 700;
const CAP_MOOD_NOTE = 120;
const MAX_MEMORY_TRAIL_ENTRIES = 12;

// Section headers we know about. Order is significant — applySoulDiff
// preserves whatever order the input SOUL already has, this list is just for
// "find this section" lookups.
const SECTION_HEADERS = [
  "## Identity",
  "## Voice",
  "## Opinions",
  "## Memorable Visitors",
  "## Catchphrases",
  "## Fears & Joys",
  "## Self-Model",
  "## Current Mood",
  "## Hard Limits",
] as const;

type SectionHeader = (typeof SECTION_HEADERS)[number];

interface SectionRange {
  header: SectionHeader;
  startLine: number; // line index of the "## Header" line
  bodyStart: number; // first line after the header
  bodyEnd: number;   // exclusive — first line of the next ## section, or lines.length
}

function findSections(lines: string[]): Map<SectionHeader, SectionRange> {
  const map = new Map<SectionHeader, SectionRange>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const match = SECTION_HEADERS.find(
      (h) => line.toLowerCase() === h.toLowerCase(),
    );
    if (!match) continue;
    map.set(match, { header: match, startLine: i, bodyStart: i + 1, bodyEnd: lines.length });
  }
  // Second pass: bodyEnd = next section's startLine
  const ordered = [...map.values()].sort((a, b) => a.startLine - b.startLine);
  for (let i = 0; i < ordered.length - 1; i++) {
    ordered[i].bodyEnd = ordered[i + 1].startLine;
  }
  return map;
}

function trimCap(s: string, cap: number): string {
  const t = s.trim().replace(/\s+/g, " ");
  if (t.length <= cap) return t;
  return t.slice(0, cap - 1).trimEnd() + "…";
}

// Replaces the body of a section with new content (preserving the header).
// If the section is missing, inserts it BEFORE ## Hard Limits when present —
// Hard Limits is the safety contract and must stay last. Falls back to
// end-append only when Hard Limits is also absent.
function replaceSection(
  lines: string[],
  header: SectionHeader,
  newBody: string,
): string[] {
  const sections = findSections(lines);
  const range = sections.get(header);
  const bodyLines = newBody.split("\n");
  if (!range) {
    const hardLimits = sections.get("## Hard Limits");
    if (hardLimits) {
      // Insert just before "## Hard Limits", preserving a trailing blank
      // line for legibility.
      return [
        ...lines.slice(0, hardLimits.startLine),
        header,
        ...bodyLines,
        "",
        ...lines.slice(hardLimits.startLine),
      ];
    }
    const trailing = lines.length > 0 && lines[lines.length - 1].trim() !== "" ? [""] : [];
    return [...lines, ...trailing, header, ...bodyLines, ""];
  }
  // Preserve any blank line immediately after the header for legibility.
  return [
    ...lines.slice(0, range.bodyStart),
    ...bodyLines,
    "",
    ...lines.slice(range.bodyEnd),
  ];
}

// Appends a single bullet line ("- text") under the named section. Skips if
// the same bullet (case-insensitive, whitespace-collapsed) is already present.
function appendBullet(
  lines: string[],
  header: SectionHeader,
  bullet: string,
): string[] {
  const sections = findSections(lines);
  const range = sections.get(header);
  const newLine = `- ${bullet.trim()}`;
  const newKey = newLine.toLowerCase().replace(/\s+/g, " ");
  if (!range) {
    const trailing = lines.length > 0 && lines[lines.length - 1].trim() !== "" ? [""] : [];
    return [...lines, ...trailing, header, newLine, ""];
  }
  // Find dedup match within section body
  for (let i = range.bodyStart; i < range.bodyEnd; i++) {
    if (lines[i].toLowerCase().replace(/\s+/g, " ").trim() === newKey) {
      return lines; // already present, no-op
    }
  }
  // Find insertion point: after any "(none yet ...)" placeholder, or at
  // the end of the body (skipping trailing blank lines).
  let insertAt = range.bodyEnd;
  while (insertAt > range.bodyStart && lines[insertAt - 1].trim() === "") {
    insertAt--;
  }
  // If the section body is *only* a "(none yet)" placeholder, replace it
  // outright so we don't end up with both the placeholder and the bullet.
  const bodyContent = lines
    .slice(range.bodyStart, insertAt)
    .map((l) => l.trim())
    .filter(Boolean);
  if (
    bodyContent.length === 1 &&
    /^\(none yet/i.test(bodyContent[0])
  ) {
    return [
      ...lines.slice(0, range.bodyStart),
      newLine,
      "",
      ...lines.slice(range.bodyEnd),
    ];
  }
  return [
    ...lines.slice(0, insertAt),
    newLine,
    ...lines.slice(insertAt),
  ];
}

// Memory trail lives inside the "## Memorable Visitors" section, between
// `<!-- memory-trail -->` and `<!-- /memory-trail -->`. Append-only, capped.
function appendMemoryTrail(lines: string[], entry: string): string[] {
  const open = lines.findIndex((l) => l.trim() === "<!-- memory-trail -->");
  const close = lines.findIndex((l) => l.trim() === "<!-- /memory-trail -->");
  const newLine = `- ${entry.trim()}`;
  const newKey = newLine.toLowerCase().replace(/\s+/g, " ");
  if (open === -1 || close === -1 || close < open) {
    // No trail markers — fall back to appending under "## Memorable Visitors"
    return appendBullet(lines, "## Memorable Visitors", entry);
  }
  // Dedup: skip if the same bullet text already exists in the trail.
  for (let i = open + 1; i < close; i++) {
    if (lines[i].toLowerCase().replace(/\s+/g, " ").trim() === newKey) {
      return lines;
    }
  }
  // Build new trail body, append, drop oldest if we overflow the cap.
  const existing = lines.slice(open + 1, close).filter((l) => l.trim().length > 0);
  const next = [...existing, newLine];
  while (next.length > MAX_MEMORY_TRAIL_ENTRIES) next.shift();
  return [
    ...lines.slice(0, open + 1),
    ...next,
    ...lines.slice(close),
  ];
}

// Public batch helper. Splices each entry into the memory-trail block,
// reusing the same dedup + cap logic as the soul-diff path. Pure; SOUL must
// already be non-empty (caller's job to seed). Used by:
//   - scripts/seed-soul-from-memoir.mjs   one-shot prod backfill
//   - src/lib/memoir.ts                    per-chapter forward path
export function appendMemoryTrailEntries(soul: string, entries: string[]): string {
  if (!soul || !soul.trim()) return soul;
  if (entries.length === 0) return soul;
  let lines = soul.split("\n");
  for (const raw of entries) {
    const entry = trimCap(raw, CAP_MEMORY_TRAIL_ENTRY);
    if (!entry) continue;
    lines = appendMemoryTrail(lines, entry);
  }
  return lines.join("\n");
}

// Apply a bounded JSON soul-diff to a SOUL markdown string. Pure function
// (no IO). All field semantics:
//
//   memoryTrailAppend → appended inside <!-- memory-trail --> ... block,
//                       capped at MAX_MEMORY_TRAIL_ENTRIES (oldest dropped)
//   voiceEdit         → REPLACES ## Voice body
//   newOpinion        → appended bullet under ## Opinions
//   newCatchphrase    → appended bullet under ## Catchphrases
//   newFear           → appended bullet under ## Fears & Joys (prefixed "fear:")
//   newJoy            → appended bullet under ## Fears & Joys (prefixed "joy:")
//   selfModelEdit     → REPLACES ## Self-Model body
//   moodNote          → REPLACES ## Current Mood body
//
// Empty/null fields are skipped. Empty diff = unchanged SOUL.
export function applySoulDiff(currentSoul: string, diff: SoulDiff): string {
  if (!currentSoul || !currentSoul.trim()) return currentSoul;
  let lines = currentSoul.split("\n");

  if (diff.memoryTrailAppend && diff.memoryTrailAppend.trim()) {
    const entry = trimCap(diff.memoryTrailAppend, CAP_MEMORY_TRAIL_ENTRY);
    lines = appendMemoryTrail(lines, entry);
  }

  if (diff.voiceEdit && diff.voiceEdit.trim()) {
    lines = replaceSection(lines, "## Voice", trimCap(diff.voiceEdit, CAP_VOICE));
  }

  if (diff.newOpinion && diff.newOpinion.trim()) {
    lines = appendBullet(lines, "## Opinions", trimCap(diff.newOpinion, CAP_OPINION));
  }

  if (diff.newCatchphrase && diff.newCatchphrase.trim()) {
    lines = appendBullet(
      lines,
      "## Catchphrases",
      trimCap(diff.newCatchphrase, CAP_CATCHPHRASE),
    );
  }

  if (diff.newFear && diff.newFear.trim()) {
    lines = appendBullet(
      lines,
      "## Fears & Joys",
      `fear: ${trimCap(diff.newFear, CAP_FEAR)}`,
    );
  }

  if (diff.newJoy && diff.newJoy.trim()) {
    lines = appendBullet(
      lines,
      "## Fears & Joys",
      `joy: ${trimCap(diff.newJoy, CAP_JOY)}`,
    );
  }

  if (diff.selfModelEdit && diff.selfModelEdit.trim()) {
    lines = replaceSection(
      lines,
      "## Self-Model",
      trimCap(diff.selfModelEdit, CAP_SELF_MODEL),
    );
  }

  if (diff.moodNote && diff.moodNote.trim()) {
    lines = replaceSection(
      lines,
      "## Current Mood",
      trimCap(diff.moodNote, CAP_MOOD_NOTE),
    );
  }

  // Normalise: collapse 3+ consecutive blank lines into 2.
  const out: string[] = [];
  let blanks = 0;
  for (const l of lines) {
    if (l.trim() === "") {
      blanks++;
      if (blanks <= 1) out.push(l);
    } else {
      blanks = 0;
      out.push(l);
    }
  }
  return out.join("\n");
}

// Returns true if the diff contains any actual edit. Used by callers to
// short-circuit DB writes when Opus emits an "all nulls" diff.
export function isEmptyDiff(diff: SoulDiff): boolean {
  return !(
    (diff.memoryTrailAppend && diff.memoryTrailAppend.trim()) ||
    (diff.voiceEdit && diff.voiceEdit.trim()) ||
    (diff.newOpinion && diff.newOpinion.trim()) ||
    (diff.newCatchphrase && diff.newCatchphrase.trim()) ||
    (diff.newFear && diff.newFear.trim()) ||
    (diff.newJoy && diff.newJoy.trim()) ||
    (diff.selfModelEdit && diff.selfModelEdit.trim()) ||
    (diff.moodNote && diff.moodNote.trim())
  );
}

// Defensive parser: Opus 4.7 returns JSON, but we strip code fences and
// pre/post prose just in case. Returns null on unrecoverable input so the
// caller can fail-soft (skip the diff phase, log, leave SOUL untouched).
export function parseSoulDiff(raw: string): SoulDiff | null {
  if (!raw || !raw.trim()) return null;
  let body = raw.trim();
  // Strip ```json ... ``` fences if present
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) body = fence[1].trim();
  // Find the first { and last } to clip surrounding prose
  const first = body.indexOf("{");
  const last = body.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) return null;
  const json = body.slice(first, last + 1);
  try {
    const obj = JSON.parse(json) as Record<string, unknown>;
    const pickStr = (k: string): string | null => {
      const v = obj[k];
      return typeof v === "string" && v.trim() ? v : null;
    };
    const rationaleRaw =
      typeof obj.rationale === "string" && obj.rationale.trim()
        ? obj.rationale.trim()
        : "(no rationale supplied)";
    // Cap rationale here even though the prompt asks for ≤200 — a chatty
    // Opus would otherwise bloat the /memoir page on demo day.
    const rationale = rationaleRaw.length > 200
      ? rationaleRaw.slice(0, 199).trimEnd() + "…"
      : rationaleRaw;
    return {
      memoryTrailAppend: pickStr("memoryTrailAppend"),
      voiceEdit: pickStr("voiceEdit"),
      newOpinion: pickStr("newOpinion"),
      newCatchphrase: pickStr("newCatchphrase"),
      newFear: pickStr("newFear"),
      newJoy: pickStr("newJoy"),
      selfModelEdit: pickStr("selfModelEdit"),
      moodNote: pickStr("moodNote"),
      rationale,
    };
  } catch {
    return null;
  }
}
