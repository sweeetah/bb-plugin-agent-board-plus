// @vitest-environment jsdom
// The compact power-on (app.css section 18): below 768px the board is a
// different SHAPE, not a smaller one -- the header wraps, the Kanban's three
// columns stack into one scroll, and the summary strip becomes a 2x2 block --
// so the entrance changes axis rather than scale.
//
// Three things are worth pinning here, and all three are things a careless
// edit would silently break rather than visibly break:
//
//   1. the wide cascade is arithmetically UNCHANGED (the desktop entrance was
//      signed off; `compact` must be a pure addition, not a retune),
//   2. the compact cascade actually collapses the axis that stopped existing,
//   3. every class the compact choreography hangs on is still applied by the
//      components, and still withheld under reduced motion.
//
// The timings and curves themselves live in CSS and are judged by eye; what
// is testable is the wiring, which is exactly the part that rots.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { loadPluginApp, renderSlot, type CapturedPluginApp, type RenderedSlot } from "@get-bb/plugin-sdk/testing/app";
import type { GlobalDashboardSnapshot, GlobalExecution, BoardCard } from "@/contract/rpc";
import { cardEnterDelayMs, listEnterDelayMs, MOTION_MS } from "@/components/ui/motion";

let app: CapturedPluginApp;

beforeEach(async () => {
  app = await loadPluginApp(() => import("../app"));
});

afterEach(() => {
  delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia;
});

