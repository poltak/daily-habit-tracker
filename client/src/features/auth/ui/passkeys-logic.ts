import { Logic, type TaskState } from "@app/common/features/core/logic/logic";
import {
  encodeApiParam,
  requireApiSuccess,
} from "../../api/client/api-client.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import type { App } from "../../core/types.js";
import { LeaveLockPlugin } from "../../core/ui/leave-lock-plugin.js";
import { PageNoticePlugin } from "../../core/ui/page-notice-plugin.js";
import type { PasskeyRegistrationOptions } from "../services/types.js";
import { ceremonyMessage } from "../utils/passkey-messages.js";

type PasskeysProps = FrontendLogicProps<never, "passkeys" | "dialogs", "auth"> &
  Pick<App, "navigationLockEvents" | "pageNoticeEvents">;

interface PasskeyInfo {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
  /** True when the passkey syncs between the devices of the owner. */
  synced: boolean;
  /** True for the passkey that signed in the session that reads the list. */
  current: boolean;
}

interface PasskeyNotice {
  kind: "success" | "error";
  text: string;
}

interface PasskeysState {
  passkeys: PasskeyInfo[];
  loadPasskeysState: TaskState;
  loadPasskeysError: string | null;
  addPasskeyState: TaskState;
  addPasskeyError: string | null;
  removePasskeyState: TaskState;
  removePasskeyError: string | null;
  /** The result of the latest add or removal, for the owner. */
  notice: PasskeyNotice | null;
}

/** The passkeys of the signed-in owner, for the settings page: list, add, and remove. */
export class PasskeysLogic extends Logic<
  PasskeysProps,
  PasskeysState,
  never,
  { leaveLock: LeaveLockPlugin; pageNotice: PageNoticePlugin }
> {
  constructor(deps: PasskeysProps) {
    super({
      deps,
      plugins: {
        leaveLock: (pluginDeps) =>
          new LeaveLockPlugin({
            navigationLockEvents: pluginDeps.navigationLockEvents,
            reason: "setup",
          }),
        pageNotice: (pluginDeps) =>
          new PageNoticePlugin({
            pageNoticeEvents: pluginDeps.pageNoticeEvents,
          }),
      },
      initialState: {
        passkeys: [],
        loadPasskeysState: "pristine",
        loadPasskeysError: null,
        addPasskeyState: "pristine",
        addPasskeyError: null,
        removePasskeyState: "pristine",
        removePasskeyError: null,
        notice: null,
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(
      this.subscribe(() => {
        this.plugins.leaveLock.update({
          busy:
            this.state.addPasskeyState === "running" ||
            this.state.removePasskeyState === "running",
        });
        this.plugins.pageNotice.follow({ notice: this.state.notice });
      }),
    );
    await this.loadPasskeys();
  }

  async loadPasskeys(): Promise<void> {
    await this.executeTask("loadPasskeys", () => this.readPasskeys());
    if (this.state.loadPasskeysError) {
      this.plugins.pageNotice.show({
        notice: { kind: "error", text: this.state.loadPasskeysError },
      });
    }
  }

  /** Save a passkey for this device. The owner has a session, so no setup code is needed. */
  async addPasskey(): Promise<void> {
    this.setState({ notice: null });
    await this.executeTask("addPasskey", async () => {
      const { register } = this.deps.api.auth;
      const signal = this.signal;
      const init = { init: { signal } };
      const started = await register.options.$post({ json: {} }, init);
      await requireApiSuccess(started);
      if (started.status !== 200) {
        throw new Error("Unexpected passkey response");
      }
      const {
        options,
        challengeId,
      }: { options: unknown; challengeId: string } = await started.json();
      signal.throwIfAborted();
      let response;
      try {
        response = await this.deps.services.passkeys.register(
          options as PasskeyRegistrationOptions,
        );
      } catch (error) {
        throw new Error(ceremonyMessage(error), { cause: error });
      }
      const verified = await register.verify.$post(
        { json: { challengeId, response } },
        init,
      );
      await requireApiSuccess(verified);
      await this.readPasskeys();
    });
    this.showResult({
      state: this.state.addPasskeyState,
      error: this.state.addPasskeyError,
      success: "Passkey added.",
    });
  }

  /**
   * Ask first. A no leaves everything as it was. The backend keeps the last
   * passkey and refuses its removal.
   */
  async removePasskey({ id }: { id: string }): Promise<void> {
    const target = this.state.passkeys.find((candidate) => candidate.id === id);
    if (
      target &&
      !this.deps.services.dialogs.confirm(
        target.current
          ? `Remove the passkey "${target.name}"? You signed in with it, so this device signs out.`
          : `Remove the passkey "${target.name}"? Devices that signed in with it sign out.`,
      )
    ) {
      return;
    }
    this.setState({ notice: null });
    await this.executeTask("removePasskey", async () => {
      const response = await this.deps.api.auth.passkeys[":id"].$delete(
        { param: { id: encodeApiParam(id) } },
        { init: { signal: this.signal } },
      );
      await requireApiSuccess(response);
      if (response.status !== 200) {
        throw new Error("Unexpected passkey removal response");
      }
      const { signedOut } = await response.json();
      // The session of a removed passkey ends with it, so the list is out of reach.
      if (signedOut) {
        this.setState({
          passkeys: this.state.passkeys.filter((passkey) => passkey.id !== id),
        });
        return;
      }
      await this.readPasskeys();
    });
    this.showResult({
      state: this.state.removePasskeyState,
      error: this.state.removePasskeyError,
      success: "Passkey removed.",
    });
  }

  /** Removes the passkey, then calls `onRemoved` when the removal succeeded. */
  async removePasskeyThen({
    id,
    onRemoved,
  }: {
    id: string;
    onRemoved: () => Promise<void>;
  }): Promise<void> {
    await this.removePasskey({ id });
    if (this.state.removePasskeyState === "success") {
      await onRemoved();
    }
  }

  /** A task that is still running, because a second call returned early, shows nothing. */
  private showResult({
    state,
    error,
    success,
  }: {
    state: TaskState;
    error: string | null;
    success: string;
  }): void {
    if (state === "success") {
      this.setState({ notice: { kind: "success", text: success } });
    } else if (state === "error") {
      this.setState({ notice: { kind: "error", text: error ?? "" } });
    }
  }

  private async readPasskeys(): Promise<void> {
    const response = await this.deps.api.auth.passkeys.$get(undefined, {
      init: { signal: this.signal },
    });
    await requireApiSuccess(response);
    if (response.status !== 200) {
      throw new Error("Unexpected passkey list response");
    }
    this.setState({ passkeys: (await response.json()).passkeys });
  }
}
