import type { Unsubscribe } from "@app/common/features/core/events/event-emitter";
import type { DeviceServiceInterface } from "./types.js";

/** Online and in view, until a test says otherwise. */
export class FakeDeviceService implements DeviceServiceInterface {
  private readonly listeners = new Set<() => void>();
  private readonly scrollListeners = new Set<() => void>();
  private online = true;
  private visible = true;
  private currentScrollY = 0;
  leaveWarning = false;
  /** How many times the page scrolled to its top. */
  scrolledToTop = 0;
  /** Whether the last scroll-to-top call asked for smooth scrolling. */
  lastScrollSmooth = false;

  isOnline(): boolean {
    return this.online;
  }

  isVisible(): boolean {
    return this.visible;
  }

  listen(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  scrollY(): number {
    return this.currentScrollY;
  }

  listenScroll(listener: () => void): Unsubscribe {
    this.scrollListeners.add(listener);
    return () => this.scrollListeners.delete(listener);
  }

  scrollToTop(options?: { smooth?: boolean }): void {
    this.scrolledToTop += 1;
    this.lastScrollSmooth = Boolean(options?.smooth);
    this.setScrollY(0);
  }

  setScrollY(y: number): void {
    this.currentScrollY = y;
    for (const listener of Array.from(this.scrollListeners)) {
      listener();
    }
  }

  setLeaveWarning(active: boolean): void {
    this.leaveWarning = active;
  }

  setOnline(online: boolean): void {
    this.online = online;
    this.notify();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.notify();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }
}
