import type { SettingsGlobalPlugin } from "./ui/settings-global-plugin.js";

/** What a Logic of a page gets in `deps` to read, load and save the settings. */
export type SettingsReader = SettingsGlobalPlugin["reader"];
