# UI components

Use stock coss UI on Base UI. Pages import its defining files directly, with
stock props, variants, and sizes. Do not add a wrapper layer or edit generated
files. Use plain Tailwind markup for page layout. /components shows the parts.

## Foundation

- Each UI component uses only Base UI as its foundation. A part from any
  registry, and each package it needs, must build on Base UI. Do not add a
  part that brings another primitive library.
- Style parts and pages only with Tailwind utility classes. Do not add a CSS
  file, a CSS module, or CSS-in-JS. A computed value can go in the style
  attribute as a CSS variable that a Tailwind class reads. The theme files in
  [Theme](#theme) are the only CSS: they hold tokens, base rules, and the
  shared page classes that they define, such as .ui-page-content. Do not add
  a rule there that styles one part.
- An own part looks like coss. Use the token and the class that coss uses for
  the same role: surfaces, borders, radius, text, control sizes, spacing,
  focus ring, hover, disabled, and icon sizes. Invent no color, size, radius,
  shadow, or spacing. [The UI style guide](ui-style-guide.md) lists them.
- When an outside library's look does not fit, install only its logic, such
  as hooks, untouched. Build its visual part as an own part with coss parts
  and coss tokens, and keep its license.

## Lookup order

1. A coss part at https://coss.com/ui.
2. A coss particle at https://coss.com/ui/particles, named @coss/p-<part>-<n>.
3. A shadcn component, block, or chart at https://ui.shadcn.com/docs/components,
   https://ui.shadcn.com/blocks, or https://ui.shadcn.com/charts, in its Base UI
   version. Use one only when coss has no part or particle for the need.
4. A WorldBrain core part.
5. A project part.
6. A local part.

Read registry JSON and package requirements before installation. A new
package needs approval.
Use a stock prop or variant before writing a part. Do not rename coss props.
Product behavior belongs in UI Logic, not a control wrapper or React state.

Read https://coss.com/ui/r/p-<name>.json and copy the particle markup into the
page. Keep its classes and structure. Change only text, data, and handlers.
Do not install particles into coss/. Copy a shadcn block or chart the same
way: keep its composition, and use coss parts and coss tokens for its parts.
Copy a shared shadcn component into the correct registry below and keep its
license. Do not run shadcn add.

## Generated source

Paths below start at frontend/src/features/core/ui/.

- coss/ contains CLI output and the upstream MIT LICENSE.
- components/ contains project parts. A template sync keeps them.
- core/ is empty by design. There are no WorldBrain wrapper parts.
- registry/ holds only template parts. List them in the root registry.json.
  Both paths are template-owned.
- project-registry/ holds project parts. List them in the root
  registry.project.json. Both paths are project-owned. A sync adds them one time
  and does not change them after that.

Use these registries for shared parts that coss does not supply, copied
shadcn components, and approved forks. Each list names files only in its own
folder. Names must be unique across both lists. Show parts from both in
/components. Run pnpm run check:registry to check and build both lists.
For an older project, move project items out of registry.json into
registry.project.json and move their source into project-registry/. The
template-owned files check flags project items left in registry.json.

Use vendor/<registry>/ for source copied from another shadcn-format registry,
such as vendor/audiocn/ for audio hooks. Keep each registry's LICENSE file in
its subfolder. Never edit or format the copied source. Put your own visual
parts in registry/ for the template, or project-registry/ for a project.
Wrap the vendor source there. Pages must import the
registry part, not vendor/ directly. The vendor folder is project-owned;
lint, formatting, and the file-size limit skip it. Typecheck still covers it.

For audiocn audio logic, add qualified names such as
@audiocn/use-visibility to scripts/vendor-components.project.json. Template
names go in scripts/vendor-components.json. Run pnpm exec node
scripts/install-vendor.ts to install the listed hooks and libraries into
vendor/audiocn/. The pinned shadcn CLI checks all npm requirements first and
installs no packages. A missing package stops the command and needs approval.
The installer copies the upstream LICENSE and checks its SHA-256 hash.
Build a coss-styled visual part around the audio logic in registry/ for the
template, or project-registry/ for a project. Do not install audiocn visuals.
Registry theme output stays in the temporary workspace. It does not change
the coss theme or add an audio color palette.
Run pnpm run check:vendor to compare all listed source bytes and the LICENSE
with upstream. It rejects missing, changed, and extra source. A sync keeps
the project list and vendor source. Only @coss and @audiocn are configured.

Run pnpm exec node scripts/install-coss.ts <name> to install or refresh.
Template names go in scripts/coss-components.json. Project additions go in
scripts/coss-components.project.json. Add each template-generated file by exact
path to templateOwned in scripts/template-paths.json. The project list is
projectOwned. Do not take coss base files over with ownPaths.

Install coss parts only through install-coss.ts, and vendor source only
through install-vendor.ts. Never run shadcn add directly.
The CLI has no coss style preset. components.json keeps base-mira for schema
compatibility, not permission to install its parts. The installer selects
the explicit @coss registry. Generation isolates every alias in a temporary
workspace, checks npm requirements first, then reads dry-run source and CSS.
It never installs packages. Do not format generated files. Lint skips the
generated `coss/` folder, because `check:coss` keeps it equal to the registry
and a lint finding there cannot be fixed. Typecheck still covers it. Only
generated files have lint and size exceptions. Keep the LICENSE, checked with
SHA-256.

The frontend sets exactOptionalPropertyTypes to false for unmodified stock
coss props. Backend and common keep it on. Adapt particles with router links
and existing UI Logic outside coss/. Do not add Next.js or copy demo state.

## Theme

- coss.css contains generated light and dark colors, base rules, and component
  CSS. The Vite seed imports Tailwind with Preflight and tw-animate-css.
- The installer moves coss animation and font variables from .theme into
  @theme. It keeps their values and keyframes. The byte check uses this same
  transform. WorldBrain font mappings select the local Fontsource fonts.
- worldbrain.css loads Inter Variable and Geist Mono Variable from Fontsource.
  They replace the three coss Next font registry items in Vite.
- worldbrain.css sets Tailwind breakpoints to the stock coss hook values,
  including md at 800px. check:coss-css checks all seven values in built CSS.
- project.css holds project additions. A template sync keeps it.
- theme.css imports coss, WorldBrain, then project CSS. app.css loads the theme.

Keep the layer order and Preflight. Use coss color roles, not a second palette.
Layout tokens supply page widths and heading line heights, not control sizes.
BrowserColorSchemeService sets .dark before React starts and respects the
light or dark data-theme override. WorldBrain sets native color-scheme.
Use cn from coss/lib/utils.ts. The stock mono font uses
@fontsource-variable/geist-mono, not geist or next/font.

## Pages and checks

Compose the coss sidebar directly in routes.tsx. ProtectedLayout owns signed-in
width and padding once, inside SidebarInset. Pages render only their content.
The auth route layout centres the p-card-2 card once. Public routes, session
states, and the app fallback use .ui-page-content for their frame and h1 style.
Do not invent data-slot names. Use one native h1, then h2. Match sibling edges.
Do not add headings during a control conversion. Do not import
Base UI in product pages. Use Lucide icons. Keep link destinations, new-tab
indicators, keyboard use, accessible names, and focus rings.

Own markup has no bracket values, including variants. Gap, space, and padding use
0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 6, or 8, or a named spacing token. A named token
must have a `--spacing-<name>` value in the `@theme` block of a theme file.
Do not override stock control typography or sizes. Use flex or grid for layout,
not cards inside cards for spacing.

Use Form errors, Field name, and FieldError, as p-form-1 does. Base UI connects
labels, controls, and errors. Do not wire their IDs, invalid state, descriptions,
or error matching by hand. UI Logic maps server errors to field names.
Put layout classes on Form, not a CardPanel that holds only that form.
One submit button goes directly in Form. Two or more actions share one
flex gap-2 row. Keep Field vertical. Copy p-checkbox-3 and p-radio-group-2
for choice rows. Copy p-switch-3 for settings rows with a description.
Use CardTitle for sibling section titles. Auth result states
use CardHeader and CardTitle, as p-card-2 does. Do not restyle stock parts.

Put alert buttons in AlertAction after AlertDescription, as p-alert-3 does.
Mount one ToastProvider and one TooltipProvider around AppRoutes in main.tsx.
Do not add gallery providers or disable the stock toast timeout.

Use Button loading for busy actions, also through a render prop. Sidebar Buttons
use variant="ghost" and justify-start to match the other rows. Keep the
button text and set aria-label to its action name. Coss hides the text by
color. Its spinner adds "Loading" to a name without aria-label. Do not add
a spinner or aria-busy. Set dialog initialFocus to a ref on an owned action,
not a selector of generated markup.

pnpm run check:coss compares the combined template and project list with the
complete generated folder and CSS. It rejects missing, changed, or extra files
and checks the LICENSE hash. Only a leading use client directive is ignored.
The check needs the live registry. It does not check adapted particles, project
CSS, font assets, behavior, or appearance. Run app tests, browser tests, and
ui:screens. Inspect both widths and themes.

pnpm run ui:style-guide writes ui-style-guide.md from coss.css and the
generated parts. install-coss.ts runs it after each install. pnpm run
check:style-guide fails when the guide does not match the parts.

pnpm run check:coss-css builds the frontend and checks that its CSS defines
each animate-* and font-* utility used by generated coss parts. pnpm run check
runs it too.

Markdown is not installed. react-markdown and remark-gfm need approval.
