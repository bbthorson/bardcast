import { Button, Dialog, Field, Notice, Page, RowLink, RowText, Section, Sheet } from "@bardcast/app-kit";
import { MAX_RUNNING, type ChatSummary, type OwnCharacter } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { createChatInviteApi, deleteChatApi, fetchMyCharacters, joinFromGroupApi, renameChatApi, setAdminApi, type Joined } from "../api.js";
import { LeaveDialog } from "../components/campaign/LeaveDialog.js";
import { InviteShows } from "../components/InviteShows.js";
import { WhoToBring } from "../components/WhoToBring.js";
import { path } from "../routes.js";
import { LoadFailed } from "../ui.js";

type Campaign = ChatSummary["campaigns"][number];
type Member = ChatSummary["members"][number];

/** Who they came as, or else who they are. */
const nameOf = (m: Member | undefined) => m?.character?.name ?? (m?.handle ? `@${m.handle}` : "Someone new");
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * A group of friends (docs/chats.md): who's in it, what they're playing, and how
 * to join or start one. The code calls it a chat. Here it can't, because a
 * campaign's own page is already where people talk.
 */
export function Group({
  did,
  chat,
  loading,
  failed,
  onChanged,
  onJoined,
  onGone,
}: {
  did: string;
  chat: ChatSummary | undefined;
  loading: boolean;
  failed: boolean;
  onChanged: () => void;
  onJoined: (to: Joined) => void;
  /** They've left it, or deleted it. */
  onGone: () => void;
}) {
  // Somebody may have started something since the list was loaded.
  useEffect(() => onChanged(), [onChanged]);
  const [open, setOpen] = useState<{ is: "join"; campaign: Campaign } | { is: "member"; did: string } | { is: "leave"; did: string; name?: string } | { is: "rename" | "delete" } | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!chat) {
    return (
      <Page>
        {loading ? <p className="type-muted">Loading…</p> : failed ? <LoadFailed what="this group" onRetry={onChanged} /> : <p className="type-muted">We couldn't find that group, or you're not in it. If you should be, ask for an invite link.</p>}
      </Page>
    );
  }

  const me = chat.members.find((m) => m.did === did);
  const admin = me?.admin === true;
  const running = chat.campaigns.filter((c) => !c.endedAt);
  const past = chat.campaigns.filter((c) => c.endedAt);
  /** The one next thing to do here. */
  const next = running.find((c) => c.mayJoin)?.id ?? (running.length === 0 && chat.start === "yes" ? "start" : null);
  const byDid = (who: string) => chat.members.find((m) => m.did === who);
  const about = (c: Campaign) => {
    const dm = c.dm === did ? "You're the DM" : `${byDid(c.dm) ? nameOf(byDid(c.dm)) : "Someone who left"} is the DM`;
    const others = c.players.filter((p) => p !== did).map((p) => (byDid(p) ? nameOf(byDid(p)) : "someone who left"));
    const players = [...(c.role === "member" ? ["you"] : []), ...others];
    return `${dm} · ${players.length > 0 ? `with ${players.join(", ")}` : "nobody's joined yet"}`;
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (code: string) => {
    await navigator.clipboard.writeText(window.location.origin + path.joinWith(code)).then(
      () => setCopied(true),
      () => undefined,
    );
  };

  const shown = open?.is === "member" ? byDid(open.did) : undefined;
  return (
    <Page
      eyebrow="Your group"
      title={chat.name}
      aside={
        admin && (
          <Button look="tiny" onClick={() => setOpen({ is: "rename" })}>
            Rename
          </Button>
        )
      }
    >
      {error && <Notice tone="bad">{error}</Notice>}

      <div className="flex flex-col gap-8">
        <Section title="Playing now" aside={`${running.length} of ${MAX_RUNNING}`}>
          {running.length === 0 && <p className="type-muted">Nothing's running just now.</p>}
          {running.map((c) => (
            <Sheet key={c.id}>
              {c.role ? <RowLink href={path.campaign(c.id)} title={c.title} note={about(c)} /> : <RowText title={c.title} note={about(c)} />}
              {c.mayJoin && (
                <Button look={next === c.id ? "next" : "compact"} className="self-start" onClick={() => setOpen({ is: "join", campaign: c })}>
                  Join
                </Button>
              )}
              {!c.role && !c.mayJoin && <p className="type-small">Its DM has taken you out of this one. Only they can let you back in.</p>}
            </Sheet>
          ))}
          {chat.start === "yes" ? (
            <Button look={next === "start" ? "next" : "sheet"} className="self-start" href={path.createIn(chat.id)}>
              {running.length === 0 ? "Start a campaign" : "Start another"}
            </Button>
          ) : (
            <p className="type-muted">{chat.start === "full" ? "That's as many as can run at once. When one ends, anyone here can start another." : "Nobody can start a campaign here for now. Hosting is by invitation."}</p>
          )}
        </Section>

        <Section title="Who's here">
          <Sheet>
            {chat.members.map((m) => {
              const note = [m.did === did && "You", m.admin && "Admin", m.character && m.handle && `@${m.handle}`].filter(Boolean).join(" · ");
              return (
                <div key={m.did} className="flex min-h-11 items-center gap-3">
                  <RowText title={nameOf(m)} note={note} />
                  {admin && m.did !== did && (
                    <Button look="quiet" aria-haspopup="dialog" aria-label={`Change ${nameOf(m)}'s place here`} onClick={() => setOpen({ is: "member", did: m.did })}>
                      Change
                    </Button>
                  )}
                </div>
              );
            })}
          </Sheet>
          {admin &&
            (invite ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-button tracking-code wrap-anywhere">{invite}</span>
                <Button look="sheet" onClick={() => void copy(invite)}>
                  {copied ? "Copied link" : "Copy invite link"}
                </Button>
              </div>
            ) : (
              <Button look="sheet" className="self-start" disabled={busy} onClick={() => void run(async () => setInvite(await createChatInviteApi(chat.id)))}>
                Invite someone
              </Button>
            ))}
          <InviteShows did={did} chat={chat} onChanged={onChanged} />
        </Section>

        {past.length > 0 && (
          <Section title="Ended">
            <Sheet>
              {past.map((c) => (c.role ? <RowLink key={c.id} href={path.campaign(c.id)} title={c.title} note={about(c)} /> : <RowText key={c.id} title={c.title} note={about(c)} />))}
            </Sheet>
          </Section>
        )}

        <div className="flex flex-wrap gap-3">
          <Button look="quiet" onClick={() => setOpen({ is: "leave", did })}>
            Leave this group
          </Button>
          {admin && chat.campaigns.length === 0 && (
            <Button look="quiet" onClick={() => setOpen({ is: "delete" })}>
              Delete this group
            </Button>
          )}
        </div>
      </div>

      {open?.is === "join" && <JoinDialog did={did} campaign={open.campaign} cameAs={me?.character?.id} onClose={() => setOpen(null)} onJoined={onJoined} />}
      {open?.is === "rename" && (
        <RenameDialog
          chat={chat}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            onChanged();
          }}
        />
      )}
      {open?.is === "delete" && (
        <Ask
          title={`Delete ${chat.name}?`}
          body={chat.members.length > 1 ? "It goes for everyone in it. It can't be brought back." : "It can't be brought back."}
          yes="Delete group"
          no="Keep it"
          act={() => deleteChatApi(chat.id)}
          onClose={() => setOpen(null)}
          onDone={onGone}
        />
      )}
      {shown && (
        <Dialog label={nameOf(shown)} className="w-dialog" onClose={() => setOpen(null)}>
          <div className="sheet">
            <h2 className="type-h2">{nameOf(shown)}</h2>
            <p className="type-muted">
              {shown.admin ? "They're an admin, like you: they can invite people, take them out and rename the group." : "An admin can invite people, take them out and rename the group. It lets nobody into a campaign they're not in."}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await setAdminApi(chat.id, shown.did, !shown.admin);
                    onChanged();
                  }).then(() => setOpen(null))
                }
              >
                {shown.admin ? "Stop them being an admin" : "Make them an admin"}
              </Button>
              <Button look="danger" disabled={busy} onClick={() => setOpen({ is: "leave", did: shown.did, name: nameOf(shown) })}>
                Remove from the group
              </Button>
              <Button look="quiet" onClick={() => setOpen(null)}>
                Close
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {open?.is === "leave" && (
        <LeaveDialog
          from={{ chatId: chat.id }}
          name={chat.name}
          did={open.did}
          {...(open.name ? { removing: open.name } : {})}
          onClose={() => setOpen(null)}
          onDone={() => {
            if (open.did === did) return onGone();
            // The link on screen stopped working with them.
            setInvite(null);
            setCopied(false);
            setOpen(null);
            onChanged();
          }}
        />
      )}
    </Page>
  );
}

