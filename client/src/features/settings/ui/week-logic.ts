import { Logic, type TaskState } from "@app/common/features/core/logic/logic";
import {
  DEFAULT_WEEK_ENDS_ON,
  weekRangeLabel,
} from "@app/common/features/settings/utils/week";
import { failureMessage } from "../../core/logic/failure-message.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import type { SettingsReader } from "../types.js";
import type { App } from "../../core/types.js";
import { LeaveLockPlugin } from "../../core/ui/leave-lock-plugin.js";
import { PageNoticePlugin } from "../../core/ui/page-notice-plugin.js";

type WeekProps = FrontendLogicProps &
  Pick<App, "navigationLockEvents" | "pageNoticeEvents"> & {
    settings: SettingsReader;
  };

interface WeekState {
  saveState: TaskState;
  saveError: string | null;
}

/** The day on which the week ends, which every device of the journal shares. */
export class WeekLogic extends Logic<
  WeekProps,
  WeekState,
  never,
  { leaveLock: LeaveLockPlugin; pageNotice: PageNoticePlugin }
> {
  constructor(deps: WeekProps) {
    super({
      deps,
      plugins: {
        leaveLock: (pluginDeps) =>
          new LeaveLockPlugin({
            navigationLockEvents: pluginDeps.navigationLockEvents,
            reason: "setup",
          }),
        pageNotice: (pluginDeps) =>
          new PageNoticePlugin({
            pageNoticeEvents: pluginDeps.pageNoticeEvents,
          }),
      },
      initialState: {
        saveState: "pristine",
        saveError: null,
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(
      this.subscribe(() =>
        this.plugins.leaveLock.update({
          busy: this.state.saveState === "running",
        }),
      ),
    );
    const { settings } = this.deps;
    this.registerCleanup(settings.holdSettings());
    // The form starts from the newest saved value.
    await settings.refreshSettings();
    const { loadSettingsError } = settings.state;
    if (loadSettingsError) {
      this.plugins.pageNotice.show({
        notice: { kind: "error", text: loadSettingsError },
      });
    }
  }

  /** The value shown changes only after the backend saved it, so every device agrees. */
  async changeWeekEnd({ weekEndsOn }: { weekEndsOn: number }): Promise<void> {
    await this.executeTask("save", async () => {
      try {
        await this.deps.settings.saveWeekEnd({ weekEndsOn });
      } catch (error) {
        throw new Error(failureMessage(error), { cause: error });
      }
    });
    // A second call that returned early leaves the task running, and shows nothing.
    if (this.state.saveState === "success") {
      this.plugins.pageNotice.show({
        notice: {
          kind: "success",
          text: `Weeks now run ${weekRangeLabel(
            this.deps.settings.state.weekEndsOn ?? DEFAULT_WEEK_ENDS_ON,
          )}.`,
        },
      });
    } else if (this.state.saveError) {
      this.plugins.pageNotice.show({
        notice: { kind: "error", text: this.state.saveError },
      });
    }
  }
}
