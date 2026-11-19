import { Logic, type TaskState } from "@app/common/features/core/logic/logic";
import {
  ApiRequestError,
  encodeApiParam,
  requireApiSuccess,
} from "../../../../api/client/api-client.js";
import type { FrontendLogicProps } from "../../../logic/types.js";
import type {
  ErrorCapture,
  ErrorCaptureEvent,
} from "../../../services/types.js";
import type { toastManager } from "../../coss/toast.js";
import { isOpenError, retryLabel, type TrackedErrorView } from "./types.js";

type ErrorsProps = FrontendLogicProps<
  never,
  "errorCapture" | "connection",
  "errors"
> & {
  userId: string | null;
  notifications: Pick<typeof toastManager, "add" | "close">;
};

interface ErrorsState {
  isReady: boolean;
  errors: TrackedErrorView[];
  retryKeys: string[];
  retryKey: string | null;
  listOpen: boolean;
  loadState: TaskState;
  loadError: string | null;
  syncState: TaskState;
  syncError: string | null;
  retryState: TaskState;
  retryError: string | null;
}

function toastTitle(title: string): string {
  return title.length > 80 ? `${title.slice(0, 80)}…` : title;
}

type PendingChange =
  | { type: "capture"; report: ErrorCapture; localId: string }
  | Extract<ErrorCaptureEvent, { type: "resolve" }>
  | { type: "dismiss"; id: string };

export class ErrorsLogic extends Logic<ErrorsProps, ErrorsState> {
  private readonly pending: PendingChange[] = [];
  private readonly retries = new Map<
    string,
    NonNullable<ErrorCapture["retry"]>
  >();
  private readonly serverIds = new Map<string, string>();
  private historyLoaded = false;
  private readonly earlyResolutions = new Set<string>();
  private syncAfterReconnect = false;
  private syncPromise: Promise<void> | undefined;

