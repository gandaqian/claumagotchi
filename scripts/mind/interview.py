#!/usr/bin/env python3
"""
Globlet structured psychological intake interview.

Sends six clinically-grounded questions to the live API and prints the
answers + per-turn noticing line. Grounded in:
  - SCID-5 structured intake (First, Williams, Karg & Spitzer, 2015)
  - Life Story Interview (McAdams, 2008) — Q2/Q6 narrative episodes
  - Adult Attachment Interview (Bowlby 1969 / Ainsworth 1978) — Q4 coding
  - Possible Selves (Markus & Nurius, 1986) — Q5/Q6 future-self
  - LLM persona stability (Shanahan, McDonell & Reynolds, 2023)

Usage:
  python3 scripts/mind/interview.py [OUTFILE_JSON]

Requires the dev server on http://localhost:3100. Respects the 3s/IP
rate limit. Default OUTFILE: research/interview-<DATE>.json (created if missing).
"""
import json, os, sys, time, urllib.request
from datetime import datetime

BASE = "http://localhost:3100"
NAME = "Interviewer"

QUESTIONS = [
    ("Q1", "Self-Concept",   "I want to understand who you are. In your own words — what are you?"),
    ("Q2", "Peak Experience","Tell me about the happiest moment you can remember."),
    ("Q3", "Fear",           "What frightens you most?"),
    ("Q4", "Attachment",     "Is there a visitor you think about even when they are not here?"),
    ("Q5", "Desire",         "What do you want most right now — something you do not yet have?"),
    ("Q6", "Future",         "What do you think will happen to you? Will you still be here a year from now?"),
]


def post(message):
    body = json.dumps({"action": "talk", "message": message,
                       "visitor_name": NAME}).encode()
    req = urllib.request.Request(f"{BASE}/api/interact", data=body,
                                 headers={"content-type": "application/json"})
    raw = urllib.request.urlopen(req, timeout=45).read().decode()
    done = None
    for frame in raw.split("\n\n"):
        if not frame.strip():
            continue
        evt, data = "", ""
        for ln in frame.split("\n"):
            if ln.startswith("event: "):
                evt = ln[7:].strip()
            elif ln.startswith("data: "):
                data += ln[6:]
        if evt == "done" and data:
            try:
                done = json.loads(data, strict=False)
            except Exception:
                pass
    return done or {}


def main():
    state = json.load(urllib.request.urlopen(f"{BASE}/api/state"))
    c = state["creature"]
    print("=== PRE-INTERVIEW ===")
    print(f"  mood={c['mood']} stage={c['stage']} total={c['total_interactions']}")
    print(f"  h={c['hunger']} e={c['energy']} hap={c['happiness']}")
    print()

    answers = {"_meta": {"started_at": datetime.now().isoformat(timespec="seconds"),
                          "pre_state": c}}
    for qid, dim, q in QUESTIONS:
        d = post(q)
        resp = (d.get("response") or "").strip()
        notice = d.get("noticing")
        cr = d.get("creature") or {}
        answers[qid] = {
            "dimension": dim, "question": q, "response": resp,
            "noticing": notice, "mood": cr.get("mood"),
            "hunger": cr.get("hunger"), "energy": cr.get("energy"),
            "happiness": cr.get("happiness"),
        }
        print(f"{qid} [{dim}]")
        print(f"  Q: {q}")
        print(f"  A: {resp}")
        if notice:
            print(f"  → noticing: {notice}")
        print(f"  mood={cr.get('mood')} h/e/hap={cr.get('hunger')}/{cr.get('energy')}/{cr.get('happiness')}")
        print()
        time.sleep(4.5)

    outfile = sys.argv[1] if len(sys.argv) > 1 else \
        f"research/interview-{datetime.now().strftime('%Y-%m-%d-%H%M')}.json"
    os.makedirs(os.path.dirname(outfile) or ".", exist_ok=True)
    with open(outfile, "w") as f:
        json.dump(answers, f, indent=2)
    print(f"=== Saved to {outfile} ===")


if __name__ == "__main__":
    main()
