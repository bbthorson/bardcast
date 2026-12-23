import type { Context } from "hono";
import type { z } from "zod";

/**
 * Answer the app with one of the shapes in `@bardcast/domain`'s api.ts. The
 * typecheck holds the body to the schema the app reads it with; the tests also
 * check every body that goes through here (respond.check.ts).
 */
export function respond<S extends z.ZodType>(c: Context, _schema: S, body: z.input<S>, status: 200 | 201 = 200): Response {
  return c.json(body as object, status);
}
