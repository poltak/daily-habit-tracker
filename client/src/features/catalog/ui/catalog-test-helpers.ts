import type { FullApplication } from "../../core/tests/full-application.js";

/**
 * The deps that a Logic of a page takes: the app, and the reader of the
 * catalog plugin. In the app, the global Logic starts the plugin. A test
 * starts it here, so that it merges the changes of each write.
 */
export async function withCatalogReader(app: FullApplication) {
  await app.global.plugins.catalog.initialize();
  return { ...app.frontend, catalog: app.global.plugins.catalog.reader };
}

export async function withSeededCatalog(app: FullApplication) {
  await app.backend.logic.catalog.read();
  return withCatalogReader(app);
}
