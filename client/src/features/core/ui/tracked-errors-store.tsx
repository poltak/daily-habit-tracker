import type { ReactNode } from "react";
import { useLogic } from "../logic/use-logic.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { ErrorsLogic } from "./registry/errors/errors-logic.js";

// Daymark keeps its own stylesheet and does not load the coss toasts, so the
// history gives no notification. The entries still reach the server.
const NO_NOTIFICATIONS = {
  add: () => "",
  close: () => {},
};

/**
 * The template's ErrorTrackingProvider, without its sheet and its toasts:
 * both are coss parts, which need the Tailwind theme that Daymark does not
 * load.
 */
export function ErrorHistoryStore({
  userId,
  children,
}: {
  userId: string | null;
  children: (errors: ErrorsLogic) => ReactNode;
}) {
  const app = useFrontendApp();
  const { logic, state } = useLogic({
    LogicClass: ErrorsLogic,
    deps: { ...app, userId, notifications: NO_NOTIFICATIONS },
  });
  return state.isReady ? children(logic) : null;
}
