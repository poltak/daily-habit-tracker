// What `check-migrations.ts` and `create-migration.ts` share: the
// migrations that a branch adds or changes, and the tables that a migration
// creates or changes.
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { git, readVersionFile } from "./template-files.ts";

export const MIGRATIONS_DIRECTORY =
  "server/src/features/core/database/migrations";

/**
 * `hasDeployedDatabase` is false until a database with data runs the
 * migrations. Until then, the check allows a change to a migration on `main`,
 * and each developer makes a new development database after it.
 */
export const DEPLOYMENT_FILE =
  "server/src/features/core/database/deployment.json";

const MIGRATION_FILE = /^\d{10}-[a-z0-9-]+\.ts$/;

// The template renamed `backend/` to `server/`. A commit from before the
// rename has the migrations under the old root, and they are the same
// migrations.
const OLD_MIGRATIONS_DIRECTORY = MIGRATIONS_DIRECTORY.replace(
  /^server\//,
  "backend/",
);
const atNewRoot = (file: string): string =>
  file.replace(/^backend\//, "server/");

// A table name, with or without quotes and a schema: `note`, `"note"`, or
// `public."note"`.
const NAME = String.raw`(?:"[^"]+"|[\w$]+)(?:\s*\.\s*(?:"[^"]+"|[\w$]+))?`;
const CREATE_TABLE = new RegExp(
  String.raw`\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(${NAME})`,
  "gi",
);
// The statements that change a table that already exists.
const CHANGE_TABLE = [
  String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(${NAME})`,
  String.raw`\bdrop\s+table\s+(?:if\s+exists\s+)?(${NAME})`,
  String.raw`\bcreate\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:${NAME}\s+)?on\s+(?:only\s+)?(${NAME})`,
  String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+${NAME}\s+(?:before|after|instead\s+of)\s[\s\S]*?\son\s+(${NAME})`,
  String.raw`\bcomment\s+on\s+table\s+(${NAME})`,
  String.raw`\bcomment\s+on\s+column\s+(${NAME})\s*\.\s*(?:"[^"]+"|[\w$]+)`,
].map((pattern) => new RegExp(pattern, "gi"));