  constructor(deps: ErrorsProps) {
    super({
      deps,
      initialState: {
        isReady: false,
        errors: [],
        retryKeys: [],
        retryKey: null,
        listOpen: false,
        loadState: "pristine",
        loadError: null,
        syncState: "pristine",
        syncError: null,
        retryState: "pristine",
        retryError: null,
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(
      this.deps.services.connection.listenOnline(() => {
        if (this.state.syncState === "running") {
          this.syncAfterReconnect = true;
        } else {
          void this.sync();
        }
      }),
    );
    this.registerCleanup(
      this.deps.services.errorCapture.listen((event) => this.receive(event)),
    );
    this.registerCleanup(() => {
      for (const error of this.state.errors) {
        this.closeToast(error.key);
        this.closeToast(`dismiss-failure:${error.key}`);
      }
      this.closeToast("history-sync");
      this.retries.clear();
      this.pending.length = 0;
      this.earlyResolutions.clear();
    });
    this.setState({ isReady: true });
    if (this.deps.userId) {
      await this.load();
    }
  }

  capture(report: ErrorCapture): Promise<void> {
    return this.deps.services.errorCapture.capture(report);
  }

  resolve(key: string): Promise<void> {
    return this.deps.services.errorCapture.resolve(key);
  }

  forgetRetry(key: string): Promise<void> {
    return this.deps.services.errorCapture.forgetRetry(key);
  }

  async load(): Promise<void> {
    await this.executeTask("load", async () => {
      await this.sync();
      const before = this.state.errors;
      const response = await this.deps.api.errors.$get(
        { query: {} },
        {
          init: { signal: this.signal },
        },
      );
      await requireApiSuccess(response);
      if (response.status !== 200) {
        throw new Error("Unexpected error history response");
      }
      const { errors } = await response.json();
      const local = this.state.errors.filter(
        (error) => error.id.startsWith("local:") || !before.includes(error),
      );
      const changedIds = new Set(local.map((error) => error.id));
      const renderIds = new Map(
        this.state.errors.map((error) => [
          error.id,
          error.renderId ?? error.id,
        ]),
      );
      this.setState({
        errors: [
          ...local,
          ...errors
            .filter((error) => !changedIds.has(error.id))
            .map((error) => ({
              ...error,
              renderId: renderIds.get(error.id) ?? error.id,
            })),
        ],
      });
      this.historyLoaded = true;
      const keys = [...this.earlyResolutions];
      this.earlyResolutions.clear();
      for (const key of keys) {
        await this.receive({ type: "resolve", key });
      }
    });
  }

  setListOpen(listOpen: boolean): void {
    this.setState({ listOpen });
  }

  private toastId(key: string): string {
    return `tracked-error:${this.deps.userId ?? "visitor"}:${key}`;
  }

  private closeToast(key: string): void {
    this.deps.notifications.close(this.toastId(key));
  }

  private async receive(event: ErrorCaptureEvent): Promise<void> {
    if (this.signal.aborted) {
      return;
    }
    const now = new Date().toISOString();
    if (event.type === "capture") {
      const { report } = event;
      this.earlyResolutions.delete(report.key);
      const existing = this.state.errors.find(
        (error) => error.key === report.key && isOpenError(error),
      );
      const id = existing?.id ?? `local:${crypto.randomUUID()}`;
      const error: TrackedErrorView = {
        ...report,
        id,
        renderId: existing?.renderId ?? id,
        count: (existing?.count ?? 0) + 1,
        firstSeenAt: existing?.firstSeenAt ?? now,
        lastSeenAt: now,
        resolvedAt: null,
        dismissedAt: null,
      };
      if (report.retry) {
        this.retries.set(report.key, report.retry);
      }
      this.setState({
        errors: [
          error,
          ...this.state.errors.filter((row) => row.id !== error.id),
        ],
        retryKeys: [...this.retries.keys()],
      });
      this.deps.notifications.add({
        id: this.toastId(report.key),
        type: report.level,
        title: toastTitle(report.title),
        description: report.message,
        ...(this.retries.has(report.key)
          ? {
              actionProps: {
                children: retryLabel(report.key),
                onClick: () => {
                  void this.retry(report.key);
                },
              },
            }
          : {}),
      });
      if (this.deps.userId) {
        this.pending.push({ ...event, localId: error.id });
      }
    } else {
      if (event.type === "forgetRetry") {
        this.retries.delete(event.key);
        this.setState({ retryKeys: [...this.retries.keys()] });
        this.closeToast(event.key);
        return;
      }
      if (
        !this.state.errors.some(
          (error) => error.key === event.key && isOpenError(error),
        )
      ) {
        if (this.deps.userId && !this.historyLoaded) {
          this.earlyResolutions.add(event.key);
        }
        return;
      }
      this.setState({
        errors: this.state.errors.map((error) =>
          error.key === event.key && isOpenError(error)
            ? { ...error, resolvedAt: now }
            : error,
        ),
      });
      this.retries.delete(event.key);
      this.setState({ retryKeys: [...this.retries.keys()] });
      this.closeToast(event.key);
      if (this.deps.userId) {
        this.pending.push(event);
      }
    }
    if (this.deps.userId) {
      await this.sync();
    }
  }

  sync(): Promise<void> {
    if (this.state.syncState === "running") {
      return this.syncPromise ?? Promise.resolve();
    }
    this.syncPromise = this.executeTask("sync", async () => {
      let rejected = false;
      while (this.pending.length > 0 && !this.signal.aborted) {
        const change = this.pending[0];
        if (!change) {
          break;
        }
        try {
          await this.send(change);
          this.pending.shift();
        } catch (failure) {
          if (this.signal.aborted) {
            return;
          }
          if (change.type === "dismiss") {
            this.pending.shift();
            this.setState({
              errors: this.state.errors.map((row) =>
                row.id === change.id || row.id === this.serverIds.get(change.id)
                  ? { ...row, dismissedAt: null }
                  : row,
              ),
            });
            const row = this.state.errors.find(
              (entry) =>
                entry.id === change.id ||
                entry.id === this.serverIds.get(change.id),
            );
            this.deps.notifications.add({
              type: "error",
              id: this.toastId(`dismiss-failure:${row?.key ?? change.id}`),
              title: `"${toastTitle(row?.title ?? "Error")}" could not be dismissed`,
            });
            continue;
          }
          if (failure instanceof Error && failure.cause instanceof TypeError) {
            this.closeToast("history-sync");
            throw failure;
          }
          const title =
            change.type === "capture"
              ? change.report.title
              : (this.state.errors.find((row) => row.key === change.key)
                  ?.title ?? "Error");
          this.deps.notifications.add({
            id: this.toastId("history-sync"),
            type: "error",
            title: `"${toastTitle(title)}" could not be saved to history`,
            actionProps: {
              children: "Retry history",
              onClick: () => {
                void this.sync();
              },
            },
          });
          if (
            failure instanceof ApiRequestError &&
            failure.status >= 400 &&
            failure.status < 500
          ) {
            rejected = true;
            this.pending.shift();
            continue;
          }
          throw failure;
        }
      }
      if (!rejected) {
        this.closeToast("history-sync");
      }
    }).then(async () => {
      if (this.syncAfterReconnect && !this.signal.aborted) {
        this.syncAfterReconnect = false;
        await this.sync();
      }
    });
    return this.syncPromise;
  }

  private async send(change: PendingChange): Promise<void> {
    const options = { init: { signal: this.signal, capture: false } };
    if (change.type === "capture") {
      const { retry: _retry, ...report } = change.report;
      const response = await this.deps.api.errors.$post(
        { json: report },
        options,
      );
      await requireApiSuccess(response);
      if (response.status !== 201) {
        throw new Error("Unexpected error capture response");
      }
      const { error } = await response.json();
      const local = this.state.errors.find(
        (row) => row.id === change.localId && row.id.startsWith("local:"),
      );
      if (local) {
        this.serverIds.set(local.id, error.id);
      }
      this.setState({
        errors: this.state.errors
          .filter((row) => !local || row.id !== error.id)
          .map((row) =>
            row.id === local?.id || row.id === error.id
              ? {
                  ...row,
                  id: error.id,
                  firstSeenAt: error.firstSeenAt,
                  count: Math.max(row.count, error.count),
                }
              : row,
          ),
      });
    } else if (change.type === "resolve") {
      const response = await this.deps.api.errors.resolve.$post(
        { json: { key: change.key } },
        options,
      );
      await requireApiSuccess(response);
    } else {
      const id = this.serverIds.get(change.id) ?? change.id;
      const response = await this.deps.api.errors[":errorId"].dismiss.$post(
        { param: { errorId: encodeApiParam(id) } },
        options,
      );
      await requireApiSuccess(response);
      if (response.status !== 200) {
        throw new Error("Unexpected error dismissal response");
      }
      const { error } = await response.json();
      this.setState({
        errors: this.state.errors.map((row) =>
          row.id === id ? { ...error, renderId: row.renderId ?? row.id } : row,
        ),
        retryKeys: this.state.retryKeys.filter((key) => key !== error.key),
      });
      this.retries.delete(error.key);
      this.closeToast(error.key);
      this.closeToast(`dismiss-failure:${error.key}`);
    }
  }

  async dismiss(id: string): Promise<void> {
    const error = this.state.errors.find(
      (row) => row.id === id && isOpenError(row),
    );
    if (!error) {
      return;
    }
    this.setState({
      errors: this.state.errors.map((row) =>
        row.id === id ? { ...row, dismissedAt: new Date().toISOString() } : row,
      ),
    });
    this.pending.push({ type: "dismiss", id });
    await this.sync();
  }

  async retry(key: string): Promise<void> {
    await this.executeTask("retry", async () => {
      this.setState({ retryKey: key });
      const retry = this.retries.get(key);
      if (!retry) {
        return;
      }
      const before = this.state.errors.find(
        (error) => error.key === key && isOpenError(error),
      );
      try {
        await retry();
      } catch (failure) {
        const current = this.state.errors.find(
          (error) => error.id === before?.id,
        );
        if (before && current?.count === before.count) {
          // oxlint-disable-next-line architecture/logic-signal -- The retry does not take the signal, so its failure is real also after cleanup.
          await this.deps.services.errorCapture.capture({
            ...before,
            message:
              failure instanceof Error ? failure.message : String(failure),
            retry,
          });
        }
        throw failure;
      }
      const after = this.state.errors.find(
        (error) => error.key === key && isOpenError(error),
      );
      if (after && after.count === before?.count) {
        // oxlint-disable-next-line architecture/logic-signal -- The retry succeeded, so its error is resolved also after cleanup.
        await this.deps.services.errorCapture.resolve(key);
      }
    });
  }
}
