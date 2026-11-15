import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const script = path.join(root, "scripts/check-shadcn.ts");
const ui = "frontend/src/features/core/ui/shadcn/";

async function fixture(
  context: TestContext,
  changes: Record<string, string | null> = {},
  coss = false,
  unapprovedPackage?: string,
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "shadcn-fixture-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        name: "style",
        cssVars: { light: { background: "white" } },
        dependencies: unapprovedPackage ? [unapprovedPackage] : [],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  const registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}/{name}.json`;
  const files = {
    "package.json": JSON.stringify({
      type: "module",
      devDependencies: { shadcn: "4.23.0" },
    }),
    "frontend/package.json": "{}",
    "frontend/components.json": JSON.stringify({
      style: "base-mira",
      tailwind: { css: "src/features/core/ui/shadcn.css" },
      registries: { "@coss": registry },
    }),
    "frontend/src/features/core/ui/shadcn.css": "@import 'tailwindcss';",
    "scripts/shadcn-components.json": '["button"]',
    "node_modules/shadcn/package.json": JSON.stringify({
      version: "4.23.0",
      type: "module",
      main: "dist/index.js",
    }),
    "node_modules/shadcn/dist/index.js": `
      import {readFileSync} from 'node:fs';
      const args=process.argv.slice(2);
      if(args[0]!=='add'||!args.includes('--dry-run')||!args.includes('--view')||!args.includes('--overwrite')) process.exit(2);
      const item=args.find(arg=>arg.endsWith('coss-style.json'));
      const registry=item?'coss':'shadcn';
      const names=item?JSON.parse(readFileSync(item)).registryDependencies.map(name=>name.slice(6)):args;
      if(names.filter(name=>name==='button').length!==1) process.exit(3);
      if(names.filter(name=>name==='avatar').length>1) process.exit(3);
      const cwd=args[args.indexOf('--cwd')+1];
      const config=JSON.parse(readFileSync(cwd+'/components.json'));
      if(!config.aliases.ui.endsWith('/'+registry)) process.exit(4);
      const files={
        'button.tsx':'export const Button = "generated";\\n',
        'helper.ts':'export const helper = true;\\n',
      };
      if(names.includes('avatar')) {
        files['avatar.tsx']='export const Avatar = "generated";\\n';
        files['helpers/avatar.ts']='export const avatarHelper = true;\\n';
      }
      const emit=(filename,content)=>{
        const lines=content.split('\\n');
        console.log('├ '+filename+' (create) '+lines.length+' lines');
        for(const line of lines) console.log('│ │ '+line);
      };
      for(const [name,content] of Object.entries(files)) emit('src/features/core/ui/'+registry+'/'+name,content);
      if(item) emit('src/features/core/ui/coss.css',':root { --background: white; }\\n');
    `,
    [ui + "button.tsx"]: 'export const Button = "generated";\n',
    [ui + "helper.ts"]: "export const helper = true;\n",
    ...(coss
      ? {
          "scripts/coss-components.json": '["button"]',
          "frontend/src/features/core/ui/coss/button.tsx":
            'export const Button = "generated";\n',
          "frontend/src/features/core/ui/coss/helper.ts":
            "export const helper = true;\n",
          "frontend/src/features/core/ui/coss/LICENSE": await readFile(
            path.join(root, "frontend/src/features/core/ui/coss/LICENSE"),
            "utf8",
          ),
          "frontend/src/features/core/ui/coss.css":
            ":root { --background: white; }\n",
        }
      : {}),
    ...changes,
  };
  await mkdir(path.join(directory, "frontend/node_modules"), {
    recursive: true,
  });
  for (const [filename, content] of Object.entries(files)) {
    if (content === null) {
      continue;
    }
    const target = path.join(directory, filename);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, [script, "--root", directory]);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (data) => {
        stdout += data;
      });
      child.stderr.on("data", (data) => {
        stderr += data;
      });
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
    },
  );
}

test("regenerates installed components and their helper files without a registry connection", async (context) => {
  const result = await fixture(context);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 2 shadcn files with CLI 4.23.0/);
});

const projectComponents = {
  "scripts/shadcn-components.project.json": '["button", "avatar", "avatar"]',
  [ui + "avatar.tsx"]: 'export const Avatar = "generated";\n',
  [ui + "helpers/avatar.ts"]: "export const avatarHelper = true;\n",
};

test("regenerates both lists, removes duplicates, and checks project helper files", async (context) => {
  const result = await fixture(context, projectComponents);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 4 shadcn files/);
});

test("ignores a use client directive that only one side has", async (context) => {
  const result = await fixture(context, {
    [ui + "button.tsx"]: '"use client"\n\nexport const Button = "generated";\n',
  });
  assert.equal(result.status, 0, result.stderr);
});

test("accepts an empty project list", async (context) => {
  const result = await fixture(context, {
    "scripts/shadcn-components.project.json": "[]",
  });
  assert.equal(result.status, 0, result.stderr);
});

test("still rejects a template component edit when a project adds components", async (context) => {
  const result = await fixture(context, {
    ...projectComponents,
    [ui + "button.tsx"]: "hand edit",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /button\.tsx/);
});

for (const filename of ["avatar.tsx", "helpers/avatar.ts"]) {
  for (const content of [null, "hand edit"]) {
    test(`rejects a missing or edited project file ${filename}: ${content}`, async (context) => {
      const result = await fixture(context, {
        ...projectComponents,
        [ui + filename]: content,
      });
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(filename), result.stderr);
    });
  }
}

for (const content of ['{"avatar": true}', '["avatar", null]', '[""]', "{"]) {
  test(`rejects an invalid project list: ${content}`, async (context) => {
    const result = await fixture(context, {
      "scripts/shadcn-components.project.json": content,
    });
    assert.equal(result.status, 1);
  });
}

test(
  "lists each template shadcn file separately and keeps the project list project-owned",
  {
    skip: existsSync(path.join(root, "template-version.json")),
  },
  async () => {
    const { templateOwned, projectOwned } = JSON.parse(
      await readFile(path.join(root, "scripts/template-paths.json"), "utf8"),
    ) as { templateOwned: string[]; projectOwned: string[] };
    const filenames = await readdir(path.join(root, ui));
    assert.deepEqual(
      templateOwned.filter((entry) => entry.startsWith(ui)).toSorted(),
      filenames.map((filename) => ui + filename).toSorted(),
    );
    assert.ok(projectOwned.includes("scripts/shadcn-components.project.json"));
    assert.deepEqual(
      JSON.parse(
        await readFile(
          path.join(root, "scripts/shadcn-components.project.json"),
          "utf8",
        ),
      ),
      [],
    );
  },
);

const rejections: [string, Record<string, string | null>, string][] = [
  ["edited", { [ui + "button.tsx"]: "hand edit" }, "button.tsx"],
  ["missing", { [ui + "button.tsx"]: null }, "button.tsx"],
  ["extra", { [ui + "extra.tsx"]: "new file" }, "extra.tsx"],
  ["edited helper", { [ui + "helper.ts"]: "hand edit" }, "helper.ts"],
];
for (const [name, changes, expected] of rejections) {
  test(`rejects an ${name} file and gives the repair command`, async (context) => {
    const result = await fixture(context, changes);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(expected), result.stderr);
    assert.match(result.stderr, /shadcn add --cwd frontend --yes --overwrite/);
    assert.match(result.stderr, /core\/ui\/registry/);
  });
}

test("rejects a version range before generation", async (context) => {
  const result = await fixture(context, {
    "package.json": JSON.stringify({ devDependencies: { shadcn: "^4.23.0" } }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exact dev dependency/);
});

test("rejects an installed CLI that differs from the pin", async (context) => {
  const result = await fixture(context, {
    "node_modules/shadcn/package.json": JSON.stringify({
      version: "4.22.0",
      type: "module",
      main: "dist/index.js",
    }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /does not match the pin/);
});

test("reports a failed generator rather than a pass", async (context) => {
  const result = await fixture(context, {
    "node_modules/shadcn/dist/index.js":
      'console.error("fixture failure"); process.exit(1);',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /The pinned CLI failed/);
  assert.match(result.stderr, /fixture failure/);
});

test("the local and CI checks both run the generation check", async () => {
  const pkg = JSON.parse(
    await readFile(path.join(root, "package.json"), "utf8"),
  ) as {
    scripts: { "check:shadcn": string; check: string; "ci:checks": string };
  };
  assert.equal(pkg.scripts["check:shadcn"], "node scripts/check-shadcn.ts");
  assert.match(pkg.scripts.check, /check:/);
  assert.match(pkg.scripts["ci:checks"], /check:/);
  assert.match(
    await readFile(path.join(root, ".github/workflows/ci.yml"), "utf8"),
    /pnpm run ci:checks/,
  );
});

const cossUi = "frontend/src/features/core/ui/coss/";

test("checks both registries with isolated aliases and no package install", async (context) => {
  const result = await fixture(context, {}, true);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 2 shadcn files/);
  assert.match(result.stdout, /Checked 3 coss files/);
});

test("refuses an unapproved coss package before generation", async (context) => {
  const result = await fixture(context, {}, true, "next");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /needs approval for npm package next/);
});

for (const [output, expected] of [
  ["", /no source files/],
  [
    "├ src/features/core/ui/shadcn/button.tsx (create) 3 lines\n│ │ truncated",
    /Incomplete CLI source/,
  ],
  [
    "├ src/../../outside.tsx (create) 1 lines\n│ │ unsafe",
    /Unexpected CLI source/,
  ],
] as const) {
  test(`rejects incomplete or unsafe CLI output: ${output}`, async (context) => {
    const result = await fixture(context, {
      "node_modules/shadcn/dist/index.js": `console.log(${JSON.stringify(output)});`,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
  });
}

test("checks the union of template and project coss lists", async (context) => {
  const result = await fixture(
    context,
    {
      "scripts/coss-components.project.json": '["button", "avatar", "avatar"]',
      [cossUi + "avatar.tsx"]: 'export const Avatar = "generated";\n',
      [cossUi + "helpers/avatar.ts"]: "export const avatarHelper = true;\n",
    },
    true,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 5 coss files/);
});

for (const [filename, content] of [
  ["button.tsx", null],
  ["button.tsx", "edited"],
  ["helper.ts", "edited helper"],
  ["extra.tsx", "unexpected"],
  ["LICENSE", null],
  ["LICENSE", "MIT without attribution"],
] as const) {
  test(`rejects coss ${filename}: ${content}`, async (context) => {
    const result = await fixture(
      context,
      { [cossUi + filename]: content },
      true,
    );
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(filename), result.stderr);
  });
}

for (const content of [null, "changed palette"]) {
  test(`rejects missing or changed coss CSS: ${content}`, async (context) => {
    const result = await fixture(
      context,
      { "frontend/src/features/core/ui/coss.css": content },
      true,
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /coss\.css/);
  });
}

for (const directive of ['"use client"\n\n', '"use client";\n\n']) {
  test(`ignores a leading client directive: ${directive.trim()}`, async (context) => {
    const result = await fixture(
      context,
      {
        [cossUi + "button.tsx"]:
          directive + 'export const Button = "generated";\n',
      },
      true,
    );
    assert.equal(result.status, 0, result.stderr);
  });
}

test("lists each coss file and CSS as template-owned, but not the project list", async () => {
  const paths = JSON.parse(
    await readFile(path.join(root, "scripts/template-paths.json"), "utf8"),
  );
  const entries = await readdir(path.join(root, cossUi), {
    withFileTypes: true,
    recursive: true,
  });
  const filenames = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name)),
    );
  assert.deepEqual(
    paths.templateOwned
      .filter((filename: string) => filename.startsWith(cossUi))
      .toSorted(),
    filenames.toSorted(),
  );
  assert.ok(
    paths.templateOwned.includes("frontend/src/features/core/ui/coss.css"),
  );
  assert.ok(
    paths.projectOwned.includes("scripts/coss-components.project.json"),
  );
  assert.ok(
    !paths.templateOwned.includes("scripts/coss-components.project.json"),
  );
});

// A template component that templateOwned does not list is open to a hand edit
// in each project, because the list names files and not the folder.
test("lists each template shadcn file in templateOwned", async (context) => {
  const projectList: string[] = JSON.parse(
    await readFile(
      path.join(root, "scripts/shadcn-components.project.json"),
      "utf8",
    ).catch(() => "[]"),
  );
  if (projectList.length > 0) {
    context.skip("The project adds its own shadcn components.");
    return;
  }
  const { templateOwned } = JSON.parse(
    await readFile(path.join(root, "scripts/template-paths.json"), "utf8"),
  ) as { templateOwned: string[] };
  const files = await readdir(path.join(root, ui), { recursive: true });
  for (const file of files) {
    if (!/\.tsx?$/.test(file)) {
      continue;
    }
    assert.ok(
      templateOwned.includes(`${ui}${file}`),
      `Add ${ui}${file} to templateOwned in scripts/template-paths.json.`,
    );
  }
});
