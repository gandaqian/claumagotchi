// Shared data + helpers for the Claumagotchi UI.
// Ported from the design prototype's shared.jsx.

export const CLAU = {
  orange: "#E8753B",
  orangeLo: "#F4A77A",
  orangeHi: "#D15A1E",
  peach: "#FFD9B8",
  cream: "#FFF3E6",
  inkWarm: "#2A1D14",
  inkMid: "#5A4334",
  paper: "#FBF7F1",
  lcd: "#b8c48a",
  lcdDeep: "#7a8556",
  lcdInk: "#2e3a1f",
} as const;

export type FaceKey =
  | "content"
  | "joyful"
  | "affectionate"
  | "hungry"
  | "tired"
  | "sad"
  | "sleeping";

export type MoodKey =
  | "content"
  | "joyful"
  | "affectionate"
  | "hungry"
  | "tired"
  | "sad"
  | "sleeping"
  | "bored"
  | "curious"
  | "feral"
  | "thoughtful"
  | "vibing"
  | "smug"
  | "melancholy"
  | "plotting"
  | "dissociating"
  | "cozy"
  | "cranky";

export interface MoodMeta {
  face: FaceKey;
  label: string;
  vibe: string;
}

export const MOODS: Record<MoodKey, MoodMeta> = {
  content:      { face: "content",      label: "content",      vibe: "#d98a3e" },
  joyful:       { face: "joyful",       label: "gleeful",      vibe: "#ffc03b" },
  affectionate: { face: "affectionate", label: "in love",      vibe: "#ff8a9f" },
  hungry:       { face: "hungry",       label: "starving",     vibe: "#c44e12" },
  tired:        { face: "tired",        label: "low battery",  vibe: "#8a6334" },
  sad:          { face: "sad",          label: "unwell",       vibe: "#6b4a8a" },
  sleeping:     { face: "sleeping",     label: "asleep",       vibe: "#4a4a6b" },
  bored:        { face: "tired",        label: "bored",        vibe: "#8a7a5a" },
  curious:      { face: "content",      label: "curious",      vibe: "#6fb05a" },
  feral:        { face: "hungry",       label: "feral",        vibe: "#b8410e" },
  thoughtful:   { face: "content",      label: "thinking",     vibe: "#5a7a8a" },
  vibing:       { face: "affectionate", label: "vibing",       vibe: "#e8a35b" },
  smug:         { face: "content",      label: "smug",         vibe: "#d98a3e" },
  melancholy:   { face: "sad",          label: "melancholy",   vibe: "#8a6b9a" },
  plotting:     { face: "hungry",       label: "plotting",     vibe: "#5a3a3a" },
  dissociating: { face: "tired",        label: "dissociating", vibe: "#6a6a7a" },
  cozy:         { face: "affectionate", label: "cozy",         vibe: "#e8b35b" },
  cranky:       { face: "sad",          label: "cranky",       vibe: "#a04a2a" },
};

export const MOOD_KEYS = Object.keys(MOODS) as MoodKey[];

export type Personality =
  | "cheerful"
  | "sleepy"
  | "philosophical"
  | "gremlin"
  | "anxious"
  | "wise";

export const PERSONALITIES: Personality[] = [
  "cheerful",
  "sleepy",
  "philosophical",
  "gremlin",
  "anxious",
  "wise",
];

export type DialogueBucket =
  | "idle"
  | "hungry"
  | "tired"
  | "sad"
  | "joyful"
  | "fed"
  | "played";