function stubViewport({ compact, reduced }: { compact: boolean; reduced: boolean }) {
  window.matchMedia = ((query: string) => ({
    matches:
      (compact && query === "(max-width: 767px)") ||
      (reduced && query === "(prefers-reduced-motion: reduce)"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function boardCard(overrides: Partial<BoardCard> = {}): BoardCard {
  return {
    key: "global-card", parentKey: null, depth: 0, kind: "thread", source: "bb",
    title: "Auth refactor", subtitle: "BB", status: "running", column: "active",
    threadId: "thr_auth", providerId: "pi", providerLabel: "Pi", model: "qwen3:8b",
    startedAt: Date.now() - 5_000, completedAt: null, durationMs: null, phaseTitle: "Code review",
    promptPreview: null, activity: null, outputPreview: null, errorPreview: null,
    tokens: null, toolCalls: 12, waitingOn: null, unattended: false, attention: null,
    planStatus: null, isRoot: false, parentThreadId: null, ...overrides,
  };
}

function execution(key: string): GlobalExecution {
  return {
    key,
    card: boardCard({ key: `card:${key}` }),
    projectId: "proj",
    childCount: 0,
    activeChildCount: 0,
    updatedAt: Date.now(),
  };
}

function snapshot(): GlobalDashboardSnapshot {
  return {
    active: [execution("bb:a"), execution("bb:b"), execution("bb:c")],
    attention: [],
    recent: [],
    counts: { active: 3, waiting: 1, attention: 2, recent: 0, unattended: 5, failures: 0 },
    unavailableSources: [],
    partial: false,
    dismissedCount: 0,
    fetchedAt: Date.now(),
  };
}

function mountGlobal(options: Parameters<typeof renderSlot>[2] = {}): RenderedSlot {
  const registration = app.navPanels[0]!;
  return renderSlot({ component: registration.component }, { subPath: "" } as never, options);
}

describe("compact cascade arithmetic", () => {
  it("leaves the wide Kanban cascade exactly where it was", () => {
    // The pre-compact formula, restated. If `compact` ever leaks into the
    // default path this fails rather than quietly retiming the desktop board.
    const wide = (column: number, row: number) =>
      Math.min(180, Math.round(column * MOTION_MS.staggerBand + 120 * (1 - Math.exp(-0.55 * row))));

    for (let column = 0; column < 3; column += 1) {
      for (let row = 0; row < 8; row += 1) {
        expect(cardEnterDelayMs(column, row)).toBe(wide(column, row));
        expect(cardEnterDelayMs(column, row, false)).toBe(wide(column, row));
      }
    }
  });

  it("collapses the column axis and shortens the tail when the columns stack", () => {
    // Stacked columns are never on screen together, so each section restarts
    // its own cascade from zero instead of waiting out the ones above it.
    for (let column = 0; column < 3; column += 1) {
      expect(cardEnterDelayMs(column, 0, true)).toBe(0);
      expect(cardEnterDelayMs(column, 3, true)).toBe(cardEnterDelayMs(0, 3, true));
    }

    // Monotonic, and converging strictly sooner and lower than the wide tail:
    // a single column's fourth card is usually already past the fold.
    let previous = -1;
    for (let row = 0; row < 12; row += 1) {
      const delay = cardEnterDelayMs(0, row, true);
      expect(delay).toBeGreaterThanOrEqual(previous);
      expect(delay).toBeLessThanOrEqual(90);
      if (row > 0) expect(delay).toBeLessThan(cardEnterDelayMs(0, row, false));
      previous = delay;
    }
  });

  it("keeps one stagger grain for flat lists and only shortens how much of one is sequenced", () => {
    // Same grain at both widths -- the cascade does not get faster, it gets
    // shorter, because fewer items are above the fold to sequence.
    for (let index = 0; index < 12; index += 1) {
      const wide = listEnterDelayMs(index);
      const compact = listEnterDelayMs(index, true);
      expect(wide % MOTION_MS.staggerTight).toBe(0);
      expect(compact % MOTION_MS.staggerTight).toBe(0);
      expect(compact).toBeLessThanOrEqual(wide);
    }
    expect(listEnterDelayMs(0)).toBe(0);
    expect(listEnterDelayMs(9)).toBe(5 * MOTION_MS.staggerTight); // wide fold: six items
    expect(listEnterDelayMs(9, true)).toBe(3 * MOTION_MS.staggerTight); // compact fold: four
  });
});

describe("compact power-on stylesheet", () => {
  const css = readFileSync("app.css", "utf8");

  it("confines every compact retune to the compact media query", () => {
    const compactBlock = css.slice(
      css.indexOf("@media (max-width: 767px)"),
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
    );
    // The gestures that only exist below 768px.
    expect(compactBlock).toMatch(/ab-datum-draw/);
    expect(compactBlock).toMatch(/\.ab-boot-readout\s*\{[\s\S]*?ab-readout-rise/);
    // ...and the token they are measured in.
    expect(css).toMatch(/--ab-stagger-band-compact:\s*45ms/);
  });

  it("re-points the datum from a travelling sweep to a drawn line", () => {
    // The wide sweep animates background-position (a repaint per frame); the
    // compact draw is a scaleX the compositor owns outright, which matters on
    // the weaker GPUs narrow viewports tend to come with.
    expect(css).toMatch(/@keyframes ab-datum-draw[\s\S]*?transform:\s*scaleX\(0\)/);
    expect(css).toMatch(/@keyframes ab-datum-draw[\s\S]*?\}\s*\n\}/);
    // It still leaves nothing behind, exactly like the wide sweep.
    expect(css).toMatch(/@keyframes ab-datum-draw[\s\S]*?100%\s*\{\s*opacity:\s*0/);
  });

  it("neutralises every new arrival in BOTH reduced-motion switches", () => {
    const mediaSwitch = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
      css.indexOf('[data-motion="reduced"] .ab-live-dot'),
    );
    const attributeSwitch = css.slice(css.indexOf('[data-motion="reduced"] .ab-live-dot'));
    expect(mediaSwitch).toMatch(/\.ab-readout-tile,/);
    expect(attributeSwitch).toMatch(/\[data-motion="reduced"\] \.ab-readout-tile,/);
    // The touch press (section 19) rides `translate`, which both switches
    // already kill with !important -- so it must NOT be declared !important.
    expect(css).toMatch(/@media \(hover: none\)[\s\S]*?translate:\s*0 var\(--ab-press-depth, 1px\);/);
    expect(css).not.toMatch(/translate:\s*0 var\(--ab-press-depth, 1px\)\s*!important/);
  });
});

describe("global dashboard power-on wiring", () => {
  it("carries the readout and cascade classes at full motion", async () => {
    stubViewport({ compact: true, reduced: false });
    const slot = mountGlobal({ rpc: { global_dashboard: () => snapshot() } });

    const strip = await slot.findByLabelText("Operational summary");
    expect(strip.className).toContain("ab-readout-grid");
    expect(strip.querySelectorAll(".ab-readout-tile")).toHaveLength(4);

    // The page's sections charge after the strip, via one composed delay.
    expect(slot.container.querySelector(".ab-dashboard-cascade")).not.toBeNull();
    expect(slot.container.querySelectorAll(".ab-col-enter").length).toBeGreaterThanOrEqual(3);

    // Card offsets are published as a custom property, never as an inline
    // animation-delay: an inline delay would outrank the composed sum and
    // pull every card in front of the strip it is meant to follow.
    const cards = Array.from(slot.container.querySelectorAll<HTMLElement>("[data-global-card='active']"));
    expect(cards.length).toBe(3);
    for (const card of cards) {
      expect(card.style.animationDelay).toBe("");
    }
    expect(cards[1]!.style.getPropertyValue("--ab-enter-delay")).toBe(`${MOTION_MS.staggerTight}ms`);

    slot.unmount();
  });

  it("withholds every entrance class under reduced motion", async () => {
    stubViewport({ compact: true, reduced: true });
    const slot = mountGlobal({ rpc: { global_dashboard: () => snapshot() } });

    const strip = await slot.findByLabelText("Operational summary");
    expect(strip.className).not.toContain("ab-readout-grid");
    expect(slot.container.querySelector(".ab-readout-tile")).toBeNull();
    expect(slot.container.querySelector(".ab-dashboard-cascade")).toBeNull();
    expect(slot.container.querySelector(".ab-col-enter")).toBeNull();
    expect(slot.container.querySelector(".ab-boot-chassis")).toBeNull();
    expect(slot.container.querySelector(".ab-boot-trace")).toBeNull();

    for (const card of Array.from(slot.container.querySelectorAll<HTMLElement>("[data-global-card]"))) {
      expect(card.style.getPropertyValue("--ab-enter-delay")).toBe("");
    }

    slot.unmount();
  });
});
