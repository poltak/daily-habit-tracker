# UI components

Use stock coss UI on Base UI: its sizes, colors, base styles, and component
CSS. Do not edit generated files. Pages import parts from their defining files,
with no wrapper that renames their props. `/components` shows the installed parts.

## Lookup order

1. A coss part at `https://coss.com/ui`.
2. A coss particle at `https://coss.com/ui/particles`, named `@coss/p-<component>-<n>`.
3. A shadcn part or block from `base-mira`.
4. A WorldBrain core part.
5. A project part.
6. A feature-local part.

Read the registry JSON and package requirements first. A new package needs
the person's approval. Use a fitting prop or variant before writing a part.

## Generated parts

Paths below start at `frontend/src/features/core/ui/`:

- `coss/` contains CLI output and the upstream MIT `LICENSE`.
- `shadcn/` contains CLI output for parts that coss lacks. `item` remains here.
  Its registry dependency also needs the stock shadcn `separator`.
- `core/` contains WorldBrain parts: Page, PageHeader, and AppLayout.
- `components/` contains project parts. A template sync keeps them.
- `registry/` contains explicit forks or new controls, not generated parts.

Install or refresh coss parts with
`pnpm exec node scripts/install-coss.ts <name>`. Add template parts to
`scripts/coss-components.json`; projects use
`scripts/coss-components.project.json`. The script combines both lists and
the named parts. Add every template-generated file by exact path to
`templateOwned` in `scripts/template-paths.json`. The project list is project-owned.

The script uses the pinned local CLI with isolated coss aliases, not just
`--path`. It reads `--dry-run --view` output and writes it without changes.
It checks package requirements first. It never installs packages. Do not
edit or format generated files. Only generated folders have lint and size exceptions.

The frontend sets `exactOptionalPropertyTypes: false`. Stock coss parts pass
explicit `undefined` values through optional props. This flag lets them compile
without edits. Backend and common keep the flag on. The Vite coverage config
also uses a defined empty threshold, so its type works with either flag value.

For a particle, read `https://coss.com/ui/r/p-<component>-<n>.json`.
Use the install script with its registry name to inspect or install its source.
Next-oriented imports can need a router adaptation; do not add Next.js.
Compose adapted particles in pages, outside the generated folder. Put product
state in UI Logic, not React state.

Pages use `p-card-2` for authentication, `p-card-11` for notes, `p-empty-1`
for empty sections, `p-alert-3` for a failed notes load, and `p-menu-6` for
gallery menu groups. Links use React Router. Existing UI Logic owns form
values, requests, and gallery actions. Particle demo state is not copied.

Install a shadcn-only part with
`pnpm exec shadcn add --cwd frontend --yes --overwrite <name>`.
Add it to the matching shadcn component list. Keep its aliases separate from
coss. Do not install a shadcn replacement for a coss part.

## Theme and fonts

- `coss.css` is CLI-generated CSS from `@coss/style`: all light and dark
  colors, base rules, and installed component CSS metadata. The script replaces
  the Next font items and default utils dependency with the Vite fonts and coss
  utils. The component list includes the full `@coss/ui` set.
  The Vite seed imports Tailwind, animation CSS, and shadcn's Tailwind support.
  It maps coss color roles and radii to Tailwind utilities.
- `worldbrain.css` loads Inter Variable from `@fontsource-variable/inter` and
  Geist Mono Variable from `@fontsource-variable/geist-mono`. They implement
  `@coss/font-sans`, `@coss/font-heading`, and `@coss/font-mono` without
  `next/font`. Do not use the `geist` package or install Next.js.
- Own layout tokens are `--width-page`, `--width-content`,
  `--leading-page-title`, and `--leading-section-title`. There is no own palette,
  contrast input, or system-font override.
- `project.css` holds project additions. A template sync keeps it.
- `theme.css` imports coss, WorldBrain, and project CSS, in that order.
  `app.css` imports the theme. Keep Preflight and the layer order.

Run `pnpm exec node scripts/install-coss.ts` to refresh parts and theme CSS.
For fonts, inspect the three font registry items, get approval for exact package
versions, update Fontsource, and verify its CSS family names in `worldbrain.css`.
Do not run Next's font loader in Vite.

`BrowserColorSchemeService` starts before React. It keeps `.dark` on `html`
in step with the device and the `data-theme="light"` or `"dark"` override.
Coss supplies `.dark` variables and the dark utility variant. WorldBrain sets
the native `color-scheme`; it does not copy the palette.

Use theme roles, not fixed colors. Own code uses `cn` from
`coss/lib/utils.ts` (clsx and tailwind-merge). Keep the `cn` npm package only
because stock shadcn files import it; it is not redundant yet.

## Verification limits

`pnpm run check:shadcn` regenerates each registry's template and project lists
against that registry. It byte-compares both complete generated folders and
CLI-written coss CSS. It detects missing, changed, and unexpected files.
Only a leading `"use client"` directive, with or without a semicolon, is ignored.
It verifies the upstream MIT license by checksum. CLI dry runs install no packages.

The byte check does not cover adapted particles, WorldBrain or project CSS,
Fontsource assets or family names, runtime behavior, or appearance. Live registry
changes can fail it with the same pinned CLI. Run app tests, browser tests, and
`pnpm run ui:screens`; inspect both widths in both themes.

## Page rules

Use Page once per page; auth routes supply it. Page sets width and spacing.
PageHeader supplies one `h1`, a subtitle, and actions. AppLayout composes the
coss sidebar, account actions, notice, and phone sheet. Pages do not import
Base UI directly. Use the configured Lucide icons.

Keep one `h1`; use `h2` below it. Match sibling headings and content edges.
Use flex or grid, not nested cards for spacing. Own markup has no bracket
values. Gap, space, and padding use only `0`, `0.5`, `1`, `1.5`, `2`, `2.5`,
`3`, `3.5`, `4`, `6`, or `8`. Do not override generated control sizes.
Preserve link destinations, new-tab indicators, focus rings, and keyboard use.

`Markdown` is not installed. It needs approval for `react-markdown` and
`remark-gfm`. Do not add a substitute parser.
