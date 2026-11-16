import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { lint, oxlint, repoRoot } from "./lint-fixture.ts";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";

const page = "frontend/src/features/notes/ui/page.tsx";
const part = (name: string) =>
  `frontend/src/features/core/ui/${name}/example.tsx`;
const onlyUi = (problems: string[]) =>
  problems.filter((problem) => /stack\(page-/.test(problem));

test("preset typography reaches composed coss parts and aliased imports", async (context) => {
  for (const location of [page, part("core"), part("components")]) {
    for (const classes of [
      '"mt-1 text-sm leading-normal"',
      'cn("mt-1", compact ? "text-xs/relaxed" : "md:text-base")',
      '`mt-1 ${compact ? "leading-tight" : "text-lg"}`',
    ]) {
      const problems = await lint(context, {
        [location]: `import { CardDescription as Description } from "@/features/core/ui/coss/card"; export const View = () => <Description className={${classes}}>Details</Description>;`,
      });
      assert.ok(
        problems.some((problem) => problem.endsWith("stack(coss-typography)")),
        `${location}: ${classes}`,
      );
    }
  }
});

test("preset typography permits native text, layout, colors, alignment and forks", async (context) => {
  const source =
    'import { CardDescription } from "../coss/card"; export const View = () => <><CardDescription className="mt-1 text-muted-foreground text-right" /><h1 className="text-2xl leading-tight" /></>;';
  const problems = await lint(context, {
    [page]: source,
    [part("core")]: source,
    [part("registry")]:
      'import { CardDescription } from "../coss/card"; export const View = () => <CardDescription className="text-lg leading-tight" />;',
    [part("project-registry")]:
      'import { CardDescription } from "../coss/card"; export const View = () => <CardDescription className="text-lg leading-tight" />;',
  });
  assert.ok(!problems.some((problem) => problem.includes("coss-typography")));
});

test("pages cannot import or re-export Base UI through any import syntax", async (context) => {
  const files: Record<string, string> = {};
  for (const [name, source] of Object.entries({
    named: 'import { Button } from "@base-ui/react/button";',
    root: 'import * as Base from "@base-ui/react";',
    reexport: 'export { Button } from "@base-ui/react/button";',
    star: 'export * from "@base-ui/react/dialog";',
    dynamic: 'const base = import("@base-ui/react/button");',
    require: 'const base = require("@base-ui/react/button");',
  })) {
    files[`frontend/src/features/notes/ui/${name}.tsx`] = source;
  }
  assert.equal(onlyUi(await lint(context, files)).length, 6);
});

test("only shared UI layers can import Base UI and use arbitrary classes", async (context) => {
  const source =
    'import { Button } from "@base-ui/react/button"; export const Example = () => <div className="gap-[13px] p-18 w-[200px]" />;';
  const files = Object.fromEntries(
    ["coss", "core", "registry", "project-registry", "components"].map(
      (name) => [part(name), source],
    ),
  );
  const problems = onlyUi(await lint(context, files));
  assert.equal(problems.length, 5);
  assert.ok(
    problems.every((problem) => problem.startsWith(part("components"))),
  );
});

test("icon imports follow components.json and permit brand logos", async (context) => {
  for (const [library, allowed, refused] of [
    ["lucide", "lucide-react", "@tabler/icons-react"],
    ["tabler", "@tabler/icons-react", "lucide-react"],
  ]) {
    const problems = onlyUi(
      await lint(context, {
        "frontend/components.json": JSON.stringify({ iconLibrary: library }),
        [page]: `import { Icon } from "${allowed}"; import { Brand } from "simple-icons"; export const icons = [Icon, Brand];`,
        "frontend/src/features/notes/ui/refused.tsx": `import { Icon } from "${refused}"; export { Icon };`,
      }),
    );
    assert.deepEqual(problems, [
      "frontend/src/features/notes/ui/refused.tsx: stack(page-imports)",
    ]);
  }
});

test("bracket values fail in JSX, class functions, variants, and templates", async (context) => {
  for (const source of [
    'export const View = () => <div className="hover:w-[13px]" />;',
    'export const classes = cn("h-[3rem]");',
    'export const classes = cva("p-2", { variants: { tone: { wide: "gap-[7px]" } } });',
    "export const classes = cn(`p-2 ${variant} [padding:3px]`);",
    'export const classes = cn("[&:hover]:bg-[#fff]");',
    'export const classes = cn("in-data-[slot=sidebar-inset]:px-3");',
    'export const classes = cn("md:in-data-[slot=sidebar-inset]:px-8");',
    'export const classes = cn("[&:hover]:p-2");',
  ]) {
    assert.ok(
      onlyUi(await lint(context, { [page]: source })).length > 0,
      source,
    );
  }
});

test("padding and spacing use the small scale, including variants and logical directions", async (context) => {
  assert.deepEqual(
    onlyUi(
      await lint(context, {
        [page]:
          'export const classes = cn("gap-0 gap-x-1.5 space-y-3 space-x-reverse p-2.5 ps-3.5 md:px-4 hover:gap-6 data-open:pe-8! hover:py-0.5");',
      }),
    ),
    [],
  );
  for (const token of [
    "gap-5",
    "gap-x-7",
    "space-y-12",
    "p-18",
    "ps-9",
    "md:py-5",
    "hover:p-(--custom)",
  ]) {
    assert.deepEqual(
      onlyUi(
        await lint(context, {
          [page]: `export const classes = cn("${token}");`,
        }),
      ),
      [`${page}: stack(page-classes)`],
    );
  }
});

test("a CSS selector is not a Tailwind arbitrary value", async (context) => {
  assert.deepEqual(
    onlyUi(
      await lint(context, {
        [page]: 'export const selector = "h1, [role=heading]";',
      }),
    ),
    [],
  );
});

test("migrated controls have no legacy import or class exceptions", async (context) => {
  const files = Object.fromEntries(
    [
      "button",
      "badge",
      "menu",
      "tabs",
      "card",
      "dialog",
      "disclosure",
      "info-tip",
    ].map((name) => [
      `frontend/src/features/core/ui/components/${name}.tsx`,
      `import { Control } from "@base-ui/react/${name === "badge" ? "use-render" : name}"; export const classes = cn("w-[13px]");`,
    ]),
  );
  assert.equal(onlyUi(await lint(context, files)).length, 16);
});

test("the frontend alias keeps feature and layer boundaries", async (context) => {
  const problems = await lint(context, {
    [page]:
      'import { privateThing } from "@/features/other/ui/private"; export { privateThing };',
    "frontend/src/features/notes/ui/core.tsx":
      'import { Button } from "@/features/core/ui/coss/button"; export { Button };',
    "frontend/src/features/notes/services/wrong-service.ts":
      'import { Storage } from "@/features/notes/storage/note-storage"; export class WrongService { constructor(storage: Storage) {} }',
  });
  assert.ok(problems.includes(`${page}: architecture(feature-boundaries)`));
  assert.ok(
    problems.some((problem) =>
      problem.includes("wrong-service.ts: architecture(layer-imports)"),
    ),
  );
  assert.ok(!problems.some((problem) => problem.includes("ui/core.tsx")));
});

test("lint skips generated files with direct and extended configs", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "lint-ignore-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    path.join(directory, ".eslintignore"),
    await readFile(path.join(repoRoot, ".eslintignore")),
  );
  await writeFile(
    path.join(directory, ".oxlintrc.json"),
    JSON.stringify({ rules: { "no-debugger": "warn" } }),
  );
  await writeFile(
    path.join(directory, "oxlint.project.json"),
    JSON.stringify({ extends: ["./.oxlintrc.json"] }),
  );
  for (const layer of ["coss/chat", "vendor/example/nested", "registry"]) {
    const file = `frontend/src/features/core/ui/${layer}/example.tsx`;
    await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
    await writeFile(path.join(directory, file), "debugger;");
  }
  for (const config of [".oxlintrc.json", "oxlint.project.json"]) {
    const result = spawnSync(
      oxlint,
      ["--config", config, "--deny-warnings", "--format", "json", "frontend"],
      { cwd: directory, encoding: "utf8" },
    );
    assert.equal(result.status, 1, result.stderr);
    const output = JSON.parse(result.stdout) as {
      diagnostics: { filename: string }[];
    };
    assert.deepEqual(
      output.diagnostics.map((problem) => problem.filename),
      ["frontend/src/features/core/ui/registry/example.tsx"],
    );
  }
});

