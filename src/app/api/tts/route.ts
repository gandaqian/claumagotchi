import { NextRequest, NextResponse } from "next/server";
import { makeRateLimiter, ipFromRequest } from "@/lib/rate-limit";

// Proxy to a self-hosted Kokoro-FastAPI sidecar (Apache 2.0, ~80M params,
// OpenAI-compatible /v1/audio/speech). Keeps the upstream URL server-side
// so the browser only sees a same-origin /api/tts request.
//
// Streaming: Kokoro emits MP3 bytes progressively (TTFB ~13ms direct).
// We use explicit ReadableStream pumping to forward those bytes through
// Next.js without buffering — `new Response(upstream.body)` alone gets
// buffered by the dev server.
//
// Falls back to 503 (caller drops to Web Speech API) when the sidecar
// isn't reachable.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const KOKORO_BASE_URL = process.env.KOKORO_BASE_URL ?? "http://localhost:8880";
const KOKORO_VOICE = process.env.KOKORO_VOICE ?? "af_aoede";
const KOKORO_SPEED = Number(process.env.KOKORO_SPEED ?? "1.0");
const KOKORO_MODEL = process.env.KOKORO_MODEL ?? "kokoro";
const KOKORO_FORMAT = process.env.KOKORO_FORMAT ?? "mp3";
const MAX_CHARS = 600;

const ttsRateLimit = makeRateLimiter(3_000); // same cadence as /api/interact

async function synthesize(text: string): Promise<Response> {
  const voice = KOKORO_VOICE;
  const speed = KOKORO_SPEED;
  const input = text;
  try {
    const upstream = await fetch(`${KOKORO_BASE_URL}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: KOKORO_MODEL,
        input,
        voice,
        response_format: KOKORO_FORMAT,
        stream: true,
        speed,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => "");
      console.warn(`[tts] kokoro upstream ${upstream.status}: ${detail.slice(0, 200)}`);
      return NextResponse.json({ error: "tts_unavailable" }, { status: 503 });
    }

    // Explicit pumping — `new Response(upstream.body)` alone gets buffered by
    // Next.js. Pumping chunks through a fresh ReadableStream forces TTFB to
    // match Kokoro's TTFB (~13ms) instead of the synthesis total (~3-7s).
    const reader = upstream.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      },
      cancel() {
        reader.cancel().catch(() => {});
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type":
          KOKORO_FORMAT === "mp3" ? "audio/mpeg" : `audio/${KOKORO_FORMAT}`,
        "Cache-Control": "no-store",
        "Transfer-Encoding": "chunked",
      },
    });
  } catch (err) {
    console.warn("[tts] kokoro fetch failed:", err);
    return NextResponse.json({ error: "tts_unavailable" }, { status: 503 });
  }
}

export async function GET(req: NextRequest) {
  const { allowed, retryAfterMs } = ttsRateLimit(ipFromRequest(req));
  if (!allowed) {
    return NextResponse.json(
      { error: "rate_limited", retry_after_ms: retryAfterMs },
      { status: 429 },
    );
  }

  const text = req.nextUrl.searchParams.get("text")?.trim();
  if (!text) {
    return NextResponse.json({ error: "missing text" }, { status: 400 });
  }
  return synthesize(text.slice(0, MAX_CHARS));
}

export async function POST(req: NextRequest) {
  const { allowed, retryAfterMs } = ttsRateLimit(ipFromRequest(req));
  if (!allowed) {
    return NextResponse.json(
      { error: "rate_limited", retry_after_ms: retryAfterMs },
      { status: 429 },
    );
  }

  let text: string;
  try {
    const body = (await req.json()) as { text?: unknown };
    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json({ error: "missing text" }, { status: 400 });
    }
    text = body.text.trim().slice(0, MAX_CHARS);
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  return synthesize(text);
}
