import type { Page } from "@playwright/test";

export async function serveCossCssPage(page: Page) {
  const response = await page.request.get("/");
  if (!response.ok()) {
    throw new Error(`Cannot load the built CSS entry: ${response.status()}`);
  }
  const html = await response.text();
  const styles = [...html.matchAll(/<link\b[^>]*>/g)]
    .map(([link]) => link)
    .filter((link) => /\brel=["']stylesheet["']/.test(link));
  if (!styles.length) {
    throw new Error("The built app has no stylesheet link.");
  }
  await page.route("**/__coss-css", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head>${styles.join("\n")}</head><body><main>
      <div role="status" aria-label="Skeleton animation" class="animate-skeleton">Loading</div>
      <div role="status" aria-label="success-odd" class="animate-toast-success-odd motion-reduce:animate-none">Saved</div>
      <div role="status" aria-label="success-even" class="animate-toast-success-even motion-reduce:animate-none">Saved</div>
      <div role="status" aria-label="error-odd" class="animate-toast-error-odd motion-reduce:animate-none">Failed</div>
      <div role="status" aria-label="error-even" class="animate-toast-error-even motion-reduce:animate-none">Failed</div>
      <p class="font-sans">Font sans</p><p class="font-heading">Font heading</p><p class="font-mono">Font mono</p>
      <p class="hidden sm:block">Breakpoint sm</p><p class="hidden md:block">Breakpoint md</p>
      <p class="hidden lg:block">Breakpoint lg</p><p class="hidden xl:block">Breakpoint xl</p>
      <p class="hidden 2xl:block">Breakpoint 2xl</p><p class="hidden 3xl:block">Breakpoint 3xl</p>
      <p class="hidden 4xl:block">Breakpoint 4xl</p>
    </main></body></html>`,
    }),
  );
}
