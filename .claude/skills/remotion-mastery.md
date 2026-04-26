---
name: remotion-mastery
description: Use when building or polishing Remotion videos (demo reels, hackathon submissions, product launches). Covers pacing, audio ducking, transitions, text effects, color grading, and render flags that separate amateur work from world-class output.
---

# Remotion Mastery — Pro Patterns Cheat Sheet

Compiled from official Remotion docs, the Remotion showcase, template-prompt-to-motion-graphics skills, and YC demo production playbooks. Apply ruthlessly when polishing a demo video.

## The 5 things that move the needle most

1. **Audio sidechain ducking** — music at 1.0 between VO, drops to 0.25 under VO. Single biggest perceived-quality jump.
2. **TransitionSeries with overlapping fades** — replaces hard cuts, eats dead air.
3. **Animate text panels** — typewriter for hero quotes, staggered line reveal for code/diffs, animated gradient backgrounds so dark scenes never feel static.
4. **Color grade on root** — `filter: saturate(1.1) contrast(1.08) brightness(0.98)`. One line, instantly cinematic.
5. **Render flags** — `--codec=h265 --crf=18 --jpeg-quality=90 --concurrency=4`.

## Pacing rules (30fps assumed)

| Beat | Frames | Use for |
|------|--------|---------|
| Reveal | 8–15 | Text pop, stat tick, particle burst |
| Hold | 30–60 | Key info sinks in |
| Transition | 20–30 (overlapping) | Scene→scene |
| Sticky frame | 30–40 extra | Hero moment via `<Freeze>` |

Amateurs sequence end-to-end. Pros overlap via `TransitionSeries` so the next scene starts animating before the previous finishes — eats 2–3 seconds across a 6-scene demo.

## Audio composition

### Sidechain ducking pattern
```tsx
const musicVol = (f: number) => interpolate(
  f, [0, 30, voStart, voEnd, end],
  [0, 1, 0.25, 0.25, 0],
  { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
);

<Audio src={staticFile('music.mp3')} volume={musicVol} />
<Sequence from={voStart}><Audio src={staticFile('vo.wav')} volume={1} /></Sequence>
<Sequence from={transitionFrame} durationInFrames={20}>
  <Audio src={staticFile('whoosh.mp3')} volume={0.7} />
</Sequence>
```

### Mix targets
- Master: **-14 LUFS** (streaming standard)
- VO: peak -6dB (volume 1.0)
- Music: -12dB under VO (volume 0.25), -3dB between (volume 1.0)
- SFX: peak -3dB (volume 0.7–0.8)

### Free music + SFX sources
- **Music** — Uppbeat (`uppbeat.io/music/category/emotional`), YouTube Audio Library cinematic playlist, Pixabay Music (CC0)
- **SFX** — Mixkit transitions/whoosh (`mixkit.co/free-sound-effects/`), Pixabay sound-effects
- Tracks that fit "emotional AI product demo": Uppbeat *"Human Touch"*, Pixabay *"Ambient Dreams"*

## Text panel animation (the amateur killer)

### Typewriter via string slicing (NOT per-char opacity)
```tsx
const chars = Math.floor(interpolate(frame, [0, 90], [0, text.length], {
  extrapolateRight: 'clamp'
}));
const visible = text.slice(0, chars);
const caret = interpolate(frame % 16, [0, 8, 16], [1, 0, 1]);
return <>{visible}<span style={{ opacity: caret }}>▌</span></>;
```

### Staggered line reveal (for diffs, bullet lists)
```tsx
const STAGGER = 8, BASE = 15;
{lines.map((line, i) => {
  const p = spring({ frame: frame - (BASE + i * STAGGER), fps,
    config: { damping: 15, stiffness: 120 } });
  return <div style={{
    opacity: p,
    transform: `translateY(${(1 - p) * 20}px)`
  }}>{line}</div>;
})}
```

