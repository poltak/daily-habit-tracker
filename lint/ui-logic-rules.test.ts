import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "./lint-fixture.ts";

const page = (name: string) => `frontend/src/features/notes/ui/${name}.tsx`;
const only = (problems: string[], rule: string) =>
  problems.filter((problem) => problem.endsWith(`(${rule})`));

const use = (deps: string) =>
  `export function Page({ app, id, save }: any) {\n  return useLogic({ LogicClass: NotesLogic, deps: ${deps} });\n}\n`;

test("keeps values that are new on each render out of the deps of useLogic", async (context) => {
  const problems = await lint(context, {
    [page("arrow")]: use("{ onSave: () => save() }"),
    [page("function")]: use("{ onSave: function () {} }"),
    [page("instance")]: use("{ client: new Client() }"),
    [page("call")]: use("{ notes: app.notes.list() }"),
    [page("element")]: use("{ icon: <span /> }"),
    [page("regex")]: use("{ pattern: /a/ }"),
    [page("nested")]: use("{ services: { list: [() => 1] } }"),
    [page("typed")]: use("{ onSave: (() => save()) as any }"),
    [page("local")]:
      `export function Page({ save }: any) {\n  const deps = { onSave: () => save() };\n  return useLogic({ LogicClass: NotesLogic, deps });\n}\n`,

    [page("allowed")]: [
      "const DEPS = { make: () => 1 };",
      "export function Page({ app, id, save }: any) {",
      "  useLogic({ LogicClass: NotesLogic, deps: { ...app, id, key: String(id), list: [id], services: { api: app.api } }, inputs: { onSave: () => save() } });",
      "  useLogic({ LogicClass: NotesLogic, deps: DEPS });",
      "  let mutable = { onSave: () => save() };",
      "  mutable = { onSave: save };",
      "  return useLogic({ LogicClass: NotesLogic, deps: mutable });",
      "}",
    ].join("\n"),
    "frontend/src/features/notes/ui/page.test.tsx": use(
      "{ onSave: () => save() }",
    ),
  });

  assert.deepEqual(
    only(problems, "logic-deps"),
    [
      "arrow",
      "call",
      "element",
      "function",
      "instance",
      "local",
      "nested",
      "regex",
      "typed",
    ].map((name) => `${page(name)}: stack(logic-deps)`),
  );
});

const effect = (lines: string[]) =>
  `import { useEffect, useLayoutEffect as useLayout } from "react";\nexport function Page() {\n${lines.join("\n")}\n}\n`;

test("asks each effect for the reason that it is kept", async (context) => {
  const problems = await lint(context, {
    [page("none")]: effect(["  useEffect(() => {});"]),
    [page("short")]: effect(["  // Effect: DOM", "  useEffect(() => {});"]),
    [page("blank-line")]: effect([
      "  // Effect: window resize listener keeps the width in step",
      "",
      "  useEffect(() => {});",
    ]),
    [page("block-comment")]: effect([
      "  /* Effect: window resize listener keeps the width in step */",
      "  useEffect(() => {});",
    ]),
    [page("other-comment")]: effect([
      "  // Keeps the width in step with the window size",
      "  useEffect(() => {});",
    ]),
    [page("aliased")]: effect(["  useLayout(() => {});"]),
    [page("chosen")]: effect([
      "  const useBoth = Math.random() ? useEffect : useLayout;",
      "  const useAgain = useBoth;",
      "  useAgain(() => {});",
    ]),
    [page("trailing")]: effect([
      "  const x = 1; // Effect: window resize listener keeps the width in step",
      "  useEffect(() => {});",
      "  return x;",
    ]),

    [page("allowed")]: effect([
      "  // Effect: window resize listener keeps the width in step",
      "  useEffect(() => {});",
      "  // The first line says something else.",
      "  // Effect: the document title follows the",
      "  // name of the open note",
      "  // oxlint-disable-next-line react/exhaustive-deps",
      "  useLayout(() => {});",
      "  // Effect: a timer that unmount must stop",
      "  const stop = useEffect(() => {});",
      "  return stop;",
    ]),
    "frontend/src/features/notes/ui/page.test.tsx": effect([
      "  useEffect(() => {});",
    ]),
  });

  assert.deepEqual(
    only(problems, "effect-reason"),
    [
      "aliased",
      "blank-line",
      "block-comment",
      "chosen",
      "none",
      "other-comment",
      "short",
      "trailing",
    ].map((name) => `${page(name)}: stack(effect-reason)`),
  );
});