/** Joining a campaign here: who they're bringing, which to begin with is who they came as. */
function JoinDialog({ did, campaign, cameAs, onClose, onJoined }: { did: string; campaign: Campaign; cameAs: string | undefined; onClose: () => void; onJoined: (to: Joined) => void }) {
  const [mine, setMine] = useState<OwnCharacter[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMyCharacters(did).then(
      (found) => {
        if (!cancelled) setMine(found);
      },
      (err) => {
        if (!cancelled) setError(messageOf(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [did]);
  const chosen = mine?.find((c) => c.id === (picked ?? cameAs)) ?? mine?.[0];

  const join = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      onJoined(await joinFromGroupApi(campaign.id, chosen.id));
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  const title = `Join ${campaign.title}`;
  return (
    <Dialog label={title} className="w-dialog" onClose={onClose}>
      <div className="sheet">
        <h2 className="type-h2">{title}</h2>
        <p className="type-muted">It plays from its own copy of your character, so your sheet stays as it is. Its DM can hear every answer you record there.</p>
        {mine === null && !error && <p className="type-small">Finding your characters…</p>}
        {mine && mine.length > 0 && <WhoToBring mine={mine} chosen={chosen?.id ?? null} onChoose={setPicked} />}
        {mine?.length === 0 && <p>You need a character first. Make one, then come back here.</p>}
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          {mine?.length === 0 ? (
            <Button href={path.characters}>Make a character</Button>
          ) : (
            <Button disabled={!chosen || busy} onClick={() => void join()}>
              {busy ? "Joining…" : chosen ? `Join as ${chosen.profile.displayName}` : "Join"}
            </Button>
          )}
          <Button look="quiet" disabled={busy} onClick={onClose}>
            Not now
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function RenameDialog({ chat, onClose, onDone }: { chat: ChatSummary; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(chat.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await renameChatApi(chat.id, name.trim());
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };
  return (
    <Dialog label="Rename this group" className="w-dialog" onClose={onClose}>
      <form
        className="sheet"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2 className="type-h2">Rename this group</h2>
        <Field label="Name">{(control) => <input {...control} className="field" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />}</Field>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? "One moment…" : "Save"}
          </Button>
          <Button look="quiet" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Making sure, before something that can't be taken back. */
function Ask({ title, body, yes, no, act, onClose, onDone }: { title: string; body: string; yes: string; no: string; act: () => Promise<void>; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await act();
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };
  return (
    <Dialog label={title} className="w-dialog" onClose={onClose}>
      <div className="sheet">
        <h2 className="type-h2">{title}</h2>
        <p className="type-muted">{body}</p>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          {/* The safe choice takes focus, so a second tap or Enter doesn't delete anything. */}
          <Button autoFocus disabled={busy} onClick={onClose}>
            {no}
          </Button>
          <Button look="danger" disabled={busy} onClick={() => void go()}>
            {busy ? "One moment…" : yes}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
