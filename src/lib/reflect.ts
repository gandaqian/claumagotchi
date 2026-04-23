import {
  getCreature,
  getRecentDreams,
  getRecentInteractions,
  updateCreature,
} from "@/lib/db";
import { buildReflectionPrompt } from "@/lib/prompts";
import { callLLM } from "@/lib/llm";
import { recallMemories, type RecalledMemory } from "@/lib/memory";
import type { Interaction } from "@/types";

// 4000 was too tight — the LLM produces a richer multi-section doc
// (Identity + Voice + Opinions + Memorable Visitors + memory-trail +
// Catchphrases + Fears & Joys + Current Mood + Hard Limits) that routinely
// exceeds 4k. Truncating post-hoc amputated everything past Opinions on
// every reflection, which silently nuked the append-only memory-trail AND
// the Hard Limits safety contract. 7000 accommodates a ~10-entry trail
// without being effectively unlimited.
const MAX_DOC_CHARS = 7000;
const RECENT_LIMIT = 30;
const ECHO_LIMIT = 20;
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

// Recalled memories come back from Hindsight already formatted as text; we
// just present them chronologically-ish (oldest first, if timestamps exist)
// so the reflection prompt reads naturally.
function formatRecalledEchoes(items: RecalledMemory[]): string {
  if (items.length === 0) return "";
  const sorted = items.slice().sort((a, b) => {
    if (!a.createdAt) return 1;
    if (!b.createdAt) return -1;
    return a.createdAt.localeCompare(b.createdAt);
  });
  return sorted.map((m, idx) => `${idx + 1}. ${m.text}`).join("\n");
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

export async function reflectInternal(): Promise<string> {
  const creature = getCreature();
  const recent = getRecentInteractions(RECENT_LIMIT);

  // Find older moments that echo the themes of the recent window. Embedding
  // models do best on sentence-shaped, topically-focused queries — dumping
  // all 30 interactions into one query drowns the signal in noise. Instead,
  // use the most recent 6 interactions in natural language form, capped at
  // ~800 chars. That captures the current vibe without swamping the encoder.
  const recentIds = new Set(recent.map((i) => i.id));
  const RECALL_QUERY_MAX_CHARS = 800;
  const RECALL_QUERY_RECENT = 6;
  const query = recent
    .slice(0, RECALL_QUERY_RECENT)
    .map((i) => [i.message, i.creature_response].filter(Boolean).join(" — "))
    .filter(Boolean)
    .join(" · ")
    .slice(0, RECALL_QUERY_MAX_CHARS);
  const recalled: RecalledMemory[] = query
    ? await recallMemories(query, ECHO_LIMIT * 2)
    : [];
  const echoes = recalled
    .filter((m) => !m.interactionId || !recentIds.has(m.interactionId))
    .slice(0, ECHO_LIMIT);
  const echoesText = formatRecalledEchoes(echoes);

  // Pull the last 3 REM dreams so reflection can notice recurring imagery.
  // Dreams never directly edit the SOUL — this is the medium-term channel
  // through which dream motifs leak into the persona.
  const dreams = getRecentDreams(3, "rem");
  const dreamsText = dreams.length > 0
    ? dreams
        .slice()
        .reverse() // oldest first so the model reads chronologically
        .map((d, i) => `${i + 1}. (${d.created_at}) "${d.content}"`)
        .join("\n")
    : "";

  const system = buildReflectionPrompt(
    creature.personality_document,
    formatInteractions(recent),
    echoesText,
    dreamsText,
  );
  const raw = await callLLM({
    system,
    user: "Write the updated personality document now. Output only the document text.",
    mode: "reflect",
  });
  const trimmed = stripPreamble(raw.trim()).slice(0, MAX_DOC_CHARS);
  if (trimmed.length === 0) {
    console.warn("[reflect] empty response — leaving personality_document unchanged");
    return creature.personality_document;
  }
  updateCreature({ personality_document: trimmed });
  return trimmed;
}
