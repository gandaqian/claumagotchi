"use client";

// Globlet voice pipeline — Web Speech primary, sentence-pipelined playback.
//
// Priority (highest first):
//   1. Web Speech API — OS-native, zero latency, male creature voice
//   2. Direct browser → Kokoro (NEXT_PUBLIC_KOKORO_DIRECT_URL)
//   3. /api/tts proxy through Next.js
//
// Public API:
//   speak(text)        — cancel current queue, start speaking text
//   appendSpeak(text)  — queue text after current playback
//   cancelSpeech()     — stop everything
//   warmVoices()       — pre-resolve voice on mount (handles Chrome async)
//   unlockSpeech()     — silent utterance to satisfy Chrome autoplay policy
//   warmKokoro()       — fire-and-forget ping (secondary path)

import { isMuted } from "./sound";

const KOKORO_DIRECT_URL = process.env.NEXT_PUBLIC_KOKORO_DIRECT_URL ?? "";
const KOKORO_VOICE = process.env.NEXT_PUBLIC_KOKORO_VOICE ?? "af_aoede";
const KOKORO_SPEED = Number(process.env.NEXT_PUBLIC_KOKORO_SPEED ?? "1.0");
const KOKORO_FORMAT = process.env.NEXT_PUBLIC_KOKORO_FORMAT ?? "mp3";

let _currentAudio: HTMLAudioElement | null = null;
let _kokoroAvailable: boolean | null = null;
let _queueGen = 0;
let _queue: string[] = [];
let _processing = false;

function sanitize(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}]/gu, "")
    .replace(/[*_~`]+/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .trim();
}

function cancelCurrent() {
  if (_currentAudio) {
    try {
      _currentAudio.pause();
      _currentAudio.removeAttribute("src");
      _currentAudio.load();
    } catch { /* noop */ }
    _currentAudio = null;
  }
  if (typeof window !== "undefined") {
    window.speechSynthesis?.cancel();
  }
}

// ---- Male voice selection for Globlet -----------------------------------

// Quality-tiered voice selection. Higher tier = better quality.
// Enhanced voices have "(Enhanced)" or "(Premium)" in their name.
// Newer Apple voices (Reed, Eddy, Rocko) are Ventura+ and sound more natural.
const VOICE_TIERS: { pattern: RegExp; params: { rate: number; pitch: number } }[] = [
  // Tier 1: Enhanced/Premium downloads (best quality available in Web Speech)
  { pattern: /\b(Enhanced|Premium)\b/i, params: { rate: 0.88, pitch: 0.92 } },
  // Tier 2: Microsoft Natural voices (Windows 11+, neural-quality)
  { pattern: /Microsoft .+ Online \(Natural\)/i, params: { rate: 0.88, pitch: 0.92 } },
  // Tier 3: Daniel — user-tested, best compact male voice on macOS
  { pattern: /^Daniel\b/, params: { rate: 0.88, pitch: 0.92 } },
  // Tier 4: Other classic male voices
  { pattern: /^(Tom|Ralph|Alex|Rishi)\b/, params: { rate: 0.88, pitch: 0.92 } },
  // Tier 5: Newer Apple character voices (Ventura+)
  { pattern: /^(Reed|Eddy|Rocko)\b/, params: { rate: 0.88, pitch: 0.92 } },
  // Tier 6: Google voices
  { pattern: /Google .+ Male/i, params: { rate: 0.88, pitch: 0.92 } },
  // Tier 7: Microsoft classic
  { pattern: /^Microsoft (David|Mark)\b/, params: { rate: 0.88, pitch: 0.92 } },
];

const DEFAULT_PARAMS = { rate: 0.88, pitch: 0.92 };
const VOICE_VOLUME = 0.9;

let _cachedVoice: SpeechSynthesisVoice | null | undefined = undefined;
let _cachedParams = DEFAULT_PARAMS;

function resolveVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  if (_cachedVoice !== undefined) return _cachedVoice;
  const voices = synth.getVoices();
  if (!voices.length) return null;

  const enVoices = voices.filter((v) => v.lang.startsWith("en"));

  // Walk tiers from best to worst — pick first match
  for (const tier of VOICE_TIERS) {
    const match = enVoices.find((v) => tier.pattern.test(v.name));
    if (match) {
      _cachedVoice = match;
      _cachedParams = tier.params;
      return match;
    }
  }

  // Ultimate fallback: any English voice, then any voice
  _cachedVoice = enVoices[0] ?? voices[0] ?? null;
  _cachedParams = DEFAULT_PARAMS;
  return _cachedVoice;
}

// ---- Web Speech ---------------------------------------------------------

function speakWebSpeech(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") { resolve(); return; }
    const synth = window.speechSynthesis;
    if (!synth) { resolve(); return; }
    const utt = new SpeechSynthesisUtterance(text);
    const voice = resolveVoice(synth);
    if (voice) utt.voice = voice;
    utt.rate = _cachedParams.rate;
    utt.pitch = _cachedParams.pitch;
    utt.volume = VOICE_VOLUME;
    utt.onend = () => resolve();
    utt.onerror = () => resolve();
    synth.speak(utt);
  });
}

// ---- Kokoro synthesis (secondary path) ----------------------------------

async function fetchKokoroDirect(text: string): Promise<Blob | null> {
  if (!KOKORO_DIRECT_URL) return null;
  try {
    const resp = await fetch(`${KOKORO_DIRECT_URL}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "kokoro",
        input: text,
        voice: KOKORO_VOICE,
        response_format: KOKORO_FORMAT,
        stream: true,
        speed: KOKORO_SPEED,
      }),
    });
    if (!resp.ok) { _kokoroAvailable = false; return null; }
    const blob = await resp.blob();
    if (blob.size < 100) { _kokoroAvailable = false; return null; }
    _kokoroAvailable = true;
    return blob;
  } catch {
    _kokoroAvailable = false;
    return null;
  }
}

