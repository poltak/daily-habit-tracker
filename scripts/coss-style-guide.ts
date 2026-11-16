import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// The style guide is generated from the coss parts and coss.css, so that it
// stays equal to the installed coss version. check:style-guide fails when a
// coss update changes a part and nobody wrote the guide again.

export const styleGuidePath = "docs/agents/ui-style-guide.md";

type Category = { name: string; test: (utility: string) => boolean };

const categories: Category[] = [
  { name: "Surface", test: (u) => u.startsWith("bg-") },
  {
    name: "Text",
    test: (u) =>
      /^text-(xs|sm|base|lg|xl|\dxl)(\/|$)/.test(u) ||
      /^(font-(normal|medium|semibold|bold)|leading-|tracking-)/.test(u),
  },
  {
    name: "Text color",
    test: (u) =>
      u.startsWith("text-") &&
      !/^text-(xs|sm|base|lg|xl|\dxl|left|right|center|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)(\/|$)/.test(
        u,
      ),
  },
  { name: "Border", test: (u) => /^(border|divide|outline)/.test(u) },
  { name: "Radius", test: (u) => u.startsWith("rounded") },
  { name: "Shadow", test: (u) => /^(shadow|ring|inset-shadow)/.test(u) },
  { name: "Size", test: (u) => /^(h|min-h|max-h|w|min-w|max-w|size)-/.test(u) },
  { name: "Padding", test: (u) => /^p[xytrbles]?-/.test(u) },
  { name: "Gap", test: (u) => /^(gap|space)(-[xy])?-/.test(u) },
];

type State = { name: string; test: (variants: string) => boolean };

const states: State[] = [
  { name: "Focus", test: (v) => /focus/.test(v) },
  { name: "Hover", test: (v) => /hover/.test(v) },
  { name: "Disabled", test: (v) => /disabled/.test(v) },
  { name: "Invalid", test: (v) => /invalid/.test(v) },
  { name: "Icon", test: (v) => /svg/.test(v) },
];

// A class with a bracket value is coss's own detail. Own markup may not copy
// bracket values (ui-components.md), so the guide leaves them out.
function split(token: string): { variants: string; utility: string } | null {
  if (token.includes("[") || token.includes("(")) {
    return null;
  }
  const parts = token.split(":");
  const utility = parts.pop()!.replace(/^!/, "").replace(/^-/, "");
  return { variants: parts.join(":"), utility };
}

function classify(classes: string[]): Map<string, string[]> {
  const rows = new Map<string, Set<string>>();
  const add = (name: string, token: string) => {
    if (!rows.has(name)) {
      rows.set(name, new Set());
    }
    rows.get(name)!.add(token);
  };
  for (const token of classes) {
    const parsed = split(token);
    if (!parsed) {
      continue;
    }
    const state = parsed.variants
      ? states.find((s) => s.test(parsed.variants))
      : undefined;
    if (state) {
      add(state.name, token);
      continue;
    }
    if (parsed.variants && !/^(dark|sm|md|lg)$/.test(parsed.variants)) {
      continue;
    }
    const category = categories.find((c) => c.test(parsed.utility));
    if (category) {
      add(category.name, token);
    }
  }
  const order = [...categories, ...states].map((c) => c.name);
  return new Map(
    order
      .filter((name) => rows.has(name))
      .map((name) => [name, [...rows.get(name)!].toSorted()]),
  );
}

const classString = /"([^"\n]*)"/g;

type Slot = { name: string; classes: string[] };

// Each coss part sets "data-slot" next to its default classes. A cva call
// lists the classes of each variant and size under the variant's key.
function slots(source: string): Slot[] {
  const result: Slot[] = [];
  for (const call of source.matchAll(/const (\w+) = cva\(([\s\S]*?)\n\);/g)) {
    const [, name, body] = call;
    const base = body!.match(/"([^"]*)"/);
    if (base) {
      result.push({ name: name!, classes: base[1]!.split(/\s+/) });
    }
    const variants = body!.slice(body!.indexOf("variants: {"));
    let group = "";
    let key = "";
    for (const line of variants.split("\n").slice(1)) {
      const opens = line.match(/^\s*(\w+): \{$/);
      if (opens) {
        group = opens[1]!;
        continue;
      }
      const entry = line.match(/^\s*"?([\w-]+)"?:\s*(?:"(.*)",?)?$/);
      const value = entry ? entry[2] : line.match(/^\s*"(.*)",?$/)?.[1];
      if (entry) {
        key = entry[1]!;
      }
      if (group && key && value !== undefined) {
        result.push({
          name: `${name} ${group}=${key}`,
          classes: value.split(/\s+/),
        });
      }
    }
  }
  // coss writes the classes of an element just before its "data-slot", so
  // the classes of a slot are the strings between it and the slot before it.
  const functions = source.split(/\n(?=(?:export )?function )/);
  for (const chunk of functions) {
    let from = 0;
    for (const slot of chunk.matchAll(/"?data-slot"?[=:]\s*"([\w-]+)"/g)) {
      const segment = chunk.slice(from, slot.index);
      from = slot.index + slot[0].length;
      const classes = [...segment.matchAll(classString)].flatMap((m) =>
        m[1]!.split(/\s+/),
      );
      if (classes.length) {
        result.push({ name: slot[1]!, classes });
      }
    }
  }
  return result;
}

