import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useLogic } from "../logic/use-logic.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { toastManager } from "./coss/toast.js";
import { ErrorsLogic } from "./errors-logic.js";
import { ErrorHistorySheet } from "./registry/errors/error-history-sheet.js";

const ErrorsContext = createContext<ErrorsLogic | null>(null);

export function ErrorTrackingProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: ReactNode;
}) {
  const app = useFrontendApp();
  const deps = useMemo(
    () => ({ ...app, userId, notifications: toastManager }),
    [app, userId],
  );
  const { logic, state } = useLogic({ LogicClass: ErrorsLogic, deps });
  return (
    <ErrorsContext.Provider value={logic}>
      {state.isReady ? children : null}
      <ErrorHistorySheet logic={logic} />
    </ErrorsContext.Provider>
  );
}

export function useErrors(): ErrorsLogic {
  const logic = useContext(ErrorsContext);
  if (!logic) {
    throw new Error("ErrorTrackingProvider is missing");
  }
  return logic;
}
