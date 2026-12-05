import type { FullApplication } from "../../core/tests/full-application.js";

/**
 * The deps that a Logic of a page takes: the app, and the reader of the
 * settings plugin. A test starts the plugin here, so that it merges the
 * changes of each write.
 */
export async function withSettingsReader(app: FullApplication) {
  await app.global.plugins.settings.initialize();
  return { ...app.frontend, settings: app.global.plugins.settings.reader };
}
