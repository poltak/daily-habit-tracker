import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import type { TaskState } from "@app/common/features/core/logic/logic";
import type {
  Activity,
  ActivityGroup,
  Catalog,
  CatalogKind,
  Goal,
  Mood,
  SortOrderUpdate,
} from "@app/common/features/catalog/types";
import {
  encodeApiParam,
  requireApiSuccess,
} from "../../api/client/api-client.js";
import type { ApiChanges } from "../../api/client/change-events.js";
import { CachedLoad } from "../../core/logic/cached-load.js";
import { createReader } from "../../core/logic/global-reader.js";
import { keepUnchanged } from "../../core/logic/keep-unchanged.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import type { App } from "../../core/types.js";
import type { GoalPatch, ItemPatch } from "../types.js";

type CatalogGlobalProps = FrontendLogicProps<never, never, "catalog"> &
  Pick<App, "apiChangeEvents">;

interface CatalogGlobalState {
  moods: Mood[];
  groups: ActivityGroup[];
  activities: Activity[];
  goals: Goal[];
  /** True after the first read. A failed read later does not reset it. */
  catalogLoaded: boolean;
  loadCatalogState: TaskState;
  loadCatalogError: string | null;
}

function initialState(): CatalogGlobalState {
  return {
    moods: [],
    groups: [],
    activities: [],
    goals: [],
    catalogLoaded: false,
    loadCatalogState: "pristine",
    loadCatalogError: null,
  };
}

/**
 * The moods, groups, activities and goals for the life of the app. It merges
 * the changes of each write, so it never loads again after a write. A failed
 * write request throws, with the text that the owner reads, so the Logic that
 * calls decides what the page says.
 */
export class CatalogGlobalPlugin extends LogicPlugin<
  CatalogGlobalProps,
  CatalogGlobalState
