import { Page, SealMark, Section } from "@bardcast/app-kit";
import { color, tornEdge, voiceColor, voiceHues } from "@bardcast/brand";
import { DEFAULT_THRESHOLDS, type CampaignAction, type CharacterActionEntry, type CharacterDetail, type PlayedSeat, type Register } from "@bardcast/domain";
import { useMemo, useState, useEffect } from "react";
import type { CharacterView } from "../fixtures/gawain.js";
import { playerSeal } from "../seal.js";
import { Dot, HandNote, LoadFailed, RingStain, Waveform } from "../ui.js";
import { SrdCredit } from "../components/SrdCredit.js";
import { AttacksAndGear } from "../components/AttacksAndGear.js";
import { fetchCharacterDetail } from "../api.js";

const REGISTER: Record<Register, string> = {
  public: "public",
  private: "private",
  "under-pressure": "under pressure",
  transition: "transition",
};

/** The confidence line: traits below it are still being learned (DEFAULT_THRESHOLDS). */
const LINE = DEFAULT_THRESHOLDS.minTraitConfidence;

function hueForCharacter(id: string): number {
  let h = 0;
  for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return voiceHues[h % voiceHues.length]!;
}

function statsFromPlayed(played: PlayedSeat): NonNullable<CharacterView["stats"]> {
  return {
    level: played.level,
    ac: played.armorClass,
    hp: [played.hitPoints, played.maxHitPoints],
    abilities: [
      ["STR", played.abilities.strength],
      ["DEX", played.abilities.dexterity],
      ["CON", played.abilities.constitution],
      ["INT", played.abilities.intelligence],
      ["WIS", played.abilities.wisdom],
      ["CHA", played.abilities.charisma],
    ],
  };
}

function stripCharPrefix(label: string, characterId: string, displayName: string): string {
  const prefix = `${characterId}: `;
  if (label.startsWith(prefix)) {
    return `${displayName}: ${label.slice(prefix.length)}`;
  }
  return label;
}

function effectChipsFor(action: CampaignAction, matchUris: ReadonlySet<string>): string[] {
  const chips: string[] = [];
  for (const effect of action.effects) {
    if (!matchUris.has(effect.target)) continue;
    if (effect.restore) chips.push("full rest");
    if (effect.hitPoints) {
      chips.push(`${effect.hitPoints > 0 ? "+" : ""}${effect.hitPoints} HP`);
    }
    for (const cond of effect.conditionsAdded) chips.push(`+${cond}`);
    for (const cond of effect.conditionsRemoved) chips.push(`-${cond}`);
    for (const item of effect.itemsGained) chips.push(`+${item.name}`);
    for (const itemId of effect.itemsLost) chips.push(`-${itemId}`);
  }
  return chips;
}

/**
 * What the sheet renders. Stats, minutes sampled and the arc are populated from
 * the orchestrator when available, falling back to the sample fixture otherwise.
 */
type SheetView = Omit<CharacterView, "stats" | "voice"> & {
  stats?: CharacterView["stats"];
  voice: { status: CharacterView["voice"]["status"]; sampledMinutes?: number };
};

/**
 * A character's sheet. The seal and name sit on the page; the sheet itself is
 * paper torn off a pad — light stats, what drives them, traits as heard with
 * their confidence, quotes in their own voice, and their arc so far.
 *
 * Fetches real character signal from the orchestrator. The sample table passes
 * its fixture as `character`, which fills anything the orchestrator lacks.
 *
 * No candle on this screen: there's no single next action here, only reading.
 */
