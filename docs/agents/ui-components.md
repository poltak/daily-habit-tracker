# UI components

Use stock coss UI on Base UI. Pages import its defining files directly, with
stock props, variants, and sizes. Do not add a pass-through wrapper around one
coss part or edit generated files. Shared composites of several coss parts
belong in `registry/` (for example `MessagePanel`). Use plain Tailwind markup
for page layout. /components shows the parts.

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
Do not install particles into coss/. Install a shadcn component, block, or
chart with ui:add below. Keep the generated source unchanged. Compose a
coss-styled part around it in the correct registry below. Do not run shadcn add.

## Add a part

Use one command for each outside registry:

```sh
pnpm run ui:add @coss/chat
pnpm run ui:add @audiocn/use-visibility
pnpm run ui:add @shadcn/chart
```

The command accepts several names. Before it writes a list, it reads all
requested items and their registry dependencies. If an npm package is absent
from client/package.json, it names that package and stops without writing
files. Get approval, pin the approved package in client/package.json, then
run the command again. The command never installs npm packages.

In a project, coss names go in scripts/coss-components.project.json and vendor
names go in scripts/vendor-components.project.json. These files are optional.
The template ships neither file. ui:add creates the selected list on first
use in a project. A template sync keeps
these lists and vendor source. In the template, where template-version.json
does not exist, the command writes the lists without .project. It preserves
existing names and removes duplicate names.

@coss and @audiocn are in client/components.json. @shadcn is a built-in CLI
registry, so the CLI rejects an explicit registry entry with that name. The
vendor installer pins its URL to the Base UI base-mira registry. It supports
components, blocks, and charts, and puts their CLI output in vendor/shadcn/.
Block page and data targets stay inside that folder. The installer treats
block pages as components so the Vite CLI does not skip them. Each vendor folder has
its upstream LICENSE, which the installer checks by SHA-256.

## Composition inputs

The template registry has `Waveform`, `LiveWaveform`, and `AudioPlayer` in
`core/ui/registry/audio/`. They use unchanged audiocn logic from `vendor/audiocn/`
and coss controls. `Waveform` takes levels, a position, and optional marks.
`LiveWaveform` takes a level callback or a frame source and uses the source's
history for its first paint. It stops continuous painting when paused or off
screen, but paints once when the theme changes. It reduces painting to four
updates per second when the device requests reduced motion. `AudioPlayer` is controlled. Its
owner supplies playback, seeking, and milliseconds. It opens no microphone
and creates no media element. Its slider exposes seconds to screen readers.
Set `timeLabel` to replace the visible time with a React node. The slider still tells screen readers the audio time in seconds from 0. When `timeLabel` uses a different scale, put the scale in `label`, for example `label="Recording audio time"`.
At 390 px, the time label has about 80 px beside the slider. A longer `timeLabel` wraps to a second line.
`Waveform` and `LiveWaveform` keep `min-w-0` but do not grow as flex items
by default. In a flex row that needs the waveform to fill the remaining space,
add `className="flex-1"` at the call site.
A waveform draws at most one bar for each 4 px of width, so bars stay separate at 390 px.
The live waveform draws the newest samples, one per bar at 50 ms per sample.
Its time window is the bar count times 50 ms, up to five seconds.
When a slow frame skips samples, the live waveform repeats the last level. It never draws a zero that the source did not give.
An empty waveform shows a 1 px border-color baseline.
An unavailable player shows only the border-color baseline and the text 'Audio unavailable'.
It has no seek slider and no time readout. Use the audiocn player hook in an audio Service
or an approved registry integration when the app needs media playback.

For an empty state, an error, an upsell, or another panel that stands in for
content, use `MessagePanel` from `core/ui/registry/message-panel/message-panel.tsx`.
Do not compose the coss `Empty` parts by hand. It takes `title` and optional
`icon`, `subtitle`, `primaryAction`, `secondaryAction`, `children`, `size`,
and `className`. Each action is `{ label, onClick, loading?, disabled? }`.
The primary action is a default Button and the secondary action is an outline
Button, side by side. `children` shows under the buttons. The subtitle wraps
anywhere, so a long error identifier stays inside. Set `size="compact"` for
side panels, lists, and other small surfaces.

For the QR code of a text, such as the `otpauth://` address of an
authenticator app, use `QrCode` from `core/ui/registry/qr-code/qr-code.tsx`.
It takes `value`, a `label` for a screen reader, and `className`. It draws an
SVG with the 4-module quiet zone, black on white in both themes, because many
phone cameras read only dark modules on a light ground. It needs the `uqr`
package.

`ErrorHistory` has no heading. A caller can supply a `FrameHeader` and
`FrameTitle`. Set `emptyState="compact"` to show one muted line, with no card, when no rows show. With no errors, it also hides the filters. When filters hide all rows, the filters stay and the line says 'No errors match these filters'.

