import { DEFAULT_WEEK_ENDS_ON } from "@app/common/features/settings/utils/week";
import { useEffect } from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router";
import { useAuth } from "../../auth/ui/auth-context.js";
import { AddActivityPage } from "../../catalog/ui/add-activity-page.js";
import { CatalogSections } from "../../catalog/ui/catalog-sections.js";
import { CatalogSetupProvider } from "../../catalog/ui/catalog-setup-context.js";
import { GoalSettings } from "../../catalog/ui/goal-settings.js";
import { AccountSection } from "../../auth/ui/account-section.js";
import { SessionGate } from "../../auth/ui/session-gate.js";
import { SignInPage } from "../../auth/ui/sign-in-page.js";
import { GoalPage } from "../../goals/ui/goal-page.js";
import { CalendarPage } from "../../days/ui/calendar-page.js";
import { CatalogReloadNotice } from "../../days/ui/catalog-reload-notice.js";
import { JournalProvider, useJournal } from "../../days/ui/journal-context.js";
import {
  LogDateActions,
  LogDateSwitcher,
} from "../../days/ui/log-date-switcher.js";
import { LogPage } from "../../days/ui/log-page.js";
import { InsightsPage } from "../../insights/ui/insights-page.js";
import { ThemeProvider } from "../../settings/ui/settings-context.js";
import { SetupPage } from "../../settings/ui/setup-page.js";
import { useGlobalPlugin, useGlobalReader } from "./global-logic-provider.js";
import { AppShell, type NavView, type ShellView } from "./app-shell.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { ErrorBoundary } from "./error-boundary.js";
import { JournalLoadingShell } from "./journal-loading-shell.js";
import {
  NavigationLockProvider,
  useNavigationLock,
} from "./navigation-lock-context.js";
import { PageNoticeProvider, usePageNotice } from "./page-notice-context.js";
import { PageErrorFallback } from "./error-fallbacks.js";
import type { ProtectedPageContext } from "./signed-in-user.js";

/** The sign-in page was at `/login`. Old links and bookmarks still arrive there. */
function LoginRedirect() {
  const location = useLocation();
  return (
    <Navigate
      to={{ pathname: "/sign-in", search: location.search }}
      replace
      state={location.state}
    />
  );
}

/** The address that opens each page. The old site kept the page in `?view=`. */
const VIEW_PATHS: Record<NavView, string> = {
  log: "/",
  calendar: "/?view=calendar",
  insights: "/insights",
  settings: "/?view=settings",
};

/** The page that an address opens, or `null` when no page has the address. */
function viewOfAddress({
  pathname,
  search,
}: {
  pathname: string;
  search: URLSearchParams;
}): ShellView | null {
  if (pathname.replace(/\/$/, "") === "/insights") {
    return "insights";
  }
  if (pathname !== "/") {
    return null;
  }
  const requested = search.get("view");
  if (requested === "goal" && search.get("goal")) {
    return "goal";
  }
  if (requested === "calendar" || requested === "entries") {
    return "calendar";
  }
  return requested === "settings" || requested === "insights"
    ? (requested as ShellView)
    : "log";
}

/** The pages that open from another page. They have no button in the navigation. */
function subViewOfAddress({
  pathname,
  search,
}: {
  pathname: string;
  search: URLSearchParams;
}): "add-activity" | null {
  // The old site also opened this form at `?view=activity`.
  const requested = search.get("view");
  return pathname === "/" &&
    (requested === "add-activity" || requested === "activity")
    ? "add-activity"
    : null;
}

/** Scrolls to the top when it mounts. The frame gives it a new key for each page. */
function ScrollToTop() {
  const { device } = useFrontendApp().services;
  // Effect: the window scroll position goes to the top when the page mounts.
  useEffect(() => device.scrollToTop(), [device]);
  return null;
}

/** The header and the navigation around the page in the outlet. */
function JournalFrame() {
  const { state: auth } = useAuth();
  const { state } = useJournal();
  const { logic: lock, state: lockState } = useNavigationLock();
  const { logic: pageNotice, state: noticeState } = usePageNotice();
  const { state: catalog } = useGlobalPlugin("catalog");
  const location = useLocation();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const subView = subViewOfAddress({ pathname: location.pathname, search });
  const view = subView
    ? null
    : viewOfAddress({ pathname: location.pathname, search });
  const pageView = subView ?? view;
  // Effect: the address of the router decides which page owns the message slot, so the slot empties when the page changes.
  useEffect(
    () => pageNotice.openView({ view: pageView }),
    [pageNotice, pageView],
  );
  // Each page starts at its top, and so does another goal.
  const viewKey = `${subView ?? view}:${search.get("goal") ?? ""}`;
  // The session gate renders this layout only for a signed-in user.
  const pageContext: ProtectedPageContext = {
    user: { id: auth.userId ?? "" },
  };
  // The sky takes the colour of the mood of the open day.
  const dayColor =
    view === "log"
      ? catalog.moods.find((mood) => mood.id === state.draft.moodId)?.color
      : undefined;
  return (
    <AppShell
      view={view}
      title={
        view === "log" && catalog.catalogLoaded ? <LogDateSwitcher /> : null
      }
      actions={
        view === "log" && catalog.catalogLoaded ? <LogDateActions /> : null
      }
      connection={state.connection}
      dayColor={dayColor}
      locked={lockState.holds.length > 0}
      notice={view === "log" ? null : noticeState.notice}
      onOpen={(next) => {
        if (lock.canLeave()) {
          navigate(VIEW_PATHS[next]);
        }
      }}
    >
      {/* A page that fails leaves the header usable. Navigation clears the failure. */}
      <ErrorBoundary resetKey={location.key} Fallback={PageErrorFallback}>
        {catalog.catalogLoaded ? (
          <Outlet context={pageContext} />
        ) : (
          // Every page waits for the first read of the catalog, as the old site did.
          <JournalLoadingShell
            view={pageView}
            error={
              catalog.loadCatalogState === "error" ? (
                <CatalogReloadNotice />
              ) : null
            }
          />
        )}
      </ErrorBoundary>
      <ScrollToTop key={viewKey} />
    </AppShell>
  );
}

