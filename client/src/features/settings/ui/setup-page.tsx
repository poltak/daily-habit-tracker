import {
  DEFAULT_WEEK_ENDS_ON,
  WEEKDAY_NAMES,
  weekRangeLabel,
} from "@app/common/features/settings/utils/week";
import type { ReactNode } from "react";
import { useLogic } from "../../core/logic/use-logic.js";
import { useGlobalPlugin } from "../../core/ui/global-logic-provider.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { MaterialIcon } from "../../core/ui/material-icon.js";
import type { ThemePreference } from "../utils/theme.js";
import { ExportSection } from "./export-section.js";
import { useTheme } from "./settings-context.js";
import { WeekLogic } from "./week-logic.js";

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  description: string;
  icon: string;
}> = [
  {
    value: "system",
    icon: "settings_brightness",
    label: "System",
    description: "Follow your device setting",
  },
  {
    value: "light",
    icon: "light_mode",
    label: "Light",
    description: "Keep the warm Daymark palette",
  },
  {
    value: "dark",
    icon: "dark_mode",
    label: "Dark",
    description: "Use a softer low-light palette",
  },
];

interface SetupPageProps {
  /** The sign-in part: the passkeys, the connected apps, and sign-out. The auth feature supplies it. */
  account: ReactNode;
  /** The activity groups and the goals. The catalog feature supplies them. */
  catalog: ReactNode;
}

/** The Setup page: the theme of this device, the week, the catalog, and the account. */
export function SetupPage({ account, catalog }: SetupPageProps) {
  const app = useFrontendApp();
  const theme = useTheme();
  const settings = useGlobalPlugin("settings");
  const weekEndsOn = settings.state.weekEndsOn ?? DEFAULT_WEEK_ENDS_ON;
  const { logic: week, state: weekState } = useLogic({
    LogicClass: WeekLogic,
    deps: {
      storage: {},
      services: {},
      api: app.api,
      navigationLockEvents: app.navigationLockEvents,
      pageNoticeEvents: app.pageNoticeEvents,
      settings: settings.logic.reader,
    },
  });
  const weekBusy =
    settings.state.loadSettingsState === "running" ||
    weekState.saveState === "running";

  return (
    <section className="page-section settings-page">
      <div className="page-intro">
        <p className="eyebrow">Your setup</p>
        <h1>Make it yours</h1>
        <p className="muted">
          Your space, your routines. Set up a journal that feels like you.
        </p>
      </div>

      <section className="settings-card appearance-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Appearance</p>
            <h2>Choose your theme</h2>
            <p className="muted small-copy">
              System follows your device. Your choice is saved on this device.
            </p>
          </div>
        </div>
        <div
          className="theme-options"
          role="radiogroup"
          aria-label="Appearance theme"
        >
          {THEME_OPTIONS.map((option) => (
            // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- The text of the label is in the nested spans of the old markup, and the rule does not read it.
            <label
              key={option.value}
              className={`theme-option ${theme.state.preference === option.value ? "selected" : ""}`}
            >
              <input
                type="radio"
                name="theme-preference"
                value={option.value}
                checked={theme.state.preference === option.value}
                onChange={() =>
                  theme.logic.select({ preference: option.value })
                }
              />
              <span
                className={`theme-preview theme-preview-${option.value}`}
                aria-hidden="true"
              >
                <i />
                <i />
                <i />
              </span>
              <span className="theme-option-content">
                <span className="theme-option-icon">
                  <MaterialIcon name={option.icon} />
                </span>
                <span className="theme-option-copy">
                  <strong>{option.label}</strong>
                  <small>{option.description}</small>
                </span>
                <span className="theme-option-check">
                  <MaterialIcon name="check" />
                </span>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="settings-card week-card" aria-busy={weekBusy}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">Week</p>
            <h2>Choose when your week ends</h2>
            <p className="muted small-copy">
              {`Weekly goal results, weekly insights, and calendars run ${weekRangeLabel(weekEndsOn)}. This applies on every device.`}
            </p>
          </div>
        </div>
        <label className="goal-config-field week-end-field">
          <span>Week ends on</span>
          <select
            value={String(weekEndsOn)}
            disabled={weekBusy}
            onChange={(event) =>
              void week.changeWeekEnd({
                weekEndsOn: Number(event.target.value),
              })
            }
          >
            {WEEKDAY_NAMES.map((name, weekday) => (
              <option key={name} value={String(weekday)}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </section>

      {catalog}

      <ExportSection />

      {account}
    </section>
  );
}
