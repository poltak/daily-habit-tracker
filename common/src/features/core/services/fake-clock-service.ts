// The snapshot, server and device start at the same instant. Advancing
// one clock must not move the others.
export class FakeClockService {
  private time = Date.UTC(2026, 11, 15, 12);
  private zone = "UTC";

  now(): number {
    return this.time;
  }

  timeZone(): string {
    return this.zone;
  }

  useTimeZone(timeZone: string): void {
    this.zone = timeZone;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}
