import type { LogicPluginLifecycle } from "@app/common/features/core/logic/logic";
import { AuthGlobalPlugin } from "../../auth/ui/auth-global-plugin.js";
import { NotesGlobalPlugin } from "../../notes/ui/notes-global-plugin.js";
import type { App } from "../types.js";

/**
 * Every global plugin has a `reader`. Every plugin except `auth` also has
 * `reset()`, which GlobalLogic calls when the signed-in user changes, so that
 * no state of one user stays for the next.
 */
type GlobalPluginFor<Name extends string> = LogicPluginLifecycle & {
  readonly reader: object;
} & (Name extends "auth" ? unknown : { reset(): void });

type GlobalPluginFactoryRules<Factories> = {
  [Name in keyof Factories & string]: (app: App) => GlobalPluginFor<Name>;
};

function defineGlobalPlugins<
  Factories extends Record<string, (app: App) => LogicPluginLifecycle>,
>(factories: Factories & GlobalPluginFactoryRules<Factories>): Factories {
  return factories;
}

export const globalPluginFactories = defineGlobalPlugins({
  auth: (app) => new AuthGlobalPlugin(app),
  notes: (app) => new NotesGlobalPlugin(app),
});

export type GlobalPlugins = {
  [Name in keyof typeof globalPluginFactories]: ReturnType<
    (typeof globalPluginFactories)[Name]
  >;
};
