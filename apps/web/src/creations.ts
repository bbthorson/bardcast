import type { Answer } from "@bardcast/app-kit";
import {
  ConfirmedCreation,
  CreationsResponse,
  CreationView,
  DiscardedResponse,
  QuestionAudioResponse,
  type AbilityScores,
  type BackgroundIncreases,
  type CardLine,
} from "@bardcast/domain";
import { firstAnswer } from "./firstAnswer.js";
import { request } from "./request.js";

/** The web side of session zero (docs/character-creation.md): the orchestrator's `/api/creations` routes. */

const at = (id: string) => `/api/creations/${encodeURIComponent(id)}`;

export const creations = {
  list: (did: string) => request("/api/creations", CreationsResponse, { did }).then((r) => r.creations),
  /** Someone with an answer waiting from the mist (firstAnswer.ts) starts with the question it answers. */
  async start(did: string) {
    const held = await firstAnswer.held();
    return request("/api/creations", CreationView, { did, method: "POST", json: held ? { opener: held.opener } : {} });
  },
  get: (did: string, id: string) => request(at(id), CreationView, { did }),
  answer(did: string, id: string, answer: Answer) {
    if (answer.audio) {
      const form = new FormData();
      form.append("audio", answer.audio, "answer.webm");
      if (answer.text) form.append("text", answer.text);
      return request(`${at(id)}/answer`, CreationView, { did, method: "POST", form });
    }
    return request(`${at(id)}/answer`, CreationView, { did, method: "POST", json: { text: answer.text } });
  },
  advance: (did: string, id: string) => request(`${at(id)}/advance`, CreationView, { did, method: "POST" }),
  pick: (did: string, id: string, attribute: string, value: string) =>
    request(`${at(id)}/pick`, CreationView, { did, method: "POST", json: { attribute, value } }),
  refuse: (did: string, id: string, attribute: string) => request(`${at(id)}/refuse`, CreationView, { did, method: "POST", json: { attribute } }),
  name: (did: string, id: string, name: string) => request(`${at(id)}/name`, CreationView, { did, method: "POST", json: { name } }),
  /** Enough said: name them, and be suggested the rest. */
  suggest: (did: string, id: string, name: string) => request(`${at(id)}/suggest`, CreationView, { did, method: "POST", json: { name } }),
  propose: (did: string, id: string) => request(`${at(id)}/propose`, CreationView, { did, method: "POST" }),
  revise: (did: string, id: string, line: CardLine) => request(`${at(id)}/revise`, CreationView, { did, method: "POST", json: { line } }),
  confirm: (did: string, id: string, abilities: AbilityScores, backgroundIncreases: BackgroundIncreases) =>
    request(`${at(id)}/confirm`, ConfirmedCreation, {
      did,
      method: "POST",
      // RevealCard says so beside the button.
      json: { abilities, backgroundIncreases, toAccount: true },
    }),
  /** Throw away one that isn't finished. */
  discard: (did: string, id: string) => request(at(id), DiscardedResponse, { did, method: "DELETE" }),
  /** A fresh, short-lived link to hear the narrator ask question `turn`. Play it at once; don't keep it. */
  questionAudio: (did: string, id: string, turn: number) =>
    request(`${at(id)}/turns/${turn}/audio`, QuestionAudioResponse, { did }).then((r) => r.url),
};
