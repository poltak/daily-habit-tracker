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

declare const typeSource: Context;
// A name for the type that `context.json` returns. Since Hono 4.13.19, the
// compiler cannot write that type into a declaration file without a name, and
// stops with TS7056.
type ChangesResponse<Result, Status extends ContentfulStatusCode> = ReturnType<
  typeof typeSource.json<{ result: Result; changes: ApiChanges }, Status>
>;

/**
 * Builds the body of a route with `returnsChanges`. Give each changed entity
 * whole, from the same code as the read route that gives it.
 */
export function respondWithChanges<
  Result,
  Status extends ContentfulStatusCode = 200,
>(
  context: Context,
  result: Result,
  changes: ApiChanges,
  status?: Status,
): ChangesResponse<Result, Status> {
  // The compiler cannot compare the two instances of this deferred type, so
  // it needs the cast. They are the same type.
  return context.json(
    { result, changes },
    status ?? (200 as Status),
  ) as unknown as ChangesResponse<Result, Status>;
}
