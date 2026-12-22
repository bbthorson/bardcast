import { aiGatewayBaseUrl, aiGatewayHeaders, type AiGatewayConfig } from "./ai-gateway.js";
import type {
  DecideInput,
  DecideResult,
  DecisionModel,
  DecisionQuestion,
} from "../ports/decision-model.js";

/** Native Cloudflare Workers AI binding (`env.AI`). */
export interface WorkersAiBinding {
  run(
    model: string,
    inputs: Record<string, unknown>,
    options?: { gateway?: { id: string } },
  ): Promise<unknown>;
}

export type WorkersAiDecisionModelConfig =
  | {
      /** Native Cloudflare Workers AI binding (`env.AI`). */
      ai: WorkersAiBinding;
      /**
       * Workers AI model id. Defaults to Clef-flash. Clef (`@cf/cloudflare/clef`)
       * and TypeSafe's Jev (`typesafe/jev`) take the same request, so switching is
       * a config change.
       */
      model?: string;
      /** Optional Cloudflare AI Gateway (`AI_GATEWAY_ID`) to route through. */
      gateway?: Pick<AiGatewayConfig, "gatewayId">;
    }
  | {
      accountId: string;
      /** Cloudflare API token with Workers AI access. */
      apiToken: string;
      /**
       * Workers AI model id. Defaults to Clef-flash. Clef (`@cf/cloudflare/clef`)
       * and TypeSafe's Jev (`typesafe/jev`) take the same request, so switching is
       * a config change.
       */
      model?: string;
      baseUrl?: string;
      /**
       * Send decisions through a Cloudflare AI Gateway (its `workers-ai` route)
       * instead of the REST API. Same token, same response envelope. Takes
       * precedence over `baseUrl`.
       */
      gateway?: AiGatewayConfig;
      fetchImpl?: typeof fetch;
    };

export const DEFAULT_DECISION_MODEL = "@cf/cloudflare/clef-flash";

/**
 * DecisionModel over Cloudflare Workers AI. Uses the native `env.AI` binding
 * when running on Cloudflare Workers, and falls back to the REST API
 * (`POST /accounts/:id/ai/run/:model`) for local Node development (or an AI
 * Gateway when configured).
 */
export class WorkersAiDecisionModel implements DecisionModel {
  readonly model: string;

  constructor(private readonly config: WorkersAiDecisionModelConfig) {
    this.model = config.model ?? DEFAULT_DECISION_MODEL;
  }

  async decide<Q extends Record<string, DecisionQuestion>>(input: DecideInput<Q>): Promise<DecideResult<Q>> {
    const body: Record<string, unknown> = { state: input.state, questions: input.questions };
    // Clef requires a `model` selector ("clef" | "clef-flash") in the body.
    const clef = /^@cf\/cloudflare\/(clef(?:-flash)?)$/.exec(this.model);
    if (clef) body["model"] = clef[1];

    let json: { result?: { answers?: unknown }; answers?: unknown };
    if ("ai" in this.config && this.config.ai) {
      const options = this.config.gateway ? { gateway: { id: this.config.gateway.gatewayId } } : undefined;
      json = (await this.config.ai.run(this.model, body, options)) as {
        result?: { answers?: unknown };
        answers?: unknown;
      };
    } else {
      const rest = this.config as Extract<WorkersAiDecisionModelConfig, { accountId: string }>;
      const baseUrl = (rest.baseUrl ?? "https://api.cloudflare.com/client/v4").replace(/\/+$/, "");
      const fetchImpl = rest.fetchImpl ?? ((...args) => globalThis.fetch(...args));
      const url = rest.gateway
        ? `${aiGatewayBaseUrl(rest.gateway, "workers-ai")}/${this.model}`
        : `${baseUrl}/accounts/${rest.accountId}/ai/run/${this.model}`;
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rest.apiToken}`,
          "Content-Type": "application/json",
          ...aiGatewayHeaders(rest.gateway),
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(`Workers AI ${this.model} failed (${res.status}): ${err}`);
      }
      json = (await res.json()) as { result?: { answers?: unknown }; answers?: unknown };
    }

    // Both the binding and REST API may return { answers } directly or wrapped in { result, success }.
    const answers = json?.result?.answers ?? json?.answers;
    if (!answers || typeof answers !== "object") {
      throw new Error(`Workers AI ${this.model} returned no answers.`);
    }
    for (const id of Object.keys(input.questions)) {
      if (!(id in answers)) throw new Error(`Workers AI ${this.model} returned no answer for "${id}".`);
    }
    return answers as DecideResult<Q>;
  }
}
