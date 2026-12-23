import { createContext, useContext } from "react";

/** Whether they may host a campaign. Undefined until we know. */
export const MayHost = createContext<boolean | undefined>(undefined);

/** Offer hosting only to someone who can: nobody should follow a button to be told no. */
export const useMayHost = (): boolean => useContext(MayHost) === true;
