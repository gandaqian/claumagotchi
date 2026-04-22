import Anthropic from "@anthropic-ai/sdk";

export const MODELS = {
  fast: "claude-sonnet-4-6",
  reflection: "claude-opus-4-7",
  cheap: "claude-haiku-4-5-20251001",
} as const;

let _client: Anthropic | null = null;

export function getClaude(): Anthropic {
  if (!_client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is not set");
    }
    _client = new Anthropic({ apiKey });
  }
  return _client;
}