async function fetchKokoroProxy(text: string): Promise<Blob | null> {
  try {
    const resp = await fetch(`/api/tts?text=${encodeURIComponent(text)}`);
    if (!resp.ok) { _kokoroAvailable = false; return null; }
    const blob = await resp.blob();
    if (blob.size < 100) { _kokoroAvailable = false; return null; }
    _kokoroAvailable = true;
    return blob;
  } catch {
    _kokoroAvailable = false;
    return null;
  }
}

function playBlob(blob: Blob): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = 0.95;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      if (_currentAudio === audio) _currentAudio = null;
      resolve();
    };
    audio.onended = cleanup;
    audio.onerror = cleanup;
    _currentAudio = audio;
    audio.play().catch(cleanup);
  });
}

// ---- Synth path: Web Speech first, Kokoro fallback ----------------------

async function synthesizeAndPlay(text: string): Promise<void> {
  // Web Speech first — zero latency, client-side
  if (typeof window !== "undefined" && window.speechSynthesis) {
    await speakWebSpeech(text);
    return;
  }

  // Fallback: Kokoro server (only if Web Speech unavailable)
  if (_kokoroAvailable !== false) {
    const blob = await fetchKokoroDirect(text) ?? await fetchKokoroProxy(text);
    if (blob) { await playBlob(blob); return; }
  }
}

async function processQueue(gen: number) {
  if (_processing) return;
  _processing = true;
  while (_queue.length > 0 && _queueGen === gen) {
    const sentence = _queue.shift()!;
    await synthesizeAndPlay(sentence);
  }
  _processing = false;
}

// ---- Public API ---------------------------------------------------------

export function speak(text: string) {
  if (isMuted() || typeof window === "undefined") return;
  const clean = sanitize(text);
  if (!clean) return;
  cancelCurrent();
  _queueGen++;
  _queue = [clean];
  void processQueue(_queueGen);
}

export function appendSpeak(text: string) {
  if (isMuted() || typeof window === "undefined") return;
  const clean = sanitize(text);
  if (!clean) return;
  _queue.push(clean);
  if (!_processing) void processQueue(_queueGen);
}

export function cancelSpeech() {
  _queueGen++;
  _queue = [];
  cancelCurrent();
}

export function resetKokoroProbe() {
  _kokoroAvailable = null;
}

export function warmKokoro() {
  if (typeof window === "undefined") return;
  const url = KOKORO_DIRECT_URL || "";
  if (!url) return;
  fetch(`${url}/v1/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "kokoro",
      input: ".",
      voice: KOKORO_VOICE,
      response_format: KOKORO_FORMAT,
      speed: KOKORO_SPEED,
    }),
  }).then(() => { _kokoroAvailable = true; })
    .catch(() => {});
}

export function warmVoices() {
  if (typeof window === "undefined") return;
  const synth = window.speechSynthesis;
  if (!synth) return;

  const immediate = resolveVoice(synth);
  if (immediate) return;

  const handler = () => {
    resolveVoice(synth);
    synth.removeEventListener("voiceschanged", handler);
  };
  synth.addEventListener("voiceschanged", handler);
}

let _speechUnlocked = false;

export function unlockSpeech() {
  if (_speechUnlocked || typeof window === "undefined") return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  const utt = new SpeechSynthesisUtterance("");
  utt.volume = 0;
  synth.speak(utt);
  _speechUnlocked = true;
}
