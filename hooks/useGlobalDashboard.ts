// Global dashboard data hook. Core thread events drive immediate refreshes;
// one slow bounded discovery check catches unrelated optional-plugin work.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import { announceIfChanged, currentlyAnnounced, detailFromSnapshot } from "./useBoardCountsBeacon";
import {
  BOARD_CHANGED_CHANNEL,
  boardChangedPayloadSchema,
  type AttentionItem,
  type GlobalDashboardSnapshot,
  type rpcContract,
} from "@/contract/rpc";

export const GLOBAL_DISCOVERY_INTERVAL_MS = 20_000;

export function isForGlobalDashboard(payload: unknown): boolean {
  const parsed = boardChangedPayloadSchema.safeParse(payload);
  if (!parsed.success) return true;
  return parsed.data.global === true || parsed.data.roots.length === 0;
}

export function useGlobalDashboard() {
  const rpc = useRpc<typeof rpcContract>();
  const [snapshot, setSnapshot] = useState<GlobalDashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const snapshotRef = useRef<GlobalDashboardSnapshot | null>(null);
  const inflight = useRef(false);
  /**
   * A refetch signal arrived while a fetch was in flight. The signal is not
   * dropped (the old bug: a terminal-state signal lost this way never
   * returned, leaving the dashboard showing RUNNING forever) — instead one
   * trailing refetch runs when the in-flight request settles. Bounded: the
   * flag collapses any signal burst into a single retry, and the retry only
   * runs when a signal actually arrived, so it can never loop or storm.
   */
  const pendingSignal = useRef(false);
  const requestId = useRef(0);

  const refetch = useCallback((options?: { fresh?: boolean }) => {
    if (inflight.current) {
      pendingSignal.current = true;
      return;
    }
    inflight.current = true;
    const id = ++requestId.current;
    if (snapshotRef.current === null) setLoading(true);
    else setRefreshing(true);
    rpc.call("global_dashboard", { fresh: options?.fresh === true }).then(
      (result) => {
        if (id !== requestId.current) return;
        snapshotRef.current = result;
        setSnapshot(result);
        // Same numbers as the tiles: keep the sidebar circles in step right
        // away (e.g. "Confirm all" changes them without a board-changed event).
        announceIfChanged(detailFromSnapshot(result));
        setError(null);
      },
      (cause: unknown) => {
        if (id !== requestId.current) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      },
    ).finally(() => {
      if (id !== requestId.current) return;
      inflight.current = false;
      setLoading(false);
      setRefreshing(false);
      if (pendingSignal.current) {
        pendingSignal.current = false;
        refetch(options);
      }
    });
  }, [rpc]);

  useEffect(() => {
    refetch();
    return () => {
      requestId.current += 1;
      inflight.current = false;
    };
  }, [refetch]);

  useRealtime(BOARD_CHANGED_CHANNEL, (payload) => {
    if (isForGlobalDashboard(payload)) refetch();
  });

  const connectionState = useRealtimeConnectionState();
  const everConnected = useRef(false);
  const previousConnection = useRef(connectionState);
  useEffect(() => {
    const was = previousConnection.current;
    previousConnection.current = connectionState;
    if (connectionState === "connected" && was !== "connected" && everConnected.current) refetch();
    if (connectionState === "connected") everConnected.current = true;
  }, [connectionState, refetch]);

  /** Presentation-only: hide one attention item (persists via plugin storage). */
  const dismissAttention = useCallback(
    async (item: AttentionItem) => {
      try {
        await rpc.call("dismiss_attention", {
          executionKey: item.executionKey,
          type: item.type,
          updatedAt: item.updatedAt,
        });
      } catch (cause: unknown) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return;
      }
      refetch();
    },
    [rpc, refetch],
  );

  /**
   * Opening finished work attends to it. The marker clears instantly from the
   * optimistic set rather than waiting for BB's read state to come back around
   * on the next poll; once the refetch lands, the server's own `unattended`
   * is authoritative again and the optimistic entry is simply redundant.
   */
  // threadId -> when we attended to it. Storing the moment (not just the id)
  // matters: the same thread can run again and finish a SECOND time without
  // being reopened, and that genuinely is unattended again. Keying by id alone
  // would mask the new completion forever.
  const [attendedNow, setAttendedNow] = useState<ReadonlyMap<string, number>>(() => new Map());
  // Sidebar circle follows a confirm the instant it is clicked; the refetch
  // after the save then settles the real number.
  const announceConfirmed = useCallback((threadIds: readonly string[]) => {
    const snap = snapshotRef.current;
    const shown = currentlyAnnounced() ?? (snap ? detailFromSnapshot(snap) : null);
    if (!snap || !shown) return;
    const ids = new Set(threadIds);
    const confirmed = new Set(
      snap.recent.flatMap((execution) =>
        execution.card.unattended && execution.card.threadId !== null && ids.has(execution.card.threadId) ? [execution.card.threadId] : [],
      ),
    ).size;
    if (confirmed > 0)
      announceIfChanged({
        ...shown,
        completed: Math.max(0, shown.completed - confirmed),
        items: { ...shown.items, completed: shown.items.completed.filter((i) => !ids.has(i.threadId)) },
      });
  }, []);

  const markAttended = useCallback(
    (threadId: string | null) => {
      if (threadId === null) return;
      announceConfirmed([threadId]);
      const attendedAt = Date.now();
      setAttendedNow((current) => {
        const next = new Map(current);
        next.set(threadId, attendedAt);
        return next;
      });
      // Fire-and-forget: navigation must not wait on read state, and a
      // failure here is not worth surfacing as a dashboard-level error.
      void rpc.call("mark_attended", { threadId }).then(
        () => refetch(),
        () => undefined,
      );
    },
    [rpc, refetch, announceConfirmed],
  );

  /** Confirm every listed completion at once; one refetch after all marks land. */
  const markAllAttended = useCallback(
    (threadIds: readonly string[]) => {
      if (threadIds.length === 0) return;
      announceConfirmed(threadIds);
      const attendedAt = Date.now();
      setAttendedNow((current) => {
        const next = new Map(current);
        for (const threadId of threadIds) next.set(threadId, attendedAt);
        return next;
      });
      void Promise.allSettled(threadIds.map((threadId) => rpc.call("mark_attended", { threadId }))).then(() => refetch());
    },
    [rpc, refetch, announceConfirmed],
  );

  /** Presentation-only: forget every stored attention dismissal. */
  const clearDismissedAttentions = useCallback(async () => {
    try {
      await rpc.call("clear_dismissed_attentions", {});
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    refetch();
  }, [rpc, refetch]);

  // BB lifecycle events are immediate. This slow mounted-page check exists
  // only to discover a new Redteam run, whose realtime channel cannot be
  // subscribed to cross-plugin on runtime SDK 0.4.21.
  useEffect(() => {
    const timer = setInterval(() => refetch(), GLOBAL_DISCOVERY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refetch]);

  const hasLive = useMemo(
    () => snapshot?.active.some((execution) =>
      execution.card.status === "running" ||
      execution.card.status === "starting" ||
      execution.card.status === "waiting",
    ) ?? false,
    [snapshot],
  );
  useEffect(() => {
    if (!hasLive) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1_000);
    return () => clearInterval(timer);
  }, [hasLive]);

  /**
   * The snapshot the UI sees: BB's own read state, with threads attended in
   * this session already cleared. Recomputing the count here keeps the tile
   * and the row markers from disagreeing for a poll cycle.
   */
  const attendedSnapshot = useMemo<GlobalDashboardSnapshot | null>(() => {
    if (snapshot === null || attendedNow.size === 0) return snapshot;
    const clear = <
      T extends {
        updatedAt: number;
        card: { threadId: string | null; unattended: boolean; completedAt: number | null };
      },
    >(
      execution: T,
    ): T => {
      if (!execution.card.unattended || execution.card.threadId === null) return execution;
      const attendedAt = attendedNow.get(execution.card.threadId);
      if (attendedAt === undefined) return execution;
      // Only mask the completion we actually looked at. Work that finished
      // AFTER we opened the thread is unattended all over again.
      const finishedAt = execution.card.completedAt ?? execution.updatedAt;
      if (finishedAt > attendedAt) return execution;
      return { ...execution, card: { ...execution.card, unattended: false } };
    };
    const recent = snapshot.recent.map(clear);
    return {
      ...snapshot,
      active: snapshot.active.map(clear),
      recent,
      counts: {
        ...snapshot.counts,
        unattended: recent.filter((execution) => execution.card.unattended).length,
      },
    };
  }, [snapshot, attendedNow]);

  return {
    snapshot: attendedSnapshot,
    loading,
    refreshing,
    error,
    tick,
    refetch,
    dismissAttention,
    clearDismissedAttentions,
    markAttended,
    markAllAttended,
    connectionState,
  };
}
