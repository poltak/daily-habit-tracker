---
name: ui-design
description: Follow the design system for each UI change in frontend. Use, with no request from the person, when you add, change, style, or review a page, a component, a dialog, a form, a list, a theme token, a color, or any .tsx or .css file in frontend, and again before you say that the UI work is done.
---

# UI design

Read `docs/agents/ui-components.md` before you start. It owns the component
layers, theme files, page rules, and coss references. Read
`docs/agents/ui-style-guide.md` before you write markup that coss does not
supply. It lists the tokens and classes that coss uses for each role. This
skill gives the work steps.

## Before you write markup

For an action that changes data, follow `docs/agents/optimistic-ui.md`.
Change state first, run business work asynchronously, correct on failure,
and show the failure at the place of the change. This is a pattern, not a mandatory helper.

1. Find a fitting coss part, then a coss particle, then a shadcn component,
   block, or chart in its Base UI version, then a WorldBrain core part, a
   project part, and only then a local part. Read the registry JSON and its
   package requirements before installation. Each part builds on Base UI.
2. When no component fits, look for a prop or a variant that makes one fit.
3. When none fits, use the next layer in the lookup order in `ui-components.md`.
   Never change CLI output by hand or copy its size classes. Show a new
   composed part on `/components` and document it in the same change.

## While you style

Use the first of these that does the job:

1. The props and variants of a shared component.
2. Direct composition of coss parts in the page. Do not add a pass-through wrapper around one coss part.
3. An approved fork in the template or project registry from `ui-components.md`.
   Never add a variant to generated code by hand.
4. A WorldBrain or project token for a role that coss does not supply.
   Define it for both themes. Keep it out of the CLI-owned variables file.

Choose a color by its role. Inside a card, use space, a heading, or a line,
not another card. For own markup, take each token and class from
`ui-style-guide.md` for the same role. Use only Tailwind classes: no CSS
file, CSS module, or CSS-in-JS.

## Before you say that the work is done

Read `horizontalOverflow` in each 390 px JSON of each state that the change touches. When a value is `true`, fix the overflow before you say that the work is done.

Check each of these against the diff:

- A new page uses the fitting coss parts, not handmade controls.
- After a conversion, remove props, classes, and wrappers that only served
  the old part. Do not copy page containers or add headings to replace them.
- Check coss parts, coss particles, shadcn components, blocks, and charts,
  WorldBrain core parts, project parts, then local parts, in that order.
- Each new part builds on Base UI and adds no other primitive library.
- Own markup uses the tokens and classes of `ui-style-guide.md` for its role,
  and adds no new color, size, radius, shadow, or spacing, and no CSS file.
- Use the form, row, loading, and focus rules in `ui-components.md`.
- A product page imports no Base UI package. Icons come from the configured
  library, currently Lucide. There are no bracket values. Gap, space, and
  padding use the small scale or a named theme token, as `ui-components.md` says.
- Each new color works in the light theme and in the dark theme. Look at the
  change in both when a surface, a border, or a fill changed.
- Before changing or deleting a shared theme token, inspect its consumers,
  aliases, Tailwind mappings, and states. Preserve appearance outside the
  requested change.
- Each new interactive part works with the keyboard, shows the focus ring, and
  has a name that a screen reader can read.
- When replacing navigation, preserve router matching. Check a child path,
  a similar prefix, and letter case.
- When replacing a link control, preserve its destination, target, rel,
  download behavior, and icons that explain its action. A style migration
  does not remove the new-tab indicator.
- Compare each Button variant rendered as an anchor with the same variant
  rendered as a button. Remove conflicting global anchor styles.
- After deleting a control, search every stylesheet for its old class names.
  Remove unused selectors, including selectors in shared lists and media queries.
- When a variant is removed, remove or rename its gallery example. Gallery
  labels must describe the variants that remain.
- A new product component or variant is on `/components` and in the document.
  A new registry control is in `registry.json` for the template, or
  `registry.project.json` for a project. Both registries use the gallery rule.
- A fact in the document that the change made wrong is correct again.

Then run the local checks that `AGENTS.md` names. A shared-component change
needs the relevant remote browser checks, including the component library.
Collect those checks in CI, not as a mandatory local browser run.

## Last step: independent UI review

Before replacing an existing interactive control, establish its open and
focused screen states on the review base. If the fixed base lacks those
states, report the missing pairs as a coverage finding. Do not rewrite the base.

Run typecheck before handoff. Commit the UI change before review, so the diff
and captures match. Start a fresh subagent with the `ui-review` skill.
Never review your own UI change.
Give it exactly these three inputs, with no author summary or reasons:

1. The person's request, in their own words, verbatim.
2. The base ref for `git diff <base>...HEAD` and for the base captures.
3. The changed route patterns from `client/src/features/core/ui/routes.tsx`.

The reviewer takes current and base screens of these routes and their sibling
pages with `pnpm run ui:screens`, then reports findings without changing code.
Fix each finding or report why you did not. Apply proposed document or skill
fixes when the person agrees. After a UI fix, commit it and start a fresh
reviewer with the same three inputs. If no fresh subagent is available, report
that limit. Do not claim an independent pass from a self-review.
