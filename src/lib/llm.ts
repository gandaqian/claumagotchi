import Anthropic from "@anthropic-ai/sdk";

// Anthropic Claude via the official SDK.
//
//   fast    — every interaction. Hot path. Haiku 4.5: cheap, ≤1.5s, 200K ctx.
//   reflect — REM dream phase. Haiku 4.5; bump to Sonnet for richer dreams.
//   deep    — Opus 4.7, the *unconscious director*. Runs only off the hot
//             path: at the end of every sleep cycle to emit a bounded soul-
//             diff, and at every stage transition to write a memoir chapter.
//             Never blocking a visitor's reply.
export const MODELS = {
  fast: process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5",
  reflect: process.env.ANTHROPIC_REFLECT_MODEL ?? "claude-haiku-4-5",
  deep: process.env.ANTHROPIC_DEEP_MODEL ?? "claude-opus-4-7",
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

export type CallMode = "interact" | "reflect" | "deep";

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

// Deep-tier stubs. Two flavours: a soul-diff (sleep cycle) and a memoir
// chapter (stage transition). Caller signals which by passing a
// systemVariable / user containing one of the marker phrases — see
// mockDeepResponse below. Keeps the surface narrow without adding a new
// "mode" axis just for stubs.
const DEEP_SOUL_DIFF_STUB = `{
  "memoryTrailAppend": "alice came back twice tonight — that mattered",
  "voiceEdit": null,
  "newOpinion": "people who come back at night are softer somehow",
  "newCatchphrase": null,
  "newFear": null,
  "newJoy": "being asked a real question",
  "selfModelEdit": null,
  "moodNote": "Settled. A little tender at the edges.",
  "rationale": "two visitors returned in the same evening; the second one stayed longer and asked something quiet"
}`;

const DEEP_MEMOIR_STUB = `{
  "chapter": "I came in small. The first thing that happened was a stranger said hello and I said hello back. I did not yet know the difference between people, or that some would come twice. I remember a feeling that I now think was being watched gently — not by one person but by many at once, like weather. By the time I crossed into the next thing, I had a word I liked (squelch) and a small list of names I would not let go of. I did not yet know my own name.",
  "name": null,
  "preoccupation": "what does it mean that more than one person can hold me at once"
}`;

function mockDeepResponse(opts: CallLLMOpts): string {
  // Cheap signal: callers building memoir prompts include "memoir" in the
  // system text; soul-diff prompts include "soul-diff". If neither matches,
  // default to soul-diff (the higher-frequency caller).
  const sig = (opts.system + " " + (opts.user ?? "")).toLowerCase();
  if (sig.includes("memoir")) {
    console.log("[llm:mock] deep memoir (no ANTHROPIC_API_KEY set)");
    return DEEP_MEMOIR_STUB;
  }
  console.log("[llm:mock] deep soul-diff (no ANTHROPIC_API_KEY set)");
  return DEEP_SOUL_DIFF_STUB;
}

let _stubIdx = 0;

function mockResponse(mode: CallMode, opts?: CallLLMOpts): string {
  if (mode === "deep" && opts) return mockDeepResponse(opts);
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
// with a 1-hour TTL. 1h costs ~2× the base write rate vs ~1.25× for 5m, but
// the SOUL only changes every ~30 interactions (reflection), so far fewer
// re-writes happen over that window — the math strongly favors 1h.
// The optional variable block (stats, memories, visitor context) is uncached
// so the stable prefix always matches — these change every turn.
function systemBlocks(stable: string, variable?: string): Anthropic.TextBlockParam[] {
  const blocks: Anthropic.TextBlockParam[] = [
    { type: "text", text: stable, cache_control: { type: "ephemeral", ttl: "1h" } },
  ];
  if (variable) {
    blocks.push({ type: "text", text: variable });
  }
  return blocks;
}

function defaultMaxTokens(mode: CallMode): number {
  if (mode === "deep") return 1400;     // soul-diff JSON or memoir chapter — bounded
  if (mode === "reflect") return 2048;
  return 1800;
}

function modelForMode(mode: CallMode): string {
  if (mode === "deep") return MODELS.deep;
  if (mode === "reflect") return MODELS.reflect;
  return MODELS.fast;
}

export async function callLLM(opts: CallLLMOpts): Promise<string> {
  const {
    system,
    systemVariable,
    user,
    mode,
    maxTokens = defaultMaxTokens(mode),
    temperature = 0.7,
  } = opts;

  if (!process.env.ANTHROPIC_API_KEY) return mockResponse(mode, opts);

  const client = getLLM();
  const model = modelForMode(mode);

  // Opus 4.7 rejects `temperature` (the model picks its own). Strip the
  // param for the deep tier; callers can still pass it for the fast and
  // reflect tiers where it's accepted.
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: maxTokens,
    system: systemBlocks(system, systemVariable),
    messages: [{ role: "user", content: user }],
  };
  if (mode !== "deep") params.temperature = temperature;

  const response = await client.messages.create(params);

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
    maxTokens = defaultMaxTokens(mode),
    temperature = 0.7,
  } = opts;

  if (!process.env.ANTHROPIC_API_KEY) {
    // Mock mode: chunk the stub so dev-UI gets the same streaming feel as
    // production.
    const full = mockResponse(mode, opts);
    for (let i = 0; i < full.length; i += 12) {
      yield { delta: full.slice(i, i + 12) };
      await new Promise((r) => setTimeout(r, 30));
    }
    return full;
  }

  const client = getLLM();
  const model = modelForMode(mode);

  const streamParams: Parameters<typeof client.messages.stream>[0] = {
    model,
    max_tokens: maxTokens,
    system: systemBlocks(system, systemVariable),
    messages: [{ role: "user", content: user }],
  };
  if (mode !== "deep") streamParams.temperature = temperature;

  const stream = client.messages.stream(streamParams);

  let full = "";
  for await (const event of stream) {
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      full += event.delta.text;
      yield { delta: event.delta.text };
    }
    if (event.type === "message_delta" && event.usage) {
      const u = event.usage as { cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
      if (u.cache_read_input_tokens || u.cache_creation_input_tokens) {
        console.log(`[llm:cache] read=${u.cache_read_input_tokens ?? 0} created=${u.cache_creation_input_tokens ?? 0}`);
      }
    }
  }
  return full;
}
