// bb-plugin-agent-board — a BB plugin frontend entry.
//
// Compiled by `bb plugin build` into dist/app.js + dist/app.css. React and
// @get-bb/plugin-sdk/app are provided by the BB app at load time (never bundled).
//
// v1 surface: one thread panel action ("Agent Board") that renders the live
// board for the thread it is opened from. The Board component is
// surface-agnostic: it takes a rootThreadId, so a future entry surface
// (header action, nav panel, message action) can mount it unchanged.
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { GridViewIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PluginNavPanelProps, PluginThreadPanelProps } from "@get-bb/plugin-sdk";
import { Board } from "@/components/board/board";
import { GlobalDashboard } from "@/components/global/global-dashboard";
import { BoardCountsBeacon } from "@/hooks/useBoardCountsBeacon";
import "./app.css";

/**
 * The panel host hands us the thread the action was invoked from, plus the
 * persisted `params` (used when another surface opens this panel scoped to a
 * different root: {"rootThreadId": "thr_..."}).
 */
function BoardPanel({ threadId, params }: PluginThreadPanelProps) {
  const fromParams =
    params !== null &&
    typeof params === "object" &&
    !Array.isArray(params) &&
    "rootThreadId" in params &&
    typeof params.rootThreadId === "string"
      ? params.rootThreadId
      : null;
  return <Board rootThreadId={fromParams ?? threadId} />;
}

/** Registered app-icon name; the installed host's name set lacks `GridView`, so we ship our own. */
const AGENT_BOARD_ICON = "agent-board:grid";

function AgentBoardMark({ className }: { className?: string }) {
  return <HugeiconsIcon icon={GridViewIcon} className={className} strokeWidth={1.5} aria-hidden="true" />;
}

function GlobalDashboardPage(_props: PluginNavPanelProps) {
  return <GlobalDashboard />;
}

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: AGENT_BOARD_ICON, component: AgentBoardMark });
  app.slots.navPanel({
    id: "agent-board-global",
    title: "Agent Board",
    icon: AGENT_BOARD_ICON,
    path: "operations",
    component: GlobalDashboardPage,
  });
  // Announces the Active / Waiting / Completed numbers for the sidebar icon's circles.
  app.slots.experimental_appOverlay({ id: "sidebar-counts", component: BoardCountsBeacon });
  app.slots.threadPanelAction({
    id: "agent-board",
    title: "Agent Board",
    icon: AGENT_BOARD_ICON,
    layout: "flush",
    component: BoardPanel,
  });
});
