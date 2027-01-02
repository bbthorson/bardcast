import type { LessonId } from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchLessons, learnLessonApi } from "./api.js";

export interface Lessons {
  /** Null until we know, and if we couldn't find out: better to say nothing than to explain it all again. */
  learned: ReadonlySet<string> | null;
  /** They've done it with the lesson there. If saving that fails, they see it once more. */
  learn: (lesson: LessonId) => void;
}

/** What this player has been shown about the chat (packages/domain/src/lessons.ts). */
export function useLessons(did: string, off = false): Lessons {
  const [known, setKnown] = useState<{ did: string; learned: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (off) return;
    let left = false;
    fetchLessons().then(
      (learned) => {
        if (!left) setKnown({ did, learned: new Set(learned) });
      },
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [did, off]);
  const learned = known?.did === did ? known.learned : null;
  const learn = useCallback(
    (lesson: LessonId) => {
      if (!learned || learned.has(lesson)) return;
      setKnown({ did, learned: new Set(learned).add(lesson) });
      void learnLessonApi(lesson).catch(() => undefined);
    },
    [did, learned],
  );
  return useMemo(() => ({ learned, learn }), [learned, learn]);
}