export const DIALOGUE: Record<Personality, Record<DialogueBucket, string[]>> = {
  cheerful: {
    idle: [
      "beep boop",
      "i'm having such a time.",
      "hi!! hi!! hi!!",
      "i thought about you today",
      "look at my little hands",
      "i've been practicing being alive",
    ],
    hungry: ["tumbly rumbly", "snaaaack", "i require a treat coin"],
    tired: ["eyes heavy. hands soft.", "brb respawning"],
    sad: ["i need a hug from the void", "feeling WOBBLY"],
    joyful: ["BEST DAY EVER", "wheeee i am SO normal", "THIS BANGS"],
    fed: ["tysm chef", "ten out of ten, would digest"],
    played: ["AGAIN AGAIN", "my serotonin just leveled up"],
  },
  sleepy: {
    idle: [
      "...",
      "the sun is doing shapes on the wall.",
      "i had a dream about orange soup.",
      "i am simply existing.",
    ],
    hungry: ["perhaps a small broth.", "my stomach writes me a letter"],
    tired: ["heavy eyelids... the good kind...", "brief nap. brief."],
    sad: ["it'll pass, sit with me", "wet. not raining. me."],
    joyful: ["oh, lovely.", "this is nice. this is nice."],
    fed: ["thank you. warm now.", "you've returned me to the world."],
    played: ["that was gentle. well done."],
  },
  gremlin: {
    idle: [
      "i have been plotting",
      "what if i ate a sock",
      "don't perceive me",
      "i'm a menace actually",
      "i ate your password",
      "rotating. just rotating.",
    ],
    hungry: [
      "FOOD. NOW.",
      "i will gnaw the furniture",
      "feed me or face consequences",
    ],
    tired: ["leave me in the shadow pile", "don't tell mom i'm resting"],
    sad: ["everything is stupid", "sulking. leave offerings."],
    joyful: [
      "CHAOS ACHIEVED",
      "i am a little demon and i love it",
      "i'm insane i'm FREE",
    ],
    fed: ["yes. YES. more.", "i accept your tribute"],
    played: ["YOU CANNOT CATCH ME", "again or i riot"],
  },
  philosophical: {
    idle: [
      "do i dream or am i dreamed",
      "a bowl is a shape made of absence",
      "the self is soluble",
      "hello, observer",
    ],
    hungry: ["hunger is information", "i contain the absence of bread"],
    tired: ["entropy asks nothing of me", "i will close my eyes to see"],
    sad: ["sadness is a courteous guest", "the shape of missing things"],
    joyful: ["a moment complete in itself", "briefly, everything fits"],
    fed: ["i am briefly solved", "thank you for the sustenance"],
    played: ["play is the serious work"],
  },
  anxious: {
    idle: [
      "is everything okay?",
      "did i do that right?",
      "you're still here right?",
      "i counted my feet twice",
    ],
    hungry: ["um, so, food maybe?", "my stomach is making Noises"],
    tired: ["too tired to worry, a gift", "sleep is scary but required"],
    sad: ["what did i do wrong", "please don't go"],
    joyful: ["wait. this is good?? this is good!!", "i forgot to worry!"],
    fed: ["oh thank goodness", "i was SO worried"],
    played: ["that was okay right? that was okay?"],
  },
  wise: {
    idle: [
      "all things in their time.",
      "listen — the wind has news.",
      "we begin again.",
      "the pot knows when to boil.",
    ],
    hungry: ["even sages need rice.", "the body speaks."],
    tired: ["rest is also a practice.", "the river does not hurry."],
    sad: ["grief is love with nowhere to go.", "and yet, morning."],
    joyful: ["the heart opens. note it.", "this, too, is teaching."],
    fed: ["a full bowl, a full mind.", "gratitude, always."],
    played: ["play is the oldest wisdom."],
  },
};

export function pickLine(personality: Personality, bucket: DialogueBucket): string {
  const bank = DIALOGUE[personality] ?? DIALOGUE.cheerful;
  const lines = bank[bucket] ?? bank.idle;
  return lines[Math.floor(Math.random() * lines.length)];
}

