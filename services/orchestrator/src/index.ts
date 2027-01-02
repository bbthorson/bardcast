import { serve } from "@hono/node-server";
import { buildServices, pgSqlClient, neonSqlClient, runMigrations } from "./adapters/index.js";
import { createApp } from "./app.js";

const port = Number(process.env["PORT"] ?? 8787);

const antiphonyBaseUrl = process.env["ANTIPHONY_BASE_URL"] ?? "http://localhost:8080";

const antiphonyServiceAuthKey = process.env["ANTIPHONY_SERVICE_AUTH_KEY"];
const antiphonyServiceDid = process.env["ANTIPHONY_SERVICE_DID"];
const antiphonyServiceAuthKid = process.env["ANTIPHONY_SERVICE_AUTH_KID"];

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

const appBaseUrl = process.env["APP_BASE_URL"] ?? "http://localhost:5175";
const orchestratorBaseUrl = process.env["ORCHESTRATOR_BASE_URL"] ?? `http://localhost:${port}`;
const auth = process.env["AUTH_MODE"] === "atproto" ? "atproto" : "stub";
if (process.env["NODE_ENV"] === "production" && auth !== "atproto") {
  throw new Error("AUTH_MODE=atproto is required when NODE_ENV=production");
}

const svc = buildServices({
  antiphonyBaseUrl,
  appBaseUrl,
  orchestratorBaseUrl,
  auth,
  ...(process.env["APP_NAME"] !== undefined ? { appName: process.env["APP_NAME"] } : {}),
  ...(antiphonyServiceAuthKey !== undefined ? { antiphonyServiceAuthKey } : {}),
  ...(antiphonyServiceDid !== undefined ? { antiphonyServiceDid } : {}),
  ...(antiphonyServiceAuthKid !== undefined ? { antiphonyServiceAuthKid } : {}),
  ...(process.env["VAPID_PRIVATE_KEY"] !== undefined ? { vapidPrivateKey: process.env["VAPID_PRIVATE_KEY"] } : {}),
  ...(process.env["BARDCAST_OPERATORS"] !== undefined ? { operators: process.env["BARDCAST_OPERATORS"] } : {}),
  ...(databaseUrl !== undefined ? { databaseUrl } : {}),
  ...(elevenLabsApiKey !== undefined ? { elevenLabsApiKey } : {}),
  ...(defaultNarratorVoiceId !== undefined ? { defaultNarratorVoiceId } : {}),
  ...(process.env["ELEVENLABS_STOCK_VOICE_IDS"] !== undefined ? { stockVoiceIds: process.env["ELEVENLABS_STOCK_VOICE_IDS"] } : {}),
  ...(cloudflareAccountId !== undefined ? { cloudflareAccountId } : {}),
  ...(cloudflareAiToken !== undefined ? { cloudflareAiToken } : {}),
  ...(decisionModel !== undefined ? { decisionModel } : {}),
  ...(aiGatewayId !== undefined ? { aiGatewayId } : {}),
  ...(anthropicApiKey !== undefined ? { anthropicApiKey } : {}),
  ...(narrativeModel !== undefined ? { narrativeModel } : {}),
  ...(aiGatewayToken !== undefined ? { aiGatewayToken } : {}),
  ...(process.env["BOUNCER_DID"]?.startsWith("did:web:") ? { bouncerDid: process.env["BOUNCER_DID"] as `did:web:${string}` } : {}),
  ...(process.env["BARDCAST_DID"]?.startsWith("did:") ? { appDid: process.env["BARDCAST_DID"] as `did:${string}` } : {}),
});

const extraOrigins = (process.env["CORS_ORIGINS"] ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const allowedOrigins = [
  new URL(appBaseUrl).origin,
  new URL(orchestratorBaseUrl).origin,
  ...(process.env["NODE_ENV"] === "production"
    ? []
    : ["http://localhost:5175"]),
  ...extraOrigins,
];

const app = createApp(svc, { allowedOrigins });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`bardcast-orchestrator listening on http://localhost:${info.port}`);
});