### Animated gradient background
```tsx
const angle = interpolate(frame, [0, 600], [0, 360]) % 360;
<AbsoluteFill style={{
  background: `linear-gradient(${angle}deg, #1a0033 0%, #2d0a4d 50%, #0a1a33 100%)`
}} />
```

### Color flash on diff entry
```tsx
const flash = interpolate(
  Math.min(frame - lineStart, 16),
  [0, 8, 16],
  [0, 0.6, 0]
);
<div style={{ background: `rgba(0,255,0,${flash})` }}>{line}</div>
```

## Hierarchy of motion

Don't move everything at once. Pro hierarchy:
- **Background** — subtle drift (3–5px over 4s), almost imperceptible
- **Hero element** — spring entrance with stagger (60+ frames)
- **Secondary** — pure fade (20–30 frame ramps)
- **CTA** — last to move

## Sticky frame pattern
```tsx
<Sequence from={0} durationInFrames={60}>
  <Freeze frame={15}><AnimatedCreature /></Freeze>
</Sequence>
```
Freeze on the peak (creature's happy face, stat completion) for 30–40 extra frames. Signals importance.

## Color grade
Apply ONCE at root, never per-element:
```tsx
<AbsoluteFill style={{
  filter: 'saturate(1.1) contrast(1.08) brightness(0.98) hue-rotate(2deg)'
}}>
  {composition}
</AbsoluteFill>
```

## Transitions
```tsx
<TransitionSeries>
  <TransitionSeries.Sequence durationInFrames={224}><HookScene/></TransitionSeries.Sequence>
  <TransitionSeries.Transition
    timing={linearTiming({ durationInFrames: 20 })}
    presentation={fade()}
  />
  <TransitionSeries.Sequence durationInFrames={425}><RevealScene/></TransitionSeries.Sequence>
</TransitionSeries>
```
Use `slide({ direction: 'from-left' })` or `wipe()` for variety. `springTiming({ config: { damping: 200 } })` for organic feel.

## Render

### Use OffthreadVideo, not Video
`<OffthreadVideo>` extracts frames via FFmpeg and renders them as `<Img>`. Frame-accurate, no seek jank. Use `<Video>` only for Studio preview.

### Recommended flags
```bash
npx remotion render src/index.ts CompId out.mp4 \
  --codec=h265 --crf=18 --jpeg-quality=90 --concurrency=4
```
- H.265 = 40% smaller file, no visible quality loss
- CRF 18 ≈ visually lossless
- JPEG quality 90 catches fine details, 95+ has diminishing returns
- Concurrency = CPU count − 1

### Audio gotchas
- Normalize all wavs to **48kHz** pre-render or you'll get silence gaps
- Crossfade Sequences by ~10 frames (333ms) overlap to avoid clicks

## Performance — cheap vs expensive

**Cheap:** spring, interpolate, CSS transforms, string slicing typewriter, `<Sequence>` nesting, `<TransitionSeries>`.

**Expensive:** per-character DOM nodes (use slicing), real-time WebGL filters, large blur on big canvases, `<Video>` over `<OffthreadVideo>`.

`React.memo` heavy scene components when layering 10+ animated elements per frame.

## Quick polish checklist (when shipping)

- [ ] Background music with VO ducking added
- [ ] Whoosh/swell SFX at every scene cut
- [ ] No text panel sits static for >2s without motion
- [ ] Root `<AbsoluteFill>` has color grade filter
- [ ] Hero moments use `<Freeze>` for emphasis
- [ ] All scene boundaries use `<TransitionSeries>` not raw offsets
- [ ] Render uses `--codec=h265 --crf=18`
- [ ] All audio normalized to 48kHz
- [ ] Final mix targets -14 LUFS

## Sources
- Remotion docs: animating-properties, html5-audio, transitions, freeze
- Remotion showcase + template-prompt-to-motion-graphics skills repo
- Mixkit / Uppbeat / Pixabay for royalty-free assets