test("local state stays out of own UI", async (context) => {
  const source =
    'import * as React from "react"; export function View() { const [open] = React.useState(false); return <div>{open}</div>; }';
  const problems = await lint(context, {
    [part("core")]: source,
    [page]: source,
  });
  assert.ok(problems.includes(`${part("core")}: stack(no-component-state)`));
  assert.ok(problems.includes(`${page}: stack(no-component-state)`));
});

test("class examples in prose and selectors are not class attributes", async (context) => {
  assert.deepEqual(
    onlyUi(
      await lint(context, {
        [page]: `export const View = () => <p>{"p-tabs-10, gap-5 [&:hover]:p-2"}</p>;
      export const help = \`p-tabs-14. [padding:3px]\`;
      export const selector = '[role="option"]:not([aria-disabled="true"])';`,
      }),
    ),
    [],
  );
});

test("class attributes and aliased class functions still enforce tokens", async (context) => {
  for (const source of [
    'export const View = () => <div className={ready ? "gap-5" : "gap-2"} />;',
    'export const View = () => <div class="gap-5" />;',
    'import { clsx as classes } from "clsx"; export const style = classes({ "gap-5": ready });',
    'export const style = cva("p-2", { variants: { size: { large: "gap-5" } } });',
  ]) {
    assert.equal(
      onlyUi(await lint(context, { [page]: source })).length,
      1,
      source,
    );
  }
});
