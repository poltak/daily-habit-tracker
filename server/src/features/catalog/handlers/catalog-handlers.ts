import { Hono } from "hono";
import type {
  Activity,
  ActivityGroup,
  Goal,
} from "@app/common/features/catalog/types";
import { AppError } from "../../core/errors/app-error.js";
import {
  respondWithChanges,
  returnsChanges,
} from "../../core/handlers/change-envelope.js";
import { validator } from "../../core/handlers/validator.js";
import type { BackendLogic } from "../../core/types.js";
import {
  activityPatchSchema,
  anyItemParamSchema,
  createSchema,
  goalPatchSchema,
  groupPatchSchema,
  itemParamSchema,
  reorderSchema,
} from "./catalog-schemas.js";

interface CatalogHandlerProps {
  logic: Pick<BackendLogic, "catalog" | "catalogChange">;
}

function unsupportedKind(): never {
  throw new AppError({
    code: "INVALID_REQUEST",
    message: "Unsupported catalog item.",
  });
}

function entityChanges<Entity extends { id: string }>({
  before,
  after,
}: {
  before: Entity[];
  after: Entity[];
}) {
  const kept = new Set(after.map(({ id }) => id));
  return {
    upsert: after,
    remove: before.map(({ id }) => id).filter((id) => !kept.has(id)),
  };
}

/**
 * The routes of `/api/catalog`, with the paths and the JSON of the old app.
 * An item has one route for each kind, and any other kind is refused.
 */
export function createCatalogHandlers({ logic }: CatalogHandlerProps) {
  const { catalog, catalogChange } = logic;

  // The two reads give each change of the write, also a cascade such as the
  // items of a deleted group, with no logic for each route. The catalog is
  // small, so two reads cost little.
  async function writeWithChanges<Result>(write: () => Promise<Result>) {
    const before = await catalog.read();
    const result = await write();
    const after = await catalog.read();
    return {
      result,
      changes: {
        activityGroups: entityChanges<ActivityGroup>({
          before: before.groups,
          after: after.groups,
        }),
        activities: entityChanges<Activity>({
          before: before.activities,
          after: after.activities,
        }),
        goals: entityChanges<Goal>({
          before: before.goals,
          after: after.goals,
        }),
      },
    };
  }

  return new Hono()
    .get("/", async (context) => context.json(await catalog.read(), 200))
    .post(
      "/",
      returnsChanges,
      validator("json", createSchema),
      async (context) => {
        const input = context.req.valid("json");
        const { result, changes } = await writeWithChanges(async () => {
          if (input.kind === "group") {
            return { group: await catalogChange.createGroup(input) };
          }
          if (input.kind === "activity") {
            return { activity: await catalogChange.createActivity(input) };
          }
          return { goal: await catalogChange.createGoal(input) };
        });
        return respondWithChanges(context, result, changes, 201);
      },
    )
    .post(
      "/reorder",
      returnsChanges,
      validator("json", reorderSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => {
          await catalogChange.reorder(context.req.valid("json"));
          return { success: true };
        });
        return respondWithChanges(context, result, changes);
      },
    )
    .patch(
      "/group/:id",
      returnsChanges,
      validator("param", itemParamSchema),
      validator("json", groupPatchSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => ({
          group: await catalogChange.updateGroup({
            ...context.req.valid("param"),
            patch: context.req.valid("json"),
          }),
        }));
        return respondWithChanges(context, result, changes);
      },
    )
    .patch(
      "/activity/:id",
      returnsChanges,
      validator("param", itemParamSchema),
      validator("json", activityPatchSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => ({
          activity: await catalogChange.updateActivity({
            ...context.req.valid("param"),
            patch: context.req.valid("json"),
          }),
        }));
        return respondWithChanges(context, result, changes);
      },
    )
    .patch(
      "/goal/:id",
      returnsChanges,
      validator("param", itemParamSchema),
      validator("json", goalPatchSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => ({
          goal: await catalogChange.updateGoal({
            ...context.req.valid("param"),
            patch: context.req.valid("json"),
          }),
        }));
        return respondWithChanges(context, result, changes);
      },
    )
    .patch("/:kind/:id", validator("param", anyItemParamSchema), () =>
      unsupportedKind(),
    )
    .delete(
      "/group/:id",
      returnsChanges,
      validator("param", itemParamSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => {
          await catalogChange.deleteGroup(context.req.valid("param"));
          return { success: true };
        });
        return respondWithChanges(context, result, changes);
      },
    )
    .delete(
      "/activity/:id",
      returnsChanges,
      validator("param", itemParamSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => {
          await catalogChange.deleteActivity(context.req.valid("param"));
          return { success: true };
        });
        return respondWithChanges(context, result, changes);
      },
    )
    .delete(
      "/goal/:id",
      returnsChanges,
      validator("param", itemParamSchema),
      async (context) => {
        const { result, changes } = await writeWithChanges(async () => {
          await catalogChange.deleteGoal(context.req.valid("param"));
          return { success: true };
        });
        return respondWithChanges(context, result, changes);
      },
    )
    .delete("/:kind/:id", validator("param", anyItemParamSchema), () =>
      unsupportedKind(),
    );
}
