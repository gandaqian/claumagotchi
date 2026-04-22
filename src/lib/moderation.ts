// Minimal keyword blocklist for public-URL launch. Intentionally terse — this
// is not a content policy, it's a "don't let the creature repeat obvious slurs
// back at everyone" guard. The real defense is the refusal rules appended to
// the interact system prompt in `src/lib/prompts.ts`.
//
// Single-word lowercase terms only. Word-boundary matched, case-insensitive.
// Keep this list short; false positives are worse than false negatives for
// the hackathon demo.
const BLOCKED_TERMS: readonly string[] = [
  // racial slurs
  "nigger",
  "nigga",
  "chink",
  "spic",
  "kike",
  "gook",
  // homophobic slurs
  "faggot",
  "tranny",
  // misc hate
  "retard",
];

const BLOCK_RE = new RegExp(
  "\\b(?:" + BLOCKED_TERMS.join("|") + ")\\b",
  "i",
);

export function isBlocked(message: string | null | undefined): boolean {
  if (!message) return false;
  return BLOCK_RE.test(message);
}

export const BLOCKED_CANNED_RESPONSE =
  "…the creature looks confused and turns away.";
