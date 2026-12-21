// Announces the global dashboard's tile numbers (Active / Waiting / Completed)
// in the app window, so the Sidebar Colors plugin can draw them as three
// colored circles on Agent Board's sidebar icon:
//   window.__bbAgentBoardCounts = { running, waiting, completed, at }
//   window "bb:agent-board-counts" event, same detail (null when stopped)
// plus a short task list per tile (`items`) for the sidebar's hover list, and
// listens for "bb:agent-board-open" {threadId, kind} to open one of them and
// "bb:agent-board-confirm-all" to confirm every finished task at once.
//
// One `global_dashboard` call (the page's own, cached server-side), refreshed on
// the board's change signal at most every 2 s. No timers while idle: a hidden
// window only notes that something changed and catches up once when shown.
import { useEffect, useMemo, useRef, useState } from "react";
import { experimental_useSidebarThreads, useBbNavigate, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { BOARD_CHANGED_CHANNEL, type GlobalDashboardSnapshot, type rpcContract } from "@/contract/rpc";
import { isForGlobalDashboard } from "./useGlobalDashboard";
import { revealLastResponse, watchNotificationOpens } from "@/lib/reveal-last-response";

export const BOARD_COUNTS_EVENT = "bb:agent-board-counts";
/** The sidebar asks to open a task: detail {threadId, kind}. */
export const BOARD_OPEN_EVENT = "bb:agent-board-open";
/** The sidebar's "Confirm all" on Finished. */
export const BOARD_CONFIRM_ALL_EVENT = "bb:agent-board-confirm-all";
/** Rows per tile in the hover list: every live task and every finished one (scrolls). */
export const ITEMS_PER_KIND = 32;

export interface BoardCounts {
  /** Tile "Active": executions running or starting. */
  running: number;
  /** Tile "Waiting": executions waiting on you (question/approval) or queued. */
  waiting: number;
  /** Tile "Completed": finished work not opened/confirmed yet. */
  completed: number;
}

export interface BoardItem {
  threadId: string;
  title: string;
  /** Short second line: what it waits on, or its phase / model. */
  detail: string | null;
  at: number;
}
export type BoardItems = { running: BoardItem[]; waiting: BoardItem[]; completed: BoardItem[] };
export type BoardDetail = BoardCounts & { items: BoardItems };

const NO_ITEMS: BoardItems = { running: [], waiting: [], completed: [] };

function item(execution: GlobalDashboardSnapshot["active"][number], detail: string | null): BoardItem | null {
  const card = execution.card;
  if (card.threadId === null) return null;
  return { threadId: card.threadId, title: card.title.slice(0, 140), detail: detail?.slice(0, 140) ?? null, at: execution.updatedAt };
}

function pick(list: (BoardItem | null)[]): BoardItem[] {
  return list.filter((i): i is BoardItem => i !== null).slice(0, ITEMS_PER_KIND);
}

type Execution = GlobalDashboardSnapshot["active"][number];

/**
 * Second-line prefix: the project name when known, else the source label for
 * non-BB sources (Ollama Fleet / Redteam). A bare "BB" says nothing here.
 */
function whereFrom(e: Execution, projectNames: ReadonlyMap<string, string>): string | null {
  const project = e.projectId !== null ? projectNames.get(e.projectId) ?? null : null;
  if (project !== null) return project;
  return e.card.source === "bb" ? null : e.card.subtitle;
}

function joinDetail(...parts: (string | null | undefined)[]): string | null {
  const kept = parts.filter((p): p is string => typeof p === "string" && p.length > 0);
  return kept.length > 0 ? kept.join(" · ") : null;
}

/** The same three tiles as numbers plus their first few tasks, newest first. */
export function detailFromSnapshot(
  snapshot: Pick<GlobalDashboardSnapshot, "counts" | "active" | "recent">,
  projectNames: ReadonlyMap<string, string> = new Map(),
): BoardDetail {
  const byNewest = <T extends { updatedAt: number }>(xs: T[]) => [...xs].sort((a, b) => b.updatedAt - a.updatedAt);
  const active = byNewest(snapshot.active);
  return {
    ...countsFromSnapshot(snapshot),
    items: {
      running: pick(active.filter((e) => e.card.status === "running" || e.card.status === "starting").map((e) => item(e, whereFrom(e, projectNames) ?? e.card.model))),
      waiting: pick(active.filter((e) => e.card.status === "waiting" || e.card.status === "queued").map((e) => item(e, joinDetail(whereFrom(e, projectNames), e.card.waitingOn ?? (e.card.status === "queued" ? "queued" : "waiting for you"))))),
      completed: pick(byNewest(snapshot.recent).filter((e) => e.card.unattended).map((e) => item(e, whereFrom(e, projectNames)))),
    },
  };
}

export function countsFromSnapshot(snapshot: Pick<GlobalDashboardSnapshot, "counts">): BoardCounts {
  return { running: snapshot.counts.active, waiting: snapshot.counts.waiting, completed: snapshot.counts.unattended };
}

export function announce(counts: BoardCounts | BoardDetail | null, target: Window = window): void {
  const detail = counts === null ? null : { items: NO_ITEMS, ...counts, at: Date.now() };
  (target as unknown as { __bbAgentBoardCounts?: unknown }).__bbAgentBoardCounts = detail;
  target.dispatchEvent(new CustomEvent(BOARD_COUNTS_EVENT, { detail }));
}

/** What the sidebar is showing right now (whoever announced it last). */
export function currentlyAnnounced(target: Window = window): BoardDetail | null {
  const raw = (target as unknown as { __bbAgentBoardCounts?: Partial<BoardDetail> | null }).__bbAgentBoardCounts;
  if (!raw || typeof raw.running !== "number" || typeof raw.waiting !== "number" || typeof raw.completed !== "number") return null;
  return { running: raw.running, waiting: raw.waiting, completed: raw.completed, items: raw.items ?? NO_ITEMS };
}

function itemsKey(items: BoardItems | undefined): string {
  const i = items ?? NO_ITEMS;
  return JSON.stringify([i.running, i.waiting, i.completed].map((xs) => xs.map((x) => [x.threadId, x.title, x.detail])));
}

/** Announce only real changes, so the page and the beacon never fight or spam. */
export function announceIfChanged(next: BoardCounts | BoardDetail, target: Window = window): void {
  const now = currentlyAnnounced(target);
  const nextItems = "items" in next ? next.items : undefined;
  if (
    now &&
    now.running === next.running &&
    now.waiting === next.waiting &&
    now.completed === next.completed &&
    (nextItems === undefined || itemsKey(now.items) === itemsKey(nextItems))
  )
    return;
  announce(next, target);
}

/** Invisible app overlay: keeps the announced numbers current. Renders nothing. */
export function BoardCountsBeacon(): null {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [tick, setTick] = useState(0);
  const sidebarThreads = experimental_useSidebarThreads();
  /** `projectId -> name` for every project the sidebar knows, Personal included. */
  const projectNames = useMemo(() => new Map(sidebarThreads.projects.map((p) => [p.id, p.name] as const)), [sidebarThreads.projects]);
  const throttle = useRef<number | null>(null);

  const stale = useRef(false);
  const pendingRefresh = useRef(false);

  useRealtime(BOARD_CHANGED_CHANNEL, (payload) => {
    if (!isForGlobalDashboard(payload)) return;
    if (document.hidden) {
      stale.current = true;
      return;
    }
    // First change: refresh right away. More changes in a burst: one more
    // refresh when it settles (the server already coalesces for 400 ms).
    if (throttle.current !== null) {
      pendingRefresh.current = true;
      return;
    }
    setTick((n) => n + 1);
    throttle.current = window.setTimeout(function settle() {
      throttle.current = null;
      if (pendingRefresh.current) {
        pendingRefresh.current = false;
        setTick((n) => n + 1);
      }
    }, 600);
  });
  // Phone: a tapped push notification lands on the latest answer too.
  useEffect(() => watchNotificationOpens(), []);
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      if (stale.current || (hiddenAt !== 0 && Date.now() - hiddenAt > 60_000)) {
        stale.current = false;
        setTick((n) => n + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    // A click in the sidebar's hover list: open that thread. Opening a
    // finished task confirms it, same as clicking its card on the board.
    let cancelReveal: (() => void) | null = null;
    const onOpen = (event: Event) => {
      const d = (event as CustomEvent).detail as { threadId?: unknown; kind?: unknown } | null;
      if (!d || typeof d.threadId !== "string" || !/^thr_[A-Za-z0-9]+$/.test(d.threadId)) return;
      const threadId = d.threadId;
      navigateRef.current.toThread(threadId);
      // Land on the start of the latest answer, like a board card click.
      cancelReveal?.();
      cancelReveal = revealLastResponse(threadId);
      if (d.kind !== "completed") return;
      const shown = currentlyAnnounced();
      if (shown && shown.items.completed.some((i) => i.threadId === threadId)) {
        announceIfChanged({
          ...shown,
          completed: Math.max(0, shown.completed - 1),
          items: { ...shown.items, completed: shown.items.completed.filter((i) => i.threadId !== threadId) },
        });
      }
      void rpc.call("mark_attended", { threadId }).then(
        () => setTick((n) => n + 1),
        () => undefined,
      );
    };
    window.addEventListener(BOARD_OPEN_EVENT, onOpen);
    // "Confirm all" in the sidebar list: every finished-not-opened task, not
    // only the few listed. The circle clears at once; the board then settles.
    const onConfirmAll = () => {
      const shown = currentlyAnnounced();
      if (shown) announceIfChanged({ ...shown, completed: 0, items: { ...shown.items, completed: [] } });
      void rpc.call("global_dashboard", { fresh: true, sidebar: true }).then(
        (snapshot) => {
          const ids = [...new Set(snapshot.recent.flatMap((e) => (e.card.unattended && e.card.threadId !== null ? [e.card.threadId] : [])))];
          return Promise.allSettled(ids.map((threadId) => rpc.call("mark_attended", { threadId })));
        },
        () => undefined,
      ).finally(() => setTick((n) => n + 1));
    };
    window.addEventListener(BOARD_CONFIRM_ALL_EVENT, onConfirmAll);
    return () => {
      window.removeEventListener(BOARD_OPEN_EVENT, onOpen);
      cancelReveal?.();
      window.removeEventListener(BOARD_CONFIRM_ALL_EVENT, onConfirmAll);
      document.removeEventListener("visibilitychange", onVisibility);
      if (throttle.current !== null) window.clearTimeout(throttle.current);
      announce(null);
    };
  }, [rpc]);
  useEffect(() => {
    let live = true;
    rpc.call("global_dashboard", { fresh: false, sidebar: true }).then(
      (snapshot) => {
        if (!live) return;
        announceIfChanged(detailFromSnapshot(snapshot, projectNames));
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [rpc, tick, projectNames]);
  return null;
}
