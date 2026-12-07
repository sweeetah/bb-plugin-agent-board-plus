// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { waitFor } from "@testing-library/react";
import { PauseAllControl } from "@/components/board/pause-all-control";
import type { PauseStatus } from "@/contract/rpc";

const running: PauseStatus = { paused: false, phase: "running", remaining: 2, saved: 0, readyToClose: false, issues: [] };

describe("Pause all control", () => {
  it("shows the wait state while agents stop", async () => {
    let state = running;
    const slot = renderSlot({ component: PauseAllControl }, {}, { rpc: {
      pause_status: () => state,
      pause_all: () => (state = { ...running, paused: true, phase: "pausing", saved: 2 }),
    } });
    try {
      const button = await slot.findByRole("button", { name: "Pause all" });
      await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
      button.click();
      const pausing = await slot.findByRole("button", { name: "Pausing…" });
      expect(pausing.hasAttribute("disabled")).toBe(true);
    } finally { slot.lifecycle.unmount(); }
  });

  it("offers Resume all from a persisted, confirmed pause", async () => {
    let state: PauseStatus = { ...running, paused: true, phase: "paused", remaining: 0, saved: 2, readyToClose: true };
    const slot = renderSlot({ component: PauseAllControl }, {}, { rpc: {
      pause_status: () => state,
      resume_all: () => (state = running),
    } });
    try {
      (await slot.findByRole("button", { name: "Resume all" })).click();
      await slot.findByRole("button", { name: "Pause all" });
    } finally { slot.lifecycle.unmount(); }
  });

  it("shows the wrap-up state and offers Stop now", async () => {
    let state: PauseStatus = { ...running, paused: true, phase: "wrapping", remaining: 2, saved: 2, checkpointed: 1, deadline: Date.now() + 90_000 };
    let mode: unknown = null;
    const slot = renderSlot({ component: PauseAllControl }, {}, { rpc: {
      pause_status: () => state,
      pause_all: (input: unknown) => { mode = (input as { mode?: string }).mode; return (state = { ...state, phase: "pausing", deadline: null }); },
    } });
    try {
      await slot.findByRole("button", { name: "Wrapping up…" });
      (await slot.findByRole("button", { name: "Stop now" })).click();
      await waitFor(() => expect(mode).toBe("now"));
    } finally { slot.lifecycle.unmount(); }
  });
});

it("renders only buttons, no explanatory text", async () => {
  const slot = renderSlot({ component: PauseAllControl }, {}, { rpc: { pause_status: () => running } });
  try {
    const button = await slot.findByRole("button", { name: "Pause all" });
    const control = button.closest("[data-pause-control]")!;
    expect(control.textContent).toBe("Pause all");
  } finally { slot.lifecycle.unmount(); }
});

it("says why Resume all failed instead of doing nothing", async () => {
  const pausedStatus: PauseStatus = { paused: true, phase: "paused", remaining: 0, saved: 2, readyToClose: true, issues: [] };
  const slot = renderSlot({ component: PauseAllControl }, {}, { rpc: {
    pause_status: () => pausedStatus,
    resume_all: () => { throw new Error("Wait for agents to finish pausing before resuming."); },
  } });
  try {
    const button = await slot.findByRole("button", { name: "Resume all" });
    button.click();
    expect(await slot.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Wait for agents to finish pausing"));
  } finally { slot.lifecycle.unmount(); }
});
