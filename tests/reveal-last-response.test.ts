// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findLastResponseStart, revealLastResponse, revealLastResponseOnPhone, watchNotificationOpens } from "@/lib/reveal-last-response";

const userRow = (id: string) => `<div data-timeline-row-id="${id}"><div data-message-column=""></div></div>`;
const reply = (id: string) => `<div data-timeline-row-id="${id}"><div data-message-column="assistant"></div></div>`;
const work = (id: string) => `<div data-timeline-row-id="${id}"><div data-timeline-row-id="${id}-child"></div></div>`;

function mount(html: string) {
  document.body.innerHTML = `<div data-timeline-row-list="top-level">${html}</div>`;
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("findLastResponseStart", () => {
  it("returns the first row after the last user message", () => {
    mount(userRow("u1") + reply("a1") + userRow("u2") + work("w2") + reply("a2"));
    expect(findLastResponseStart()?.getAttribute("data-timeline-row-id")).toBe("w2");
  });
  it("finds the answer inside a combined prompt+reply row", () => {
    mount(`<div data-timeline-row-id="t1"><div data-message-column=""></div><div data-message-column="assistant" id="ans"></div></div>`);
    expect(findLastResponseStart()?.id).toBe("ans");
  });
  it("returns null while the answer has not started", () => {
    mount(userRow("u1") + reply("a1") + userRow("u2"));
    expect(findLastResponseStart()).toBeNull();
  });
});

describe("revealLastResponse", () => {
  it("scrolls the answer start into view once the timeline settles", () => {
    vi.useFakeTimers();
    window.history.pushState({}, "", "/projects/p/threads/thr_abc");
    mount(userRow("u1") + reply("a1"));
    const target = document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!;
    const spy = vi.fn();
    target.scrollIntoView = spy;
    revealLastResponse("thr_abc");
    vi.advanceTimersByTime(1000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ block: "start", inline: "nearest" });
  });
  it("still lands on the answer when BB shows its own New divider", () => {
    vi.useFakeTimers();
    window.history.pushState({}, "", "/projects/p/threads/thr_abc");
    mount(userRow("u1") + '<div data-testid="thread-unread-divider"></div>' + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    revealLastResponse("thr_abc");
    vi.advanceTimersByTime(1000);
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("keeps going while a running answer grows", () => {
    vi.useFakeTimers();
    window.history.pushState({}, "", "/projects/p/threads/thr_abc");
    mount(userRow("u1") + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    revealLastResponse("thr_abc");
    const list = document.querySelector('[data-timeline-row-list="top-level"]')!;
    let n = 0;
    const grow = setInterval(() => list.insertAdjacentHTML("beforeend", `<div data-timeline-row-id="w${n++}"></div>`), 90);
    vi.advanceTimersByTime(1000);
    clearInterval(grow);
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("gives up when the user scrolls first", () => {
    vi.useFakeTimers();
    window.history.pushState({}, "", "/projects/p/threads/thr_abc");
    mount(userRow("u1") + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    revealLastResponse("thr_abc");
    window.dispatchEvent(new Event("wheel"));
    vi.advanceTimersByTime(1000);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("watchNotificationOpens", () => {
  const phone = (matches: boolean) => {
    window.matchMedia = ((q: string) => ({ matches, media: q })) as unknown as typeof window.matchMedia;
  };
  const setHidden = (hidden: boolean) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const answer = () => {
    mount(userRow("u1") + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    return spy;
  };

  it("jumps when the app comes back on a different thread", () => {
    vi.useFakeTimers();
    phone(true);
    window.history.pushState({}, "", "/projects/p");
    const cleanup = watchNotificationOpens();
    setHidden(true);
    window.history.pushState({}, "", "/projects/p/threads/thr_new");
    const spy = answer();
    setHidden(false);
    vi.advanceTimersByTime(1500);
    expect(spy).toHaveBeenCalledTimes(1);
    cleanup();
  });
  it("leaves the thread you were already reading alone", () => {
    vi.useFakeTimers();
    phone(true);
    window.history.pushState({}, "", "/projects/p");
    const cleanup = watchNotificationOpens();
    vi.advanceTimersByTime(11_000); // launch watch window passes
    window.history.pushState({}, "", "/projects/p/threads/thr_same");
    mount(userRow("u1") + reply("a1")); // same answer before and after
    setHidden(true);
    const spy = answer();
    setHidden(false);
    vi.advanceTimersByTime(4000);
    expect(spy).not.toHaveBeenCalled();
    cleanup();
  });
  it("jumps on the same thread when a new answer came in while away", () => {
    vi.useFakeTimers();
    phone(true);
    window.history.pushState({}, "", "/projects/p/threads/thr_same");
    mount(userRow("u1") + reply("a1"));
    const cleanup = watchNotificationOpens();
    vi.advanceTimersByTime(11_000); // launch watch window passes
    setHidden(true);
    mount(userRow("u1") + reply("a1") + userRow("u2") + reply("a2"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a2"]')!.scrollIntoView = spy;
    setHidden(false);
    vi.advanceTimersByTime(1500);
    expect(spy).toHaveBeenCalledTimes(1);
    cleanup();
  });
  it("lands on the answer even when BB shows its New divider", () => {
    vi.useFakeTimers();
    phone(true);
    window.history.pushState({}, "", "/projects/p/threads/thr_div");
    mount(userRow("u1") + '<div data-testid="thread-unread-divider"></div>' + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    const cleanup = watchNotificationOpens();
    vi.advanceTimersByTime(1500);
    expect(spy).toHaveBeenCalledTimes(1);
    cleanup();
  });
  it("does nothing on desktop", () => {
    vi.useFakeTimers();
    phone(false);
    window.history.pushState({}, "", "/projects/p/threads/thr_x");
    const spy = answer();
    const cleanup = watchNotificationOpens();
    vi.advanceTimersByTime(2000);
    expect(spy).not.toHaveBeenCalled();
    cleanup();
  });
});

describe("revealLastResponseOnPhone", () => {
  const withMedia = (phone: boolean) => {
    window.matchMedia = ((query: string) => ({ matches: phone && query.includes("pointer: coarse"), media: query })) as unknown as typeof window.matchMedia;
  };
  it("lands a board tap on the latest answer on a phone", () => {
    vi.useFakeTimers();
    withMedia(true);
    window.history.pushState({}, "", "/projects/p/threads/thr_board");
    mount(userRow("u1") + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    revealLastResponseOnPhone("thr_board");
    vi.advanceTimersByTime(1000);
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("leaves desktop alone", () => {
    vi.useFakeTimers();
    withMedia(false);
    window.history.pushState({}, "", "/projects/p/threads/thr_board");
    mount(userRow("u1") + reply("a1"));
    const spy = vi.fn();
    document.querySelector<HTMLElement>('[data-timeline-row-id="a1"]')!.scrollIntoView = spy;
    revealLastResponseOnPhone("thr_board");
    vi.advanceTimersByTime(1000);
    expect(spy).not.toHaveBeenCalled();
  });
});
