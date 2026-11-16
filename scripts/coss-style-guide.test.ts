import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { render, styleGuidePath } from "./coss-style-guide.ts";

const script = fileURLToPath(new URL("coss-style-guide.ts", import.meta.url));

test("includes nested chat parts in the generated guide", async (context) => {
  const root = await fixture(context);
  const directory = path.join(root, "frontend/src/features/core/ui/coss/chat");
  await mkdir(directory);
  await writeFile(
    path.join(directory, "chat-bubble.tsx"),
    card.replaceAll("card", "chat-bubble"),
  );
  const guide = await render(root);
  assert.match(guide, /### chat\/chat-bubble/);
  assert.match(guide, /\*\*chat-bubble\*\*/);
});

const css = `@layer base {
  :root {
    --card: var(--color-white);
    --radius: 0.625rem;
  }
  .dark {
    --card: var(--color-neutral-900);
  }
}
`;

const card = `export function Card() {
  return { className: cn("relative flex rounded-2xl border bg-card p-6 shadow-xs/5 focus-visible:ring-2 before:rounded-[calc(var(--radius)-1px)]"), "data-slot": "card" };
}
`;

const button = `export const buttonVariants = cva(
  "inline-flex gap-2 rounded-lg text-base",
  {
    variants: {
      size: {
        default: "h-9 sm:h-8",
        "icon-sm": "size-8",
      },
    },
  },
);
`;

const checkbox = `export function Checkbox() {
  return (
    <Root className={cn("size-4 rounded-sm border")} data-slot="checkbox">
      <Indicator className="text-primary-foreground" data-slot="checkbox-indicator" />
    </Root>
  );
}

export function PaginationLink() {
  return {
    className: cn(buttonVariants({ variant: isActive ? "outline" : "ghost" }), "gap-1"),
    "data-slot": "pagination-link",
  };
}

export function Toast() {
  return (
    <Root className="rounded-lg border px-3.5">
      <Icon className="size-4" data-slot="toast-icon" />
    </Root>
  );
}

export function Input() {
  const inputClassName = cn("h-8.5 w-full");
  return <Field className={inputClassName} data-slot="input" />;
}

export function Indicator() {
  return (
    <CheckboxIndicator
      className="text-primary-foreground"
      data-slot="checkbox-mark"
      render={() => <svg className="size-3.5" />}
    />
  );
}

export function DrawerPopup() {
  return {
    className: cn(
      "border",
      variant !== "straight" && cn(position === "bottom" && "rounded-t-2xl"),
    ),
    "data-slot": "drawer-popup",
  };
}

export function ComposerFrame() {
  return { "data-slot": "composer", className: cn("min-w-0 border") };
}

export function AlertTitle() {
  return { className: cn("font-medium [svg~&]:col-start-2"), "data-slot": "alert-title" };
}
`;

async function fixture(context: TestContext): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "style-guide-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const ui = path.join(root, "frontend/src/features/core/ui");
  await mkdir(path.join(ui, "coss"), { recursive: true });
  await mkdir(path.join(root, "docs/agents"), { recursive: true });
  await writeFile(path.join(ui, "coss.css"), css);
  await writeFile(path.join(ui, "coss/card.tsx"), card);
  await writeFile(path.join(ui, "coss/button.tsx"), button);
  await writeFile(path.join(ui, "coss/checkbox.tsx"), checkbox);
  return root;
}

test("the guide lists each token with its light and dark value", async (context) => {
  const text = await render(await fixture(context));
  assert.match(
    text,
    /\| `--card` \| `var\(--color-white\)` \| `var\(--color-neutral-900\)` \|/,
  );
  assert.match(text, /\| `--radius` \| `0.625rem` \| `0.625rem` \|/);
});

test("the guide lists the classes of a slot by role and leaves out bracket values", async (context) => {
  const text = await render(await fixture(context));
  assert.match(
    text,
    /- \*\*card\*\*<br>Surface: `bg-card`<br>Border: `border`<br>Radius: `rounded-2xl`<br>Shadow: `shadow-xs\/5`<br>Padding: `p-6`<br>Focus: `focus-visible:ring-2`/,
  );
  assert.doesNotMatch(text, /calc\(/);
});

test("the guide lists each cva variant under its key", async (context) => {
  const text = await render(await fixture(context));
  assert.match(
    text,
    /- \*\*buttonVariants size=default\*\*<br>Size: `h-9` `sm:h-8`/,
  );
  assert.match(text, /- \*\*buttonVariants size=icon-sm\*\*<br>Size: `size-8`/);
});

test("each element gets only its own classes, in any order", async (context) => {
  const text = await render(await fixture(context));
  assert.match(
    text,
    /- \*\*checkbox\*\*<br>Border: `border`<br>Radius: `rounded-sm`<br>Size: `size-4`\n/,
  );
  assert.match(
    text,
    /- \*\*checkbox-indicator\*\*<br>Text color: `text-primary-foreground`/,
  );
  assert.match(text, /- \*\*alert-title\*\*<br>Text: `font-medium`/);
  assert.match(text, /- \*\*pagination-link\*\*<br>Gap: `gap-1`\n/);
  assert.match(text, /- \*\*input\*\*<br>Size: `h-8.5` `w-full`\n/);
  assert.match(
    text,
    /- \*\*checkbox-mark\*\*<br>Text color: `text-primary-foreground`\n/,
  );
  assert.match(
    text,
    /- \*\*drawer-popup\*\*<br>Border: `border`<br>Radius: `rounded-t-2xl`\n/,
  );
  assert.match(text, /- \*\*toast-icon\*\*<br>Size: `size-4`\n/);
  assert.match(
    text,
    /- \*\*composer\*\*<br>Border: `border`<br>Size: `min-w-0`\n/,
  );
});

test("the check fails when the guide does not match the parts", async (context) => {
  const root = await fixture(context);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, "--root", root, ...args], {
      encoding: "utf8",
    });
  assert.equal(run("--check").status, 1);
  assert.equal(run().status, 0);
  assert.equal(run("--check").status, 0);
  await writeFile(path.join(root, styleGuidePath), "# Changed by hand\n");
  const failed = run("--check");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /pnpm run ui:style-guide/);
});
