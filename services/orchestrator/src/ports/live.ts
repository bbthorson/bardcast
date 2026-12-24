/**
 * Something several of us work on at once, while somebody watches: a character
 * being made is moved on by Antiphony's news, by the app checking back, and by
 * its player. Each is named by its id.
 */
export interface Live {
  /** Do this when nobody else is doing it to the same thing. */
  inTurn<T>(id: string, work: () => Promise<T>): Promise<T>;
  /** Tell whoever is watching to look again. It never says what changed: they ask, as themselves. */
  changed(id: string): Promise<void>;
}
