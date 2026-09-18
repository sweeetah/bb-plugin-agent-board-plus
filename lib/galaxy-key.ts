/**
 * Stable Galaxy bridge execution identity.
 * Global dashboard uses `bb:<rootThreadId>` (see lib/collect.ts).
 * Scoped board surfaces must emit the same root key so listeners can correlate.
 */
export function galaxyExecutionKeyForBoard(rootThreadId: string): string {
  return `bb:${rootThreadId}`;
}
