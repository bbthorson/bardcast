import { useCallback, useEffect, useRef, useState } from "react";

export interface Clip {
  /** Which clip is playing. */
  playing: string | null;
  /** Seconds in, and how long the clip is once that's known. */
  time: number;
  length: number;
  toggle: (src: string) => void;
  stop: () => void;
}

/** One sound at a time, only ever started by a press. `onDone` also runs if a clip won't play, so the story carries on. */
export function useClip(onDone: (src: string) => void): Clip {
  const audio = useRef<HTMLAudioElement | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  const [state, setState] = useState<{ playing: string | null; time: number; length: number }>({ playing: null, time: 0, length: 0 });

  const stop = useCallback(() => {
    if (!audio.current) return;
    audio.current.pause();
    audio.current = null;
    setState((s) => ({ ...s, playing: null }));
  }, []);
  useEffect(() => stop, [stop]);

  const toggle = useCallback(
    (src: string) => {
      const was = audio.current?.getAttribute("src");
      stop();
      if (was === src) return;
      const el = new Audio(src);
      audio.current = el;
      setState({ playing: src, time: 0, length: 0 });
      el.ontimeupdate = () => audio.current === el && setState({ playing: src, time: el.currentTime, length: el.duration || 0 });
      const finish = () => {
        if (audio.current !== el) return;
        stop();
        done.current(src);
      };
      el.onended = finish;
      el.play().catch(finish);
    },
    [stop],
  );

  return { ...state, toggle, stop };
}
