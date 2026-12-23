import { CREATION_ATTRIBUTES, isPersonality, playerQuoteFrom, type Creation, type CreationAttribute } from "./creation.js";
import type { PERSONALITY_TRAITS, PersonalityTrait } from "./traits.js";

/**
 * What the voice in the mist makes of someone's first answer (docs/arrival.md,
 * "Out of the mist"). Ready-written, so it's quick and never puts words in
 * anyone's mouth: one line for each thing an answer can clearly say.
 */
export const FIRST_IMPRESSIONS: { [A in PersonalityTrait]: Record<keyof (typeof PERSONALITY_TRAITS)[A]["values"], string> } = {
  temperament: {
    bold: "You're the one who goes through the door first. Somebody should probably check it's a door.",
    cautious: "You're the one who stays awake. Every party needs one. Usually too late.",
    volatile: "I'd know that sound anywhere. Weather, coming in.",
    steady: "You didn't even look round. Good. Stand next to me.",
  },
  disposition: {
    warm: "You'd give a stranger your last bread. Out here, I'd ask their name first.",
    guarded: "That was an answer with the door on the chain. Fair enough. It's dark.",
    prickly: "All right, all right. I only asked.",
    charming: "Oh, I like you. I expect that's how it starts.",
  },
  morality: {
    principled: "You've got a line you won't cross. Somebody's going to draw it for you one night.",
    pragmatic: "You do what works. The others will argue about it after, and they'll be alive to.",
    self_serving: "Honest, at least. Most people look after themselves and call it something else.",
    merciful: "You'd let them go. One of them will remember that. One of them won't.",
  },
  approach: {
    cunning: "That's three plans and a way out. I counted.",
    forthright: "Straight at it. You'll save everyone a lot of time.",
    scholarly: "You'd read the warning on the tomb. I've met so few of you.",
    instinctive: "You don't know why you know. You just know. Go on, then.",
  },
  under_pressure: {
    rallies: "When it goes wrong, they'll look at you. I think you knew that.",
    freezes: "Everybody stops, the first time. It's the second time that makes the story.",
    retreats: "Knowing when to run is most of getting old.",
    lashes_out: "Remind me to stand behind you. Well behind.",
  },
  speech: {
    terse: "Not one for talking. The mist likes that.",
    florid: "Now that's how you answer a question in the dark.",
    wry: "Ha. You'll be joking on the way down, won't you.",
    formal: "Such manners, in this weather.",
  },
  loyalty: {
    companions: "It's the people with you, isn't it. It nearly always is.",
    cause: "You're walking toward something. The rest of us are only walking.",
    self: "You came out here for you. That's allowed.",
    liege: "Somebody sent you. I wonder if they'd have come themselves.",
  },
  curiosity: {
    eager: "You heard a voice in the fog and came closer. I'll say no more.",
    wary: "You kept your distance. I would have too.",
    dismissive: "Not impressed. Give it time.",
    reverent: "You felt it too, then. Something out here is listening.",
  },
};

/** For what's plain to see: their class, species or background. */
const PLAIN = "That much I can see from here. The rest is walking up behind you.";

export interface FirstImpression {
  /** Something they said. */
  quote: string;
  /** What it clearly says about them, by the same rule that settles anything. Null when nothing was clear. */
  trait: { attribute: CreationAttribute; value: string; line: string } | null;
}

/** What to say back after the first answer: null before it's been read, and once they've answered something else. */
export function firstImpression({ turns, settled }: Pick<Creation, "turns" | "settled">): FirstImpression | null {
  const [first, ...later] = turns;
  if (!first?.reply?.transcript || !first.reading || later.some((t) => t.reply)) return null;
  const clear = CREATION_ATTRIBUTES.flatMap((attribute) => {
    const s = settled[attribute];
    return s?.by === "clef" ? [{ attribute, value: s.value, confidence: s.confidence ?? 0 }] : [];
  });
  // Who they are makes a better greeting than what they do for a living.
  const [top] = clear.sort((a, b) => Number(isPersonality(b.attribute)) - Number(isPersonality(a.attribute)) || b.confidence - a.confidence);
  if (!top) return { quote: playerQuoteFrom([first.reply.transcript]), trait: null };
  const { attribute, value } = top;
  const lines: Record<string, string> = isPersonality(attribute) ? FIRST_IMPRESSIONS[attribute] : {};
  return { quote: playerQuoteFrom([first.reply.transcript]), trait: { attribute, value, line: lines[value] ?? PLAIN } };
}
