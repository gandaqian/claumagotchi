import {
  getCreature,
  getRecentInteractions,
  searchInteractions,
  updateCreature,
} from "@/lib/db";
import { buildReflectionPrompt } from "@/lib/prompts";
import { callLLM } from "@/lib/llm";
import type { Interaction } from "@/types";

const MAX_DOC_CHARS = 4000;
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

function extractKeywords(interactions: Interaction[]): string[] {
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

function formatInteractions(items: Interaction[]): string {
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

  // Find older interactions that echo the themes of the recent window. We
  // exclude the recent ids so the echo set never overlaps the recent set.
  const recentIds = new Set(recent.map((i) => i.id));
  const keywords = extractKeywords(recent);
  const echoesAll = keywords.length > 0 ? searchInteractions(keywords, ECHO_LIMIT * 2) : [];
  const echoes = echoesAll.filter((i) => !recentIds.has(i.id)).slice(0, ECHO_LIMIT);

  const system = buildReflectionPrompt(
    creature.personality_document,
    formatInteractions(recent),
    formatInteractions(echoes),
  );
  const raw = await callLLM({
    system,
    user: "Write the updated personality document now. Output only the document text.",
    mode: "reflect",
  });
  const trimmed = raw.trim().slice(0, MAX_DOC_CHARS);
  if (trimmed.length === 0) {
    console.warn("[reflect] empty response — leaving personality_document unchanged");
    return creature.personality_document;
  }
  updateCreature({ personality_document: trimmed });
  return trimmed;
}
