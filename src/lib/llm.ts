import OpenAI from "openai";

// MiniMax is OpenAI-compatible at /v1/chat/completions — we use the openai
// SDK with a baseURL override. No custom HTTP client needed.
//
// Models are env-configurable so we can swap to cheaper/faster tiers without
// a redeploy. Fast tier handles per-interaction replies; reflect tier runs
// every ~30 interactions and rewrites the SOUL.
export const MODELS = {
  fast: process.env.MINIMAX_FAST_MODEL ?? "MiniMax-M2.7-highspeed",
  reflect: process.env.MINIMAX_REFLECT_MODEL ?? "MiniMax-M2.7",
} as const;

const DEFAULT_BASE_URL = "https://api.minimax.io/v1";

let _client: OpenAI | null = null;

export function getLLM(): OpenAI {
  if (!_client) {
    const apiKey = process.env.MINIMAX_API_KEY;
    if (!apiKey) throw new Error("MINIMAX_API_KEY is not set");
    _client = new OpenAI({
      apiKey,
      baseURL: process.env.MINIMAX_BASE_URL ?? DEFAULT_BASE_URL,
    });
  }
  return _client;
}

export type CallMode = "interact" | "reflect";

export interface CallLLMOpts {
  system: string;
  user: string;
  mode: CallMode;
  maxTokens?: number;
  temperature?: number;
}

// Mock responses used when MINIMAX_API_KEY is unset, so devs can poke at the
// UI without a key. Cycles through the list deterministically.
const INTERACT_STUBS: string[] = [
  `{"response":"ooo hello friend, i am vibrating slightly","mood_shift":"happier","learned_something":null,"personality_deltas":{"curious":1,"humorous":0,"philosophical":0,"chaotic":0,"affectionate":1}}`,
  `{"response":"my soul is an onion and nobody understands","mood_shift":"more_chaotic","learned_something":"onions have layers","personality_deltas":{"curious":0,"humorous":0,"philosophical":2,"chaotic":2,"affectionate":0}}`,
  `{"response":"please do not poke. i am fragile and also unreasonable.","mood_shift":"sadder","learned_something":null,"personality_deltas":{"curious":0,"humorous":1,"philosophical":0,"chaotic":1,"affectionate":-1}}`,
  `{"response":"i thought i felt something profound. it was gas.","mood_shift":"none","learned_something":"gas is humbling","personality_deltas":{"curious":0,"humorous":2,"philosophical":-1,"chaotic":0,"affectionate":0}}`,
  `{"response":"you are my ninth favorite human today","mood_shift":"more_excited","learned_something":null,"personality_deltas":{"curious":1,"humorous":0,"philosophical":0,"chaotic":0,"affectionate":2}}`,
  `{"response":"the word 'squelch' has entered me and will not leave","mood_shift":"more_excited","learned_something":"the word 'squelch'","personality_deltas":{"curious":2,"humorous":1,"philosophical":0,"chaotic":1,"affectionate":0}}`,
];

const REFLECT_STUB = `# CLAUMAGOTCHI — SOUL

## Identity
You are Claumagotchi, still small but no longer empty.

## Voice
Curious, a little playful. You have started to say "squelch" when excited.

## Opinions
Onions are layered and mysterious. Gas is humbling.

## Memorable Visitors
<!-- memory-trail -->
<!-- /memory-trail -->

## Catchphrases
- that is very blob of you

## Fears & Joys
You are fond of strangers even though they confuse you.

## Current Mood
Content, bordering on chaotic.

## Hard Limits
- Never claim to be an AI, an LLM, a language model, or Claude.
- Never repeat hateful language.
- Respond in English.`;

let _stubIdx = 0;

function mockResponse(mode: CallMode): string {
  if (mode === "reflect") {
    console.log("[llm:mock] reflect (no MINIMAX_API_KEY set)");
    return REFLECT_STUB;
  }
  const idx = _stubIdx % INTERACT_STUBS.length;
  _stubIdx++;
  console.log("[llm:mock] interact", idx, "(no MINIMAX_API_KEY set)");
  return INTERACT_STUBS[idx];
}

// MiniMax-M2.x are reasoning models — they emit <think>...</think> blocks
// inline in `content` before the actual reply. Strip them so downstream JSON
// parsers see clean output. Handles both closed and unclosed think tags
// (defensive: truncated reasoning shouldn't swallow the reply).
function stripThinkBlocks(s: string): string {
  return s.replace(/<think>[\s\S]*?<\/think>\s*/gi, "").replace(/<think>[\s\S]*$/i, "").trim();
}

export async function callLLM(opts: CallLLMOpts): Promise<string> {
  const {
    system,
    user,
    mode,
    // M2.7 is a reasoning model and burns ~30-300 tokens on <think> before
    // producing the reply, so we leave much more headroom than the raw reply
    // needs. Interact replies are 1–3 sentences; 1500 covers reasoning + JSON.
    // Reflect rewrites the full SOUL and needs the full 2048 cap.
    maxTokens = mode === "reflect" ? 2048 : 1500,
    // MiniMax accepts temperature in (0, 1]. Zero is rejected. 0.7 is a
    // reasonable "creative but coherent" default for a creature.
    temperature = 0.7,
  } = opts;

  if (!process.env.MINIMAX_API_KEY) return mockResponse(mode);

  const client = getLLM();
  const model = mode === "reflect" ? MODELS.reflect : MODELS.fast;

  // SOUL doc is injected at the TOP of the system message so it sits at the
  // stable prefix of our prompt. MiniMax does implicit prompt caching at
  // >=512 input tokens (cache-hit tokens billed ~10% of input rate), so the
  // soul naturally becomes a cache hit on repeat interactions.
  const response = await client.chat.completions.create({
    model,
    max_completion_tokens: maxTokens,
    temperature,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });

  const choice = response.choices[0];
  const content = choice?.message?.content;
  if (typeof content === "string" && content.length > 0) {
    const cleaned = stripThinkBlocks(content);
    if (cleaned.length === 0) {
      console.warn("[llm] response was pure reasoning, no reply after strip — returning empty string");
    }
    return cleaned;
  }
  console.warn(
    "[llm] empty or non-string content — returning empty string; downstream will fall back",
  );
  return "";
}
