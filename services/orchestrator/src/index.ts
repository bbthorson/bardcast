import { serve } from "@hono/node-server";
import { buildServices, pgSqlClient, neonSqlClient, runMigrations } from "./adapters/index.js";
import { createApp } from "./app.js";

const port = Number(process.env["PORT"] ?? 8787);

const antiphonyBaseUrl =
  process.env["ANTIPHONY_BASE_URL"] ??
  process.env["VOXPOP_BASE_URL"] ??
  "http://localhost:8080";

const antiphonyServiceAuthKey = process.env["ANTIPHONY_SERVICE_AUTH_KEY"];
const antiphonyServiceDid = process.env["ANTIPHONY_SERVICE_DID"];
const antiphonyServiceAuthKid = process.env["ANTIPHONY_SERVICE_AUTH_KID"];
const antiphonyServiceToken =
  process.env["ANTIPHONY_SERVICE_TOKEN"] ??
  process.env["VOXPOP_SERVICE_TOKEN"];

const databaseUrl = process.env["DATABASE_URL"];

if (databaseUrl) {
  const sql = databaseUrl.includes("neon.tech")
    ? neonSqlClient(databaseUrl)
    : pgSqlClient(databaseUrl);
  // Ensure tables and indexes are ready on boot
  await runMigrations(sql);
}

const elevenLabsApiKey = process.env["ELEVENLABS_API_KEY"];
const defaultNarratorVoiceId = process.env["ELEVENLABS_NARRATOR_VOICE_ID"];

const cloudflareAccountId = process.env["CLOUDFLARE_ACCOUNT_ID"];
const cloudflareAiToken = process.env["CLOUDFLARE_AI_TOKEN"];
const decisionModel = process.env["DECISION_MODEL"];
const aiGatewayId = process.env["AI_GATEWAY_ID"];
const anthropicApiKey = process.env["ANTHROPIC_API_KEY"];
const narrativeModel = process.env["NARRATIVE_MODEL"];
const aiGatewayToken = process.env["AI_GATEWAY_TOKEN"];

const svc = buildServices({
  antiphonyBaseUrl,
  appBaseUrl: process.env["APP_BASE_URL"] ?? "http://localhost:5173",
  orchestratorBaseUrl: process.env["ORCHESTRATOR_BASE_URL"] ?? `http://localhost:${port}`,
  auth: process.env["AUTH_MODE"] === "atproto" ? "atproto" : "stub",
  ...(process.env["APP_NAME"] !== undefined ? { appName: process.env["APP_NAME"] } : {}),
  ...(antiphonyServiceAuthKey !== undefined ? { antiphonyServiceAuthKey } : {}),
  ...(antiphonyServiceDid !== undefined ? { antiphonyServiceDid } : {}),
  ...(antiphonyServiceAuthKid !== undefined ? { antiphonyServiceAuthKid } : {}),
  ...(antiphonyServiceToken !== undefined ? { antiphonyServiceToken } : {}),
  ...(databaseUrl !== undefined ? { databaseUrl } : {}),
  ...(elevenLabsApiKey !== undefined ? { elevenLabsApiKey } : {}),
  ...(defaultNarratorVoiceId !== undefined ? { defaultNarratorVoiceId } : {}),
  ...(cloudflareAccountId !== undefined ? { cloudflareAccountId } : {}),
  ...(cloudflareAiToken !== undefined ? { cloudflareAiToken } : {}),
  ...(decisionModel !== undefined ? { decisionModel } : {}),
  ...(aiGatewayId !== undefined ? { aiGatewayId } : {}),
  ...(anthropicApiKey !== undefined ? { anthropicApiKey } : {}),
  ...(narrativeModel !== undefined ? { narrativeModel } : {}),
  ...(aiGatewayToken !== undefined ? { aiGatewayToken } : {}),
  ...(process.env["BARDCAST_DID"]?.startsWith("did:") ? { appDid: process.env["BARDCAST_DID"] as `did:${string}` } : {}),
});

const app = createApp(svc);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`bardcast-orchestrator listening on http://localhost:${info.port}`);
});