/** PostgreSQL keeps a quoted name as it is, and lowercases one without quotes. */
function tableName(name: string): string {
  const last = name.split(/\s*\.\s*(?=(?:"[^"]+"|[\w$]+)$)/).at(-1) ?? name;
  return last.startsWith('"') ? last.slice(1, -1) : last.toLowerCase();
}

/** The tables that the SQL of one migration file creates, and those it changes. */
export function tablesOf(source: string): {
  creates: Set<string>;
  changes: Set<string>;
} {
  const statements = [...source.matchAll(/\bsql`([^`]*)`/g)]
    .map(([, text]) =>
      (text ?? "").replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""),
    )
    .join(";\n");
  const names = (pattern: RegExp): string[] =>
    [...statements.matchAll(pattern)].map((match) => tableName(match[1] ?? ""));
  return {
    creates: new Set(names(CREATE_TABLE)),
    changes: new Set(CHANGE_TABLE.flatMap(names)),
  };
}

/**
 * The migrations of the template at the commit that the project records. A
 * merge of unrelated histories makes each one a new file of the branch, but
 * the template wrote them, and each can change a table that an earlier one
 * creates. A clone without that commit gets an empty list.
 */
function templateMigrations({ root }: { root: string }): Set<string> {
  const commit = readVersionFile({ root })?.commit;
  if (!commit) {
    return new Set();
  }
  const { status, stdout } = git({
    root,
    args: [
      "ls-tree",
      "-r",
      "--name-only",
      commit,
      "--",
      `${MIGRATIONS_DIRECTORY}/`,
      `${OLD_MIGRATIONS_DIRECTORY}/`,
    ],
    allowFailure: true,
  });
  return new Set(status === 0 ? stdout.split("\n").map(atNewRoot) : []);
}

/** The blob of each migration at the old root in a commit, by its new path. */
function oldRootMigrations({
  root,
  commit,
}: {
  root: string;
  commit: string;
}): Map<string, string> {
  return new Map(
    git({
      root,
      args: ["ls-tree", "-r", commit, "--", `${OLD_MIGRATIONS_DIRECTORY}/`],
    })
      .stdout.split("\n")
      .filter(Boolean)
      .map((line) => {
        const [details = "", file = ""] = line.split("\t");
        return [atNewRoot(file), details.split(" ")[2] ?? ""];
      }),
  );
}

const migrationsOf = (output: string): string[] =>
  output
    .split("\n")
    .filter((file) => MIGRATION_FILE.test(path.posix.basename(file)));

/**
 * The migrations of the working tree that differ from the commit where the
 * branch left `main`: the new ones, the changed ones, and the deleted ones.
 * The working tree has the files that are not committed too, so an agent
 * sees a problem before it commits. A moved file is a deleted one and a new
 * one. A new file that the template has at its recorded commit is not a
 * migration of the branch. Returns `null` when the repository has no `main`
 * to compare with.
 */
export function branchMigrations({ root }: { root: string }): {
  base: string;
  added: string[];
  changed: string[];
  removed: string[];
} | null {
  const base = ["origin/main", "main"]
    .map((ref) =>
      git({ root, args: ["merge-base", "HEAD", ref], allowFailure: true }),
    )
    .find((result) => result.status === 0)?.stdout;
  if (!base) {
    return null;
  }
  const byStatus = (status: string): string[] =>
    migrationsOf(
      git({
        root,
        args: [
          "diff",
          "--name-only",
          "--no-renames",
          `--diff-filter=${status}`,
          base,
          "--",
          `${MIGRATIONS_DIRECTORY}/`,
        ],
      }).stdout,
    );
  const untracked = migrationsOf(
    git({
      root,
      args: [
        "ls-files",
        "--others",
        "--exclude-standard",
        "--",
        `${MIGRATIONS_DIRECTORY}/`,
      ],
    }).stdout,
  );
  const fromTemplate = templateMigrations({ root });
  // A migration that the base has at the old root moved with the root. It is
  // new only when the base does not have it, and changed when its text differs.
  const moved = oldRootMigrations({ root, commit: base });
  const added = [...byStatus("A"), ...untracked];
  return {
    base,
    added: added
      .filter((file) => !fromTemplate.has(file) && !moved.has(file))
      .toSorted(),
    changed: [
      ...byStatus("M"),
      ...added.filter(
        (file) =>
          moved.has(file) &&
          moved.get(file) !==
            git({ root, args: ["hash-object", "--", file] }).stdout,
      ),
    ],
    // A migration that the base has at the old root, and that the working
    // tree does not have at the new root, did not move with the root.
    removed: [
      ...byStatus("D"),
      ...migrationsOf([...moved.keys()].join("\n")).filter(
        (file) => !existsSync(path.join(root, file)),
      ),
    ],
  };
}

const HASHES_FILE = "server/src/features/core/database/migration-hashes.ts";
let mapsJsToTs = false;

/**
 * A migration imports `../migration.js`, which is the compiled name of
 * `migration.ts`. Node runs the `.ts` files as they are, so a `.js` import of
 * a relative file that does not exist loads the `.ts` file of the same name.
 */
function mapJsImportsToTs(): void {
  if (mapsJsToTs) {
    return;
  }
  mapsJsToTs = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!/^\.{1,2}\/.*\.js$/.test(specifier)) {
          throw error;
        }
        return nextResolve(specifier.replace(/\.js$/, ".ts"), context);
      }
    },
  });
}

/**
 * Whether a migration that differs in text from its version on `main` sends
 * the same SQL statements, with the same parameters, such as when only a
 * comment changed. It hashes both versions with `hashMigrations`, as the
 * database does. A version that cannot load counts as a change, because the
 * check must not let a change pass that it cannot read.
 */
export async function sendsSameSql({
  root,
  base,
  file,
}: {
  root: string;
  base: string;
  file: string;
}): Promise<boolean> {
  const baseFile = [file, file.replace(/^server\//, "backend/")]
    .map((candidate) =>
      git({
        root,
        args: ["show", `${base}:${candidate}`],
        allowFailure: true,
      }),
    )
    .find((result) => result.status === 0);
  if (!baseFile) {
    return false;
  }
  // Next to the original, so that the relative imports of the old text resolve.
  const baseCopy = path.join(
    root,
    path.dirname(file),
    `.${path.basename(file, ".ts")}.base-${process.pid}.ts`,
  );
  try {
    mapJsImportsToTs();
    const { hashMigrations } = (await import(
      pathToFileURL(path.join(root, HASHES_FILE)).href
    )) as typeof import("../server/src/features/core/database/migration-hashes.ts");
    await writeFile(baseCopy, `${baseFile.stdout}\n`);
    const hashes = await Promise.all(
      [baseCopy, path.join(root, file)].map(async (module) => {
        const { migration } = (await import(pathToFileURL(module).href)) as {
          migration: { up: Parameters<typeof hashMigrations>[0][number]["up"] };
        };
        return (
          await hashMigrations([{ name: "migration", up: migration.up }])
        ).get("migration");
      }),
    );
    return hashes[0] !== undefined && hashes[0] === hashes[1];
  } catch {
    return false;
  } finally {
    await rm(baseCopy, { force: true });
  }
}
