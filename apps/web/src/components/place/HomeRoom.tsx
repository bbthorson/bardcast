import { Button } from "@bardcast/app-kit";
import { color, font, shadow } from "@bardcast/brand";
import type { PlacedPiece, Point } from "@bardcast/domain";
import type { CSSProperties, ReactNode } from "react";
import { useMayHost } from "../../hosting.js";
import { path } from "../../routes.js";
import { Badge } from "../SideMenu.js";
import { Person, Scene, type SceneCharacter } from "./PlaceScene.js";

const WIDTH = 390;
/** Shorter than a campaign's room, so what needs you is still on the first screen under it. */
const HEIGHT = 280;

const pieces = (open: boolean): PlacedPiece[] => [
  { piece: "shelf", x: 62, y: 74 },
  { piece: "board", x: 194, y: 112 },
  { piece: open ? "doorway" : "door", x: 271, y: 122 },
  { piece: "fireplace", x: 344, y: 122 },
  // A figure's looks go by its place in this list: the Keeper, then the innkeeper.
  { piece: "figure", x: 346, y: 200 },
  { piece: "figure", x: 88, y: 138 },
  { piece: "hearth", x: 344, y: 126 },
  { piece: "bar", x: 60, y: 160 },
  { piece: "book", x: 316, y: 204 },
];
/** You first, then whoever you know. It holds no more than this, so nobody stands in front of you. */
const FLOOR: Point[] = [
  { x: 194, y: 236 },
  { x: 140, y: 222 },
  { x: 248, y: 226 },
  { x: 106, y: 250 },
  { x: 282, y: 256 },
];
const BAR: Point[] = [{ x: 34, y: 188 }, { x: 92, y: 188 }];
const CORNER: Point = { x: 32, y: 272 };

/** Part of the room you can press: how far across and down it starts, and its size. */
type Area = readonly [x: number, y: number, width: number, height: number];
/** Its name is on the front of the bar, or under whoever's standing at it. */
const barArea = (someone: boolean): Area => [0, 50, 134, someone ? 156 : 110];
const CORNER_AREA: Area = [0, 214, 118, 64];
const DOOR_AREA: Area = [238, 34, 64, 124];
const KEEPER_AREA: Area = [304, 30, 84, 196];
const JOIN_AREA: Area = [150, 48, 42, 58];
const HOST_AREA: Area = [196, 48, 42, 58];

/**
 * Home: a tavern where the people and places lead somewhere. Everywhere it goes,
 * the menu or your seal goes too.
 */
export function HomeRoom({
  party,
  atBar,
  unfinished,
  campaigns,
  waiting,
}: {
  /** You, if you're anyone yet, and the party you're in with. */
  party: SceneCharacter[];
  /** Your other characters. */
  atBar: SceneCharacter[];
  /** A character you're part way through making. */
  unfinished: string | null;
  /** The ids of the campaigns you're in. */
  campaigns: string[];
  /** Something's waiting in one of them. */
  waiting: boolean;
}) {
  const mayHost = useMayHost();
  const floor = [...party].sort((a, b) => Number(b.isMe) - Number(a.isMe)).slice(0, FLOOR.length);
  // The best place on the floor is yours, even while nobody's standing in it.
  const first = floor[0]?.isMe || floor.length === FLOOR.length ? 0 : 1;
  return (
    <nav aria-label="Around the tavern">
      <Scene setting="indoor" width={WIDTH} height={HEIGHT} pieces={pieces(campaigns.length > 0)}>
        {atBar.slice(0, BAR.length).map((c, i) => (
          <Person key={c.id} character={c} foot={BAR[i]!} look={c.look ?? i + 1} />
        ))}
        {floor.map((c, i) => (
          <Person key={c.id} character={c} foot={FLOOR[i + first]!} look={c.look ?? i} />
        ))}
        {unfinished && <Person character={{ id: unfinished, name: "", hue: 0, isMe: false, look: "ghost" }} foot={CORNER} look="ghost" />}

        <Spot area={barArea(atBar.length > 0)} href={path.characters}>
          Characters
        </Spot>
        <Spot area={JOIN_AREA} href={path.join} card>
          Join
        </Spot>
        {mayHost && (
          <Spot area={HOST_AREA} href={path.create} card>
            Host
          </Spot>
        )}
        <Spot area={DOOR_AREA} href={campaigns.length === 1 ? path.campaign(campaigns[0]!) : path.campaigns} badge={waiting}>
          {campaigns.length === 1 ? "Campaign" : "Campaigns"}
        </Spot>
        <Spot area={KEEPER_AREA} href={path.you}>
          You
        </Spot>
        {unfinished && (
          <Spot area={CORNER_AREA} href={path.creation(unfinished)} style={{ alignItems: "flex-end" }}>
            Unfinished
          </Spot>
        )}
      </Scene>
    </nav>
  );
}

/** Somewhere to go: the whole area is the link, with its name at the foot. A `card` is pinned to the board. */
function Spot({ area: [x, y, width, height], href, card = false, badge = false, style, children }: { area: Area; href: string; card?: boolean; badge?: boolean; style?: CSSProperties; children: ReactNode }) {
  const label: CSSProperties = { position: "relative", whiteSpace: "nowrap", background: color.vellum, color: color.ink, fontFamily: font.ui, fontSize: 13, fontWeight: 600, lineHeight: "18px", textShadow: "none" };
  return (
    <Button
      look="bare"
      href={href}
      style={{
        position: "absolute",
        left: `${(x / WIDTH) * 100}%`,
        top: `${(y / HEIGHT) * 100}%`,
        width: `${(width / WIDTH) * 100}%`,
        height: `${(height / HEIGHT) * 100}%`,
        zIndex: HEIGHT + 2,
        display: "flex",
        flexDirection: "column",
        justifyContent: card ? "stretch" : "flex-end",
        alignItems: "center",
        ...style,
      }}
    >
      <span style={{ ...label, ...(card ? { flex: 1, alignSelf: "stretch", display: "grid", placeItems: "center" } : { padding: "1px 8px", borderRadius: 4, boxShadow: shadow.sheet }) }}>
        {children}
        {badge && <Badge style={{ position: "absolute", top: -4, right: -4 }} />}
      </span>
    </Button>
  );
}
