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