function tokens(css: string, selector: string): Map<string, string> {
  const block = css.match(
    new RegExp(`\\n\\s*${selector} \\{([\\s\\S]*?)\\n\\s*\\}`),
  );
  const map = new Map<string, string>();
  for (const [, name, value] of block?.[1]!.matchAll(
    /--([\w-]+):\s*([^;]+);/g,
  ) ?? []) {
    map.set(name!, value!.trim());
  }
  return map;
}

export async function render(root: string): Promise<string> {
  const directory = path.join(root, "frontend/src/features/core/ui");
  const css = await readFile(path.join(directory, "coss.css"), "utf8");
  const light = tokens(css, ":root");
  const dark = tokens(css, "\\.dark");
  const files = (await readdir(path.join(directory, "coss")))
    .filter((name) => name.endsWith(".tsx"))
    .toSorted();

  const lines = [
    "# UI style guide",
    "",
    "<!-- Generated by `pnpm run ui:style-guide` from coss.css and the coss parts. Do not edit. -->",
    "",
    "This guide lists the tokens and Tailwind classes that the stock coss parts",
    "use. Read it before you write markup that coss does not supply. Use the",
    "same token and class for the same role, and invent no color, size, radius,",
    "shadow, or spacing. Classes with bracket values are left out, because own",
    "markup does not use them. `ui-components.md` has the rules.",
    "",
    "## Color tokens",
    "",
    "Use the Tailwind class of the role, such as `bg-card` or",
    "`text-muted-foreground`, never the raw value.",
    "",
    "| Token | Light | Dark |",
    "| --- | --- | --- |",
  ];
  for (const [name, value] of light) {
    lines.push(
      `| \`--${name}\` | \`${value}\` | \`${dark.get(name) ?? value}\` |`,
    );
  }

  const scale = new Map<string, Map<string, number>>();
  const parts: string[] = [];
  for (const file of files) {
    const source = await readFile(path.join(directory, "coss", file), "utf8");
    const found = slots(source);
    if (!found.length) {
      continue;
    }
    parts.push("", `### ${file.replace(/\.tsx$/, "")}`, "");
    for (const slot of found) {
      const rows = classify(slot.classes);
      if (!rows.size) {
        continue;
      }
      const cells = [...rows]
        .map(
          ([name, list]) => `${name}: ${list.map((c) => `\`${c}\``).join(" ")}`,
        )
        .join("<br>");
      parts.push(`- **${slot.name}**<br>${cells}`);
      for (const [name, list] of rows) {
        if (!scale.has(name)) {
          scale.set(name, new Map());
        }
        for (const token of list) {
          const counts = scale.get(name)!;
          counts.set(token, (counts.get(token) ?? 0) + 1);
        }
      }
    }
  }

  lines.push(
    "",
    "## Scale",
    "",
    "Each value that the coss parts use, with the number of parts that use it.",
    "Pick a value from this list.",
    "",
  );
  for (const name of ["Text", "Radius", "Shadow", "Size", "Padding", "Gap"]) {
    const counts = scale.get(name);
    if (!counts) {
      continue;
    }
    const list = [...counts]
      .filter(([token]) => !token.includes(":"))
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([token, count]) => `\`${token}\` ${count}`)
      .join(", ");
    lines.push(`- **${name}:** ${list}`);
  }

  lines.push(
    "",
    "## Parts",
    "",
    "The classes of each coss part and slot, by role. A slot is the",
    "`data-slot` value of the element.",
    ...parts,
    "",
  );
  return lines.join("\n");
}

export async function writeStyleGuide(root: string): Promise<void> {
  await writeFile(path.join(root, styleGuidePath), await render(root));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: { root: { type: "string" }, check: { type: "boolean" } },
  });
  const root = path.resolve(
    values.root ?? fileURLToPath(new URL("..", import.meta.url)),
  );
  const target = path.join(root, styleGuidePath);
  const text = await render(root);
  if (values.check) {
    const current = await readFile(target, "utf8").catch(() => "");
    if (current !== text) {
      console.error(
        `${styleGuidePath} does not match the coss parts. Run pnpm run ui:style-guide.`,
      );
      process.exit(1);
    }
    console.log("The UI style guide matches the coss parts.");
  } else {
    await writeFile(target, text);
    console.log(`Wrote ${styleGuidePath}.`);
  }
}
