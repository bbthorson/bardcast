import { Button, text } from "@bardcast/app-kit";
import { SRD_ATTRIBUTION } from "@bardcast/srd/source";
import type { CSSProperties } from "react";

const LINKS = /(https:\/\/[^\s,]+[^\s,.])/;

/** The credit CC-BY-4.0 asks for, word for word, with its addresses as links. Goes wherever SRD material is shown. */
export function SrdCredit({ style }: { style?: CSSProperties }) {
  return (
    <p style={{ ...text.small, fontSize: 12, overflowWrap: "anywhere", ...style }}>
      {SRD_ATTRIBUTION.split(LINKS).map((part) =>
        LINKS.test(part) ? (
          <Button key={part} look="link" href={part} target="_blank" rel="noreferrer">
            {part}
          </Button>
        ) : (
          part
        ),
      )}
    </p>
  );
}
