import { Button, Page, RowLink, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import { Lantern } from "../components/Lantern.js";
import { campaign } from "../fixtures/gawain.js";
import { useMayHost } from "../hosting.js";
import { path } from "../routes.js";
import { whereYouAre, type Table } from "../tables.js";
import { LoadFailed, styles } from "../ui.js";

/** Out of the tavern door: a lantern on the road for each campaign you're in, lit where something's waiting. */
export function Campaigns({ tables, waiting, loading, failed, onRetry }: { tables: Table[]; waiting: ReadonlySet<string>; loading: boolean; failed: boolean; onRetry: () => void }) {
  const mayHost = useMayHost();
  const none = !loading && !failed && tables.length === 0;
  return (
    <Page
      eyebrow="Out the door"
      title={none ? "Nobody's come for you yet" : "Your campaigns"}
      lede={none ? `When a DM sends you an invite, open it and you're in.${mayHost ? " Or host a campaign and be the DM yourself." : ""}` : undefined}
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
          {mayHost && (
            <Button look="paper" href={path.create}>
              {voice.host}
            </Button>
          )}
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
