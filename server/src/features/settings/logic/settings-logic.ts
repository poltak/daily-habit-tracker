import {
  DEFAULT_WEEK_ENDS_ON,
  isWeekday,
} from "@app/common/features/settings/utils/week";
import { Logic } from "@app/common/features/core/logic/logic";
import type { Settings } from "@app/common/features/settings/types";
import type { BackendLogicProps } from "../../core/logic/types.js";
import type { AppSettingRow } from "../storage/types.js";

type SettingsProps = BackendLogicProps<"settings", "clock">;

export class SettingsLogic extends Logic<SettingsProps, Record<string, never>> {
  constructor(deps: SettingsProps) {
    super({ deps, initialState: {} });
  }

  async read(): Promise<Settings> {
    const stored = Number(await this.deps.storage.settings.readWeekEndsOn());
    // A value that is not a weekday is read as the default, as the old app did.
    return { weekEndsOn: isWeekday(stored) ? stored : DEFAULT_WEEK_ENDS_ON };
  }

  /** The weekday (0 is Sunday) on which a week ends. */
  async readWeekEndsOn(): Promise<number> {
    return (await this.read()).weekEndsOn;
  }

  /** Every row, for the export file. */
  exportRows(): Promise<AppSettingRow[]> {
    return this.deps.storage.settings.listAll();
  }

  /** Save the settings in the patch, and return all settings. */
  async update({
    patch,
  }: {
    patch: { weekEndsOn?: number | undefined };
  }): Promise<Settings> {
    if (patch.weekEndsOn !== undefined) {
      await this.deps.storage.settings.saveWeekEndsOn({
        weekEndsOn: patch.weekEndsOn,
        updatedAt: new Date(this.deps.services.clock.now()).toISOString(),
      });
    }
    return this.read();
  }
}