export function CharacterSheet({
  characterId,
  campaignId,
  character: fallback,
  hue: propHue,
  chapterLabel: propChapterLabel,
  onBack,
}: {
  characterId: string;
  campaignId?: string | undefined;
  character?: CharacterView | undefined;
  hue?: number | undefined;
  chapterLabel?: string | undefined;
  onBack: () => void;
}) {
  const [liveData, setLiveData] = useState<CharacterDetail | null>(null);
  const [load, setLoad] = useState<"loading" | "ready" | "missing" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const cId = campaignId || "gawain-green-knight";
    fetchCharacterDetail(cId, characterId).then(
      (res) => {
        if (cancelled) return;
        setLiveData(res);
        setLoad(res ? "ready" : "missing");
      },
      () => {
        if (!cancelled) setLoad("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [campaignId, characterId, attempt]);

  const c: SheetView = useMemo(() => {
    if (!liveData) {
      return (
        fallback ?? {
          id: characterId,
          name: characterId,
          concept: "",
          pronouns: "they/them",
          player: "",
          voice: { status: "unlinked" },
          drives: [],
          dmNote: "",
          traits: [],
          exemplars: [],
          arc: [],
        }
      );
    }
    const stats = liveData.played ? statsFromPlayed(liveData.played) : fallback?.stats;
    return {
      id: characterId,
      name: liveData.profile.displayName || characterId,
      concept: liveData.profile.concept || fallback?.concept || "",
      pronouns: liveData.profile.pronouns || fallback?.pronouns || "they/them",
      player: liveData.profile.player || fallback?.player || "",
      voice: liveData.voice ? { status: liveData.voice.status } : fallback?.voice ?? { status: "unlinked" },
      ...(stats ? { stats } : {}),
      drives: liveData.profile.drives?.length ? liveData.profile.drives : fallback?.drives ?? [],
      dmNote: fallback?.dmNote ?? "",
      traits:
        liveData.seat?.traits?.length
          ? liveData.seat.traits.map((t) => [t.name, t.confidence ?? 0] as [string, number])
          : fallback?.traits ?? [],
      exemplars:
        liveData.behavior?.exemplars?.length
          ? liveData.behavior.exemplars.map((quote) => ({
              quote,
              chapter: "Recent answer",
            }))
          : fallback?.exemplars ?? [],
      arc: fallback?.arc ?? [],
    };
  }, [liveData, fallback, characterId]);

  const played = liveData?.played ?? null;
  const tableLog: CharacterActionEntry[] = liveData?.actions ?? [];
  const charUris = useMemo(
    () => new Set([`at://${characterId}`, ...(liveData?.seat ? [liveData.seat.character] : [])]),
    [characterId, liveData?.seat],
  );

  // Never the bare DID: it means nothing to a person.
  const playedBy = liveData?.handle ?? (c.player.startsWith("did:") ? "" : c.player);
  const hue = propHue ?? hueForCharacter(characterId);
  const chapterLabel = propChapterLabel ?? "Character sheet";
  const heroSeal = useMemo(() => playerSeal(c.player.startsWith("did:") ? c.player : c.id, liveData?.imprint, { hue, bars: 72, amp: 15 }), [c.player, c.id, liveData?.imprint, hue]);
  const torn = useMemo(() => tornEdge(`sheet-${c.id}`), [c.id]);
  const inkVoice = voiceColor(hue, "sheet");
  const pronoun = c.pronouns.startsWith("she")
    ? { subj: "her", poss: "Her" }
    : c.pronouns.startsWith("they")
      ? { subj: "them", poss: "Their" }
      : { subj: "him", poss: "His" };

  // Only the sample table has something to show without the orchestrator.
  if (!liveData && !fallback) {
    return (
      <Page back={onBack}>
        {load === "failed" ? (
          <LoadFailed
            what="this character"
            onRetry={() => {
              setLoad("loading");
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <p className="type-muted">{load === "loading" ? "Loading character…" : "We couldn't find that character in this campaign."}</p>
        )}
      </Page>
    );
  }

  return (
    <Page back={onBack} aside={<span className="type-meta">{chapterLabel}</span>} className="pb-0">
      <div className="flex flex-col items-center gap-3 px-0 pt-0 pb-7 text-center">
        {/* TODO(bardcast): add a play button here once a sample of the character's cloned voice exists. */}
        <SealMark seal={heroSeal} size={210} label={`${c.name}'s voice seal`} />
        <h1 className="type-h1 mt-1">{c.name}</h1>
        <p className="type-lede max-w-75">{c.concept}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <span className="chip">{c.pronouns}</span>
          {played && (
            <span className="chip">
              {played.class} · lvl {played.level} · prof +{played.proficiencyBonus}
            </span>
          )}
          {liveData?.sheet?.species && <span className="chip">{liveData.sheet.species}</span>}
          {liveData?.sheet?.background && <span className="chip">{liveData.sheet.background}</span>}
          {playedBy && (
            <span className="chip">
              played by <span className="font-mono">{playedBy}</span>
            </span>
          )}
        </div>
        <div className="type-meta flex items-center gap-2">
          <Dot tone={c.voice.status === "unlinked" ? color.bad : color.good} />
          {c.voice.status === "unlinked"
            ? "voice not set up"
            : "voice ready" + (c.voice.sampledMinutes ? ` · ${c.voice.sampledMinutes} min sampled` : "")}
        </div>
      </div>

      <div className="relative -mx-6 flex flex-col gap-7.5 surface-sheet px-6 pt-10 pb-9" style={{ clipPath: torn }}>
        {/* The one stain on this screen: a cup ring in the corner, clear of the text. */}
        <RingStain seed="cup-3" tone="tea" className="-top-10 -right-11.5 size-45" />

        {c.stats && (
        <Section title="Abilities" aside={`lvl ${c.stats.level} · ac ${c.stats.ac} · hp ${c.stats.hp[0]}/${c.stats.hp[1]}`}>
          {played && played.conditions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {played.conditions.map((cond) => (
                <span
                  key={cond}
                  className="rounded-chip bg-sheet-bad px-2 py-0.5 font-mono text-tick text-words"
                >
                  {cond}
                </span>
              ))}
            </div>
          )}
          <div className="grid grid-cols-6 gap-1.5">
            {c.stats.abilities.map(([k, v]) => {
              const mod = Math.floor((v - 10) / 2);
              return (
                <div key={k} className="flex flex-col items-center gap-0.5 rounded-well border border-sheet-line px-0 pt-2 pb-2.5">
                  <span className="font-mono text-mini tracking-figure text-sheet-words-dim">{k}</span>
                  <span className="font-display text-figure">{(mod >= 0 ? "+" : "") + mod}</span>
                  <span className="font-mono text-tick text-sheet-words-dim">{v}</span>
                </div>
              );
            })}
          </div>
          {played && <AttacksAndGear played={played} />}
        </Section>
        )}

        {(c.drives.length > 0 || c.dmNote) && (
        <Section title={`What drives ${pronoun.subj}`}>
          <div className="flex flex-col gap-2.5 font-display text-name leading-[1.3]">
            {c.drives.map((d) => (
              <span key={d}>{d}</span>
            ))}
            {c.dmNote && (
              <HandNote on="sheet" className="mt-0.5 self-end">
                {c.dmNote}
              </HandNote>
            )}
          </div>
        </Section>
        )}

        <Section title="Traits, as heard" aside="confidence" gap={14}>
          {c.traits.length === 0 && <span className="text-button-small text-sheet-words-dim">No traits yet. They show up as answers come in.</span>}
          {c.traits.map(([name, conf]) => {
            const learning = conf < LINE;
            return (
              <div key={name} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-button-small">
                  <span className="font-medium">{name}</span>
                  <span className="font-mono text-note text-sheet-words-dim">{learning ? `${conf}% · learning` : `${conf}%`}</span>
                </div>
                <div className="relative h-1 rounded-bar bg-sheet-line" role="meter" aria-valuenow={conf} aria-valuemin={0} aria-valuemax={100} aria-label={name}>
                  <div className="absolute inset-y-0 left-0 rounded-bar" style={{ width: `${conf}%`, background: learning ? color.learning : inkVoice }} />
                  <div className="absolute -inset-y-0.75 w-px bg-sheet-words-dim" style={{ left: `${LINE}%` }} />
                </div>
              </div>
            );
          })}
          <span className="text-note text-sheet-words-dim">Tick marks the {LINE}% line. Traits below it are still being learned.</span>
        </Section>

        {c.exemplars.length > 0 && (
        <Section title={`In ${pronoun.poss.toLowerCase()} own words`}>
          {c.exemplars.map((e, i) => (
            <figure key={i} className="flex flex-col gap-3 rounded-well border border-sheet-line bg-sheet-raised p-4 shadow-scrap">
              <blockquote className="font-display text-said">“{e.quote}”</blockquote>
              <div className="flex items-center gap-2.5">
                {/* TODO(bardcast): add a play button here once the reply this quote came from can be played. */}
                <Waveform seed={`ex${i + 1}`} bars={30} height={24} fill={inkVoice} />
                <span className="ml-auto font-mono text-meta text-sheet-words-dim">{e.chapter}</span>
              </div>
            </figure>
          ))}
        </Section>
        )}

        {tableLog.length > 0 ? (
        <Section title="What happened here" gap={0}>
          {tableLog.map(({ uri, action, chapterTitle, storyDate }) => {
            const roll = action.roll;
            const mod = roll ? (roll.modifier >= 0 ? `+${roll.modifier}` : String(roll.modifier)) : "";
            const chips = effectChipsFor(action, charUris);
            return (
              <div key={uri} className="grid grid-cols-[--spacing(24)_1fr] gap-3 border-t border-t-sheet-line px-0 py-3">
                <span className="pt-0.5 font-mono text-meta text-sheet-words-dim">
                  {storyDate ?? chapterTitle ?? "Table"}
                </span>
                <div className="flex flex-col gap-1">
                  <span className="text-button-small leading-[1.4]">{stripCharPrefix(action.label, characterId, c.name)}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {roll && (
                      <span
                        className={`rounded-chip border border-sheet-line px-1.5 py-px font-mono text-tick ${roll.outcome === "failure" || roll.outcome === "critical-failure" ? "text-on-bad" : "text-sheet-words-dim"}`}
                      >
                        d20 {roll.d20}{mod} = {roll.total} vs DC {roll.dc}
                      </span>
                    )}
                    {chips.map((chip, ci) => (
                      <span
                        key={ci}
                        className={`rounded-chip border border-sheet-line bg-sheet-raised px-1.5 py-px font-mono text-tick ${chip.startsWith("-") ? "text-on-bad" : "text-sheet-words-dim"}`}
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </Section>
        ) : c.arc.length > 0 && (
        <Section title={`${pronoun.poss} arc so far`} gap={0}>
          {c.arc.map((a) => (
            <div key={a.date} className="grid grid-cols-[--spacing(24)_1fr] gap-3 border-t border-t-sheet-line px-0 py-3">
              <span className="pt-0.5 font-mono text-meta text-sheet-words-dim">{a.date}</span>
              <div className="flex flex-col gap-0.75">
                <span className="text-button-small leading-[1.4]">{a.state}</span>
                <span className="font-mono text-tick text-sheet-words-dim">{REGISTER[a.register]}</span>
              </div>
            </div>
          ))}
        </Section>
        )}

        {c.stats && (
          <SrdCredit className="border-t border-t-on-line pt-3.5" />
        )}
      </div>
    </Page>
  );
}
