/**
 * Loads one kind of server data into a global plugin's state, and keeps the
 * state as the cache. A global data plugin keeps one `CachedLoad` for each kind
 * of data that it holds, such as a list, or a record that a page opens by ID.
 *
 * - `ensure(key)` starts a page's load. A value that the state already holds
 *   stays there while the load runs, so a second visit shows it at once.
 * - `invalidate()` is for a write. It reloads each key that was loaded, and a
 *   load that is running fetches again before it stores, so an old response
 *   never replaces a new one.
 * - `reset()` is for the plugin's own `reset()`.
 *
 * Loads of one instance never overlap, because they run through one task of
 * the plugin: `executeTask` ignores a call while the same task runs.
 */
export class CachedLoad<Key = void, Value = unknown> {
  private readonly held = new Set<Key>();
  private readonly pending = new Map<Key, Promise<void>>();
  /** The last queued run. A new run starts after it has settled. */
  private tail: Promise<void> | null = null;
  private controller: AbortController | null = null;
  /** Counts the writes, so that a load that a write overtook fetches again. */
  private writes = 0;
  /** Counts the resets, so that a load that a reset overtook stores nothing. */
  private resets = 0;

  constructor(
    private readonly props: {
      /** The plugin's signal. */
      signal: AbortSignal;
      /** Runs the work as a task of the plugin, such as `executeTask`. */
      run: (work: () => Promise<void>) => Promise<void>;
      fetch: (key: Key, signal: AbortSignal) => Promise<Value>;
      store: (key: Key, value: Value) => void;
    },
  ) {}

  /** Resolves when the value for `key` is in state, or when its load failed. */
  ensure(key: Key): Promise<void> {
    const running = this.pending.get(key);
    if (running) {
      return running;
    }
    const resets = this.resets;
    const start = () => this.props.run(() => this.load(key, resets));
    const run = this.tail ? this.tail.then(start) : start();
    const promise: Promise<void> = run.finally(() => {
      if (this.pending.get(key) === promise) {
        this.pending.delete(key);
      }
      if (this.tail === promise) {
        this.tail = null;
      }
    });
    this.pending.set(key, promise);
    this.tail = promise;
    return promise;
  }

  /** Call after a write that can change the data. */
  invalidate(): void {
    this.writes += 1;
    this.controller?.abort();
    for (const key of this.held) {
      if (!this.pending.has(key)) {
        void this.ensure(key);
      }
    }
  }

  /** A later `invalidate()` does not reload this key, for example after a 404. */
  forget(key: Key): void {
    this.held.delete(key);
  }

  reset(): void {
    this.resets += 1;
    this.controller?.abort();
    this.held.clear();
    this.pending.clear();
    // `tail` stays: the next run waits for the run that the reset cancelled.
  }

  private async load(key: Key, resets: number): Promise<void> {
    for (;;) {
      const writes = this.writes;
      const controller = new AbortController();
      this.controller = controller;
      const signal = AbortSignal.any([this.props.signal, controller.signal]);
      let value: Value;
      let failure: { error: unknown } | null = null;
      try {
        value = await this.props.fetch(key, signal);
      } catch (error) {
        failure = { error };
      }
      if (resets !== this.resets || this.props.signal.aborted) {
        return;
      }
      if (writes !== this.writes) {
        continue;
      }
      if (failure) {
        throw failure.error;
      }
      this.held.add(key);
      this.props.store(key, value!);
      return;
    }
  }
}
