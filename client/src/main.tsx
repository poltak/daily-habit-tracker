import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { ErrorBoundary } from "./features/core/ui/error-boundary.js";
import { AppErrorFallback } from "./features/core/ui/error-fallbacks.js";
import { FrontendAppProvider } from "./features/core/ui/frontend-app-context.js";
import { AppRoutes } from "./features/core/ui/routes.js";
import "./features/core/ui/styles/01-reset.css";
import "./features/core/ui/styles/02-globals-a.css";
import "./features/core/ui/styles/02-globals-b.css";
import "./features/core/ui/styles/02-globals-c.css";
import "./features/core/ui/styles/05-insights.css";
import "./features/core/ui/styles/06-port-additions.css";
import { createApp } from "./features/core/live/index.js";
import {
  GlobalLogicProvider,
  useGlobalPlugin,
  useResetGlobalData,
} from "./features/core/ui/global-logic-provider.js";
import { ErrorHistoryStore } from "./features/core/ui/tracked-errors-store.js";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("The root element is missing from index.html");
}

const app = createApp({
  browserStorage: window.localStorage,
  // An empty value in a `.env` file also means the page's own origin.
  baseUrl: import.meta.env.VITE_API_BASE_URL || window.location.origin,
  // The console shows every entry in development, and only problems in a build.
  logLevel: import.meta.env.DEV ? "debug" : "warn",
});
const { logger } = app.services;

// The Vite dev server must not get a worker: it would serve old files.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => undefined);
  });
}

function Application() {
  const { logic: auth, state } = useGlobalPlugin("auth");
  const resetGlobalData = useResetGlobalData();
  return (
    <ErrorHistoryStore userId={state.userId}>
      {(errors) => (
        <ErrorBoundary
          Fallback={AppErrorFallback}
          beforeReset={async () => {
            resetGlobalData();
            await auth.refresh();
          }}
          capture={errors}
        >
          {/* A page opens in the click that asked for it, as the old site did. */}
          <BrowserRouter useTransitions={false}>
            <AppRoutes />
          </BrowserRouter>
        </ErrorBoundary>
      )}
    </ErrorHistoryStore>
  );
}

createRoot(rootElement, {
  // React reports every rendering error here: one that an error boundary
  // caught, and one that nothing caught.
  onCaughtError: (error, { componentStack }) => {
    logger.error("A component failed to render", { error, componentStack });
  },
  onUncaughtError: (error, { componentStack }) => {
    logger.error("A component failed to render outside an error boundary", {
      error,
      componentStack,
    });
    void app.services.errorCapture.capture({
      level: "error",
      key: "render:uncaught",
      title: "The app could not render",
      message:
        "Open the page again. If the problem continues, reload the page.",
      source: "frontend",
      path: window.location.pathname,
      details: {
        message: error instanceof Error ? error.message : String(error),
        componentStack: componentStack ?? null,
      },
    });
  },
}).render(
  <StrictMode>
    <FrontendAppProvider app={app}>
      <GlobalLogicProvider>
        <Application />
      </GlobalLogicProvider>
    </FrontendAppProvider>
  </StrictMode>,
);
