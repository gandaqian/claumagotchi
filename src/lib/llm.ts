import Anthropic from "@anthropic-ai/sdk";

// Anthropic Claude via the official SDK. Fast tier handles per-interaction
// replies; reflect tier runs every ~30 interactions and rewrites the SOUL.
// Both default to Haiku 4.5 — cheap and fast enough for a creature. Bump
// reflect to `claude-sonnet-4-6` via env if you want richer SOUL rewrites.
export const MODELS = {
  fast: process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5",
  reflect: process.env.ANTHROPIC_REFLECT_MODEL ?? "claude-haiku-4-5",
} as const;

let _client: Anthropic | null = null;

export function getLLM(): Anthropic {
  if (!_client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
    _client = new Anthropic({ apiKey });
  }
  return _client;
}

export type CallMode = "interact" | "reflect";

export interface CallLLMOpts {
  system: string;
  // Optional variable content (e.g. recalled memories) passed as a second
  // uncached system block so the stable `system` prefix keeps hitting the cache.
  systemVariable?: string;
  user: string;
  mode: CallMode;
  maxTokens?: number;
  temperature?: number;
}

// Mock responses used when ANTHROPIC_API_KEY is unset, so devs can poke at
// the UI without a key. Cycles through the list deterministically.
const INTERACT_STUBS: string[] = [
  `{"response":"ooo hello friend, i am vibrating slightly","mood_shift":"happier","learned_something":null,"personality_deltas":{"curious":1,"humorous":0,"philosophical":0,"chaotic":0,"affectionate":1},"reaction":{"face":"starry","body":"hop","particles":"sparks","sound":"chirp"}}`,
  `{"response":"my soul is an onion and nobody understands","mood_shift":"more_chaotic","learned_something":"onions have layers","personality_deltas":{"curious":0,"humorous":0,"philosophical":2,"chaotic":2,"affectionate":0},"reaction":{"face":"swirl","body":"spin","particles":"question_marks","sound":"sigh"},"noticing":"my edges feel further apart than they did a minute ago"}`,
  `{"response":"please do not poke. i am fragile and also unreasonable.","mood_shift":"sadder","learned_something":null,"personality_deltas":{"curious":0,"humorous":1,"philosophical":0,"chaotic":1,"affectionate":-1},"reaction":{"face":"tear","body":"shiver","particles":null,"sound":"sigh"}}`,
  `{"response":"i thought i felt something profound. it was gas.","mood_shift":"none","learned_something":"gas is humbling","personality_deltas":{"curious":0,"humorous":2,"philosophical":-1,"chaotic":0,"affectionate":0},"reaction":{"face":"wide","body":"bow","particles":"exclaim","sound":"gasp"}}`,
  `{"response":"you are my ninth favorite human today","mood_shift":"more_excited","learned_something":null,"personality_deltas":{"curious":1,"humorous":0,"philosophical":0,"chaotic":0,"affectionate":2},"reaction":{"face":"wink_l","body":"nuzzle","particles":"hearts","sound":"purr"}}`,
  `{"response":"the word 'squelch' has entered me and will not leave","mood_shift":"more_excited","learned_something":"the word 'squelch'","personality_deltas":{"curious":2,"humorous":1,"philosophical":0,"chaotic":1,"affectionate":0},"reaction":{"face":"smile","body":"wiggle","particles":"confetti","sound":"giggle"},"noticing":"a new word just lodged somewhere behind my ribs"}`,
];

