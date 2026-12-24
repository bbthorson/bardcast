import { Button } from "@bardcast/app-kit";
import { SRD_ATTRIBUTION } from "@bardcast/srd/source";

const LINKS = /(https:\/\/[^\s,]+[^\s,.])/;

/** The credit CC-BY-4.0 asks for, word for word, with its addresses as links. Goes wherever SRD material is shown. */
export function SrdCredit({ className = "" }: { className?: string }) {
  return (
    <p className={`type-small text-meta wrap-anywhere ${className}`}>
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
