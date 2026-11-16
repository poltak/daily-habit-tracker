import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnvironment } from "../../auth/handlers/types.js";
import { validator } from "../../core/handlers/validator.js";
import type { BackendLogic } from "../../core/types.js";

const key = z.string().min(1).max(500);
const reportSchema = z.object({
  level: z.enum(["info", "warning", "error"]),
  key,
  title: z.string().min(1).max(200),
  message: z.string().max(20_000),
  source: z.enum(["frontend", "backend"]),
  path: z.string().max(2_000).nullable().optional(),
  details: z.record(z.string(), z.unknown()).nullable().optional(),
});

export function createErrorsHandlers({
  logic,
}: {
  logic: Pick<BackendLogic, "errors">;
}) {
  return new Hono<AuthEnvironment>()
    .get(
      "/",
      validator(
        "query",
        z.object({
          level: z.enum(["info", "warning", "error"]).optional(),
          state: z.enum(["open", "resolved", "dismissed"]).optional(),
          since: z.iso.datetime().optional(),
        }),
      ),
      async (context) =>
        context.json({
          errors: await logic.errors.list({
            ...context.req.valid("query"),
            user: context.get("auth").user,
          }),
        }),
    )
    .post("/", validator("json", reportSchema), async (context) =>
      context.json(
        {
          error: await logic.errors.capture({
            ...context.req.valid("json"),
            user: context.get("auth").user,
          }),
        },
        201,
      ),
    )
    .post("/resolve", validator("json", z.object({ key })), async (context) => {
      await logic.errors.resolve({
        ...context.req.valid("json"),
        user: context.get("auth").user,
      });
      return context.body(null, 204);
    })
    .post(
      "/:errorId/dismiss",
      validator("param", z.object({ errorId: z.uuid() })),
      async (context) =>
        context.json({
          error: await logic.errors.dismiss({
            id: context.req.valid("param").errorId,
            user: context.get("auth").user,
          }),
        }),
    );
}
