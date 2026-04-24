import { HindsightClient } from "@vectorize-io/hindsight-client";
const client = new HindsightClient({
  baseUrl: "http://localhost:8888",
  apiKey: process.env.HINDSIGHT_API_KEY || undefined,
  userAgent: "bench/1.0",
});
const bank = "globlet-global";
const queries = [
  "Marco taught me the word defenestrate",
  "someone was telling me about pizza",
  "a visitor made me laugh",
  "what did we talk about earlier",
  "I felt lonely when nobody came",
];
for (const q of queries) {
  const t0 = performance.now();
  try {
    const res = await client.recall(bank, q, { maxTokens: 800 });
    const dt = performance.now() - t0;
    console.log(`${dt.toFixed(0)}ms  results=${res.results?.length ?? 0}  q="${q}"`);
  } catch (e) {
    console.log(`ERR ${(performance.now()-t0).toFixed(0)}ms  ${e.message}  q="${q}"`);
  }
}
