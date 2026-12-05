import type { Unsubscribe } from "@app/common/features/core/events/event-emitter";
import type { WindowScrollServiceInterface } from "./types.js";

export class FakeWindowScrollService implements WindowScrollServiceInterface {
  private readonly listeners = new Set<(position: number) => void>();
  position = 0;

  scrollTo(position: number): void {
    this.position = position;
  }

  listen(listener: (position: number) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** As when the user scrolls the window. */
  scroll(position: number): void {
    this.position = position;
    for (const listener of Array.from(this.listeners)) {
      listener(position);
    }
  }
}