`routes.tsx` is editable app wiring. A project changes its routes and
signed-in layout there. The session gate wraps protected routes.
`ComponentLibraryPage` accepts `sections` for a project gallery and `header`
for a project page header. Omit `header` to keep the template header, or pass
`null` when the route layout supplies it. Its own
examples and Logic stay shared. The frontend app types and live and test
composition remain editable starter files.

The gallery shows the stock coss parts first, then the template registry parts, then the project `sections`.

## Generated source

Paths below start at client/src/features/core/ui/.

- coss/ contains CLI output and the upstream MIT LICENSE.
- components/ contains project parts. A template sync keeps them.
- core/ is empty by design. There are no WorldBrain wrapper parts.
- registry/ holds only template parts. List them in the root registry.json.
  Both paths are template-owned.
- project-registry/ holds project parts. List them in the root
  registry.project.json, in the same format as registry.json. Both paths are
  project-owned. The template ships neither path. Create the registry and its
  source folder with the first authored part. A missing project registry is
  empty. A sync does not replace an existing project registry or its source.

Use these registries for shared parts that coss does not supply, composed
shadcn parts, and approved forks. Each list names files only in its own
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

For audiocn, ui:add installs only hooks and libraries into vendor/audiocn/.
Build a coss-styled visual part around the audio logic in registry/ for the
template, or project-registry/ for a project. Do not install audiocn visuals.
Registry theme output stays in the temporary workspace. It does not change
the coss theme or add an audio color palette.
Run pnpm run check:vendor to compare all listed source bytes and the LICENSE
with upstream. It rejects missing, changed, and extra source. A sync keeps
the project list and vendor source.

Use ui:add to install a coss part. Add each template-generated file by exact
path to templateOwned in scripts/template-paths.json. The project list is
projectOwned. Do not take coss base files over with ownPaths.

To restore listed source, run pnpm exec node scripts/install-coss.ts or
pnpm exec node scripts/install-vendor.ts. These lower-level commands do not
record new names. Never run shadcn add directly.
The CLI has no coss style preset. The coss installer selects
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
A toast title can hold user or error text. Make sure that it wraps. Truncating it by length does not stop overflow when the text has no spaces.
The app sets `wrap-anywhere` through the stock ToastProvider `portalProps`.
Toast text inherits this Tailwind rule without a change to generated source.

Use Button loading for busy actions, also through a render prop. Sidebar Buttons
use variant="ghost" and justify-start to match the other rows. Keep the
button text and set aria-label to its action name. When the row shows a count or a state, put it in the aria-label too. Coss hides the text by
color. Its spinner adds "Loading" to a name without aria-label. Do not add
a spinner or aria-busy. Set dialog initialFocus to a ref on an owned action,
not a selector of generated markup.

When an action removes the focused control from a list, move focus to the same
control in the next row, else the previous row, else the empty state.
When the action fails and the control comes back, move focus back to it only if focus is still where the action left it.

pnpm run check:coss compares the combined template and project list with the
complete generated folder and CSS. It rejects missing, changed, or extra files
and checks the LICENSE hash. Only a leading use client directive is ignored.
The check needs the live registry. It does not check adapted particles, project
CSS, font assets, behavior, or appearance. Run app tests, browser tests, and
ui:screens. Inspect both widths and themes.

pnpm run ui:style-guide writes ui-style-guide.md from coss.css and the
generated parts. install-coss.ts runs it after each install. pnpm run
check:style-guide fails when the guide does not match the parts.

pnpm run check:coss-css compiles the frontend CSS and checks that it defines
each animate-* and font-* utility used by generated coss parts. pnpm run check
runs it too.

## Chat and drag and drop

The template includes stock coss chat. Motion is pinned in client/package.json.
Import chat parts from coss/chat/. The gallery shows incoming and outgoing
messages and the typing indicator. Markdown is not installed. react-markdown
and remark-gfm need approval.

Use registry/sortable/sortable-list.tsx for a vertical sortable list. Supply
items, getId, getLabel, renderItem, and onReorder. IDs must be unique and stable.
getLabel supplies the readable name for the handle and all announcements. The
optional label names the list. onReorder returns a new array; the caller's UI
Logic owns it. The part has a stock coss ghost icon Button as its handle,
one pointer sensor for mouse, pen, and touch, keyboard movement, and screen reader
announcements. A pointer moves six pixels to start a drag. The handle prevents
touch scrolling; the rest of the list allows it. A solid, full-opacity overlay
follows the pointer while a faded placeholder keeps the item's position.
Space picks up and drops an item. Arrow keys move it. Escape cancels the move.

For another drag layout, use the same dnd-kit pattern as shadcn dashboard-01:
DndContext, sensors, SortableContext, useSortable, and a drag handle. Do not
write pointer drag logic. The four dnd-kit packages have exact pins in
client/package.json. The sortable part supplies the old global JSX type
names that dnd-kit needs, as aliases to React's JSX types. Type checking of
dependency declarations stays on.

An icon-only sidebar entry has a tooltip with its name and an aria-label with its name and state.
