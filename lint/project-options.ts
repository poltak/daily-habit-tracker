/**
 * What a project adds to the lint rules, in `lint.project.json` at the root of
 * the repository. `.oxlintrc.json` comes from the template, so a project has
 * no other place for a role or a shared feature of its own.
 *
 * A value here adds to a list of the template's lint rules, in `.oxlintrc.json`
 * or `lint/api-route-lists.json`, and cannot remove one. Each key loosens a
 * rule, except `removedNames`, which makes lint stricter. A project can also
 * run oxlint a second time with its own config. docs/agents/sync.md has both.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = "lint.project.json";
const LISTS = [
  "compositionFiles",
  "removedNames",
  "roles",
  "sharedFeatures",
  "sharedRoles",
  "srcRootFiles",
];

/** A write route that changes no cached data, such as `POST /api/session`. */
export interface NoCacheRoute {
  route: string;
  reason: string;
}

/** A frontend file whose Logic loads server data itself, from the repository root. */
export interface LocalLoad {
  file: string;
  reason: string;
}

export interface ProjectOptions {
  compositionFiles: string[];
  localLoads: LocalLoad[];
  noCacheRoutes: NoCacheRoute[];
  /** Names that the project deleted, which no code may use again. */
  removedNames: string[];
  roles: string[];
  rolesByFeature: Record<string, string[]>;
  sharedFeatures: string[];
  /**
   * Role directories whose files may import the same role of each feature,
   * such as old black box tests that share page objects.
   */
  sharedRoles: string[];
  srcRootFiles: string[];
}

/** Each entry of a list with reasons names its subject and gives the reason. */
const REASON_LISTS: Record<string, string> = {
  localLoads: "file",
  noCacheRoutes: "route",
};

const isNames = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((name) => typeof name === "string");
const isReasonList = (value: unknown, subject: string) =>
  Array.isArray(value) &&
  value.every(
    (entry: unknown) =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as Record<string, unknown>)[subject] === "string" &&
      typeof (entry as Record<string, unknown>)["reason"] === "string" &&
      ((entry as Record<string, string>)["reason"] ?? "").trim() !== "",
  );
const isNamesByFeature = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(isNames);

/** A wrong key stops lint. Without this, a typo looks like a rule that passes. */
function validate(options: object) {
  for (const [key, value] of Object.entries(options)) {
    const subject = REASON_LISTS[key];
    if (key === "rolesByFeature") {
      if (!isNamesByFeature(value)) {
        throw new Error(`${FILE}: "${key}" must map a feature to its roles.`);
      }
    } else if (subject) {
      if (!isReasonList(value, subject)) {
        throw new Error(
          `${FILE}: each entry of "${key}" must have "${subject}" and a "reason".`,
        );
      }
    } else if (!LISTS.includes(key)) {
      throw new Error(`${FILE}: unknown key "${key}".`);
    } else if (!isNames(value)) {
      throw new Error(`${FILE}: "${key}" must be a list of names.`);
    }
  }
}

function read(): ProjectOptions {
  const file = fileURLToPath(new URL(`../${FILE}`, import.meta.url));
  const options = (
    existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  ) as Partial<ProjectOptions>;
  validate(options);
  return {
    compositionFiles: [],
    localLoads: [],
    noCacheRoutes: [],
    removedNames: [],
    roles: [],
    rolesByFeature: {},
    sharedFeatures: [],
    sharedRoles: [],
    srcRootFiles: [],
    ...options,
  };
}

/** A project that has no file reads the empty lists. */
export const projectOptions = read();
