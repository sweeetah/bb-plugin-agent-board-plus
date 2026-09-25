// bb-plugin-agent-board — presentation-only attention dismissal store.
//
// Dismissal hides an attention item from the global dashboard's "Needs
// attention" list. It never mutates any underlying state: BB threads, Redteam
// scans, approvals, failures and source adapters are untouched; the item
// stays visible in Active/Recent sections and returns automatically when the
// underlying condition genuinely changes.
//
// Identity: a dismissal is keyed by (executionKey, attention type). It holds
// until the board OBSERVES that execution without that condition (it re-ran,
// recovered, stopped waiting) — see resolvedDismissals(). Only then is it
// forgotten, so a genuinely new occurrence reappears.
//
// Earlier keys also carried the execution group's updatedAt. That timestamp is
// the max over the whole thread family, so a sibling finishing, a rename, or
// even opening the thread (mark-read) changed it and resurrected dismissed
// items at random times. Legacy keys are normalized on read.
//
// Persistence: one bounded JSON row in bb.storage.kv ("attention-dismissals"),
// a map of key → storedAt. The plugin keeps no other durable state.

import type { AttentionItem, AttentionType } from "../contract/rpc";

/** Minimal structural subset of bb.storage.kv, so tests can fake it. */
export interface KvLike {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

/** Hard bounds for the dismissal store. */
export const DISMISSAL_LIMITS = {
  /** Max stored dismissal keys (oldest storedAt evicted beyond the cap). */
  maxEntries: 200,
  /** Single kv row holding all dismissals. */
  storageKey: "attention-dismissals",
} as const;

export type DismissalMap = Record<string, number>; // key → storedAt

/** Stable identity of one dismissed attention condition. */
export function attentionDismissalKey(item: {
  executionKey: string;
  type: AttentionType;
}): string {
  return `${item.executionKey}::${item.type}`;
}

/** Strip the legacy `::<updatedAt>` version suffix from a stored key. */
export function normalizeDismissalKey(key: string): string {
  return key.replace(/::\d+$/, "");
}

/**
 * Dismissals whose condition the board has now seen resolved: the execution
 * is present in the collected view but no longer carries that attention type.
 * An execution merely absent from the bounded view proves nothing, so its
 * dismissal is kept.
 */
export function resolvedDismissals(
  dismissedKeys: ReadonlySet<string>,
  observed: { executions: ReadonlySet<string>; openKeys: ReadonlySet<string> },
): string[] {
  const resolved: string[] = [];
  for (const key of dismissedKeys) {
    const executionKey = key.slice(0, key.lastIndexOf("::"));
    if (observed.executions.has(executionKey) && !observed.openKeys.has(key)) resolved.push(key);
  }
  return resolved;
}

/** Prune to the cap, evicting the oldest stored entries first. */
export function pruneDismissals(entries: DismissalMap): DismissalMap {
  const keys = Object.keys(entries);
  if (keys.length <= DISMISSAL_LIMITS.maxEntries) return entries;
  const ordered = keys.sort((a, b) => entries[a]! - entries[b]!);
  const keep = ordered.slice(ordered.length - DISMISSAL_LIMITS.maxEntries);
  const out: DismissalMap = {};
  for (const key of keep) out[key] = entries[key]!;
  return out;
}

/**
 * Bounded dismissal store over one kv row. Every write re-reads the row (the
 * row is small; reads are a local sqlite hit), prunes to the cap, and writes
 * back — no long-lived mutable state, so concurrent plugin loads converge.
 */
export class DismissalStore {
  constructor(private readonly kv: KvLike, private readonly now: () => number = () => Date.now()) {}

  private async read(): Promise<DismissalMap> {
    try {
      const value = await this.kv.get<DismissalMap>(DISMISSAL_LIMITS.storageKey);
      if (!value || typeof value !== "object") return {};
      const entries: DismissalMap = {};
      for (const [key, storedAt] of Object.entries(value)) {
        const normalized = normalizeDismissalKey(key);
        entries[normalized] = Math.max(entries[normalized] ?? 0, storedAt);
      }
      return entries;
    } catch {
      return {}; // unreadable storage: act empty rather than failing the board
    }
  }

  private async write(entries: DismissalMap): Promise<void> {
    await this.kv.set(DISMISSAL_LIMITS.storageKey, pruneDismissals(entries));
  }

  /** All currently dismissed keys. */
  async keys(): Promise<ReadonlySet<string>> {
    return new Set(Object.keys(await this.read()));
  }

  /** Store count (for RPC responses and tests). */
  async count(): Promise<number> {
    return Object.keys(await this.read()).length;
  }

  /** Dismiss one attention condition (idempotent). */
  async dismiss(key: string): Promise<number> {
    const entries = await this.read();
    entries[key] = this.now();
    await this.write(entries);
    return Object.keys(pruneDismissals(entries)).length;
  }

  /** Forget specific dismissals (their condition was observed resolved). */
  async forget(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const entries = await this.read();
    for (const key of keys) delete entries[key];
    await this.write(entries);
  }

  /** Forget every dismissal. */
  async clear(): Promise<void> {
    await this.kv.delete(DISMISSAL_LIMITS.storageKey);
  }
}