import { color, font, seal, shape, tornEdge, voiceColor, voiceHues } from "@bardcast/brand";
import { DEFAULT_THRESHOLDS, type CampaignAction, type PlayedSeat, type Register } from "@bardcast/domain";
import { SRD_ATTRIBUTION } from "@bardcast/srd/source";
import { useMemo, useState, useEffect, type CSSProperties, type ReactNode } from "react";
import type { CharacterView } from "../fixtures/gawain.js";
import { CrookedCard, Dot, HandNote, HexKey, LoadFailed, PlayGlyph, RingStain, SealMark, styles, Waveform } from "../ui.js";
import { fetchCharacterDetail, type CharacterActionEntry, type CharacterDetailResponse } from "../api.js";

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
 * A character's sheet. The seal and name sit on the felt; the sheet itself is
 * vellum torn off a pad — light stats, what drives them, traits as heard with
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
  const [liveData, setLiveData] = useState<CharacterDetailResponse | null>(null);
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
          ? liveData.behavior.exemplars.map((quote, i) => ({
              quote,
              chapter: "Recent answer",
              rotate: i % 2 === 0 ? 1 : -1,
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

  const hue = propHue ?? hueForCharacter(characterId);
  const chapterLabel = propChapterLabel ?? "Character sheet";
  const heroSeal = useMemo(() => seal(c.id, { hue, bars: 72, amp: 15 }), [c.id, hue]);
  const torn = useMemo(() => tornEdge(`sheet-${c.id}`), [c.id]);
  const inkVoice = voiceColor(hue, "vellum");
  const pronoun = c.pronouns.startsWith("she")
    ? { subj: "her", poss: "Her" }
    : c.pronouns.startsWith("they")
      ? { subj: "them", poss: "Their" }
      : { subj: "him", poss: "His" };

  // Only the sample table has something to show without the orchestrator.
  if (!liveData && !fallback) {
    return (
      <div style={styles.page}>
        <button style={{ ...styles.back, marginLeft: -10 }} onClick={onBack}>‹ Back</button>
        {load === "failed" ? (
          <LoadFailed
            what="this character"
            onRetry={() => {
              setLoad("loading");
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <p style={styles.muted}>{load === "loading" ? "Loading character…" : "We couldn't find that character in this campaign."}</p>
        )}
      </div>
    );
  }

  return (
    <div style={{ width: "100%", maxWidth: 480, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 12px" }}>
        <button style={styles.back} onClick={onBack}>‹ Back</button>
        <span style={{ ...styles.meta, paddingRight: 12 }}>{chapterLabel}</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "12px 24px 28px", textAlign: "center" }}>
        <div style={{ position: "relative", width: 210, height: 210 }}>
          <SealMark seal={heroSeal} size={210} label={`${c.name}'s voice seal`} />
          {/* TODO(bardcast): play a short sample of the character's cloned voice. */}
          <HexKey size={64} background={color.feltLine} label={`Hear ${c.name.split(" ").pop()}'s voice`} style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)" }}>
            <PlayGlyph size={56} fill={color.chalk} />
          </HexKey>
        </div>
        <h1 style={{ fontFamily: font.display, fontWeight: 400, fontSize: 38, margin: "4px 0 0", lineHeight: 1 }}>{c.name}</h1>
        <p style={{ fontSize: 16, lineHeight: 1.45, color: color.chalkDim, margin: 0, maxWidth: 300, textWrap: "pretty" }}>{c.concept}</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <span style={styles.chip}>{c.pronouns}</span>
          {played && (
            <span style={styles.chip}>
              {played.class} · lvl {played.level} · prof +{played.proficiencyBonus}
            </span>
          )}
          {liveData?.sheet?.species && <span style={styles.chip}>{liveData.sheet.species}</span>}
          {liveData?.sheet?.background && <span style={styles.chip}>{liveData.sheet.background}</span>}
          {c.player && (
            <span style={styles.chip}>
              played by <span style={{ fontFamily: font.mono }}>{c.player}</span>
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, ...styles.meta }}>
          <Dot tone={c.voice.status === "unlinked" ? color.hearthSoft : color.moss} />
          {c.voice.status === "unlinked"
            ? "voice not set up"
            : "voice ready" + (c.voice.sampledMinutes ? ` · ${c.voice.sampledMinutes} min sampled` : "")}
        </div>
      </div>

      <div style={{ ...styles.vellum, borderRadius: 0, clipPath: torn, padding: "40px 22px 36px", display: "flex", flexDirection: "column", gap: 30 }}>
        {/* The one stain on this screen: a cup ring in the corner, clear of the text. */}
        <RingStain seed="cup-3" tone="tea" style={{ right: -46, top: -40, width: 180, height: 180 }} />

        {c.stats && (
        <Section title="Abilities" aside={`lvl ${c.stats.level} · ac ${c.stats.ac} · hp ${c.stats.hp[0]}/${c.stats.hp[1]}`}>
          {played && played.conditions.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {played.conditions.map((cond) => (
                <span
                  key={cond}
                  style={{
                    fontFamily: font.mono,
                    fontSize: 11,
                    padding: "2px 8px",
                    borderRadius: shape.radius.chip,
                    background: color.hearth,
                    color: color.chalk,
                  }}
                >
                  {cond}
                </span>
              ))}
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 6 }}>
            {c.stats.abilities.map(([k, v]) => {
              const mod = Math.floor((v - 10) / 2);
              return (
                <div key={k} style={{ border: `1px solid ${color.vellumLine}`, borderRadius: shape.radius.well, padding: "8px 0 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                  <span style={{ fontFamily: font.mono, fontSize: 10, letterSpacing: "0.06em", color: color.inkDim }}>{k}</span>
                  <span style={{ fontFamily: font.display, fontSize: 22 }}>{(mod >= 0 ? "+" : "") + mod}</span>
                  <span style={{ fontFamily: font.mono, fontSize: 11, color: color.inkDim }}>{v}</span>
                </div>
              );
            })}
          </div>
          {played && (played.attacks.length > 0 || played.items.length > 0) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6, borderTop: `1px solid ${color.vellumLine}` }}>
              {played.attacks.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontFamily: font.mono, fontSize: 11, color: color.inkDim }}>attacks</span>
                  {played.attacks.map((atk) => (
                    <div key={atk.itemId} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, gap: 8 }}>
                      <span style={{ fontWeight: 500 }}>{atk.name}</span>
                      <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim }}>
                        {atk.attackBonus >= 0 ? `+${atk.attackBonus}` : atk.attackBonus} ·{" "}
                        {atk.damageDice}
                        {atk.damageBonus > 0 ? `+${atk.damageBonus}` : atk.damageBonus < 0 ? atk.damageBonus : ""} {atk.damageType}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {played.items.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontFamily: font.mono, fontSize: 11, color: color.inkDim }}>gear</span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {played.items.map((item) => (
                      <span
                        key={item.id}
                        style={{
                          fontSize: 12,
                          padding: "2px 7px",
                          borderRadius: shape.radius.chip,
                          border: `1px solid ${color.vellumLine}`,
                          color: item.equipped ? color.ink : color.inkDim,
                        }}
                      >
                        {item.name}
                        {item.bonus > 0 ? ` +${item.bonus}` : item.bonus < 0 ? ` ${item.bonus}` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Section>
        )}

        {(c.drives.length > 0 || c.dmNote) && (
        <Section title={`What drives ${pronoun.subj}`}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontFamily: font.display, fontSize: 19, lineHeight: 1.3 }}>
            {c.drives.map((d) => (
              <span key={d}>{d}</span>
            ))}
            {c.dmNote && (
              <HandNote ground="vellum" style={{ alignSelf: "flex-end", marginTop: 2 }}>
                {c.dmNote}
              </HandNote>
            )}
          </div>
        </Section>
        )}

        <Section title="Traits, as heard" aside="confidence" gap={14}>
          {c.traits.length === 0 && <span style={{ fontSize: 15, color: color.inkDim }}>No traits yet. They show up as answers come in.</span>}
          {c.traits.map(([name, conf]) => {
            const learning = conf < LINE;
            return (
              <div key={name} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15 }}>
                  <span style={{ fontWeight: 500 }}>{name}</span>
                  <span style={{ fontFamily: font.mono, fontSize: 13, color: color.inkDim }}>{learning ? `${conf}% · learning` : `${conf}%`}</span>
                </div>
                <div style={{ position: "relative", height: 4, background: color.vellumLine, borderRadius: 2 }} role="meter" aria-valuenow={conf} aria-valuemin={0} aria-valuemax={100} aria-label={name}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${conf}%`, background: learning ? color.learning : inkVoice, borderRadius: 2 }} />
                  <div style={{ position: "absolute", left: `${LINE}%`, top: -3, bottom: -3, width: 1, background: color.inkDim }} />
                </div>
              </div>
            );
          })}
          <span style={{ fontSize: 13, color: color.inkDim }}>Tick marks the {LINE}% line. Traits below it are still being learned.</span>
        </Section>

        {c.exemplars.length > 0 && (
        <Section title={`In ${pronoun.poss.toLowerCase()} own words`}>
          {c.exemplars.map((e, i) => (
            <CrookedCard
              key={i}
              tilt={e.rotate}
              paper={{ border: `1px solid ${color.vellumLine}`, borderRadius: shape.radius.well, background: color.vellumRaised, boxShadow: "0 3px 8px rgba(60,45,25,0.18)" }}
            >
            <figure style={{ margin: 0, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
              <blockquote style={{ margin: 0, fontFamily: font.display, fontSize: 18, lineHeight: 1.35 }}>“{e.quote}”</blockquote>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {/* TODO(bardcast): play the source reply this exemplar was mined from. */}
                <HexKey size={44} background={color.ink} label={`Play “${e.quote}”`}>
                  <PlayGlyph size={40} fill={color.vellum} />
                </HexKey>
                <Waveform seed={`ex${i + 1}`} bars={30} height={24} fill={inkVoice} />
                <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim, marginLeft: "auto" }}>{e.chapter}</span>
              </div>
            </figure>
            </CrookedCard>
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
              <div key={uri} style={{ display: "grid", gridTemplateColumns: "96px 1fr", gap: 12, padding: "12px 0", borderTop: `1px solid ${color.vellumLine}` }}>
                <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim, paddingTop: 2 }}>
                  {storyDate ?? chapterTitle ?? "Table"}
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 15, lineHeight: 1.4 }}>{stripCharPrefix(action.label, characterId, c.name)}</span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                    {roll && (
                      <span
                        style={{
                          fontFamily: font.mono,
                          fontSize: 11,
                          padding: "1px 6px",
                          borderRadius: shape.radius.chip,
                          border: `1px solid ${color.vellumLine}`,
                          color: roll.outcome === "failure" || roll.outcome === "critical-failure" ? color.hearth : color.inkDim,
                        }}
                      >
                        d20 {roll.d20}{mod} = {roll.total} vs DC {roll.dc}
                      </span>
                    )}
                    {chips.map((chip, ci) => (
                      <span
                        key={ci}
                        style={{
                          fontFamily: font.mono,
                          fontSize: 11,
                          padding: "1px 6px",
                          borderRadius: shape.radius.chip,
                          background: color.vellumRaised,
                          border: `1px solid ${color.vellumLine}`,
                          color: chip.startsWith("-") ? color.hearth : color.inkDim,
                        }}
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
            <div key={a.date} style={{ display: "grid", gridTemplateColumns: "96px 1fr", gap: 12, padding: "12px 0", borderTop: `1px solid ${color.vellumLine}` }}>
              <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim, paddingTop: 2 }}>{a.date}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 15, lineHeight: 1.4 }}>{a.state}</span>
                <span style={{ fontFamily: font.mono, fontSize: 11, color: color.inkDim }}>{REGISTER[a.register]}</span>
              </div>
            </div>
          ))}
        </Section>
        )}

        {c.stats && (
          <p style={{ margin: 0, fontSize: 11, lineHeight: 1.4, color: color.inkDim, borderTop: `1px solid ${color.vellumLine}`, paddingTop: 14 }}>
            {SRD_ATTRIBUTION}
          </p>
        )}
      </div>
    </div>
  );
}

function Section({ title, aside, gap = 12, children }: { title: string; aside?: string; gap?: number; children: ReactNode }) {
  const head: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: gap === 0 ? 12 : 0 };
  return (
    <section style={{ display: "flex", flexDirection: "column", gap, position: "relative" }}>
      <div style={head}>
        <h2 style={{ ...styles.vellumEyebrow, fontWeight: 400, margin: 0 }}>{title}</h2>
        {aside && <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim }}>{aside}</span>}
      </div>
      {children}
    </section>
  );
}
