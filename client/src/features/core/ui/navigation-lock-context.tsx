import { createContext, useContext, type ReactNode } from "react";
import { useLogic } from "../logic/use-logic.js";
import { useLogicState } from "../logic/use-logic-state.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { NavigationLockLogic } from "./navigation-lock-logic.js";

const NavigationLockContext = createContext<NavigationLockLogic | null>(null);

/** Owns the navigation lock above the pages, so that each page can hold it. */
export function NavigationLockProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const { logic } = useLogic({
    LogicClass: NavigationLockLogic,
    deps: {
      storage: {},
      services: { history: app.services.history },
      api: {},
      navigationLockEvents: app.navigationLockEvents,
      pageNoticeEvents: app.pageNoticeEvents,
    },
  });
  return (
    <NavigationLockContext.Provider value={logic}>
      {children}
    </NavigationLockContext.Provider>
  );
}

export function useNavigationLock() {
  const logic = useContext(NavigationLockContext);
  if (!logic) {
    throw new Error(
      "useNavigationLock must be used inside NavigationLockProvider",
    );
  }
  return { logic, state: useLogicState(logic) };
}
