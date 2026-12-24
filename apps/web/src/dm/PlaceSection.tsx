import { Button, Field, Notice } from "@bardcast/app-kit";
import { MAX_MOMENTS, placeTemplate, withoutOwnMoment, type CampaignDetail, type HeardBy, type Moment, type Place } from "@bardcast/domain";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { placeApi, type MomentDraft } from "./api.js";
import { LoadFailed } from "../ui.js";
import { memberName } from "../names.js";
import { Panel } from "./Panel.js";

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
      <div className="mt-6">
        <LoadFailed what="where the party is" onRetry={() => setAttempt((n) => n + 1)} />
      </div>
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
  const nameOf = (id: string) => memberName(party.find((p) => p.id === id || p.player === id));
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
    <Panel
      title={place.name}
      note={
        place.openedAt
          ? "The doors are open. Add more whenever you like: players see only what you put in."
          : "Where your party is before the next chapter. Keep the moments you like, then open the doors. Players see nothing until you do."
      }
      aside={
        <Button disabled={busy !== null || full} onClick={() => void run("draft", () => placeApi.draft(campaignId))}>
          {busy === "draft" ? "Thinking…" : place.moments.length === 0 ? "Suggest moments" : "Suggest more"}
        </Button>
      }
    >
      <div className="flex flex-wrap gap-4">
        <Field label="What it's called" className="grow basis-45">
          {(control) => <input {...control} key={place.name} defaultValue={place.name} maxLength={80} onBlur={(e) => describe("name", e.target.value)} className="field-dense" />}
        </Field>
        <Field label="What you want from it (only you see this)" className="grow-3 basis-70">
          {(control) => <input
            {...control}
            defaultValue={place.aim ?? ""}
            maxLength={500}
            placeholder="They should leave knowing someone is following them."
            onBlur={(e) => describe("aim", e.target.value)}
            className="field-dense"
          />}
        </Field>
      </div>

      {place.moments.length > 0 && (
        <ul className="mt-5 flex list-none flex-col gap-2.5">
          {place.moments.map((m) => (
            <li key={m.id} className={`well ${m.status === "kept" ? "border-on-good" : ""}`}>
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
                  <p className="type-muted">
                    {template.spots.find((s) => s.id === m.spot)?.label ?? "Somewhere"} · for {m.audience.length > 0 ? m.audience.map(nameOf).join(" and ") : "everyone"} ·{" "}
                    {m.heardBy === "dm" ? "only you will hear" : "the party will hear"}
                  </p>
                  {m.scene && <p className="mt-1.5 text-button-small">{m.scene}</p>}
                  <p className="mt-1.5 font-medium">{m.title}</p>
                  {m.promptUri ? (
                    <p className="type-muted mt-2 text-on-good">Players can see this one.</p>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <Button look="tiny"
                        disabled={busy !== null}
                        aria-pressed={m.status === "kept"}
                        onClick={() => void run(m.id, () => placeApi.change(campaignId, m.id, { status: m.status === "kept" ? "draft" : "kept" }))}
                      >
                        {m.status === "kept" ? "Kept ✓" : "Keep"}
                      </Button>
                      <Button look="tinyQuiet" disabled={busy !== null} onClick={() => setEditing(m.id)}>
                        Change
                      </Button>
                      <Button look="tinyQuiet" disabled={busy !== null} onClick={() => void run(`swap ${m.id}`, () => placeApi.swap(campaignId, m.id))}>
                        {busy === `swap ${m.id}` ? "Thinking…" : "Try another"}
                      </Button>
                      <Button look="tinyQuiet" disabled={busy !== null} onClick={() => void run(m.id, () => placeApi.remove(campaignId, m.id))}>
                        Take out
                      </Button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing === "new" ? (
        <div className="well mt-2.5">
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
          <Button look="tiny" className="mt-3.5" onClick={() => setEditing("new")}>
            Write one yourself
          </Button>
        )
      )}

      {error && (
        <Notice tone="bad" className="mt-3.5">
          {error}
        </Notice>
      )}

      {(!place.openedAt || waiting.length > 0) && (
        <div className="mt-4.5 flex flex-wrap items-center gap-3.5">
          <Button
            disabled={busy !== null || !canOpen}
            onClick={() => void run("open", () => placeApi.open(campaignId)).then((ok) => ok && onOpened())}
          >
            {busy === "open" ? "Opening…" : place.openedAt ? `Put in ${waiting.length === 1 ? "one more" : `${waiting.length} more`}` : "Open the doors"}
          </Button>
          <span className="type-muted">
            {missing.length > 0
              ? `Keep something just for ${missing.join(" and ")} first.`
              : waiting.length === 0
                ? "Keep at least one moment first."
                : "Players get one alert, and can't be asked something different afterwards."}
          </span>
        </div>
      )}
    </Panel>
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
  const third = "grow basis-40";

  function submit(e: FormEvent) {
    e.preventDefault();
    void onSave({ title: title.trim(), scene: scene.trim(), spot, audience, heardBy });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5">
      <Field label="What they find" optional>
        {(control) => <textarea {...control} rows={2} maxLength={3000} value={scene} onChange={(e) => setScene(e.target.value)} className="field-dense field-tall" />}
      </Field>
      <Field label="What you ask them">
        {(control) => <input {...control} required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} className="field-dense" />}
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field label="Where" className={third}>
          {(control) => <select
            {...control}
            value={spot}
            onChange={(e) => {
              setSpot(e.target.value);
              // Some spots are for private words. Follow the spot until the DM has said otherwise for this moment.
              if (!moment) setHeardBy(template.spots.find((s) => s.id === e.target.value)?.heardBy ?? "party");
            }}
            className="field-dense"
          >
            {template.spots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>}
        </Field>
        <Field label="Who it's for" className={third}>
          {(control) => <select {...control} value={audience.join(" ")} onChange={(e) => setAudience(e.target.value ? e.target.value.split(" ") : [])} className="field-dense">
            <option value="">Everyone</option>
            {audience.length > 1 && <option value={audience.join(" ")}>{audience.map(nameOf).join(" and ")}</option>}
            {party.map((p) => (
              <option key={p.id} value={audience.length === 1 && audience[0] === p.player ? p.player : p.id}>
                {nameOf(p.id)}
              </option>
            ))}
          </select>}
        </Field>
        <Field label="Who can hear the answer" className={third}>
          {(control) => <select {...control} value={heardBy} onChange={(e) => setHeardBy(e.target.value as HeardBy)} className="field-dense">
            <option value="party">The whole party</option>
            <option value="dm">Only me</option>
          </select>}
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" look="tiny" disabled={busy || !title.trim()}>
          Keep it
        </Button>
        <Button look="tinyQuiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
