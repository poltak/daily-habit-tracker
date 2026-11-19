import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { readEnvelopeChanges } from "@app/common/features/core/utils/change-envelope";
import type { ApiChanges } from "../server/api-changes.js";

/**
 * Marks a write route that returns a change envelope. The route contract test
 * finds the routes by this marker. A route with the marker that answers a
 * success with no `changes` fails with a 500, so a client cache never misses
 * the changes of a write.
 */
export const returnsChanges = createMiddleware(async (context, next) => {
  await next();
  const response = context.res;
  if (!response.ok) {
    return;
  }
  const isJson = response.headers
    .get("Content-Type")
    ?.startsWith("application/json");
  const body: unknown = isJson ? await response.clone().json() : null;
  if (!readEnvelopeChanges(body)) {
    throw new Error(
      `${context.req.method} ${context.req.routePath} returned no changes`,
    );
  }
});

/**
 * Builds the body of a route with `returnsChanges`. Give each changed entity
 * whole, from the same code as the read route that gives it.
 */
export function respondWithChanges<
  Result,
  Status extends ContentfulStatusCode = 200,
>(context: Context, result: Result, changes: ApiChanges, status?: Status) {
  return context.json({ result, changes }, status ?? (200 as Status));
}
