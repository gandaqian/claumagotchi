// Reflection-during-waking has been retired. Opus 4.7 now writes bounded
// soul-diffs at the end of every sleep cycle (see applyOpusSoulDiff in
// src/lib/dream.ts). The helpers below — extractKeywords, stripPreamble,
// formatInteractions — survived the cut because dream.ts and memoir.ts
// reuse them. Only the legacy reflectInternal pipeline is gone.
import type { Interaction } from "@/types";

const KEYWORD_COUNT = 6;

// Cheap English stopword list. Kept small on purpose — we only need to drop
// the obvious noise words that would otherwise dominate a keyword histogram.
const STOPWORDS = new Set([
  "the","and","you","are","for","with","was","not","but","have","has","had",
  "this","that","these","those","they","them","their","there","here","what",
  "which","who","whom","when","where","why","how","your","yours","mine","our",
  "ours","its","it's","i'm","i've","i'll","i'd","we're","we've","we'll","we'd",
  "he's","she's","he'd","she'd","they're","they've","they'll","they'd",
  "about","just","like","will","would","could","should","did","does","doing",
  "been","being","from","into","onto","than","then","also","some","any","all",
  "one","two","three","out","off","too","very","can","cant","can't","don",
  "dont","don't","get","got","you're","you've","you'll","yeah","okay","yes",
  "no","lol","hi","hey","hello","oh","ah","um","uh","u","r","ur",
]);

export function extractKeywords(interactions: Interaction[]): string[] {
  const freq = new Map<string, number>();
  for (const i of interactions) {
    const text = `${i.message ?? ""} ${i.creature_response ?? ""}`;
    for (const rawToken of text.toLowerCase().split(/[^a-z0-9']+/)) {
      const token = rawToken.replace(/^'+|'+$/g, "");
      if (token.length < 4) continue;
      if (STOPWORDS.has(token)) continue;
      freq.set(token, (freq.get(token) ?? 0) + 1);
    }
  }
  // Visitor names are independently valuable: a returning visitor is exactly
  // the kind of person we want the creature to remember across reflections.
  const visitorNames = [...new Set(
    interactions
      .map((i) => i.visitor_name?.trim())
      .filter((v): v is string => !!v && v.toLowerCase() !== "anonymous"),
  )];

  const topWords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, KEYWORD_COUNT)
    .map(([w]) => w);

  return [...new Set([...visitorNames, ...topWords])];
}

// Truncate a string to maxChars without chopping mid-word when possible.
// Falls back to a hard cut + ellipsis if no whitespace lives near the limit.
export function softTruncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > maxChars * 0.7) return slice.slice(0, lastSpace).trimEnd() + "…";
  return slice.trimEnd() + "…";
}

// Drops any preamble before the first markdown heading. Reasoning models
// sometimes preface the SOUL with "Here is the rewritten document:" — if that
// slips in, it gets baked into the persisted SOUL and compounds on every
// future reflection. This cheap strip prevents that pollution.
export function stripPreamble(raw: string): string {
  const lines = raw.split("\n");
  const idx = lines.findIndex((l) => /^#{1,6}\s+/.test(l));
  if (idx === -1) return raw;
  return lines.slice(idx).join("\n");
}

export function formatInteractions(items: Interaction[]): string {
  if (items.length === 0) return "";
  // getRecentInteractions returns DESC; flip to ASC so the model reads chronologically.
  return items
    .slice()
    .reverse()
    .map((i, idx) => {
      const who = i.visitor_name || "anonymous";
      const action = i.action_type;
      const msg = i.message ? `: "${i.message}"` : "";
      const resp = i.creature_response ? ` → you said: "${i.creature_response}"` : "";
      return `${idx + 1}. ${who} [${action}]${msg}${resp}`;
    })
    .join("\n");
}

