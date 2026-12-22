import { z } from "zod";

/**
 * What can go wrong, in words for whoever runs Bardcast. To watch something
 * new, add a row and report it (use-cases/failures.ts). `fromApp` kinds are the
 * only ones a browser may report.
 */
export const FAILURE_KINDS = {
  recording: { label: "Saving or fetching a recording" },
  transcript: { label: "Getting the words of a recording" },
  creation: { label: "Making a character" },
  reading: { label: "Learning from an answer" },
  ideas: { label: "Suggesting questions" },
  chapter: { label: "Writing a chapter" },
  voicing: { label: "Voicing a chapter or a question" },
  voice_clone: { label: "Cloning a voice" },
  alerts: { label: "Sending alerts" },
  server: { label: "Something else on the server" },
  microphone: { label: "Recording on someone's device", fromApp: true },
  app: { label: "A page crashed", fromApp: true },
} as const satisfies Record<string, { label: string; fromApp?: true }>;

export type FailureKind = keyof typeof FAILURE_KINDS;
export const FailureKind = z.enum(Object.keys(FAILURE_KINDS) as [FailureKind, ...FailureKind[]]);

export const MAX_FAILURE_DETAIL = 300;

/** What a browser sends when something broke in it. */
export const AppFailureReport = z.object({
  kind: FailureKind.refine((kind) => "fromApp" in FAILURE_KINDS[kind], "Only the server reports that."),
  detail: z.string().min(1).max(MAX_FAILURE_DETAIL),
});
export type AppFailureReport = z.infer<typeof AppFailureReport>;

/** Everything of one kind that has gone wrong since it was last cleared. App state, one row per kind. */
export interface Failure {
  kind: FailureKind;
  /** How many different things it happened to. The same one failing again doesn't count twice. */
  count: number;
  /** The latest of them: a chapter, a recording, a page. */
  refs: string[];
  /** What the latest one said. */
  detail: string;
  firstAt: string;
  lastAt: string;
  /** When an alert last went out about this kind. */
  alertedAt?: string;
}
