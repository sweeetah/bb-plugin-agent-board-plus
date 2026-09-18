// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { AGENT_BOARD_GALAXY_EVENT, emitGalaxyFocus } from "@/lib/galaxy-bridge";
import { galaxyExecutionKeyForBoard } from "@/lib/galaxy-key";
import { indexCards, resolveParentCard } from "@/lib/lineage";
import type { BoardCard } from "@/contract/rpc";

function card(overrides: Partial<BoardCard>): BoardCard {
  return {
    key: "thread:thr_root",
    parentKey: null,
    depth: 0,
    kind: "thread",
    source: "bb",
    title: "Root",
    subtitle: null,
    status: "running",
    column: "active",
    threadId: "thr_root",
    providerId: null,
    providerLabel: null,
    model: null,
    startedAt: null,
    completedAt: null,
    durationMs: null,
    phaseTitle: null,
    promptPreview: null,
    activity: null,
    outputPreview: null,
    latestPublicUpdate: null,
    errorPreview: null,
    tokens: null,
    toolCalls: null,
    waitingOn: null,
    attention: null,
    planStatus: null,
    isRoot: true,
    parentThreadId: null,
    ...overrides,
  };
}

describe("galaxyExecutionKeyForBoard", () => {
  it("matches the global bb: root key convention", () => {
    expect(galaxyExecutionKeyForBoard("thr_root")).toBe("bb:thr_root");
  });
});

describe("emitGalaxyFocus", () => {
  it("dispatches the documented CustomEvent with version and emittedAt", () => {
    const listener = vi.fn();
    window.addEventListener(AGENT_BOARD_GALAXY_EVENT, listener as EventListener);
    emitGalaxyFocus({
      executionKey: "bb:thr_root",
      threadId: "thr_child",
      projectId: "proj",
      source: "bb",
      status: "completed",
      title: "Child",
      model: "qwen",
      kind: "thread",
    });
    expect(listener).toHaveBeenCalledTimes(1);
    const detail = (listener.mock.calls[0]![0] as CustomEvent).detail;
    expect(detail.version).toBe(1);
    expect(detail.executionKey).toBe("bb:thr_root");
    expect(detail.threadId).toBe("thr_child");
    expect(typeof detail.emittedAt).toBe("number");
    window.removeEventListener(AGENT_BOARD_GALAXY_EVENT, listener as EventListener);
  });
});

describe("lineage resolution", () => {
  it("resolves child threads via parentKey and parentThreadId", () => {
    const root = card({ key: "thread:thr_root", threadId: "thr_root", kind: "thread", isRoot: true });
    const viaKey = card({
      key: "thread:thr_a",
      threadId: "thr_a",
      kind: "thread",
      parentKey: "thread:thr_root",
      parentThreadId: "thr_root",
      isRoot: false,
      title: "A",
    });
    const viaThreadOnly = card({
      key: "thread:thr_b",
      threadId: "thr_b",
      kind: "thread",
      parentKey: null,
      parentThreadId: "thr_root",
      isRoot: false,
      title: "B",
    });
    const planOnRoot = card({
      key: "plan:1",
      threadId: "thr_root",
      kind: "plan-step",
      parentKey: "thread:thr_root",
      title: "Plan",
    });
    const { byKey, byThreadId } = indexCards([root, viaKey, viaThreadOnly, planOnRoot]);
    expect(byThreadId.get("thr_root")?.key).toBe("thread:thr_root");
    expect(resolveParentCard(viaKey, byKey, byThreadId)?.key).toBe("thread:thr_root");
    expect(resolveParentCard(viaThreadOnly, byKey, byThreadId)?.key).toBe("thread:thr_root");
  });
});