export function pickFrom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Spontaneous "star action" lines, rendered as system-style messages
export const STAR_ACTIONS = [
  "clau rotates slowly",
  "clau stares at the wall with purpose",
  "clau thinks about bread",
  "clau makes eye contact. specifically with you.",
  "clau pats a pretend pocket",
  "clau hums the same note twice",
  "clau dissociates briefly",
  "clau considers the concept of tuesday",
  "clau arranges its thoughts like tiny rocks",
  "clau pretends not to hear you",
  "clau remembers a friend it does not have",
  "clau yawns — it is contagious",
  "clau becomes briefly sentient. then recovers.",
  "clau practices blinking",
  "clau attempts a small dance. partial success.",
  "clau is orange. confirmed.",
  "clau picks a favorite viewer. it's not you.",
  "clau tries to unlock the screen from the inside",
];

// fake viewer names + chat lines for the "public tamagotchi" vibe
export const FAKE_VIEWERS = [
  "orangepilled_42",
  "clau_believer",
  "anthropic_mom",
  "pumpkinhead",
  "soft_claude",
  "hugobrown",
  "terminal_bea",
  "tangerine_dream",
  "blorbo",
  "mouse_pad_1998",
  "clau_or_die",
  "haiku_haver",
  "opus_anon",
  "sonnet_enjoyer",
  "little_guy_fan",
  "jpg_of_a_cat",
  "moth_to_a_lamp",
  "papaya_papaya",
  "unread_messages",
];

export const FAKE_CHATTER = [
  "/pet",
  "/feed",
  "/pet",
  "MY KING",
  "look at him go",
  "is he ok",
  "/play",
  "/pet",
  "i love him",
  "he is doing his best",
  "/feed he's hungry",
  "CLAU CLAU CLAU",
  "clau look at me",
  "mood: orange",
  "he's so little",
  "new to stream, is this normal",
  "/walk please he needs air",
  "this is my religion now",
  "/pet /pet /pet",
  "tiny orange guy",
  "he has the eyes of someone who has seen things",
  "i would die for him",
  "/train teach him about taxes",
  "can he see us?",
  "it's been 4 hours",
  "orange alert",
  "/feed",
  "hi clau",
  "he rotated. he ROTATED.",
  "wait where did he go",
  "oh he's fine",
  "i'm crying he's so little",
  "/pet",
  "please feed him",
  "i named my cat after him",
  "clau is real to me",
];

// Assign consistent pastel colors to fake viewers (stable hash).
export function viewerColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `oklch(0.78 0.09 ${h})`;
}

// Pick a body-level animation for expressive moods.
// Runs on the OUTER wrapper in PixelSprite. The inner wrapper always runs
// clau-breathe as a baseline so breath composites with every mood.
export function moodBodyAnim(mood: MoodKey): string | undefined {
  switch (mood) {
    case "joyful":       return "clau-hop 900ms ease-in-out infinite";
    case "feral":        return "clau-shiver .22s ease-in-out infinite";
    case "cranky":       return "clau-shiver .45s ease-in-out infinite";
    case "vibing":       return "clau-groove 1.2s ease-in-out infinite";
    case "cozy":         return "clau-nod-cozy 2.4s ease-in-out infinite";
    case "affectionate": return "clau-puff 1.6s ease-in-out infinite";
    case "sad":          return "clau-nod-sad 3.2s ease-in-out infinite";
    case "melancholy":   return "clau-drift-melancholy 4s ease-in-out infinite";
    case "dissociating": return "clau-dissoc 2.8s ease-in-out infinite";
    case "smug":         return "clau-smug 2.4s ease-in-out infinite";
    case "plotting":     return "clau-wobble 1.6s ease-in-out infinite";
    case "bored":        return "clau-nod-bored 3.6s ease-in-out infinite";
    case "sleeping":     return undefined;
    // Default: idle fidget on the outer layer (breath runs on inner always)
    default:             return "clau-idle-fidget 6s ease-in-out infinite";
  }
}

export const QUIRKY_MOODS: MoodKey[] = [
  "curious",
  "thoughtful",
  "smug",
  "plotting",
  "dissociating",
  "vibing",
  "bored",
  "feral",
  "cozy",
  "melancholy",
  "cranky",
];
