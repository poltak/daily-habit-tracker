import assert from "node:assert/strict";
import test from "node:test";
import {
  createProject,
  write,
  commit,
  templateCommit,
  git,
  sync,
  short,
  readProjectFile,
  readVersion,
} from "./sync-template-fixtures.ts";

test("keeps the stop record when a resolved commit fails", async (context) => {
  const { template, project } = await createProject(context);
  await write(project, { "src/app.txt": "project\n" });
  commit(project, "Change the application");
  const source = await templateCommit({
    template,
    message: "Change the application upstream",
    files: { "src/app.txt": "template\n" },
  });
  assert.equal(sync(project, "plan").status, 0);
  assert.equal(sync(project, "apply").status, 1);
  await write(project, { "src/app.txt": "resolved\n" });
  git(project, "add", "src/app.txt");
  git(project, "config", "commit.gpgsign", "true");
  git(project, "config", "gpg.program", "/missing-signing-program");

  const failed = sync(project, "apply");
  assert.equal(failed.status, 1, failed.output);
  assert.match(
    sync(project, "plan").output,
    new RegExp(`stopped at ${short(source)}`),
  );
  assert.equal(await readProjectFile(project, "src/app.txt"), "resolved\n");

  git(project, "config", "commit.gpgsign", "false");
  const retried = sync(project, "apply");
  assert.equal(retried.status, 0, retried.output);
  assert.match(git(project, "log", "-1", "--format=%B"), new RegExp(source));
  assert.doesNotMatch(sync(project, "plan").output, /`apply` stopped/);
  assert.deepEqual((await readVersion(project)).conflicts, [
    { commit: source, files: ["src/app.txt"] },
  ]);
});
