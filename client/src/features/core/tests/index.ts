import { FakeConnectionService } from "../../connection/services/fake-connection-service.js";
import { createApiClient } from "../../api/client/api-client.js";
import type { App, NavigationLockEvent, PageNoticeEvent } from "../types.js";
import { EventEmitter } from "@app/common/features/core/events/event-emitter";
import { MemoryLoggerService } from "@app/common/features/core/services/memory-logger-service";
import type { ApiAccessEvent } from "../../api/client/access-events.js";
import type { CatalogEvent } from "../../catalog/types.js";
import { FakeClockService } from "../../clock/services/fake-clock-service.js";
import { DaysStorage } from "../../days/storage/days-storage.js";
import { FakeDeviceService } from "../../device/services/fake-device-service.js";
import { FakeDownloadService } from "../../downloads/services/fake-download-service.js";
import { FakeHistoryService } from "../../history/services/fake-history-service.js";
import { FakeDialogService } from "../../dialogs/services/fake-dialog-service.js";
import { FakeThemeService } from "../../settings/services/fake-theme-service.js";
import { SettingsStorage } from "../../settings/storage/settings-storage.js";
import { FakeTimerService } from "../../timers/services/fake-timer-service.js";
import { SoftPasskeyService } from "../../auth/services/soft-passkey-service.js";
import type { ApiWriteEvent } from "../../api/client/write-events.js";
import type { ApiChangeEvent } from "../../api/client/change-events.js";
import { FakeClipboardService } from "../../clipboard/services/fake-clipboard-service.js";
import { FakeWindowFocusService } from "../../window-focus/services/fake-window-focus-service.js";
import { FakeWindowScrollService } from "../../window-scroll/services/fake-window-scroll-service.js";
import { MemoryKeyValueStore } from "./memory-key-value-store.js";
import { BrowserErrorCaptureService } from "../services/browser-error-capture-service.js";

export interface TestApp extends App {
  browserStorage: MemoryKeyValueStore;
  services: {
    errorCapture: BrowserErrorCaptureService;
    logger: MemoryLoggerService;
    /** The clock of the device. A test moves it with `advance`. */
    clock: FakeClockService;
    /** Online and in view. A test goes offline or into the background. */
    device: FakeDeviceService;
    /** The questions to the owner. A test reads them, and picks the answer. */
    dialogs: FakeDialogService;
    /** The files that the page saved. */
    downloads: FakeDownloadService;
    /** The back and forward buttons. A test presses back with `goBack`. */
    history: FakeHistoryService;
    /** The device's passkeys. A test gives it the owner's passkey, or makes it fail. */
    passkeys: SoftPasskeyService;
    theme: FakeThemeService;
    /** Repeating timers that a test fires by hand. */
    timers: FakeTimerService;
    clipboard: FakeClipboardService;
    windowFocus: FakeWindowFocusService;
    windowScroll: FakeWindowScrollService;
    connection: FakeConnectionService;
  };
}

interface TestAppProps {
  /** Supply an in-memory handler transport or an explicit unit-test transport. */
  fetch: typeof globalThis.fetch;
  baseUrl?: string;
}

/** Test composition never defaults to a real network request. */
export function createApp({
  fetch,
  baseUrl = "http://app.test",
}: TestAppProps): TestApp {
  const apiAccessEvents = new EventEmitter<ApiAccessEvent>();
  const apiChangeEvents = new EventEmitter<ApiChangeEvent>();
  const browserStorage = new MemoryKeyValueStore();
  const errorCapture = new BrowserErrorCaptureService();
  return {
    browserStorage,
    storage: {
      days: new DaysStorage({ store: browserStorage }),
      settings: new SettingsStorage({ store: browserStorage }),
    },
    services: {
      errorCapture,
      logger: new MemoryLoggerService(),
      clock: new FakeClockService(),
      device: new FakeDeviceService(),
      dialogs: new FakeDialogService(),
      downloads: new FakeDownloadService(),
      history: new FakeHistoryService(),
      theme: new FakeThemeService(),
      timers: new FakeTimerService(),
      // The page's origin is the one of the backend in these tests.
      passkeys: new SoftPasskeyService({ origin: new URL(baseUrl).origin }),
      connection: new FakeConnectionService(),
      clipboard: new FakeClipboardService(),
      windowFocus: new FakeWindowFocusService(),
      windowScroll: new FakeWindowScrollService(),
    },
    apiAccessEvents,
    catalogEvents: new EventEmitter<CatalogEvent>(),
    navigationLockEvents: new EventEmitter<NavigationLockEvent>(),
    pageNoticeEvents: new EventEmitter<PageNoticeEvent>(),
    apiWriteEvents,
    apiChangeEvents,
    api: createApiClient({
      fetch,
      baseUrl,
      errorCapture,
      onSessionRejected: () =>
        apiAccessEvents.emitDetached({ type: "sessionRejected" }),
      onChanges: (event) => apiChangeEvents.emitDetached(event),
    }),
  };
}
