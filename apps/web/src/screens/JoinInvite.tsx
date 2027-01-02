import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import type { InvitePreview, OwnCharacter, Player } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { fetchInvite, fetchMyCharacters, joinCampaignApi, type Joined } from "../api.js";
import { WhoToBring } from "../components/WhoToBring.js";
import { HandNote } from "../ui.js";

/**
 * Joining with an invite (docs/character-creation.md, "Entry points"): the
 * code, then who to bring. The player picks one of their own characters, who
 * sits down at the table's level, or makes someone new for this table and
 * comes back here when they're done.
 */
export function JoinInvite({
  player,
  initialCode,
  onBack,
  onMakeNew,
  onJoined,
}: {
  player: Player;
  /** Arriving from a link, or back from making a character for this table. */
  initialCode?: string | undefined;
  onBack: () => void;
  /** Start session zero for this table; the invite code comes along. */
  onMakeNew: (code: string) => Promise<void>;
  onJoined: (to: Joined) => void;
}) {
  const [code, setCode] = useState(initialCode ?? "");
  const [invite, setInvite] = useState<(InvitePreview & { code: string }) | null>(null);
  const [mine, setMine] = useState<OwnCharacter[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [loading, setLoading] = useState<"invite" | "join" | "make" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function look(raw: string) {
    const clean = raw.trim().toUpperCase();
    if (!clean) return;
    setLoading("invite");
    setError(null);
    try {
      const [found, characters] = await Promise.all([fetchInvite(clean, player.did), fetchMyCharacters(player.did)]);
      if (!found) {
        setError("That invite has run out, or the code isn't quite right. Ask your friend for a new one.");
        return;
      }
      setInvite({ ...found, code: clean });
      setMine(characters);
      setChosen(characters[0]?.id ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(null);
    }
  }

  // A code in the link: go straight to choosing.
  useEffect(() => {
    const clean = initialCode?.trim().toUpperCase();
    if (!clean) return;
    let cancelled = false;
    Promise.all([fetchInvite(clean, player.did), fetchMyCharacters(player.did)])
      .then(([found, characters]) => {
        if (cancelled) return;
        if (!found) {
          setError("That invite has run out, or the code isn't quite right. Ask your friend for a new one.");
          return;
        }
        setInvite({ ...found, code: clean });
        setMine(characters);
        setChosen(characters[0]?.id ?? null);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(null);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCode, player.did]);

  async function join() {
    if (!invite || !chosen) return;
    setLoading("join");
    setError(null);
    try {
      onJoined(await joinCampaignApi(invite.code, player.did, chosen));
    } catch (err) {
      setError((err as Error).message);
      setLoading(null);
    }
  }

  async function makeNew() {
    if (!invite) return;
    setLoading("make");
    setError(null);
    try {
      await onMakeNew(invite.code);
    } catch (err) {
      setError((err as Error).message);
      setLoading(null);
    }
  }

  if (invite && mine) {
    const name = mine.find((c) => c.id === chosen)?.profile.displayName;
    return (
      <Page
        back={onBack}
        eyebrow="You're invited to"
        title={invite.title}
        lede={!invite.campaignId ? "It's a group of friends. Everyone in it can hear what your character says on the road, and your sheet stays as it is." : `Everyone starts at level ${invite.startingLevel ?? 1}. A campaign plays from its own copy of your character, so your sheet stays as it is. Your DM can hear every answer you record, and so can any app they let in. Chapters told in your voice stay with the campaign, even if you leave.`}
      >
        {invite.characterGuidance && <HandNote on="ground">“{invite.characterGuidance}” — your DM</HandNote>}

        {mine.length === 0 && <p className="mt-5">Two questions, out loud or typed, and you're somebody. Then you're in.</p>}
        {mine.length > 0 && (
          <div className="mt-5">
            <WhoToBring mine={mine} chosen={chosen} onChoose={setChosen} />
          </div>
        )}

        <div className="mt-4.5 flex flex-wrap items-center gap-3">
          {mine.length > 0 && (
            <Button look="next" disabled={!chosen || loading !== null} onClick={join}>
              {loading === "join" ? "Joining…" : `Join as ${name ?? "them"}`}
            </Button>
          )}
          <Button look={mine.length > 0 ? "quiet" : "next"} disabled={loading !== null} onClick={makeNew}>
            {loading === "make" ? "Getting started…" : mine.length > 0 ? "Make a new character" : "Make a character"}
          </Button>
        </div>
        {error && (
          <Notice tone="bad" sheet className="mt-4">
            {error}
          </Notice>
        )}
      </Page>
    );
  }

  return (
    <Page back={onBack} title="Join your friends" lede="Enter the code they sent you.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void look(code);
        }}
      >
        <Sheet>
          <Field label="Invite code">
            {(control) => (
              <input
                {...control}
                className="field font-mono tracking-typed uppercase"
                placeholder="A1B2C3"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={loading !== null}
              />
            )}
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" look="next" disabled={!code.trim() || loading !== null}>
            {loading === "invite" ? "Looking…" : "Look it up"}
          </Button>
        </Sheet>
      </form>
    </Page>
  );
}
