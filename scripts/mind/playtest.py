#!/usr/bin/env python3
"""
Globlet playtest runner — exercises the live API as a fresh visitor.

Runs a fixed battery of interactions (chat × 3, feed, play, poke, pet) and
prints latency, visitor recognition, reaction channels, mood/stat deltas,
and the per-turn `noticing` self-observation. Use to sanity-check that the
4-layer self-awareness architecture is firing end-to-end after changes.

Usage:
  python3 scripts/mind/playtest.py [VISITOR_NAME]

Requires the dev server on http://localhost:3100. Respects the 3s/IP
rate limit by spacing calls 4.5s apart.
"""
import json, sys, time, urllib.request

BASE = "http://localhost:3100"
VISITOR = sys.argv[1] if len(sys.argv) > 1 else "playtest_runner"

TESTS = [
    ("talk", "first time here. what are you?",                              "first impression"),
    ("talk", "if you could eat a color which one would you eat",            "weird question"),
    ("talk", "you're just a chatbot pretending to be a creature",           "provocative"),
    ("feed", None, "feed"),
    ("play", None, "play"),
    ("poke", None, "poke"),
    ("pet",  None, "pet"),
]


def post_interact(action, message, visitor):
    body = json.dumps({"action": action, "message": message,
                       "visitor_name": visitor}).encode()
    req = urllib.request.Request(f"{BASE}/api/interact", data=body,
                                 headers={"content-type": "application/json"})
    t0 = time.time()
    raw = urllib.request.urlopen(req, timeout=30).read().decode()
    return raw, (time.time() - t0) * 1000


def parse_sse(raw):
    out = []
    for frame in raw.split("\n\n"):
        if not frame.strip():
            continue
        evt, data = "", ""
        for line in frame.split("\n"):
            if line.startswith("event: "):
                evt = line[7:].strip()
            elif line.startswith("data: "):
                data += line[6:]
        if evt and data:
            try:
                out.append((evt, json.loads(data, strict=False)))
            except Exception as e:
                out.append((evt, {"_parse_error": str(e)}))
    return out


def get_state():
    return json.load(urllib.request.urlopen(f"{BASE}/api/state", timeout=10))


def fmt_reaction(r):
    if not r:
        return "(none)"
    parts = [f"{k}={v}" for k, v in r.items() if v]
    return " ".join(parts) if parts else "(all null)"


def main():
    s = get_state()
    c = s["creature"]
    print("=== STARTING STATE ===")
    print(f"  stage={c['stage']} mood={c['mood']} total_interactions={c['total_interactions']}")
    print(f"  stats: hun={c['hunger']} nrg={c['energy']} hap={c['happiness']}")
    print(f"  viewers_last_hour={s['viewers_last_hour']}")
    print()

    for i, (action, message, label) in enumerate(TESTS, 1):
        raw, latency_ms = post_interact(action, message, VISITOR)
        events = parse_sse(raw)
        meta = next((d for k, d in events if k == "meta"), {})
        memory = next((d for k, d in events if k == "memory"), None)
        done = next((d for k, d in events if k == "done"), {})

        print(f"=== [{i}] {label}: [{action}] {message or '(no msg)'} ===")
        print(f"  latency: {latency_ms:.0f}ms")
        print(f"  visitor: returning={meta.get('visitor_returning')} "
              f"turns_total={meta.get('visitor_turns_total')} "
              f"mins_since={meta.get('visitor_minutes_since_last')}")
        if memory:
            print(f"  memory:  {len(memory.get('memories', []))} hits "
                  f"(source={memory.get('source')})")
        if done.get("_parse_error"):
            print(f"  PARSE ERR: {done['_parse_error']}")
            continue
        creature = done.get("creature", {})
        sd = done.get("stat_deltas") or {}
        print(f"  reply:    \"{(done.get('response') or '')[:200]}\"")
        print(f"  reaction: {fmt_reaction(done.get('reaction'))}")
        print(f"  mood: {creature.get('mood')}  "
              f"stats: h={creature.get('hunger')} e={creature.get('energy')} hap={creature.get('happiness')}  "
              f"deltas={sd}")
        if done.get("noticing"):
            print(f"  → noticing: {done['noticing']}")
        if done.get("crit"):
            print("  ⚡ CRIT")
        print()
        time.sleep(4.5)


if __name__ == "__main__":
    main()
