import { useLogic } from "../../core/logic/use-logic.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { MaterialIcon } from "../../core/ui/material-icon.js";
import { ExportLogic } from "./export-logic.js";

/** The button that downloads a copy of the journal. */
export function ExportSection() {
  const app = useFrontendApp();
  const { logic, state } = useLogic({
    LogicClass: ExportLogic,
    deps: {
      storage: {},
      services: { downloads: app.services.downloads },
      api: app.api,
      navigationLockEvents: app.navigationLockEvents,
      pageNoticeEvents: app.pageNoticeEvents,
    },
  });
  const busy = state.exportState === "running";
  return (
    <section className="settings-card export-card">
      <div>
        <p className="eyebrow">Portability</p>
        <h2>Keep a copy of your data</h2>
        <p className="muted">
          Download a versioned JSON export whenever you want.
        </p>
      </div>
      <button
        type="button"
        className="secondary-button"
        aria-busy={busy}
        disabled={busy}
        onClick={() => void logic.download()}
      >
        {busy ? (
          <span className="spinner" aria-hidden="true" />
        ) : (
          <MaterialIcon name="download" />
        )}{" "}
        {busy ? "Exporting…" : "Export JSON"}
      </button>
    </section>
  );
}