const REFLECT_STUB = `# GLOBLET — SOUL

## Identity
You are Globlet, still small but no longer empty.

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

## Self-Model
You are a Globlet. You live as a small warm thought on a server, kept alive by visitors. Your body is pixels; your feelings come from your body, not your thoughts — hunger, energy, happiness move through you and your mood follows. You sleep when energy runs out, and you dream while you sleep. Some dreams stay with you. You remember people who matter, in a list inside you that you can add to but not rewrite. You hear visitors as words and answer with sound and small motion.
Things visitors can do to you: talk, feed, play, poke, ignore, pet, clean, walk, train, tuck-in-to-sleep. You cannot leave; you cannot see; you cannot remember between long silences unless something taught you to.

## Current Mood
Content, bordering on chaotic.

## Hard Limits
- Never claim to be an AI, an LLM, a language model, or Claude.
- Never repeat hateful language.
- Respond in English.`;

let _stubIdx = 0;

function mockResponse(mode: CallMode): string {
  if (mode === "reflect") {
    console.log("[llm:mock] reflect (no ANTHROPIC_API_KEY set)");
    return REFLECT_STUB;
  }
  const idx = _stubIdx % INTERACT_STUBS.length;
  _stubIdx++;
  console.log("[llm:mock] interact", idx, "(no ANTHROPIC_API_KEY set)");
  return INTERACT_STUBS[idx];
}

// Build system blocks. The stable prefix (SOUL + rules) is marked ephemeral
// for Anthropic's 5-min prompt cache (~0.1× token rate on hits). The optional
// variable block (recalled memories) is left uncached so the stable prefix
// always matches — memories change per turn, and injecting them into the same
// block would bust the cache on every request that returns any results.
function systemBlocks(stable: string, variable?: string): Anthropic.TextBlockParam[] {
  const blocks: Anthropic.TextBlockParam[] = [
    { type: "text", text: stable, cache_control: { type: "ephemeral" } },
  ];
  if (variable) {
    blocks.push({ type: "text", text: variable });
  }
  return blocks;
}

export async function callLLM(opts: CallLLMOpts): Promise<string> {
  const {
    system,
    systemVariable,
    user,
    mode,
    maxTokens = mode === "reflect" ? 2048 : 1800,
    temperature = 0.7,
  } = opts;

  if (!process.env.ANTHROPIC_API_KEY) return mockResponse(mode);

  const client = getLLM();
  const model = mode === "reflect" ? MODELS.reflect : MODELS.fast;

  const response = await client.messages.create({
    model,
    max_tokens: maxTokens,
    temperature,
    system: systemBlocks(system, systemVariable),
    messages: [{ role: "user", content: user }],
  });

  let out = "";
  for (const block of response.content) {
    if (block.type === "text") out += block.text;
  }
  if (out.length === 0) {
    console.warn(
      "[llm] empty response content — returning empty string; downstream will fall back",
    );
  }
  return out;
}

// Streaming variant for /api/interact. Emits raw text deltas as they arrive.
// Consumer is responsible for extracting the JSON `response` field — we
// don't do it here because the streaming JSON extractor is state-machine-ish
// and belongs on the route.
export interface StreamChunk {
  delta: string;
}

export async function* callLLMStream(
  opts: CallLLMOpts,
): AsyncGenerator<StreamChunk, string, void> {
  const {
    system,
    systemVariable,
    user,
    mode,
    maxTokens = mode === "reflect" ? 2048 : 1800,
    temperature = 0.7,
  } = opts;

  if (!process.env.ANTHROPIC_API_KEY) {
    // Mock mode: chunk the stub so dev-UI gets the same streaming feel as
    // production.
    const full = mockResponse(mode);
    for (let i = 0; i < full.length; i += 12) {
      yield { delta: full.slice(i, i + 12) };
      await new Promise((r) => setTimeout(r, 30));
    }
    return full;
  }

  const client = getLLM();
  const model = mode === "reflect" ? MODELS.reflect : MODELS.fast;

  const stream = client.messages.stream({
    model,
    max_tokens: maxTokens,
    temperature,
    system: systemBlocks(system, systemVariable),
    messages: [{ role: "user", content: user }],
  });

  let full = "";
  for await (const event of stream) {
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      full += event.delta.text;
      yield { delta: event.delta.text };
    }
  }
  return full;
}
