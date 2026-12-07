import { describe, expect, it, vi } from "vitest";
import { createFakePluginHost, makeThreadResponse, makeMessageDispatchHookContext } from "@get-bb/plugin-sdk/testing";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { PauseControl, RESUME_DIR } from "@/lib/pause-control";
const timeline = () => ({ rows: [], activeWorkflows: [], activeBackgroundCommands: [], maxSeq: 0,
  timelinePage: { kind: "latest" as const, hasOlderRows: false, returnedSegmentCount: 0, segmentLimit: 40 },
  activePromptMode: null, activeThinking: null, goal: null, modelFallback: null, pendingTodos: null });

async function setup() {
  let state: "active" | "stopping" | "idle" = "active";
  let release!: () => void;
  const stopped = new Promise<void>((resolve) => { release = resolve; });
  const send = vi.fn(async (_args: Parameters<BbPluginApi["sdk"]["threads"]["send"]>[0]) => ({ ok: true as const, delivery: "sent" as const }));
  let host = createFakePluginHost({ pluginId: "agent-board", sdk: { threads: {
    list: async () => [makeThreadResponse({ id: "hidden_worker", status: state, visibility: "hidden" })],
    get: async () => makeThreadResponse({ id: "hidden_worker", status: state }),
    timeline: async () => timeline(),
    listRunning: async () => state === "active" ? [{ id: "hidden_worker", hostId: null }] : [],
    count: async () => ({ total: state === "stopping" ? 1 : 0 }),
    stop: async () => { state = "stopping"; await stopped; state = "idle"; return { ok: true as const }; },
    send,
    storageLocation: async () => ({ hostId: "h", storageRootPath: "/store/hidden_worker" }),
    storageFiles: async () => ({ files: [], storageRootPath: "/store/hidden_worker", truncated: false }),
  } } });
  let control = new PauseControl(host.bb, async () => []);
  await control.init();
  return { get host() { return host; }, send, release, get control() { return control; }, async reload() {
    host = await host.harness.lifecycle.reload(async (bb) => {
      control.dispose(); control = new PauseControl(bb, async () => []); await control.init();
    });
  } };
}

