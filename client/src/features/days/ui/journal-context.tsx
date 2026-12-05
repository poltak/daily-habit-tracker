import { createContext, useContext, type ReactNode } from "react";
import { useLogic } from "../../core/logic/use-logic.js";
import { useLogicState } from "../../core/logic/use-logic-state.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { useGlobalReader } from "../../core/ui/global-logic-provider.js";
import { JournalLogic } from "./journal-logic.js";

const JournalContext = createContext<JournalLogic | null>(null);

/**
 * Owns the log for the whole session, so that the open day and the search stay
 * when the owner opens another page and comes back.
 */
export function JournalProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const catalog = useGlobalReader("catalog");
  const { logic } = useLogic({
    LogicClass: JournalLogic,
    deps: {
      storage: { days: app.storage.days },
      services: {
        clock: app.services.clock,
        dialogs: app.services.dialogs,
        device: app.services.device,
        timers: app.services.timers,
        windowFocus: app.services.windowFocus,
      },
      api: app.api,
      catalogEvents: app.catalogEvents,
      catalog,
    },
  });
  return (
    <JournalContext.Provider value={logic}>{children}</JournalContext.Provider>
  );
}

export function useJournal() {
  const logic = useContext(JournalContext);
  if (!logic) {
    throw new Error("useJournal must be used inside JournalProvider");
  }
  return { logic, state: useLogicState(logic) };
}
