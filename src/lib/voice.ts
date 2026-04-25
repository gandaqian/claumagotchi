"use client";

// Globlet voice pipeline — sentence-pipelined playback.
//
// Three synth paths (highest priority first):
//   1. Direct browser → Kokoro (NEXT_PUBLIC_KOKORO_DIRECT_URL)
//   2. /api/tts proxy through Next.js
//   3. Web Speech API fallback
//
// Public API:
//   speak(text)       — cancel current queue, start speaking text
//   appendSpeak(text) — queue text after current playback
//   cancelSpeech()    — stop everything
//   warmKokoro()      — fire-and-forget ping on mount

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

function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let cur = "";
  for (let i = 0; i < text.length; i++) {
    cur += text[i];
    const ch = text[i];
    if (ch === "." || ch === "!" || ch === "?") {
      const next = text[i + 1];
      if (!next || next === " " || next === "\n") {
        const trimmed = cur.trim();
        if (trimmed.length >= 4) parts.push(trimmed);
        cur = "";
      }
    }
  }
  const tail = cur.trim();
  if (tail.length >= 4) parts.push(tail);
  return parts;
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

// ---- Web Speech fallback ------------------------------------------------
const FALLBACK_RATE = 0.95;
const FALLBACK_PITCH = 1.25;
const FALLBACK_PREFERRED = [
  "Samantha", "Karen", "Moira", "Tessa", "Allison", "Ava",
  "Google UK English Female", "Microsoft Aria Online (Natural)",
];
let _cachedVoice: SpeechSynthesisVoice | null | undefined = undefined;

function pickFallbackVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  if (_cachedVoice !== undefined) return _cachedVoice;
  const voices = synth.getVoices();
  if (!voices.length) return null;
  const byName = voices.find((v) => FALLBACK_PREFERRED.includes(v.name));
  const enFemale = voices.find(
    (v) => v.lang.startsWith("en") && /female|samantha|karen|ava/i.test(v.name),
  );
  const enAny = voices.find((v) => v.lang.startsWith("en"));
  _cachedVoice = byName ?? enFemale ?? enAny ?? voices[0] ?? null;
  return _cachedVoice;
}

function speakWebSpeech(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") { resolve(); return; }
    const synth = window.speechSynthesis;
    if (!synth) { resolve(); return; }
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = FALLBACK_RATE;
    utt.pitch = FALLBACK_PITCH;
    utt.volume = 0.9;
    const voice = pickFallbackVoice(synth);
    if (voice) utt.voice = voice;
    utt.onend = () => resolve();
    utt.onerror = () => resolve();
    synth.speak(utt);
  });
}

// ---- Kokoro synthesis ---------------------------------------------------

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

async function synthesizeAndPlay(text: string): Promise<void> {
  if (_kokoroAvailable !== false) {
    const blob = await fetchKokoroDirect(text) ?? await fetchKokoroProxy(text);
    if (blob) { await playBlob(blob); return; }
  }
  await speakWebSpeech(text);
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
  _queue = splitSentences(clean);
  void processQueue(_queueGen);
}

export function appendSpeak(text: string) {
  if (isMuted() || typeof window === "undefined") return;
  const clean = sanitize(text);
  if (!clean) return;
  _queue.push(...splitSentences(clean));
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
