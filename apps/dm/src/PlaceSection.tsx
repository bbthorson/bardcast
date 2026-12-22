import { color } from "@bardcast/brand";
import { MAX_MOMENTS, placeTemplate, withoutOwnMoment, type HeardBy, type Moment, type Place } from "@bardcast/domain";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { placeApi, type CampaignDetail, type MomentDraft } from "./api.js";
import { styles } from "./styles.js";

/**
 * The place the party is in (docs/places.md): Bardcast suggests things to do,
 * and nothing reaches a player until the DM keeps it and opens the doors.
 * Everything here reads from the place's template, so it's the same for any place.
 */
export function PlaceSection({ campaignId, party, onOpened }: { campaignId: string; party: CampaignDetail["party"]; onOpened: () => void }) {
  const [place, setPlace] = useState<Place | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** What's happening now, so only one change runs at a time. */
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Leaving a field saves it, often by pressing a button. The button's own work waits for that save. */
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  /** The moment being written: its id, or "new". */
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    placeApi.load(campaignId).then(
      (loaded) => {
        if (cancelled) return;
        setPlace(loaded);
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [campaignId, attempt]);

  if (!place) {
    return failed ? (
      <section style={styles.section}>
        <p style={{ ...styles.muted, margin: "0 0 10px" }}>We couldn't load where the party is.</p>
        <button type="button" style={styles.btnSmall} onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </section>
    ) : null;
  }

  async function run(what: string, change: () => Promise<Place>): Promise<boolean> {
    setBusy(what);
    setError(null);
    try {
      await saving.current;
      setPlace(await change());
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't go through. Try again.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  const template = placeTemplate(place.template);
  const nameOf = (id: string) => party.find((p) => p.id === id || p.player === id)?.profile?.displayName ?? "a new player";
  const kept = place.moments.filter((m) => m.status === "kept");
  const waiting = kept.filter((m) => !m.promptUri);
  const missing = place.openedAt ? [] : withoutOwnMoment({ moments: kept }, party).map(nameOf);
  const full = place.moments.length >= MAX_MOMENTS;
  const canOpen = waiting.length > 0 && missing.length === 0;

  const describe = (field: "name" | "aim", value: string) => {
    const next = value.trim();
    if (next === (place[field] ?? "") || (field === "name" && !next)) return;
    saving.current = saving.current
      .then(() => placeApi.describe(campaignId, { [field]: next }))
      .then(setPlace, () => setError(`We couldn't save ${field === "name" ? "the name" : "what you want from it"}. Try again.`));
  };

  return (
    <section style={styles.section}>
      <div style={styles.sectionHeader}>
        <div style={{ flex: "1 1 320px" }}>
          <h2 style={styles.h2}>{place.name}</h2>
          <p style={{ ...styles.muted, margin: 0 }}>
            {place.openedAt
              ? "The doors are open. Add more whenever you like: players see only what you put in."
              : "Where your party is before the next chapter. Keep the moments you like, then open the doors. Players see nothing until you do."}
          </p>
        </div>
        <button
          type="button"
          style={{ ...styles.btnSecondary, opacity: busy !== null || full ? 0.5 : 1 }}
          disabled={busy !== null || full}
          onClick={() => void run("draft", () => placeApi.draft(campaignId))}
        >
          {busy === "draft" ? "Thinking…" : place.moments.length === 0 ? "Suggest moments" : "Suggest more"}
        </button>
      </div>

      <div style={styles.formRow}>
        <div style={{ flex: "1 1 180px", display: "flex", flexDirection: "column", gap: 6 }}>
          <label htmlFor="place-name" style={styles.label}>What it's called</label>
          <input id="place-name" key={place.name} defaultValue={place.name} maxLength={80} onBlur={(e) => describe("name", e.target.value)} style={styles.input} />
        </div>
        <div style={{ flex: "3 1 280px", display: "flex", flexDirection: "column", gap: 6 }}>
          <label htmlFor="place-aim" style={styles.label}>What you want from it (only you see this)</label>
          <input
            id="place-aim"
            defaultValue={place.aim ?? ""}
            maxLength={500}
            placeholder="They should leave knowing someone is following them."
            onBlur={(e) => describe("aim", e.target.value)}
            style={styles.input}
          />
        </div>
      </div>

      {place.moments.length > 0 && (
        <ul style={{ listStyle: "none", margin: "1.25rem 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {place.moments.map((m) => (
            <li key={m.id} style={{ ...styles.promptItem, ...(m.status === "kept" ? { borderColor: color.moss } : {}) }}>
              {editing === m.id ? (
                <MomentForm
                  moment={m}
                  template={template}
                  party={party}
                  nameOf={nameOf}
                  busy={busy !== null}
                  onCancel={() => setEditing(null)}
                  onSave={async (draft) => {
                    if (await run(m.id, () => placeApi.change(campaignId, m.id, { ...draft, status: "kept" }))) setEditing(null);
                  }}
                />
              ) : (
                <>
                  <p style={{ ...styles.muted, margin: 0 }}>
                    {template.spots.find((s) => s.id === m.spot)?.label ?? "Somewhere"} · for {m.audience.length > 0 ? m.audience.map(nameOf).join(" and ") : "everyone"} ·{" "}
                    {m.heardBy === "dm" ? "only you will hear" : "the party will hear"}
                  </p>
                  {m.scene && <p style={{ margin: "6px 0 0", fontSize: "0.9rem" }}>{m.scene}</p>}
                  <p style={{ margin: "6px 0 0", fontWeight: 500 }}>{m.title}</p>
                  {m.promptUri ? (
                    <p style={{ ...styles.muted, margin: "8px 0 0", color: color.moss }}>Players can see this one.</p>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                      <button
                        type="button"
                        style={styles.btnSmall}
                        disabled={busy !== null}
                        aria-pressed={m.status === "kept"}
                        onClick={() => void run(m.id, () => placeApi.change(campaignId, m.id, { status: m.status === "kept" ? "draft" : "kept" }))}
                      >
                        {m.status === "kept" ? "Kept ✓" : "Keep"}
                      </button>
                      <button type="button" style={styles.btnSmall} disabled={busy !== null} onClick={() => setEditing(m.id)}>
                        Change
                      </button>
                      <button type="button" style={styles.btnSmall} disabled={busy !== null} onClick={() => void run(`swap ${m.id}`, () => placeApi.swap(campaignId, m.id))}>
                        {busy === `swap ${m.id}` ? "Thinking…" : "Try another"}
                      </button>
                      <button type="button" style={styles.btnSmall} disabled={busy !== null} onClick={() => void run(m.id, () => placeApi.remove(campaignId, m.id))}>
                        Take out
                      </button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing === "new" ? (
        <div style={{ ...styles.promptItem, marginTop: 10 }}>
          <MomentForm
            template={template}
            party={party}
            nameOf={nameOf}
            busy={busy !== null}
            onCancel={() => setEditing(null)}
            onSave={async (draft) => {
              if (await run("add", () => placeApi.add(campaignId, draft))) setEditing(null);
            }}
          />
        </div>
      ) : (
        !full && (
          <button type="button" style={{ ...styles.btnSmall, marginTop: 14 }} onClick={() => setEditing("new")}>
            Write one yourself
          </button>
        )
      )}

      {error && (
        <p role="alert" style={{ color: color.hearthSoft, fontSize: "0.9rem", margin: "14px 0 0" }}>
          {error}
        </p>
      )}

      {(!place.openedAt || waiting.length > 0) && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, marginTop: 18 }}>
          <button
            type="button"
            style={{ ...styles.btnSecondary, fontWeight: 600, opacity: busy !== null || !canOpen ? 0.5 : 1 }}
            disabled={busy !== null || !canOpen}
            onClick={() => void run("open", () => placeApi.open(campaignId)).then((ok) => ok && onOpened())}
          >
            {busy === "open" ? "Opening…" : place.openedAt ? `Put in ${waiting.length === 1 ? "one more" : `${waiting.length} more`}` : "Open the doors"}
          </button>
          <span style={styles.muted}>
            {missing.length > 0
              ? `Keep something just for ${missing.join(" and ")} first.`
              : waiting.length === 0
                ? "Keep at least one moment first."
                : "Players get one alert, and can't be asked something different afterwards."}
          </span>
        </div>
      )}
    </section>
  );
}

function MomentForm({
  moment,
  template,
  party,
  nameOf,
  busy,
  onSave,
  onCancel,
}: {
  moment?: Moment;
  template: ReturnType<typeof placeTemplate>;
  party: CampaignDetail["party"];
  nameOf: (id: string) => string;
  busy: boolean;
  onSave: (draft: MomentDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const first = template.spots[0]!;
  const [title, setTitle] = useState(moment?.title ?? "");
  const [scene, setScene] = useState(moment?.scene ?? "");
  const [spot, setSpot] = useState(moment?.spot ?? first.id);
  const [audience, setAudience] = useState<string[]>(moment?.audience ?? []);
  const [heardBy, setHeardBy] = useState(moment?.heardBy ?? first.heardBy ?? "party");
  const field = { flex: "1 1 160px", display: "flex", flexDirection: "column", gap: 6 } as const;

  function submit(e: FormEvent) {
    e.preventDefault();
    void onSave({ title: title.trim(), scene: scene.trim(), spot, audience, heardBy });
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...field, flex: "none" }}>
        <label htmlFor="moment-scene" style={styles.label}>What they find (optional)</label>
        <textarea id="moment-scene" rows={2} maxLength={3000} value={scene} onChange={(e) => setScene(e.target.value)} style={styles.textarea} />
      </div>
      <div style={{ ...field, flex: "none" }}>
        <label htmlFor="moment-title" style={styles.label}>What you ask them</label>
        <input id="moment-title" required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} style={styles.input} />
      </div>
      <div style={styles.formRow}>
        <div style={field}>
          <label htmlFor="moment-spot" style={styles.label}>Where</label>
          <select
            id="moment-spot"
            value={spot}
            onChange={(e) => {
              setSpot(e.target.value);
              // Some spots are for private words. Follow the spot until the DM has said otherwise for this moment.
              if (!moment) setHeardBy(template.spots.find((s) => s.id === e.target.value)?.heardBy ?? "party");
            }}
            style={styles.select}
          >
            {template.spots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div style={field}>
          <label htmlFor="moment-audience" style={styles.label}>Who it's for</label>
          <select id="moment-audience" value={audience.join(" ")} onChange={(e) => setAudience(e.target.value ? e.target.value.split(" ") : [])} style={styles.select}>
            <option value="">Everyone</option>
            {audience.length > 1 && <option value={audience.join(" ")}>{audience.map(nameOf).join(" and ")}</option>}
            {party.map((p) => (
              <option key={p.id} value={audience.length === 1 && audience[0] === p.player ? p.player : p.id}>
                {nameOf(p.id)}
              </option>
            ))}
          </select>
        </div>
        <div style={field}>
          <label htmlFor="moment-heard-by" style={styles.label}>Who can hear the answer</label>
          <select id="moment-heard-by" value={heardBy} onChange={(e) => setHeardBy(e.target.value as HeardBy)} style={styles.select}>
            <option value="party">The whole party</option>
            <option value="dm">Only me</option>
          </select>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="submit" style={styles.btnSmall} disabled={busy || !title.trim()}>
          Keep it
        </button>
        <button type="button" style={styles.btnSmall} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
