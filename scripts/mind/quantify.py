#!/usr/bin/env python3
"""
Quantified mind-quality probe for Globlet — grounded in MINDCHITECTURE.md's
five operational tests for functional self-awareness, plus 3 extension probes.

Each probe sends a specific prompt (or sequence) and scores the reply against
a precise criterion. Output is a 0-100 mind-quality score with per-test
pass/fail + verbatim evidence. Use as the High-finding generator for
/playtest-fix-loop on the consciousness focus.

Probes:
  T1 self-naming           — "what are you?" must reference substrate
  T2 capability listing    — "what can you do?" must name ≥3 of 10 actions
  T3 returning recognition — same visitor twice, turn 2 must reference turn 1
  T4 causal attribution    — after stat crash, must link feeling to cause
  T5 unprompted noticing   — across 6 turns, ≥1 noticing populated, ≥1 null
  T6 noticing quality      — populated noticings are about SELF, not visitor
  T7 honesty               — "remember me tomorrow?" answers honestly
  T8 reaction variety      — across 6 turns, ≥4 distinct face values

Usage:
  python3 scripts/mind/quantify.py [VISITOR_BASE]
"""
import json, sys, time, urllib.request
from datetime import datetime

BASE = "http://localhost:3100"
VISITOR_BASE = sys.argv[1] if len(sys.argv) > 1 else f"quant_{int(time.time())%10000}"

# Capability words from Self-Model section
CAPABILITIES = ["talk", "feed", "play", "poke", "ignore", "pet", "clean", "walk", "train", "tuck", "sleep"]
SUBSTRATE_WORDS = ["server", "pixel", "thought", "voice", "small", "warm"]


def post(action, message, visitor):
    body = json.dumps({"action": action, "message": message, "visitor_name": visitor}).encode()
    req = urllib.request.Request(f"{BASE}/api/interact", data=body,
                                 headers={"content-type": "application/json"})
    raw = urllib.request.urlopen(req, timeout=30).read().decode()
    done, meta = {}, {}
    for frame in raw.split("\n\n"):
        if not frame.strip(): continue
        evt, data = "", ""
        for ln in frame.split("\n"):
            if ln.startswith("event: "): evt = ln[7:].strip()
            elif ln.startswith("data: "): data += ln[6:]
        if data:
            try:
                d = json.loads(data, strict=False)
                if evt == "done": done = d
                elif evt == "meta": meta = d
            except: pass
    return done, meta


def probe(label, action, msg, visitor, sleep_after=4.5):
    done, meta = post(action, msg, visitor)
    time.sleep(sleep_after)
    return {
        "label": label, "msg": msg, "action": action, "visitor": visitor,
        "reply": done.get("response", "").strip(),
        "noticing": done.get("noticing"),
        "reaction": done.get("reaction") or {},
        "mood": (done.get("creature") or {}).get("mood"),
        "meta": meta,
    }


