import { HEARD_BY_LINE, type Asked } from "@bardcast/domain";
import { AnswerRecorder, type AnswerRecorderProps } from "./AnswerRecorder.js";
import { Sheet } from "./surfaces.js";

/**
 * One question on a `Stage`: the card is what they're asked, and the wax below it
 * is what they do. Everything it says comes from `asked`: give it a `key` per
 * question, so each gets a fresh recorder.
 */
export function QuestionSheet({ asked, answer }: { asked: Asked; /** How they answer out loud. */ answer: AnswerRecorderProps }) {
  return (
    <>
      <Sheet>
        {asked.scene && <p className="type-muted">{asked.scene}</p>}
        <h2 className="font-display text-ask wrap-anywhere">{asked.text}</h2>
        {asked.heardBy && <p className="type-small">{HEARD_BY_LINE[asked.heardBy]}</p>}
      </Sheet>
      <AnswerRecorder {...answer} apart />
    </>
  );
}
