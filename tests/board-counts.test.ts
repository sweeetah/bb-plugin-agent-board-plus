import { describe, expect, it } from "vitest";
import { BOARD_COUNTS_EVENT, announce, announceIfChanged, countsFromSnapshot, detailFromSnapshot } from "@/hooks/useBoardCountsBeacon";

describe("sidebar counts beacon", () => {
  it("uses the dashboard tiles: Active, Waiting, Completed", () => {
    const counts = { active: 4, waiting: 1, attention: 3, recent: 12, unattended: 2, failures: 1 };
    expect(countsFromSnapshot({ counts })).toEqual({ running: 4, waiting: 1, completed: 2 });
  });

  it("publishes on the window and clears with null", () => {
    const target = new EventTarget() as unknown as Window & { __bbAgentBoardCounts?: unknown };
    const seen: unknown[] = [];
    target.addEventListener(BOARD_COUNTS_EVENT, (e) => seen.push((e as CustomEvent).detail));
    announce({ running: 4, waiting: 0, completed: 0 }, target);
    expect(target.__bbAgentBoardCounts).toMatchObject({ running: 4, waiting: 0, completed: 0 });
    announce(null, target);
    expect(target.__bbAgentBoardCounts).toBeNull();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBeNull();
  });

  it("announces only real changes (page + beacon never double up)", () => {
    const target = new EventTarget() as unknown as Window & { __bbAgentBoardCounts?: unknown };
    let events = 0;
    target.addEventListener(BOARD_COUNTS_EVENT, () => events++);
    announceIfChanged({ running: 6, waiting: 0, completed: 3 }, target);
    announceIfChanged({ running: 6, waiting: 0, completed: 3 }, target);
    expect(events).toBe(1);
    announceIfChanged({ running: 6, waiting: 0, completed: 0 }, target); // "Confirm all"
    expect(events).toBe(2);
    expect(target.__bbAgentBoardCounts).toMatchObject({ completed: 0 });
  });

  it("lists the first tasks per tile, newest first, with a short detail", () => {
    const ex = (threadId: string | null, status: string, updatedAt: number, extra: Record<string, unknown> = {}) => ({
      key: `k-${threadId}`,
      projectId: null,
      childCount: 0,
      activeChildCount: 0,
      updatedAt,
      card: { threadId, title: `T ${threadId}`, subtitle: null, model: "opus", waitingOn: null, status, unattended: false, ...extra },
    });
    const snapshot = {
      counts: { active: 2, waiting: 1, attention: 0, recent: 2, unattended: 1, failures: 0 },
      active: [ex("thr_a", "running", 1), ex("thr_b", "running", 5), ex("thr_w", "waiting", 3, { waitingOn: "approval" }), ex(null, "running", 9)],
      recent: [ex("thr_c", "completed", 2, { unattended: true }), ex("thr_d", "completed", 4)],
    } as unknown as Parameters<typeof detailFromSnapshot>[0];
    const d = detailFromSnapshot(snapshot);
    expect(d.items.running.map((i) => i.threadId)).toEqual(["thr_b", "thr_a"]);
    expect(d.items.running[0]!.detail).toBe("opus");
    expect(d.items.waiting).toEqual([{ threadId: "thr_w", title: "T thr_w", detail: "approval", at: 3 }]);
    expect(d.items.completed.map((i) => i.threadId)).toEqual(["thr_c"]);
    expect([d.running, d.waiting, d.completed]).toEqual([2, 1, 1]);
  });
  it("shows the project name instead of a bare BB label", () => {
    const ex = (threadId: string, status: string, projectId: string | null, extra: Record<string, unknown> = {}) => ({
      key: `k-${threadId}`, projectId, childCount: 0, activeChildCount: 0, updatedAt: 1,
      card: { threadId, title: threadId, subtitle: "BB", source: "bb", model: "opus", waitingOn: null, status, unattended: false, ...extra },
    });
    const snapshot = {
      counts: { active: 3, waiting: 1, attention: 0, recent: 1, unattended: 1, failures: 0 },
      active: [
        ex("thr_p", "running", "proj_x"),
        ex("thr_u", "running", "proj_unknown"),
        ex("thr_f", "running", null, { source: "ollama-fleet", subtitle: "Ollama Fleet" }),
        ex("thr_w", "waiting", "proj_x", { waitingOn: "approval" }),
      ],
      recent: [ex("thr_c", "completed", "proj_x", { unattended: true })],
    } as unknown as Parameters<typeof detailFromSnapshot>[0];
    const d = detailFromSnapshot(snapshot, new Map([["proj_x", "Exponic"]]));
    const byId = Object.fromEntries(d.items.running.map((i) => [i.threadId, i.detail]));
    expect(byId).toEqual({ thr_p: "Exponic", thr_u: "opus", thr_f: "Ollama Fleet" });
    expect(d.items.waiting[0]!.detail).toBe("Exponic · approval");
    expect(d.items.completed[0]!.detail).toBe("Exponic");
  });
});
