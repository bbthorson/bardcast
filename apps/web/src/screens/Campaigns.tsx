import { Button, Page, RowLink, Sheet } from "@bardcast/app-kit";
import { placeScene, scene, voice } from "@bardcast/brand";
import { campaign } from "../fixtures/gawain.js";
import { path } from "../routes.js";
import { whereYouAre, type Table } from "../tables.js";
import { LoadFailed, styles } from "../ui.js";

/** Out of the tavern door: a lantern on the road for each campaign you're in, lit where something's waiting. */
export function Campaigns({ tables, waiting, loading, failed, onRetry }: { tables: Table[]; waiting: ReadonlySet<string>; loading: boolean; failed: boolean; onRetry: () => void }) {
  const none = !loading && !failed && tables.length === 0;
  return (
    <Page
      eyebrow="Out the door"
      title={none ? "Nobody's come for you yet" : "Your campaigns"}
      lede={none ? "When a DM sends you an invite, open it and you're in. Or host a campaign and be the DM yourself." : undefined}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {loading && <p style={styles.muted}>Loading your campaigns…</p>}
        {failed && <LoadFailed what="your campaigns" onRetry={onRetry} />}
        {tables.map((t) => (
          <Sheet key={t.id} style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <Lantern lit={waiting.has(t.id)} />
            <RowLink href={path.campaign(t.id)} title={t.campaign.title} note={`${waiting.has(t.id) ? "Something's waiting · " : ""}${t.isDm ? "You're the DM · " : ""}${whereYouAre(t)}`} />
          </Sheet>
        ))}
        <div style={{ ...styles.row, marginTop: 8 }}>
          <Button look={none ? "candle" : "paper"} href={path.join}>
            Join with a code
          </Button>
          <Button look="paper" href={path.create}>
            {voice.host}
          </Button>
        </div>
        {none && (
          <p style={{ ...styles.muted, marginTop: 8 }}>
            Want to see one first?{" "}
            <Button look="link" href={path.campaign(campaign.id)}>
              Look round a sample campaign
            </Button>
          </p>
        )}
      </div>
    </Page>
  );
}

function Lantern({ lit }: { lit: boolean }) {
  return (
    <svg aria-hidden width={26} height={40} viewBox="0 0 26 40" style={{ flex: "none" }}>
      <path d="M8 9a5 6 0 0 1 10 0" fill="none" stroke={placeScene.wood.dark} strokeWidth={2} />
      <path d="M5 9h16v4H5zM4 33h18v4H4z" fill={placeScene.wood.dark} />
      <path d="M6 13h14v20H6z" fill={lit ? scene.ember : placeScene.glass} stroke={placeScene.wood.dark} strokeWidth={2} />
      {lit && <path d="M13 17c4 5 4 8 0 12c-4 -4 -4 -7 0 -12z" fill={scene.flame[1]} />}
    </svg>
  );
}
