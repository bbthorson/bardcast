/** What Antiphony tells us as it happens, instead of us asking over and over. */
export interface AntiphonyEvents {
  /** Ask to be told. Asking again changes nothing. */
  subscribe(): Promise<void>;
  /**
   * Read a delivery. `forged` if it isn't really from Antiphony, about us, just
   * now. `other` for news we have no use for. `body` must be exactly what arrived.
   */
  read(body: ArrayBuffer, signature: string | undefined): Promise<AntiphonyNews>;
}

/** `heard`: Antiphony has finished with a recording's words, whether or not it could make them out. */
export type AntiphonyNews = { kind: "heard"; uri: string } | { kind: "other" } | { kind: "forged" };
