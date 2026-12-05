import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import type { TaskState } from "@app/common/features/core/logic/logic";
import type { Settings } from "@app/common/features/settings/types";
import { requireApiSuccess } from "../../api/client/api-client.js";
import { CachedLoad } from "../../core/logic/cached-load.js";
import { createReader } from "../../core/logic/global-reader.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import type { App } from "../../core/types.js";

type SettingsGlobalProps = FrontendLogicProps<never, never, "settings"> &
  Pick<App, "apiChangeEvents">;

interface SettingsGlobalState {
  /** Null until the first read. A page shows the default week end until then. */
  weekEndsOn: number | null;
  loadSettingsState: TaskState;
  loadSettingsError: string | null;
}

function initialState(): SettingsGlobalState {
  return {
    weekEndsOn: null,
    loadSettingsState: "pristine",
    loadSettingsError: null,
  };
}

/**
 * The settings of the journal for the life of the app. A save is not
 * optimistic: the value changes only when the change envelope of the save
 * arrives, so every device shows the saved value.
 */
export class SettingsGlobalPlugin extends LogicPlugin<
  SettingsGlobalProps,
  SettingsGlobalState
> {
  readonly reader = createReader(this, {
    ensureSettings: () => this.settingsLoad.ensure(),
    holdSettings: () => this.settingsLoad.hold(),
    // A form starts from the newest settings, so it always loads.
    refreshSettings: () => this.settingsLoad.refresh(),
    saveWeekEnd: (input: { weekEndsOn: number }) => this.saveWeekEnd(input),
  });
  private readonly settingsLoad = new CachedLoad<void, Settings>({
    signal: this.signal,
    run: (work) => this.executeTask("loadSettings", work),
    fetch: async (_key, signal) => {
      const response = await this.deps.api.settings.$get(undefined, {
        init: { signal },
      });
      await requireApiSuccess(response);
      if (response.status !== 200) {
        throw new Error("Unexpected settings response");
      }
      return (await response.json()).settings;
    },
    store: (_key, settings) =>
      this.setState({ weekEndsOn: settings.weekEndsOn }),
  });
  /** A write that a reset overtook must not put one user's settings in the next user's state. */
  private resetAt = -Infinity;

  constructor(deps: SettingsGlobalProps) {
    super({ deps, initialState: initialState() });
  }

  protected override async onInitialize(): Promise<void> {
    this.listen(this.deps.apiChangeEvents, ({ changes, startedAt }) => {
      if (changes.settings && startedAt >= this.resetAt) {
        this.setState({ weekEndsOn: changes.settings.weekEndsOn });
        // A load that runs now read the data before this write.
        this.settingsLoad.writeMerged();
      }
    });
  }

  /** Back to the state of a new app, for the next user. */
  reset(): void {
    this.resetAt = performance.now();
    this.settingsLoad.reset();
    this.setState(initialState());
  }

  /** A failed request throws, with the text that the owner reads. */
  private async saveWeekEnd({
    weekEndsOn,
  }: {
    weekEndsOn: number;
  }): Promise<void> {
    const response = await this.deps.api.settings.$patch(
      { json: { weekEndsOn } },
      { init: { signal: this.signal } },
    );
    await requireApiSuccess(response);
  }
}
