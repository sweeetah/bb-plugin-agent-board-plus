// One shared 1 s clock for live elapsed readouts. The interval exists only
// while at least one live readout is mounted (nothing running = no timer at
// all), and a hidden window skips the update. Subscribers re-render alone:
// the cards around them stay put.
import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let nowMs = Date.now();

function tick(): void {
  if (typeof document !== "undefined" && document.hidden) return;
  nowMs = Date.now();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    nowMs = Date.now();
    timer = setInterval(tick, 1_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const noop = () => () => {};

/**
 * Current time. While `live`, the caller re-renders once a second (the store
 * only triggers the re-render; the value is read fresh). Not live: no
 * subscription, just the render time.
 */
export function useSecondClock(live: boolean): number {
  useSyncExternalStore(live ? subscribe : noop, () => (live ? nowMs : 0), () => 0);
  return Date.now();
}

/** Test seam: whether the shared interval is currently running. */
export function secondClockRunning(): boolean {
  return timer !== null;
}
