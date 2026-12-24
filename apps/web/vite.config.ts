import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The public front door. A plain static Vite build (no PWA, no SSR) so it drops
// straight onto Cloudflare Workers static assets — see docs/hosting.md. This
// app only talks to the orchestrator over HTTP (VITE_ORCHESTRATOR_URL), so
// nothing here needs a server runtime.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5175 },
  // Tests get stylesheets empty, except the one theme.test.ts reads.
  test: { css: { include: [/theme\.css/] } },
});
