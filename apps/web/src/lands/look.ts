import { FIRST_LAND, type LandId } from "@bardcast/domain";
import { createContext, useContext, type ComponentType } from "react";
import { Clearing, PassingRoad, WoodsBackdrop } from "./forest.js";

/** What a land draws (docs/lands.md). Its colours are in the brand's theme.css, and its words in the domain's `LANDS`. */
interface LandLook {
  /** Behind every page. */
  Behind: ComponentType;
  /** What goes by behind the chat on the path: `walked` only ever goes up, and moving there takes `ms`. */
  GoingBy: ComponentType<{ walked: number; ms: number }>;
  /** Behind everything in a place that's out in the open. */
  Outdoors: ComponentType<{ width: number; height: number }>;
}

const LOOKS: Record<LandId, LandLook> = {
  forest: { Behind: WoodsBackdrop, GoingBy: PassingRoad, Outdoors: Clearing },
};

const Land = createContext<LandId>(FIRST_LAND);
/** Which land what's inside is in. Only `App` says. */
export const InLand = Land.Provider;

/** This land's drawings. A screen asks for what it needs, never which land it's in. */
export const useLook = (): LandLook => LOOKS[useContext(Land)];
