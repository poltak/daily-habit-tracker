import { createContext, useContext, type ReactNode } from "react";
import {
  useLogic,
  useLogicInstance,
  type LogicStateStore,
} from "../logic/use-logic.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { GlobalLogic } from "./global-logic.js";
import type { GlobalPlugins } from "./global-plugins.js";

interface GlobalLogicContextValue {
  logic: GlobalLogic;
  state: GlobalLogic["state"];
}

const GlobalLogicContext = createContext<GlobalLogicContextValue | null>(null);

export function GlobalLogicProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const value = useLogic({
    LogicClass: GlobalLogic,
    // `app.api` is stable. A route such as `app.api.me` is a new object on
    // each read, so it must not be here.
    deps: {
      storage: app.storage,
      services: app.services,
      api: app.api,
      apiAccessEvents: app.apiAccessEvents,
      apiWriteEvents: app.apiWriteEvents,
    },
  });
  return (
    <GlobalLogicContext.Provider value={value}>
      {children}
    </GlobalLogicContext.Provider>
  );
}

function useGlobalLogic(): GlobalLogicContextValue {
  const value = useContext(GlobalLogicContext);
  if (!value) {
    throw new Error("useGlobalLogic must be used inside GlobalLogicProvider");
  }
  return value;
}

/** One plugin and its state. The component renders again only for that plugin. */
export function useGlobalPlugin<Name extends keyof GlobalPlugins>(
  name: Name,
): {
  logic: GlobalPlugins[Name];
  state: Readonly<GlobalPlugins[Name]["state"]>;
} {
  const plugin: GlobalPlugins[Name] = useGlobalLogic().logic.plugins[name];
  // TypeScript cannot resolve the state type of a plugin that `Name` picks.
  const state = useLogicInstance(
    plugin as LogicStateStore<GlobalPlugins[Name]["state"]>,
  );
  return { logic: plugin, state };
}

export function useGlobalReader<Name extends keyof GlobalPlugins>(
  name: Name,
): GlobalPlugins[Name]["reader"] {
  return useGlobalLogic().logic.plugins[name].reader;
}

/** Forgets the global data, as an error boundary does before it retries. */
export function useResetGlobalData(): () => void {
  const { logic } = useGlobalLogic();
  return () => logic.resetData();
}
