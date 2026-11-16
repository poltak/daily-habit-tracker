// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter, Outlet, Route } from "react-router";
import { createFullApplication } from "../tests/full-application.js";
import { FrontendAppProvider } from "./frontend-app-context.js";
import { AppRoutes } from "./routes.js";

afterEach(cleanup);

const publicRoutes = (
  <Route path="/login" element={<h1>Selected sign-in page</h1>} />
);
const protectedRoutes = (
  <Route path="/work" element={<h1>Selected workspace</h1>} />
);
const layout = (
  <main aria-label="Selected layout">
    <Outlet />
  </main>
);

describe("app route composition", () => {
  it("uses the selected protected routes and layout after checking the real session", async () => {
    const { frontend } = await createFullApplication();
    render(
      <FrontendAppProvider app={frontend}>
        <MemoryRouter initialEntries={["/work"]}>
          <AppRoutes
            publicRoutes={publicRoutes}
            protectedRoutes={protectedRoutes}
            layout={layout}
          />
        </MemoryRouter>
      </FrontendAppProvider>,
    );
    expect(
      await screen.findByRole("heading", { name: "Selected workspace" }),
    ).toBeTruthy();
    expect(screen.getByRole("main", { name: "Selected layout" })).toBeTruthy();
    expect(
      screen.queryByRole("navigation", { name: "Main navigation" }),
    ).toBeNull();
  });

  it("does not expose a selected protected route without a session", async () => {
    const { frontend } = await createFullApplication({ authenticated: false });
    render(
      <FrontendAppProvider app={frontend}>
        <MemoryRouter initialEntries={["/work"]}>
          <AppRoutes
            publicRoutes={publicRoutes}
            protectedRoutes={protectedRoutes}
            layout={layout}
          />
        </MemoryRouter>
      </FrontendAppProvider>,
    );
    expect(
      await screen.findByRole("heading", { name: "Selected sign-in page" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Selected workspace" }),
    ).toBeNull();
    expect(screen.queryByRole("main", { name: "Selected layout" })).toBeNull();
  });
});
