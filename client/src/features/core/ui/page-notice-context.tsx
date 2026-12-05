import { createContext, useContext, type ReactNode } from "react";
import { useLogic } from "../logic/use-logic.js";
import { useLogicState } from "../logic/use-logic-state.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { PageNoticeLogic } from "./page-notice-logic.js";

const PageNoticeContext = createContext<PageNoticeLogic | null>(null);

/** Owns the message slot above the pages, so the shell can show what a page sent. */
export function PageNoticeProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const { logic } = useLogic({
    LogicClass: PageNoticeLogic,
    deps: {
      storage: {},
      services: {},
      api: {},
      pageNoticeEvents: app.pageNoticeEvents,
    },
  });
  return (
    <PageNoticeContext.Provider value={logic}>
      {children}
    </PageNoticeContext.Provider>
  );
}

export function usePageNotice() {
  const logic = useContext(PageNoticeContext);
  if (!logic) {
    throw new Error("usePageNotice must be used inside PageNoticeProvider");
  }
  return { logic, state: useLogicState(logic) };
}
