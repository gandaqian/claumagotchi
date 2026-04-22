export type Stage = "egg" | "baby" | "child" | "teen" | "adult";

export type Mood =
  | "happy"
  | "sad"
  | "excited"
  | "anxious"
  | "sleepy"
  | "chaotic"
  | "neutral";

export type ActionType = "talk" | "feed" | "play" | "poke" | "ignore";

export type MoodShift =
  | "none"
  | "happier"
  | "sadder"
  | "more_excited"
  | "more_anxious"
  | "more_chaotic";

export interface PersonalityTraits {
  curious: number;
  humorous: number;
  philosophical: number;
  chaotic: number;
  affectionate: number;
}

export interface Creature {
  id: number;
  name: string | null;
  stage: Stage;
  age_hours: number;
  total_interactions: number;
  mood: Mood;
  hunger: number;
  energy: number;
  happiness: number;
  personality: PersonalityTraits;
  personality_document: string;
  created_at: string;
  last_interaction_at: string;
}

export interface Interaction {
  id: string;
  visitor_name: string;
  action_type: ActionType;
  message: string | null;
  creature_response: string | null;
  mood_before: Mood;
  mood_after: Mood;
  created_at: string;
}

export interface CreatureResponsePayload {
  response: string;
  mood_shift: MoodShift;
  learned_something: string | null;
  personality_deltas: PersonalityTraits;
}
