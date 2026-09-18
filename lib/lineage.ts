import type { BoardCard } from "@/contract/rpc";

/** Resolve a card's parent via parentKey or parentThreadId (observed trees). */
export function resolveParentCard(
  card: BoardCard,
  byKey: Map<string, BoardCard>,
  byThreadId: Map<string, BoardCard>,
): BoardCard | undefined {
  if (card.parentKey !== null) {
    const viaKey = byKey.get(card.parentKey);
    if (viaKey) return viaKey;
  }
  if (card.parentThreadId) {
    return byThreadId.get(card.parentThreadId);
  }
  return undefined;
}

/** Index helpers for lineage UI surfaces. */
export function indexCards(cards: readonly BoardCard[]): {
  byKey: Map<string, BoardCard>;
  byThreadId: Map<string, BoardCard>;
} {
  const byKey = new Map<string, BoardCard>();
  const byThreadId = new Map<string, BoardCard>();
  for (const card of cards) {
    byKey.set(card.key, card);
    // Only thread cards own a BB thread id. Plan/workflow/delegation cards
    // reuse the parent threadId and must not overwrite the thread index.
    if (card.kind === "thread" && card.threadId) {
      byThreadId.set(card.threadId, card);
    }
  }
  return { byKey, byThreadId };
}
