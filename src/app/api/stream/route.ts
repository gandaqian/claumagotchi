import { NextRequest } from "next/server";
import { subscribe, type BroadcastEvent } from "@/lib/broadcast";
import { startHeartbeatOnce } from "@/lib/heartbeat";
import { getRecentInteractions } from "@/lib/db";
import { warmSessionCache } from "@/lib/memory-cache";
import { ipFromRequest } from "@/lib/rate-limit";

// SSE endpoint. Every viewer holds one open connection and receives ambient
// beats + real interaction echoes as they happen — replaces the old 3s
// polling loop and the canned ambient setIntervals.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SSE_PER_IP = 10; // allows office/team with shared IP to have multiple tabs open
const sseConnections = new Map<string, number>();

const PROXY_KEEPALIVE_MS = 25_000;

function sseFormat(event: BroadcastEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

function ipFrom(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "unknown";
  const real = req.headers.get("x-real-ip");
  if (real) return real;
  return "unknown";
}

export async function GET(req: NextRequest) {
  const ip = ipFromRequest(req);
  const conns = sseConnections.get(ip) ?? 0;
  if (conns >= MAX_SSE_PER_IP) {
    return new Response("too many connections", { status: 429 });
  }
  sseConnections.set(ip, conns + 1);

  // Boot the heartbeat the first time anyone connects. Idempotent.
  startHeartbeatOnce();

  // Opening the SSE is the earliest signal we have that someone is about to
  // interact — warm their memory cache now so the first /api/interact turn
  // already has semantic echoes in place. Fire-and-forget; throttled inside.
  const visitor = req.nextUrl.searchParams.get("visitor")?.trim();
  const visitorKey = visitor && visitor.length > 0 ? visitor : ipFrom(req);
  const seed = getRecentInteractions(3)
    .map((i) => [i.message, i.creature_response].filter(Boolean).join(" — "))
    .filter(Boolean)
    .join(" · ");
  if (seed) warmSessionCache(visitorKey, seed);

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const safeEnqueue = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // Controller can be closed between the abort signal and our
          // cleanup — swallow late writes.
        }
      };

      // Initial comment so proxies (and curl) confirm the stream is live
      // before the first real event arrives.
      safeEnqueue(": connected\n\n");

      unsubscribe = subscribe((event) => {
        safeEnqueue(sseFormat(event));
      });

      // Comment heartbeat — most reverse proxies kill idle SSE at ~30s.
      keepAlive = setInterval(() => {
        safeEnqueue(": ping\n\n");
      }, PROXY_KEEPALIVE_MS);
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (keepAlive) clearInterval(keepAlive);
      const cur = sseConnections.get(ip) ?? 1;
      if (cur <= 1) sseConnections.delete(ip);
      else sseConnections.set(ip, cur - 1);
    },
  });

  // Closing the tab fires request.signal.abort — make sure we clean up.
  req.signal.addEventListener("abort", () => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (keepAlive) {
      clearInterval(keepAlive);
      keepAlive = null;
    }
    const cur = sseConnections.get(ip) ?? 1;
    if (cur <= 1) sseConnections.delete(ip);
    else sseConnections.set(ip, cur - 1);
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "connection": "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
