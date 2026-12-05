import { EventEmitter } from "@app/common/features/core/events/event-emitter";
import type {
  ErrorCapture,
  ErrorCaptureEvent,
  ErrorCaptureServiceInterface,
} from "./types.js";

export class BrowserErrorCaptureService implements ErrorCaptureServiceInterface {
  private readonly events = new EventEmitter<ErrorCaptureEvent>();
  private readonly earlyEvents: ErrorCaptureEvent[] = [];
  private hasListener = false;

  capture(report: ErrorCapture): Promise<void> {
    report = { ...report, key: report.key.slice(0, 500) };
    if (!this.hasListener) {
      this.earlyEvents.push({ type: "capture", report });
    }
    return this.events.emit({ type: "capture", report }).catch(() => undefined);
  }

  forgetRetry(key: string): Promise<void> {
    return this.events
      .emit({ type: "forgetRetry", key: key.slice(0, 500) })
      .catch(() => undefined);
  }

  resolve(key: string): Promise<void> {
    key = key.slice(0, 500);
    if (!this.hasListener) {
      this.earlyEvents.push({ type: "resolve", key });
    }
    return this.events.emit({ type: "resolve", key }).catch(() => undefined);
  }

  listen: ErrorCaptureServiceInterface["listen"] = (listener) => {
    const unsubscribe = this.events.listen(listener);
    this.hasListener = true;
    for (const event of this.earlyEvents.splice(0)) {
      void this.events.emit(event).catch(() => undefined);
    }
    return unsubscribe;
  };

  start(): () => void {
    const onError = (event: ErrorEvent) => {
      void this.capture({
        level: "error",
        key: `window:${event.message}`,
        title: "An unexpected error occurred",
        message: event.message,
        source: "frontend",
        path: window.location.pathname,
        details: {
          stack:
            event.error instanceof Error ? (event.error.stack ?? null) : null,
          line: event.lineno,
          column: event.colno,
        },
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const message =
        event.reason instanceof Error
          ? event.reason.message
          : String(event.reason);
      void this.capture({
        level: "error",
        key: `rejection:${message}`,
        title: "An action did not complete",
        message,
        source: "frontend",
        path: window.location.pathname,
        details: {
          stack:
            event.reason instanceof Error ? (event.reason.stack ?? null) : null,
        },
      });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }
}