/** Go back to the page that opened this one. A page opened from outside goes to `fallback`. */
function useGoBack(fallback: string): () => void {
  const location = useLocation();
  const navigate = useNavigate();
  const { logic: lock } = useNavigationLock();
  return () => {
    if (!lock.canLeave()) {
      return;
    }
    if (location.key === "default") {
      navigate(fallback, { replace: true });
    } else {
      navigate(-1);
    }
  };
}

/** The goal page, with the catalog and the open day of the log. */
function GoalRoute({
  goalId,
  weekEndsOn,
}: {
  goalId: string;
  weekEndsOn: number;
}) {
  const { state } = useJournal();
  const { state: catalog } = useGlobalPlugin("catalog");
  const [search] = useSearchParams();
  // The page that opened the goal is one step back. A goal opened by its address has none.
  const goBack = useGoBack("/");
  // The frame shows the loading shell until the first read of the catalog.
  if (!state.selectedDate) {
    return <JournalLoadingShell view="goal" />;
  }
  return (
    <>
      <CatalogReloadNotice />
      <GoalPage
        goal={catalog.goals.find(
          (goal) => goal.id === goalId && !goal.archived,
        )}
        settings={
          <GoalSettings
            goalId={goalId}
            returnTo={search.get("from") === "settings" ? "settings" : "log"}
            onClose={goBack}
          />
        }
        initialMonth={state.selectedDate.slice(0, 7)}
        weekEndsOn={weekEndsOn}
        onBack={goBack}
      />
    </>
  );
}

/** The pages that share the address `/`, told apart by `?view=`. */
function JournalViews() {
  const location = useLocation();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const openedFromSetup = search.get("from") === "settings";
  const goBack = useGoBack(openedFromSetup ? "/?view=settings" : "/");
  // The calendar, the goal page and Insights group days into weeks that end on the stored day.
  const { state: settings } = useGlobalPlugin("settings");
  const settingsReader = useGlobalReader("settings");
  // Effect: the pages read the week end from the settings of the app, and a read of the backend fills it.
  useEffect(() => {
    const release = settingsReader.holdSettings();
    void settingsReader.ensureSettings();
    return release;
  }, [settingsReader]);
  const weekEndsOn = settings.weekEndsOn ?? DEFAULT_WEEK_ENDS_ON;
  const subView = subViewOfAddress({ pathname: location.pathname, search });
  if (subView === "add-activity") {
    return (
      <AddActivityPage
        requestedGroupId={
          search.get("group") ?? search.get("groupId") ?? undefined
        }
        returnTo={openedFromSetup ? "settings" : "log"}
        onClose={goBack}
      />
    );
  }
  const view = viewOfAddress({ pathname: location.pathname, search });
  if (view === "calendar") {
    return <CalendarPage weekEndsOn={weekEndsOn} />;
  }
  if (view === "goal") {
    return (
      <GoalRoute goalId={search.get("goal") ?? ""} weekEndsOn={weekEndsOn} />
    );
  }
  if (view === "settings") {
    return (
      <SetupPage
        account={<AccountSection />}
        catalog={
          <CatalogSections
            onAddActivity={(groupId) =>
              navigate(
                `/?view=add-activity&group=${encodeURIComponent(groupId)}&from=settings`,
              )
            }
            onConfigureGoal={(goalId) =>
              navigate(
                `/?view=goal&goal=${encodeURIComponent(goalId)}&from=settings`,
              )
            }
          />
        }
      />
    );
  }
  if (view === "insights") {
    return <InsightsPage weekEndsOn={weekEndsOn} />;
  }
  return (
    <LogPage
      onOpenGoal={(goalId) =>
        navigate(`/?view=goal&goal=${encodeURIComponent(goalId)}`)
      }
      onAddActivity={(groupId) =>
        navigate(
          `/?view=add-activity&group=${encodeURIComponent(groupId)}&from=log`,
        )
      }
    />
  );
}

function NotFoundPage() {
  return (
    <section className="page-section">
      <div className="page-intro">
        <p className="eyebrow">Your journal</p>
        <h1>Page not found</h1>
        <p className="muted">This page could not be found.</p>
      </div>
    </section>
  );
}

/** Router-agnostic composition: BrowserRouter in live, MemoryRouter in tests. */
export function AppRoutes() {
  return (
    <ThemeProvider>
      <Routes>
        <Route
          path="/sign-in"
          element={
            <main className="auth-shell">
              <SignInPage />
            </main>
          }
        />
        <Route path="/login" element={<LoginRedirect />} />
        <Route element={<SessionGate />}>
          <Route
            element={
              <PageNoticeProvider>
                <NavigationLockProvider>
                  <JournalProvider>
                    <CatalogSetupProvider>
                      <JournalFrame />
                    </CatalogSetupProvider>
                  </JournalProvider>
                </NavigationLockProvider>
              </PageNoticeProvider>
            }
          >
            <Route path="/" element={<JournalViews />} />
            <Route path="/insights" element={<JournalViews />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </ThemeProvider>
  );
}
