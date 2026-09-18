// bb-plugin-agent-board — the two pieces of exit timing CSS cannot do alone.
//
// A CSS animation can only play on an element that is still in the document,
// and BB gives plugin panels no unmount hook, so anything that should *leave*
// has to stay mounted for exactly the length of its animation and then go.
// Both hooks here are bounded and self-cancelling: every timer is cleared on
// unmount, on a superseding change, and whenever motion is disabled, so a
// departing thing can never be stranded on screen or outlive the component.
//
// Both are no-ops when `enabled` is false (reduced motion): the state change
// is then immediate, which is the truthful fallback for an operations board.
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface ViewSwap {
  /** The body to render: the outgoing one while it leaves, else the current. */
  node: ReactNode;
  /** Remount key; changes only when the outgoing body has finished leaving. */
  key: string;
  /** True while the rendered body is on its way out. */
  leaving: boolean;
  /**
   * True once the board has swapped at least once: the first body of the
   * session follows the header into place, later ones follow an exit and so
   * must not leave a gap behind it.
   */
  relay: boolean;
}

/**
 * Holds the current view on screen for `exitMs` after `stateKey` changes so
 * it can play `.ab-view-exit`, and only then hands over to the incoming one.
 *
 * Hold-then-replace rather than crossfade, deliberately: an operations board
 * must never show two copies of itself. Exactly one body is in the document
 * at any moment, so nothing -- a reader, a screen reader, or a test -- can
 * find a stale card next to a live one.
 *
 * The cost is that the incoming state lands `exitMs` late, which is why
 * `shouldHold` exists and why the board opts out of it for the very first
 * paint: data must never wait on decoration. Everything that holds is a
 * state the user has already read, so a short, visible departure costs them
 * nothing; the retained node is the last one rendered before the change, so
 * it is at most one refresh old and is replaced before another can land.
 */
export function useViewSwap(
  stateKey: string,
  node: ReactNode,
  exitMs: number,
  enabled: boolean,
  shouldHold: (from: string, to: string) => boolean = () => true,
): ViewSwap {
  const [displayed, setDisplayed] = useState(stateKey);
  const outgoing = useRef<ReactNode>(node);
  const swapped = useRef(false);

  const leaving = enabled && displayed !== stateKey && shouldHold(displayed, stateKey);

  useEffect(() => {
    if (displayed === stateKey) return;
    if (!leaving) {
      setDisplayed(stateKey); // bookkeeping only: the new body is already up
      return;
    }
    const timer = setTimeout(() => setDisplayed(stateKey), exitMs);
    return () => clearTimeout(timer);
  }, [stateKey, displayed, exitMs, leaving]);

  // Record the steady-state node so the next change has something to send
  // off. Skipped while leaving, which is what keeps the outgoing body frozen
  // instead of re-rendering against data it no longer matches.
  useEffect(() => {
    if (leaving) swapped.current = true;
    else outgoing.current = node;
  });

  return leaving
    ? { node: outgoing.current, key: displayed, leaving: true, relay: swapped.current }
    : { node, key: stateKey, leaving: false, relay: swapped.current };
}

export interface ItemPresence<T> {
  item: T;
  /** True while the item is only still here so its exit can play. */
  leaving: boolean;
}

/**
 * Keeps items that disappeared from `items` in the rendered list for
 * `exitMs`, at the position they held, so each can play `.ab-card-exit`.
 *
 * An item that comes back before its exit finishes is revived from the live
 * data, never from the retained copy, so a flapping agent can never leave a
 * stale card behind.
 */
export function useExitingItems<T extends { key: string }>(
  items: readonly T[],
  exitMs: number,
  enabled: boolean,
): Array<ItemPresence<T>> {
  const [leaving, setLeaving] = useState<ReadonlyArray<{ item: T; index: number }>>([]);
  const previous = useRef<readonly T[]>(items);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
    },
    [],
  );

  useEffect(() => {
    const before = previous.current;
    previous.current = items;

    if (!enabled) {
      if (timers.current.size > 0) {
        for (const timer of timers.current.values()) clearTimeout(timer);
        timers.current.clear();
      }
      setLeaving((current) => (current.length === 0 ? current : []));
      return;
    }

    const present = new Set(items.map((item) => item.key));

    // Revive anything that reappeared: cancel its exit and drop the copy.
    const revived: string[] = [];
    for (const key of timers.current.keys()) {
      if (!present.has(key)) continue;
      clearTimeout(timers.current.get(key) as ReturnType<typeof setTimeout>);
      timers.current.delete(key);
      revived.push(key);
    }

    const departed = before
      .map((item, index) => ({ item, index }))
      .filter((entry) => !present.has(entry.item.key) && !timers.current.has(entry.item.key));

    for (const entry of departed) {
      const key = entry.item.key;
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          setLeaving((current) => current.filter((held) => held.item.key !== key));
        }, exitMs),
      );
    }

    if (revived.length === 0 && departed.length === 0) return;
    setLeaving((current) => [
      ...current.filter((held) => !revived.includes(held.item.key)),
      ...departed,
    ]);
  }, [items, exitMs, enabled]);

  if (leaving.length === 0) {
    return items.map((item) => ({ item, leaving: false }));
  }

  // Put each departing item back where it was, so nothing jumps to the end of
  // the column on its way out. The `present` guard is belt-and-suspenders
  // against a revived item appearing twice for one render.
  const present = new Set(items.map((item) => item.key));
  const rendered: Array<ItemPresence<T>> = items.map((item) => ({ item, leaving: false }));
  for (const held of [...leaving].sort((a, b) => a.index - b.index)) {
    if (present.has(held.item.key)) continue;
    rendered.splice(Math.min(held.index, rendered.length), 0, {
      item: held.item,
      leaving: true,
    });
  }
  return rendered;
}
