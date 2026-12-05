import { createContext, useContext, type ReactNode } from "react";
import { useLogic } from "../../core/logic/use-logic.js";
import { useLogicState } from "../../core/logic/use-logic-state.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { useGlobalReader } from "../../core/ui/global-logic-provider.js";
import { CatalogSetupLogic } from "./catalog-setup-logic.js";

const CatalogSetupContext = createContext<CatalogSetupLogic | null>(null);

/**
 * Owns the Setup catalog for the whole session. A page that changes the
 * catalog elsewhere, such as the goal page, leaves its notice here for the
 * Setup page to show.
 */
export function CatalogSetupProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const catalog = useGlobalReader("catalog");
  const { logic } = useLogic({
    LogicClass: CatalogSetupLogic,
    deps: {
      storage: {},
      services: { clock: app.services.clock, dialogs: app.services.dialogs },
      api: app.api,
      catalogEvents: app.catalogEvents,
      catalog,
      navigationLockEvents: app.navigationLockEvents,
      pageNoticeEvents: app.pageNoticeEvents,
    },
  });
  return (
    <CatalogSetupContext.Provider value={logic}>
      {children}
    </CatalogSetupContext.Provider>
  );
}

export function useCatalogSetup() {
  const logic = useContext(CatalogSetupContext);
  if (!logic) {
    throw new Error("useCatalogSetup must be used inside CatalogSetupProvider");
  }
  return { logic, state: useLogicState(logic) };
}
