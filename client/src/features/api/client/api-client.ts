import type { ApiType } from "backend/api";
import { hc, type ClientRequestOptions } from "hono/client";
import { readEnvelopeChanges } from "@app/common/features/core/utils/change-envelope";
import type { ApiChangeEvent, ApiChanges } from "./change-events.js";
import type { ErrorCaptureServiceInterface } from "../../core/services/types.js";

const NO_CONNECTION =
  "No connection. Check your internet connection and try again.";

export interface ApiRequestInit extends RequestInit {
  capture?: boolean;
}

type ApiRequestOptions = Omit<ClientRequestOptions, "init"> & {
  init?: ApiRequestInit;
};

type WithCaptureOptions<T> = {
  [
    K in keyof T
  ]: K extends `$${"get" | "post" | "put" | "patch" | "delete" | "head" | "options"}`
    ? T[K] extends (...args: infer A) => infer R
      ? (
          ...args: { [I in keyof A]: I extends "1" ? ApiRequestOptions : A[I] }
        ) => R
      : T[K]
    : T[K] extends (...args: never[]) => unknown
      ? T[K]
      : WithCaptureOptions<T[K]>;
};

export interface ApiClientProps {
  /** An absolute URL. `$url()` of the client fails on a relative one. */
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  onSessionRejected?: () => void;
  /**
   * Gets the `changes` of each change envelope, before the caller reads the
   * response. Each global plugin merges its own kinds of entity.
   */
  onChanges?: (event: ApiChangeEvent) => void;
  errorCapture?: ErrorCaptureServiceInterface | undefined;
}

/**
 * First-party client for routes under `/api`. Its endpoint and request types
 * come from the Hono routes.
 */
export function createApiClient({
  baseUrl,
  fetch,
  onSessionRejected,
  onChanges,
  errorCapture,
}: ApiClientProps) {
  if (!URL.canParse(baseUrl)) {
    throw new Error(`The API base URL is not absolute: "${baseUrl}"`);
  }
  const transport = fetch ?? globalThis.fetch.bind(globalThis);
  const historyPath = new URL(`${baseUrl.replace(/\/+$/, "")}/api/errors`)
    .pathname;
  const authenticatedFetch = async (
    input: RequestInfo | URL,
    init?: ApiRequestInit,
  ): Promise<Response> => {
    const { capture: shouldCapture = true, ...requestInit } = init ?? {};
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const route = url.pathname
      .split("/")
      .map((segment) =>
        /^(?:[0-9]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9_-]{20,})$/i.test(
          segment,
        )
          ? ":id"
          : segment,
      )
      .join("/");
    const key = `request:${method}:${route}`;
    // Never capture the history transport itself: a failed save must not report itself.
    const isHistory =
      url.pathname === historyPath ||
      url.pathname.startsWith(`${historyPath}/`);
    const capture = isHistory || !shouldCapture ? undefined : errorCapture;
    const startedAt = performance.now();
    let response: Response;
    try {
      response = await transport(input, requestInit);
    } catch (error) {
      if (
        !(error instanceof DOMException && error.name === "AbortError") &&
        !init?.signal?.aborted &&
        !(input instanceof Request && input.signal.aborted)
      ) {
        await capture?.capture({
          level: "error",
          key,
          title: "The request did not complete",
          message:
            error instanceof TypeError
              ? NO_CONNECTION
              : error instanceof Error
                ? error.message
                : String(error),
          source: "frontend",
          path: url.pathname,
          details: {
            method,
            path: url.pathname,
            stack: error instanceof Error ? (error.stack ?? null) : null,
          },
        });
      }
      // fetch rejects with a TypeError without a connection. Its message differs in each browser.
      if (error instanceof TypeError) {
        throw new Error(NO_CONNECTION, { cause: error });
      }
      throw error;
    }
    // History delivery must not end a session before sign-out clears local data.
    if (!isHistory && (await isSessionRejected(response))) {
      onSessionRejected?.();
    }
    if (response.status >= 500) {
      const { message, code } = await readApiError(response.clone());
      await capture?.capture({
        level: "error",
        key,
        title: "The request did not complete",
        message,
        source: "backend",
        path: url.pathname,
        details: {
          method,
          path: url.pathname,
          status: response.status,
          code: code ?? null,
          requestId: response.headers.get("X-Request-Id"),
        },
      });
    } else if (response.ok) {
      void capture?.resolve(key);
    }
    if (
      response.ok &&
      !/^(?:GET|HEAD|OPTIONS)$/i.test(method) &&
      response.headers.get("Content-Type")?.startsWith("application/json")
    ) {
      const changes = readEnvelopeChanges(
        await response
          .clone()
          .json()
          .catch(() => null),
      );
      // The plugins merge before the caller reads the response, so a caller
      // that reads the cache after its write sees the write's changes.
      if (changes) {
        onChanges?.({ changes: changes as ApiChanges, startedAt });
      }
    }
    return response;
  };
  const client = hc<ApiType>(`${baseUrl.replace(/\/+$/, "")}/api`, {
    init: { credentials: "include" },
    fetch: authenticatedFetch,
  });
  return client as WithCaptureOptions<typeof client>;
}

export type BackendApi = ReturnType<typeof createApiClient>;

/** Hono substitutes path parameters without encoding them. Encode once here. */
export function encodeApiParam(value: string): string {
  return encodeURIComponent(value);
}

interface ApiRequestIssue {
  path: string;
  message: string;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  /** Set when the backend refused single fields. A task shows them as field errors. */
  readonly issues: ApiRequestIssue[] | undefined;

  constructor({
    status,
    code,
    message,
    issues,
  }: {
    status: number;
    code?: string | undefined;
    message: string;
    issues?: ApiRequestIssue[] | undefined;
  }) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export function isReportableApiFailure(failure: unknown): boolean {
  if (failure instanceof DOMException && failure.name === "AbortError") {
    return false;
  }
  return !(failure instanceof ApiRequestError) || failure.status >= 500;
}

function isApiRequestIssue(value: unknown): value is ApiRequestIssue {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    typeof value.path === "string" &&
    "message" in value &&
    typeof value.message === "string"
  );
}

async function readApiError(response: Response) {
  let code: string | undefined;
  let message = `Request failed with status ${response.status}`;
  let issues: ApiRequestIssue[] | undefined;
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "error" in body) {
      const error = body.error;
      if (error && typeof error === "object") {
        if ("code" in error && typeof error.code === "string") {
          code = error.code;
        }
        if ("message" in error && typeof error.message === "string") {
          message = error.message;
        }
        if ("issues" in error && Array.isArray(error.issues)) {
          issues = error.issues.filter(isApiRequestIssue);
        }
      }
    }
  } catch {
    // A non-JSON error still has its HTTP status.
  }
  return { code, message, issues };
}

/**
 * Only the backend's own refusal ends a session. A proxy in front of the
 * backend can also answer 401, and that says nothing about the session.
 */
async function isSessionRejected(response: Response): Promise<boolean> {
  if (response.status !== 401) {
    return false;
  }
  const { code } = await readApiError(response.clone());
  return code === "UNAUTHENTICATED";
}

/** Common transport error handling, rather than a wrapper per feature. */
export async function requireApiSuccess(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }
  throw new ApiRequestError({
    status: response.status,
    ...(await readApiError(response)),
  });
}
