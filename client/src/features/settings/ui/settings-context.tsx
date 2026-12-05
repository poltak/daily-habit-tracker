import { createContext, useContext, type ReactNode } from "react";
import { useLogic } from "../../core/logic/use-logic.js";
import { useLogicState } from "../../core/logic/use-logic-state.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { ThemeLogic } from "./theme-logic.js";

const ThemeContext = createContext<ThemeLogic | null>(null);

/** Owns the theme of this device for the life of the page, so that every page, also the sign-in page, shows it. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const { logic } = useLogic({
    LogicClass: ThemeLogic,
    deps: {
      storage: { settings: app.storage.settings },
      services: { theme: app.services.theme },
      api: {},
    },
  });
  return (
    <ThemeContext.Provider value={logic}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const logic = useContext(ThemeContext);
  if (!logic) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return { logic, state: useLogicState(logic) };
}