describe("global agent pause", () => {
  it("keeps pausing until native interruption settles, then verifies readiness", async () => {
    const env = await setup();
    const first = await env.control.pause("now");
    expect(first).toMatchObject({ phase: "pausing", remaining: 1, readyToClose: false, saved: 1 });
    expect(env.host.harness.inspection.sdk.callsTo("threads.list")[0]?.[0]).toMatchObject({ includeHidden: true });
    const hook = env.host.harness.inspection.registrations.hooks["message.dispatch"]!;
    expect(await hook(makeMessageDispatchHookContext())).toMatchObject({ action: "wait" });
    await expect(env.control.resume()).rejects.toThrow("finish pausing");
    env.release(); await Promise.resolve();
    expect(await env.control.status()).toMatchObject({ phase: "paused", remaining: 0, readyToClose: true });
    await env.host.harness.lifecycle.dispose();
  });

  it("persists the pause list through reload and resumes only the saved work", async () => {
    const env = await setup();
    await env.control.pause("now"); env.release(); await Promise.resolve();
    await env.reload();
    expect(await env.control.status()).toMatchObject({ paused: true, saved: 1, readyToClose: true });
    expect(await env.control.resume()).toMatchObject({ paused: false, saved: 0 });
    expect(env.send).toHaveBeenCalledOnce();
    expect(await env.host.harness.inspection.registrations.hooks["message.dispatch"]!(makeMessageDispatchHookContext())).toMatchObject({ action: "proceed" });
    expect(env.host.harness.inspection.recheckCount).toBe(1);
    expect(env.send.mock.calls[0]?.[0]).toMatchObject({ threadId: "hidden_worker", mode: "auto" });
    await env.control.resume(); expect(env.send).toHaveBeenCalledOnce();
    await env.host.harness.lifecycle.dispose();
  });

  it("never gives a green light when a background source cannot be verified", async () => {
    const env = await setup();
    env.control.dispose();
    let control!: PauseControl;
    await env.host.harness.lifecycle.reload(async (bb) => {
      control = new PauseControl(bb, async () => ["Redteam unavailable; readiness cannot be verified."]);
      await control.init();
    });
    await control.pause("now"); env.release(); await Promise.resolve();
    expect(await control.status()).toMatchObject({ phase: "blocked", readyToClose: false });
    await env.host.harness.lifecycle.dispose();
  });

  it("blocks readiness when the final live query sees an admission missed by pagination", async () => {
    const env = await setup();
    await env.control.pause("now"); env.release(); await Promise.resolve();
    env.host.harness.inspection.sdk.stub("threads.listRunning", async () => [{ id: "late_worker", hostId: null }]);
    expect(await env.control.status()).toMatchObject({ phase: "pausing", remaining: 1, readyToClose: false });
    await env.host.harness.lifecycle.dispose();
  });

  it("retains failed resumes for retry while other agents are running", async () => {
    const env = await setup();
    await env.control.pause("now"); env.release(); await Promise.resolve();
    env.send.mockRejectedValueOnce(new Error("Host offline"));
    expect(await env.control.resume()).toMatchObject({ paused: false, saved: 1 });
    expect((await env.control.status()).issues[0]).toContain("Host offline");
    env.host.harness.inspection.sdk.stub("threads.list", async () => [makeThreadResponse({ id: "other", status: "active" })]);
    expect(await env.control.resume()).toMatchObject({ paused: false, saved: 0 });
    expect(env.send).toHaveBeenCalledTimes(2);
    await env.host.harness.lifecycle.dispose();
  });

  it("graceful pause asks agents to checkpoint, gates others, and resumes from the note", async () => {
    let state: "active" | "idle" = "active";
    let note = false;
    const stop = vi.fn(async () => ({ ok: true as const }));
    const send = vi.fn(async (args: Parameters<BbPluginApi["sdk"]["threads"]["send"]>[0]) => {
      if (args.mode === "steer-if-active") { state = "idle"; note = true; } // agent wraps up and writes its note
      return { ok: true as const, delivery: "sent" as const };
    });
    const turnDone = { ...timeline(), rows: [{ kind: "turn", status: "completed" }] } as unknown as ReturnType<typeof timeline>;
    const host = createFakePluginHost({ pluginId: "agent-board", sdk: { threads: {
      list: async () => [makeThreadResponse({ id: "w", status: state })],
      get: async () => makeThreadResponse({ id: "w", status: state }),
      timeline: async () => turnDone,
      listRunning: async () => state === "active" ? [{ id: "w", hostId: null }] : [],
      count: async () => ({ total: 0 }),
      stop, send,
      storageLocation: async () => ({ hostId: "h", storageRootPath: "/store/w" }),
      storageFiles: async () => ({ files: note ? [{ name: `${pauseId}.md`, path: `${RESUME_DIR}/${pauseId}.md` }] : [], storageRootPath: "/store/w", truncated: false }),
    } } });
    let pauseId = "";
    const control = new PauseControl(host.bb, async () => [], 60_000, () => 1_800_000_000_000);
    await control.init();
    const first = await control.pause();
    pauseId = first.pauseId!;
    expect(stop).not.toHaveBeenCalled();
    const ask = send.mock.calls[0]?.[0];
    expect(ask).toMatchObject({ threadId: "w", mode: "steer-if-active" });
    expect(JSON.stringify(ask?.input)).toContain(`/store/w/${RESUME_DIR}/${pauseId}.md`);
    const hook = host.harness.inspection.registrations.hooks["message.dispatch"]!;
    expect(await hook(makeMessageDispatchHookContext())).toMatchObject({ action: "wait" });
    expect(await hook(makeMessageDispatchHookContext({ experimental_submission: { pluginId: "agent-board", data: { agentBoardPause: pauseId } } }))).toMatchObject({ action: "proceed" });
    expect(await control.status()).toMatchObject({ phase: "paused", readyToClose: true, checkpointed: 1, saved: 1 });
    await control.resume();
    const resume = send.mock.calls[1]?.[0];
    expect(resume).toMatchObject({ threadId: "w", mode: "auto" });
    expect(JSON.stringify(resume?.input)).toContain(`/store/w/${RESUME_DIR}/${pauseId}.md`);
    control.dispose();
    await host.harness.lifecycle.dispose();
  });

  it.each([
    ["interrupted", true],
    ["completed", false],
  ])("after a graceful pause with no note, a %s last turn is resumed: %s", async (turnStatus, resumed) => {
    // Regression: an agent stuck in a long command was hard-stopped before it read
    // the checkpoint request, wrote no note, and Resume all silently skipped it.
    let clock = 1_800_000_000_000;
    let state: "active" | "idle" = "active";
    const stop = vi.fn(async () => { state = "idle"; return { ok: true as const }; });
    const send = vi.fn(async () => ({ ok: true as const, delivery: "sent" as const }));
    const lastTurn = { ...timeline(), rows: [{ kind: "turn", status: turnStatus }] } as unknown as ReturnType<typeof timeline>;
    const host = createFakePluginHost({ pluginId: "agent-board", sdk: { threads: {
      list: async () => [makeThreadResponse({ id: "busy", status: state })],
      get: async () => makeThreadResponse({ id: "busy", status: state }),
      timeline: async () => state === "idle" ? lastTurn : timeline(),
      listRunning: async () => state === "active" ? [{ id: "busy", hostId: null }] : [],
      count: async () => ({ total: 0 }),
      stop, send,
      storageLocation: async () => ({ hostId: "h", storageRootPath: "/store/busy" }),
      storageFiles: async () => ({ files: [], storageRootPath: "/store/busy", truncated: false }),
    } } });
    const control = new PauseControl(host.bb, async () => [], 60_000, () => clock);
    await control.init();
    await control.pause();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ threadId: "busy", mode: "steer-if-active" }));
    if (turnStatus === "completed") state = "idle"; // agent wrapped up and said it was done
    clock += 61_000;
    await control.status();
    await vi.waitFor(async () => expect(await control.status()).toMatchObject({ phase: "paused" }));
    send.mockClear();
    expect(await control.resume()).toMatchObject({ phase: "running", issues: [] });
    if (resumed) expect(send).toHaveBeenCalledWith(expect.objectContaining({ threadId: "busy", mode: "auto" }));
    else expect(send).not.toHaveBeenCalled();
    control.dispose();
    await host.harness.lifecycle.dispose();
  });

  it("hard-stops stragglers once the grace period runs out", async () => {
    let clock = 1_800_000_000_000;
    const stop = vi.fn(async () => ({ ok: true as const }));
    const send = vi.fn(async () => ({ ok: true as const, delivery: "sent" as const }));
    const host = createFakePluginHost({ pluginId: "agent-board", sdk: { threads: {
      list: async () => [makeThreadResponse({ id: "slow", status: "active" })],
      timeline: async () => timeline(),
      listRunning: async () => [{ id: "slow", hostId: null }],
      count: async () => ({ total: 0 }),
      stop, send,
      storageLocation: async () => ({ hostId: "h", storageRootPath: "/store/slow" }),
      storageFiles: async () => ({ files: [], storageRootPath: "/store/slow", truncated: false }),
    } } });
    const control = new PauseControl(host.bb, async () => [], 60_000, () => clock);
    await control.init();
    expect(await control.pause()).toMatchObject({ phase: "wrapping", remaining: 1 });
    expect(stop).not.toHaveBeenCalled();
    await control.status(); expect(send).toHaveBeenCalledOnce(); // asked once, not every poll
    clock += 61_000;
    expect(await control.status()).toMatchObject({ phase: "pausing" });
    expect(stop).toHaveBeenCalledWith({ threadId: "slow" });
    control.dispose();
    await host.harness.lifecycle.dispose();
  });
});
