import type { SpeakerSegment } from "@bardcast/brand";
import { PROCESSING_STATUSES, type Chapter, type RollLogEntry, type ScriptLine } from "@bardcast/domain";
import type { Beat, ChapterView, PartyMember, Roll } from "../../fixtures/gawain.js";

const ABILITY_SHORT: Record<string, string> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

function segmentsFromScript(script: readonly ScriptLine[]): SpeakerSegment[] {
  const out: Array<[string, number]> = [];
  for (const line of script) {
    if (line.spoken === false) continue;
    const words = line.text.trim().split(/\s+/).filter(Boolean).length;
    const weight = Math.max(1, Math.min(8, Math.round(words / 12) || 1));
    const prev = out[out.length - 1];
    if (prev && prev[0] === line.speaker) {
      prev[1] = Math.min(12, prev[1] + weight);
    } else {
      out.push([line.speaker, weight]);
    }
  }
  return out;
}

function rollToDie(roll: RollLogEntry, index: number): Roll {
  const abilityShort = roll.ability ? (ABILITY_SHORT[roll.ability.toLowerCase()] ?? "chk") : "chk";
  const mod = roll.modifier >= 0 ? `+${roll.modifier}` : String(roll.modifier);
  const modeSuffix = roll.mode !== "normal" ? ` (${roll.mode})` : "";
  const detail = `d20 ${roll.d20}${mod} = ${roll.total} vs DC ${roll.dc}${modeSuffix}`;
  const rotate = (index % 2 === 0 ? -1 : 1) * (4 + (Math.abs(roll.seed) % 7));
  if (roll.outcome === "critical-success") {
    return { value: roll.d20, tone: "crit", label: "nat", rotate, detail };
  }
  if (roll.outcome === "critical-failure") {
    return { value: roll.d20, tone: "fail", label: "nat", rotate, detail };
  }
  return {
    value: roll.total,
    tone: roll.outcome === "success" ? "success" : "fail",
    label: abilityShort,
    rotate,
    detail,
  };
}

function formatBeatForParty(
  summary: string,
  partyList: readonly PartyMember[],
  fallbackSpeaker: string,
): { who: string; text: string } {
  for (const member of partyList) {
    const prefix = `${member.id}: `;
    if (summary.startsWith(prefix)) {
      return { who: member.id, text: `${member.shortName}: ${summary.slice(prefix.length)}` };
    }
  }
  return { who: fallbackSpeaker, text: summary };
}

/** A campaign's chapters as its page shows them, ending at the one the party is gathering voices for. */
export function chapterViews(told: readonly Chapter[], partyList: PartyMember[]): ChapterView[] {
  const romanNumerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  const chapters: ChapterView[] = told.map((ch, idx) => {
    const state: ChapterView["state"] =
      ch.status === "ready"
        ? "told"
        : PROCESSING_STATUSES.has(ch.status) || ch.status === "awaiting_input"
          ? "gathering"
          : "sealed";
    const when =
      ch.status === "ready"
        ? (ch.storyDate ?? "recorded")
        : PROCESSING_STATUSES.has(ch.status)
          ? ch.status === "writing"
            ? "writing chapter…"
            : "recording the voices…"
          : ch.status === "script_ready"
            ? "script ready"
            : ch.status === "awaiting_input"
              ? "waiting on the party"
              : ch.status === "failed"
                ? "didn't finish"
                : (ch.storyDate ?? "drafting");
    const spokenWords = ch.script
      .filter((line) => line.spoken !== false)
      .reduce((sum, line) => sum + line.text.trim().split(/\s+/).filter(Boolean).length, 0);
    const minutes = ch.script.length > 0 ? Math.max(1, Math.round(spokenWords / 150)) : 1;
    const fallbackSpeaker = ch.script.find((l) => l.spoken !== false)?.speaker ?? "narrator";
    const beats: Beat[] = ch.beats.map((b, bi) => {
      const formatted = formatBeatForParty(b.summary, partyList, fallbackSpeaker);
      const roll = ch.rollLog[bi];
      return {
        who: formatted.who,
        text: formatted.text,
        ...(roll ? { roll: rollToDie(roll, bi) } : {}),
        ...(b.decisionNode ? { decisionNode: true } : {}),
      };
    });
    return {
      index: ch.index,
      numeral: romanNumerals[idx] ?? String(ch.index),
      title: ch.title,
      state,
      when,
      minutes,
      segments: segmentsFromScript(ch.script),
      beats,
      script: ch.script,
      pipelineStatus: ch.status,
      played: 0,
      ...(ch.audioRef ? { audioRef: ch.audioRef } : {}),
    };
  });
  // The trail always ends at the chapter the party is gathering voices for,
  // so the readiness gate has somewhere to sit.
  if (partyList.length > 0 && !chapters.some((c) => c.state === "gathering")) {
    const n = chapters.length;
    chapters.push({
      numeral: romanNumerals[n] ?? String(n + 1),
      title: n === 0 ? "The first chapter" : "The next chapter",
      state: "gathering",
      when: "not yet told",
    });
  }
  return chapters;
}
