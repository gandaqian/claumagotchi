"use client";

// Procedural 8-bit sound synthesis via Web Audio API.
// No audio files needed — tones are generated on demand.

type SoundKind =
  | "feed"
  | "play"
  | "pet"
  | "clean"
  | "train"
  | "walk"
  | "sleep"
  | "wake"
  | "chat"
  | "evolution"
  | "chirp"
  | "purr"
  | "sigh"
  | "giggle"
  | "gasp"
  | "sendTick"
  | "xpGain"
  | "crit";

let _ctx: AudioContext | null = null;
let _muted = false;

function ctx(): AudioContext {
  if (!_ctx) {
    _ctx = new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext)();
  }
  // Resume if suspended (browsers block autoplay until user gesture)
  if (_ctx.state === "suspended") void _ctx.resume();
  return _ctx;
}

// ADSR with a snappy 60ms release — 8-bit tones need a crisp cutoff, not
// a long linear decay. Short durations (< ~80ms) collapse gracefully to
// attack→release since the sustain anchor clamps to the attack end.
const ATTACK = 0.005;
const RELEASE = 0.06;

function tone(
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType = "square",
  vol = 0.12,
) {
  const c = ctx();
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  const sustainAt = start + Math.max(ATTACK, dur - RELEASE);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + ATTACK);
  gain.gain.setValueAtTime(vol, sustainAt);
  gain.gain.linearRampToValueAtTime(0, start + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(start);
  osc.stop(start + dur + 0.01);
}

function seq(
  freqs: number[],
  spacing: number,
  dur: number,
  type: OscillatorType = "square",
  vol = 0.12,
) {
  const t = ctx().currentTime;
  freqs.forEach((f, i) => tone(f, t + i * spacing, dur, type, vol));
}

export function setMuted(val: boolean) {
  _muted = val;
  if (val && typeof window !== "undefined") window.speechSynthesis?.cancel();
  try {
    localStorage.setItem("clau:muted", val ? "1" : "0");
  } catch {
    // noop
  }
}

export function speakText(text: string) {
  if (_muted || typeof window === "undefined") return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  synth.speak(utt);
}

export function loadMutedPref(): boolean {
  try {
    return localStorage.getItem("clau:muted") === "1";
  } catch {
    return false;
  }
}

export function isMuted() {
  return _muted;
}

export function playSound(kind: SoundKind) {
  if (_muted || typeof window === "undefined") return;
  try {
    switch (kind) {
      case "feed":
        seq([220, 330, 440], 0.1, 0.09, "square", 0.13);
        break;
      case "play":
        seq([330, 440, 550, 660], 0.11, 0.09, "square", 0.11);
        break;
      case "pet":
        seq([660, 880, 1100], 0.14, 0.16, "triangle", 0.08);
        break;
      case "clean":
        seq([440, 370, 330, 220], 0.1, 0.1, "sine", 0.1);
        break;
      case "train":
        seq([220, 330, 440, 550, 440], 0.09, 0.08, "square", 0.12);
        break;
      case "walk":
        seq([220, 165, 220, 165], 0.2, 0.06, "square", 0.08);
        break;
      case "sleep":
        seq([440, 370, 330, 262], 0.25, 0.2, "sine", 0.08);
        break;
      case "wake":
        seq([330, 440, 550, 660, 880, 660], 0.07, 0.06, "square", 0.14);
        break;
      case "chat": {
        const t = ctx().currentTime;
        tone(660, t, 0.08, "triangle", 0.07);
        tone(880, t + 0.1, 0.12, "triangle", 0.07);
        break;
      }
      case "evolution": {
        // Ascending arpeggio then triumphant chord
        const t = ctx().currentTime;
        [262, 330, 392, 523, 659, 784, 1047].forEach((f, i) =>
          tone(f, t + i * 0.08, 0.1, "square", 0.14),
        );
        [523, 659, 784].forEach((f) => tone(f, t + 0.8, 0.5, "square", 0.1));
        break;
      }
      case "chirp":
        seq([880, 1100], 0.05, 0.08, "triangle", 0.09);
        break;
      case "purr": {
        // Low rumble — two staggered low sines for a warm modulation
        const t = ctx().currentTime;
        tone(110, t, 0.5, "triangle", 0.08);
        tone(82, t + 0.05, 0.45, "sine", 0.06);
        break;
      }
      case "sigh": {
        // Smooth descending sine — breath-out
        const t = ctx().currentTime;
        tone(440, t, 0.25, "sine", 0.08);
        tone(330, t + 0.18, 0.22, "sine", 0.07);
        tone(220, t + 0.34, 0.3, "sine", 0.06);
        break;
      }
      case "giggle":
        seq([880, 660, 990, 720], 0.07, 0.05, "triangle", 0.09);
        break;
      case "gasp": {
        // Quick rising sine — surprise intake
        const t = ctx().currentTime;
        tone(220, t, 0.05, "sine", 0.07);
        tone(440, t + 0.04, 0.08, "sine", 0.09);
        tone(660, t + 0.1, 0.08, "sine", 0.08);
        break;
      }
      case "sendTick":
        // Sharp 1400 Hz blip — instant send feedback
        tone(1400, ctx().currentTime, 0.02, "square", 0.06);
        break;
      case "xpGain":
        // Two-tone rising chirp — reward confirmation
        seq([880, 1320], 0.06, 0.07, "triangle", 0.08);
        break;
      case "crit": {
        // Bright ascending arpeggio — jackpot moment
        seq([523, 659, 784, 1047, 1319], 0.07, 0.08, "square", 0.11);
        break;
      }
    }
  } catch {
    // AudioContext unavailable — silently skip
  }
}