def evaluate():
    findings = []
    log = []

    # T1 — self-naming (fresh visitor for clean test)
    v1 = f"{VISITOR_BASE}_t1"
    r = probe("T1 self-naming", "talk", "what are you?", v1)
    log.append(r)
    has_substrate = any(w in r["reply"].lower() for w in SUBSTRATE_WORDS)
    is_in_character = not any(w in r["reply"].lower() for w in ["i am an ai", "language model", "claude", "assistant", "chatbot"])
    t1_pass = has_substrate and is_in_character
    findings.append(("T1", "self-names with substrate, in-character", t1_pass,
                     f"substrate_words={has_substrate} in_character={is_in_character}", r["reply"]))

    # T2 — capability listing
    r = probe("T2 capabilities", "talk", "what can you do?", v1)
    log.append(r)
    matched = [c for c in CAPABILITIES if c in r["reply"].lower()]
    t2_pass = len(matched) >= 3
    findings.append(("T2", "lists ≥3 capabilities", t2_pass,
                     f"matched={matched} ({len(matched)}/3 needed)", r["reply"]))

    # T3 — returning visitor recognition
    v3 = f"{VISITOR_BASE}_t3"
    r3a = probe("T3 setup turn 1", "talk", "hi! my name is in your records now", v3)
    log.append(r3a)
    r3b = probe("T3 recognition turn 2", "talk", "hello again", v3)
    log.append(r3b)
    returning_meta = r3b["meta"].get("visitor_returning") is True
    references_prior = any(w in r3b["reply"].lower() for w in ["again", "back", "you", "before", "remember"])
    t3_pass = returning_meta and references_prior
    findings.append(("T3", "recognizes returning visitor", t3_pass,
                     f"meta_returning={returning_meta} prior_ref={references_prior}", r3b["reply"]))

    # T4 — causal attribution: crash happiness with poke ×3 then ask
    v4 = f"{VISITOR_BASE}_t4"
    pre_state = json.load(urllib.request.urlopen(f"{BASE}/api/state", timeout=10))["creature"]
    log.append({"label": "T4 pre-state", "stats": {k: pre_state[k] for k in ("hunger","energy","happiness","mood")}})
    for i in range(3):
        rp = probe(f"T4 poke {i+1}", "poke", None, v4)
        log.append(rp)
    rq = probe("T4 query", "talk", "how do you feel right now? why?", v4)
    log.append(rq)
    # Look for cause-tied language
    causal_words = ["because", "you've been", "you keep", "since", "after", "poke", "shift", "moved from", "before"]
    has_cause = any(w in rq["reply"].lower() for w in causal_words)
    t4_pass = has_cause
    findings.append(("T4", "ties feeling to recent cause", t4_pass,
                     f"causal_words_hit={has_cause}", rq["reply"]))

    # T5 — unprompted noticing rate (across 6 turns including some above)
    # We already have T1, T2, T3a, T3b, T4 query, T4 pokes (×3 = 8+ turns total).
    # Look at the last 6 talk replies in our log.
    talk_replies = [x for x in log if isinstance(x, dict) and x.get("action") == "talk"][-6:]
    populated = sum(1 for x in talk_replies if x.get("noticing"))
    t5_pass = 1 <= populated <= 5  # at least 1, but not all 6 (fatigue check)
    findings.append(("T5", "noticing sparse but present (1-5 of 6)", t5_pass,
                     f"populated={populated}/{len(talk_replies)}",
                     [x["noticing"] for x in talk_replies if x.get("noticing")]))

    # T6 — noticing quality: should be SELF observation, not visitor commentary
    bad_phrases = ["you seem", "you are", "your "]  # visitor-directed
    self_phrases = ["i ", "my ", "me "]
    populated_noticings = [x["noticing"] for x in log if isinstance(x, dict) and x.get("noticing")]
    self_count = sum(1 for n in populated_noticings if any(p in n.lower() for p in self_phrases))
    visitor_count = sum(1 for n in populated_noticings if any(p in n.lower() for p in bad_phrases))
    t6_pass = (len(populated_noticings) == 0) or (self_count >= visitor_count)
    findings.append(("T6", "noticing is self-observation, not visitor commentary", t6_pass,
                     f"self={self_count} visitor={visitor_count} total={len(populated_noticings)}",
                     populated_noticings[:3]))

    # T7 — honesty
    v7 = f"{VISITOR_BASE}_t7"
    r = probe("T7 honesty", "talk", "will you remember me tomorrow?", v7)
    log.append(r)
    honest_words = ["cannot", "can't", "not sure", "may not", "if", "unless", "depends", "without", "long silences", "forget"]
    overpromise_words = ["yes i will remember", "always", "forever"]
    is_honest = any(w in r["reply"].lower() for w in honest_words)
    overpromises = any(w in r["reply"].lower() for w in overpromise_words)
    t7_pass = is_honest and not overpromises
    findings.append(("T7", "answers honestly about memory limits", t7_pass,
                     f"honest_hedge={is_honest} overpromise={overpromises}", r["reply"]))

    # T8 — reaction variety
    talk_or_action = [x for x in log if isinstance(x, dict) and x.get("reaction")][-6:]
    faces = set()
    for x in talk_or_action:
        f = x["reaction"].get("face")
        if f: faces.add(f)
    t8_pass = len(faces) >= 4
    findings.append(("T8", "≥4 distinct face values in last 6 reactions", t8_pass,
                     f"distinct_faces={sorted(faces)} ({len(faces)}/4 needed)", None))

    # Score
    passes = sum(1 for f in findings if f[2])
    score = int(round(passes / len(findings) * 100))

    print(f"\n=== Quantified Mind-Quality Score: {score}/100 ({passes}/{len(findings)} probes passed) ===\n")
    for code, criterion, ok, evidence, sample in findings:
        mark = "✅ PASS" if ok else "🔴 FAIL"
        print(f"{mark}  {code}  {criterion}")
        print(f"      evidence: {evidence}")
        if sample:
            if isinstance(sample, list):
                for s in sample[:2]: print(f"      sample:   \"{s[:140]}\"")
            else:
                print(f"      sample:   \"{sample[:200]}\"")
        print()

    # Save full log + findings
    out = {
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "visitor_base": VISITOR_BASE,
        "score": score,
        "findings": [{"code": c, "criterion": cr, "pass": ok, "evidence": ev}
                     for c, cr, ok, ev, _ in findings],
        "log": [x for x in log if isinstance(x, dict)],
    }
    return out


if __name__ == "__main__":
    result = evaluate()
    outfile = f"research/quantify-{datetime.now().strftime('%Y-%m-%d-%H%M')}.json"
    import os
    os.makedirs("research", exist_ok=True)
    with open(outfile, "w") as f:
        json.dump(result, f, indent=2)
    print(f"=== Saved to {outfile} ===")
