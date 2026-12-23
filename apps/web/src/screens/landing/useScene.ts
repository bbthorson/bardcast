import { useCallback, useEffect, useRef, useState } from "react";
import { lineAt, type Scene } from "./demo.js";

export interface Playing {
  /** The line being said, or -1 when nobody's speaking. */
  now: number;
  /** Whether the last scene played has finished, or been cut short. */
  over: boolean;
  play: (scene: Scene) => void;
  /** Stop, and count it as heard. */
  skip: () => void;
}

/**
 * Plays one scene at a time: its recording, or its words at the same pace if
 * there's no recording or it won't play. Starting another stops the last.
 */
export function useScene(still: boolean): Playing {
  const stop = useRef<() => void>(() => undefined);
  const [state, setState] = useState({ now: -1, over: false });
  useEffect(() => () => stop.current(), []);

  const skip = useCallback(() => {
    stop.current();
    setState({ now: -1, over: true });
  }, []);

  const play = useCallback(
    (scene: Scene) => {
      stop.current();
      let stopped = false;
      let timer: number | undefined;
      const audio = scene.audio ? new Audio(scene.audio) : null;
      stop.current = () => {
        stopped = true;
        window.clearInterval(timer);
        audio?.pause();
      };
      const at = (seconds: number) => {
        const now = lineAt(scene, seconds);
        setState((s) => (s.now === now && !s.over ? s : { now, over: false }));
      };
      const inWords = () => {
        if (stopped || timer !== undefined) return;
        // With less motion, nothing runs by itself: it's all there to read.
        if (still) return skip();
        const start = performance.now();
        timer = window.setInterval(() => {
          const seconds = (performance.now() - start) / 1000;
          if (seconds >= scene.seconds) skip();
          else at(seconds);
        }, 200);
      };
      at(0);
      if (!audio) return inWords();
      audio.ontimeupdate = () => !stopped && timer === undefined && at(audio.currentTime);
      audio.onended = () => !stopped && skip();
      audio.onerror = inWords;
      audio.play().catch(inWords);
    },
    [skip, still],
  );

  return { ...state, play, skip };
}
