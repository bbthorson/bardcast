import type { Context } from "hono";
import { vi } from "vitest";
import type { z } from "zod";

/**
 * For every test (vitest.config.ts): what a route answers must read back
 * through its schema, exactly as the app will read it.
 */
vi.mock("./respond.js", () => ({
  respond: (c: Context, schema: z.ZodType, body: unknown, status: 200 | 201 = 200) => {
    schema.parse(JSON.parse(JSON.stringify(body)));
    return c.json(body as object, status);
  },
}));
