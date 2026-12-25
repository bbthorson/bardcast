let playing: HTMLAudioElement | null = null;

/** Play this and stop whatever else was: a chapter and a voice note mustn't talk over each other. */
export function playAlone(el: HTMLAudioElement): Promise<void> {
  if (playing !== el) playing?.pause();
  playing = el;
  return el.play();
}

/** Quiet, so nothing playing gets into a recording. */
export function hush(): void {
  playing?.pause();
}
