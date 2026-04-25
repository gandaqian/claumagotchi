// Shared per-IP rate-limiter factory. Each call site gets its own Map so
// limits are independent. Not shared across processes — single-instance only.
export function makeRateLimiter(cooldownMs: number) {
  const lastByIp = new Map<string, number>();

  return function check(ip: string): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    const last = lastByIp.get(ip) ?? 0;
    const wait = cooldownMs - (now - last);
    if (wait > 0) return { allowed: false, retryAfterMs: wait };
    lastByIp.set(ip, now);
    if (lastByIp.size > 2000) {
      for (const [k, t] of lastByIp) {
        if (now - t > cooldownMs * 20) lastByIp.delete(k);
      }
    }
    return { allowed: true, retryAfterMs: 0 };
  };
}

export function ipFromRequest(req: Request): string {
  const xff = (req as { headers: Headers }).headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "unknown";
  const real = (req as { headers: Headers }).headers.get("x-real-ip");
  if (real) return real;
  return "unknown";
}
