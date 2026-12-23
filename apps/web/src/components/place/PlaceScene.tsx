import { Button } from "@bardcast/app-kit";
import { color, placeScene as paint, voiceColor } from "@bardcast/brand";
import { PLACE_VIEW, placeTemplate, type PlaceTemplateId, type Point, type RpgActorSpriteView } from "@bardcast/domain";
import { useEffect, useState, type ReactNode } from "react";
import { RpgActorSprite } from "../RpgActorSprite.js";
import { Figure } from "./Figure.js";
import { PIECES, SETTINGS } from "./pieces.js";

export interface SceneCharacter {
  id: string;
  name: string;
  hue: number;
  isMe: boolean;
  sprite?: RpgActorSpriteView | undefined;
  /** Which of `placeScene.looks` they wear, when it isn't their place in the party. */
  look?: number;
}

/** Something to do at a spot. */
export interface SceneMarker {
  spot: string;
  done: boolean;
  selected: boolean;
}

/** Matches `.bc-walker` in index.css. */
const WALK_MS = 700;
const { width, height } = PLACE_VIEW;
const at = ({ x, y }: Point) => ({ left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` });

/** Holds something drawn around its foot. Whatever stands nearer the front covers what's behind it. */
function Standing({ foot, flat, walker, children }: { foot: Point; flat?: boolean; walker?: boolean; children: ReactNode }) {
  return (
    <svg
      aria-hidden
      className={walker ? "bc-walker" : undefined}
      viewBox="0 0 1 1"
      style={{
        position: "absolute",
        ...at(foot),
        width: `${100 / width}%`,
        aspectRatio: "1",
        overflow: "visible",
        zIndex: flat ? 0 : Math.round(foot.y),
        pointerEvents: "none",
      }}
    >
      {children}
    </svg>
  );
}

/**
 * Any place, drawn from its template: the setting, its pieces, the party, and a
 * marker at each spot where there's something to do. Your character walks to the
 * one you pick.
 */
export function PlaceScene({
  template: id,
  characters,
  markers,
  onPick,
  disabled = false,
}: {
  template: PlaceTemplateId;
  characters: SceneCharacter[];
  markers: SceneMarker[];
  onPick: (spot: string) => void;
  /** While something is being recorded, so a stray tap can't lose it. */
  disabled?: boolean;
}) {
  const template = placeTemplate(id);
  const Setting = SETTINGS[template.setting];
  const goal = template.spots.find((s) => markers.some((m) => m.selected && m.spot === s.id))?.stand;
  const walking = useWalking(goal);

  return (
    <div style={{ position: "relative", width: "100%", aspectRatio: `${width} / ${height}`, overflow: "hidden", isolation: "isolate" }}>
      <svg aria-hidden viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        <Setting width={width} height={height} />
      </svg>

      {template.pieces.map(({ piece, x, y }, i) => {
        const Piece = PIECES[piece];
        return (
          <Standing key={i} foot={{ x, y }} flat={piece === "rug"}>
            <Piece seed={i} />
          </Standing>
        );
      })}

      {characters.map((c, i) => {
        const home = template.standing[i % template.standing.length]!;
        const foot = c.isMe && goal ? goal : home;
        const moving = c.isMe && walking;
        return c.sprite ? (
          <span
            key={c.id}
            aria-hidden
            className={c.isMe ? "bc-walker" : undefined}
            style={{ position: "absolute", ...at(foot), zIndex: Math.round(foot.y), transform: "translate(-50%, -100%)", lineHeight: 0, pointerEvents: "none" }}
          >
            <RpgActorSprite sprite={c.sprite} size={68} walking={moving} alt="" />
          </span>
        ) : (
          <Standing key={c.id} foot={foot} walker={c.isMe}>
            <Figure look={c.look ?? i} cloak={voiceColor(c.hue)} edge={c.isMe ? paint.cutout.me : paint.cutout.party} walking={moving} />
          </Standing>
        );
      })}

      {/* The dark at the edges, over everything but the markers. */}
      <div aria-hidden style={{ position: "absolute", inset: 0, zIndex: height + 1, pointerEvents: "none", background: `radial-gradient(ellipse at 50% 45%, transparent 55%, ${paint.dusk} 115%)` }} />

      {template.spots.map((spot) => {
        const marker = markers.find((m) => m.spot === spot.id);
        if (!marker) return null;
        return (
          <Button
            key={spot.id}
            look="bare"
            aria-label={`${spot.label}${marker.done ? ", answered" : ""}`}
            aria-pressed={marker.selected}
            disabled={disabled}
            onClick={() => onPick(spot.id)}
            style={{
              position: "absolute",
              ...at(spot),
              transform: "translate(-50%, -50%)",
              zIndex: height + 2,
              width: 48,
              height: 48,
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "pointer",
            }}
          >
            <svg aria-hidden viewBox="0 0 48 48" width={48} height={48} style={{ display: "block" }}>
              <g transform="translate(4 4) scale(0.4)">
                <polygon
                  points="25,6 75,6 100,50 75,94 25,94 0,50"
                  fill={marker.selected ? color.ink : marker.done ? color.feltLine : color.vellum}
                  stroke={marker.selected ? color.vellum : color.felt}
                  strokeWidth={marker.selected ? 7 : 5}
                  strokeLinejoin="round"
                />
              </g>
              {marker.done ? (
                <path d="M17 24.500l5 5l9 -10" fill="none" stroke={color.moss} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              ) : (
                <path d="M16 17h16v11h-8l-5 5v-5h-3z" fill={marker.selected ? color.vellum : color.ink} />
              )}
            </svg>
          </Button>
        );
      })}
    </div>
  );
}

/** True while your character is on the way somewhere new. Never for people who've asked for less motion. */
function useWalking(goal: Point | undefined): boolean {
  const [arrived, setArrived] = useState(goal);
  useEffect(() => {
    if (arrived === goal) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setArrived(goal), still ? 0 : WALK_MS);
    return () => window.clearTimeout(timer);
  }, [arrived, goal]);
  return arrived !== goal;
}
