// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { secondClockRunning, useSecondClock } from "@/lib/second-clock";

function Readout({ live, onRender }: { live: boolean; onRender: () => void }) {
  useSecondClock(live);
  onRender();
  return null;
}

afterEach(() => vi.useRealTimers());

describe("shared second clock", () => {
  it("runs only while a live readout is mounted, and re-renders just that readout", () => {
    vi.useFakeTimers();
    const renders = vi.fn();
    const idle = render(<Readout live={false} onRender={renders} />);
    expect(secondClockRunning()).toBe(false);
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(renders).toHaveBeenCalledTimes(1);
    idle.unmount();

    const liveRenders = vi.fn();
    const live = render(<Readout live onRender={liveRenders} />);
    expect(secondClockRunning()).toBe(true);
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(liveRenders.mock.calls.length).toBeGreaterThanOrEqual(3);
    live.unmount();
    expect(secondClockRunning()).toBe(false);
  });
});
