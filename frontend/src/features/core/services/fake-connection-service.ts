import type { ConnectionServiceInterface } from "./types.js";

export class FakeConnectionService implements ConnectionServiceInterface {
  private readonly listeners = new Set<() => void>();

  listenOnline(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  goOnline(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
