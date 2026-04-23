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
  `{"response":"ooo hello friend, i am vibrating slightly","mood_shift":"happier","learned_something":null,"personality_deltas":{"curious":1,"humorous":0,"philosophical":0,"chaotic":0,"affectionate":1},"reaction":{"face":"starry","body":"hop","particles":"sparks","sound":"chirp"}}`,
  `{"response":"my soul is an onion and nobody understands","mood_shift":"more_chaotic","learned_something":"onions have layers","personality_deltas":{"curious":0,"humorous":0,"philosophical":2,"chaotic":2,"affectionate":0},"reaction":{"face":"swirl","body":"spin","particles":"question_marks","sound":"sigh"}}`,
  `{"response":"please do not poke. i am fragile and also unreasonable.","mood_shift":"sadder","learned_something":null,"personality_deltas":{"curious":0,"humorous":1,"philosophical":0,"chaotic":1,"affectionate":-1},"reaction":{"face":"tear","body":"shiver","particles":null,"sound":"sigh"}}`,
  `{"response":"i thought i felt something profound. it was gas.","mood_shift":"none","learned_something":"gas is humbling","personality_deltas":{"curious":0,"humorous":2,"philosophical":-1,"chaotic":0,"affectionate":0},"reaction":{"face":"wide","body":"bow","particles":"exclaim","sound":"gasp"}}`,
  `{"response":"you are my ninth favorite human today","mood_shift":"more_excited","learned_something":null,"personality_deltas":{"curious":1,"humorous":0,"philosophical":0,"chaotic":0,"affectionate":2},"reaction":{"face":"wink_l","body":"nuzzle","particles":"hearts","sound":"purr"}}`,
  `{"response":"the word 'squelch' has entered me and will not leave","mood_shift":"more_excited","learned_something":"the word 'squelch'","personality_deltas":{"curious":2,"humorous":1,"philosophical":0,"chaotic":1,"affectionate":0},"reaction":{"face":"smile","body":"wiggle","particles":"confetti","sound":"giggle"}}`,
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
    // M2.x are reasoning models and burn ~50-300 tokens on <think> before
    // producing the reply. Interact replies are 1–3 sentences. 900 covers
    // the common case (reasoning + JSON reply) while still cutting a good
    // chunk of runway off the old 1500 budget that the model was eagerly
    // filling with over-thinking. Reflect rewrites the full SOUL — still
    // needs the 2048 cap.
    maxTokens = mode === "reflect" ? 2048 : 900,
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

// Streaming variant for /api/interact. Emits raw content chunks as they
// arrive. Consumer is responsible for stripping <think> blocks and
// extracting the JSON `response` field — we don't do it here because the
// streaming JSON extractor is state-machine-ish and belongs on the route.
export interface StreamChunk {
  // Raw delta content from the model (may include <think>, JSON, etc.).
  delta: string;
}

export async function* callLLMStream(
  opts: CallLLMOpts,
): AsyncGenerator<StreamChunk, string, void> {
  const {
    system,
    user,
    mode,
    maxTokens = mode === "reflect" ? 2048 : 900,
    temperature = 0.7,
  } = opts;

  if (!process.env.MINIMAX_API_KEY) {
    // Mock mode: chunk the stub into ~12-char pieces so dev-UI gets the same
    // streaming feel as production.
    const full = mockResponse(mode);
    for (let i = 0; i < full.length; i += 12) {
      yield { delta: full.slice(i, i + 12) };
      await new Promise((r) => setTimeout(r, 30));
    }
    return full;
  }

  const client = getLLM();
  const model = mode === "reflect" ? MODELS.reflect : MODELS.fast;

  const stream = await client.chat.completions.create({
    model,
    max_completion_tokens: maxTokens,
    temperature,
    stream: true,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });

  let full = "";
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta?.content ?? "";
    if (typeof delta === "string" && delta.length > 0) {
      full += delta;
      yield { delta };
    }
  }
  return full;
}