> {
  readonly reader = createReader(this, {
    ensureCatalog: () => this.catalogLoad.ensure(),
    holdCatalog: () => this.catalogLoad.hold(),
    // A form starts from the newest catalog, so it always loads.
    refreshCatalog: () => this.catalogLoad.refresh(),
    createGroup: (input: { name: string }) => this.createGroup(input),
    createActivity: (input: { name: string; groupId: string; icon: string }) =>
      this.createActivity(input),
    createGoal: (input: { name: string; startDate: string }) =>
      this.createGoal(input),
    patchItem: (input: {
      kind: "group" | "activity";
      id: string;
      patch: ItemPatch;
    }) => this.patchItem(input),
    patchGoal: (input: { id: string; patch: GoalPatch }) =>
      this.patchGoal(input),
    remove: (input: { kind: CatalogKind; id: string }) => this.remove(input),
    reorder: (input: { kind: CatalogKind; updates: SortOrderUpdate[] }) =>
      this.reorder(input),
  });
  private readonly catalogLoad = new CachedLoad<void, Catalog>({
    signal: this.signal,
    run: (work) => this.executeTask("loadCatalog", work),
    fetch: async (_key, signal) => {
      const response = await this.deps.api.catalog.$get(undefined, {
        init: { signal },
      });
      await requireApiSuccess(response);
      if (response.status !== 200) {
        throw new Error("Could not connect to your journal.");
      }
      return response.json();
    },
    store: (_key, catalog) =>
      this.setState({
        ...keepUnchanged(
          {
            moods: this.state.moods,
            groups: this.state.groups,
            activities: this.state.activities,
            goals: this.state.goals,
          },
          catalog,
        ),
        catalogLoaded: true,
      }),
  });
  /** A write that a reset overtook must not put one user's data in the next user's catalog. */
  private resetAt = -Infinity;

  constructor(deps: CatalogGlobalProps) {
    super({ deps, initialState: initialState() });
  }

  protected override async onInitialize(): Promise<void> {
    this.listen(this.deps.apiChangeEvents, ({ changes, startedAt }) => {
      if (startedAt >= this.resetAt) {
        this.mergeChanges(changes);
      }
    });
  }

  /** Back to the state of a new app, for the next user. */
  reset(): void {
    this.resetAt = performance.now();
    this.catalogLoad.reset();
    this.setState(initialState());
  }

  private mergeChanges({
    activityGroups,
    activities,
    goals,
  }: ApiChanges): void {
    if (!activityGroups && !activities && !goals) {
      return;
    }
    const { state } = this;
    // A catalog that is not loaded has no moods yet, so the load must give it.
    // The load fetches again when a write overtakes it.
    if (state.catalogLoaded) {
      this.setState({
        groups: keepUnchanged(
          state.groups,
          mergeSorted(state.groups, activityGroups),
        ),
        activities: keepUnchanged(
          state.activities,
          mergeSorted(state.activities, activities),
        ),
        goals: keepUnchanged(state.goals, mergeSorted(state.goals, goals)),
      });
    }
    // A load that runs now read the data before this write.
    this.catalogLoad.writeMerged();
  }

  private async createGroup({
    name,
  }: {
    name: string;
  }): Promise<ActivityGroup> {
    const response = await this.deps.api.catalog.$post({
      json: { kind: "group", name },
    });
    await requireApiSuccess(response);
    return ((await response.json()) as { result: { group: ActivityGroup } })
      .result.group;
  }

  private async createActivity({
    name,
    groupId,
    icon,
  }: {
    name: string;
    groupId: string;
    icon: string;
  }): Promise<Activity> {
    const response = await this.deps.api.catalog.$post({
      json: { kind: "activity", name, groupId, icon },
    });
    await requireApiSuccess(response);
    return ((await response.json()) as { result: { activity: Activity } })
      .result.activity;
  }

  private async createGoal({
    name,
    startDate,
  }: {
    name: string;
    startDate: string;
  }): Promise<Goal> {
    const response = await this.deps.api.catalog.$post({
      json: { kind: "goal", name, startDate },
    });
    await requireApiSuccess(response);
    return ((await response.json()) as { result: { goal: Goal } }).result.goal;
  }

  private async patchItem({
    kind,
    id,
    patch,
  }: {
    kind: "group" | "activity";
    id: string;
    patch: ItemPatch;
  }): Promise<void> {
    const { catalog } = this.deps.api;
    const response =
      kind === "group"
        ? await catalog.group[":id"].$patch({
            param: { id: encodeApiParam(id) },
            json: {
              ...(patch.name === undefined ? {} : { name: patch.name }),
              ...(patch.archived === undefined
                ? {}
                : { archived: patch.archived }),
            },
          })
        : await catalog.activity[":id"].$patch({
            param: { id: encodeApiParam(id) },
            json: patch,
          });
    await requireApiSuccess(response);
  }

  private async patchGoal({
    id,
    patch,
  }: {
    id: string;
    patch: GoalPatch;
  }): Promise<Goal> {
    const response = await this.deps.api.catalog.goal[":id"].$patch({
      param: { id: encodeApiParam(id) },
      json: patch,
    });
    await requireApiSuccess(response);
    return ((await response.json()) as { result: { goal: Goal } }).result.goal;
  }

  private async remove({
    kind,
    id,
  }: {
    kind: CatalogKind;
    id: string;
  }): Promise<void> {
    const { catalog } = this.deps.api;
    const request = { param: { id: encodeApiParam(id) } };
    const response =
      kind === "group"
        ? await catalog.group[":id"].$delete(request)
        : kind === "activity"
          ? await catalog.activity[":id"].$delete(request)
          : await catalog.goal[":id"].$delete(request);
    await requireApiSuccess(response);
  }

  private async reorder({
    kind,
    updates,
  }: {
    kind: CatalogKind;
    updates: SortOrderUpdate[];
  }): Promise<void> {
    const response = await this.deps.api.catalog.reorder.$post({
      json: { kind, updates },
    });
    await requireApiSuccess(response);
  }
}

/** The server reads each list by `sortOrder`, so a merged list keeps that order. */
function mergeSorted<Item extends { id: string; sortOrder: number }>(
  items: Item[],
  changes: { upsert?: Item[]; remove?: string[] } | undefined,
): Item[] {
  if (!changes) {
    return items;
  }
  const { upsert = [], remove = [] } = changes;
  const removed = new Set(remove);
  const upserted = new Map(upsert.map((item) => [item.id, item]));
  const kept = items
    .filter(({ id }) => !removed.has(id))
    .map((item) => upserted.get(item.id) ?? item);
  const added = upsert.filter(
    ({ id }) => !items.some((item) => item.id === id),
  );
  return [...kept, ...added].toSorted((a, b) => a.sortOrder - b.sortOrder);
}
