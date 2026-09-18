import type { BoardCard, BoardCardSource, BoardCardStatus } from "@/contract/rpc";

export const AGENT_BOARD_GALAXY_EVENT = "bb-agent-board:galaxy-focus" as const;

export interface AgentBoardGalaxySignal {
  version: 1;
  executionKey: string;
  threadId: string | null;
  projectId: string | null;
  source: BoardCardSource;
  status: BoardCardStatus;
  title: string;
  model: string | null;
  kind: BoardCard["kind"];
  emittedAt: number;
}

/**
 * Small, explicit bridge seam for a separate BB Galaxy/Obsidian visualization.
 * No raw prompts, outputs, reasoning, tool payloads, paths, or credentials are emitted.
 */
export function emitGalaxyFocus(signal: Omit<AgentBoardGalaxySignal, "version" | "emittedAt">): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AgentBoardGalaxySignal>(AGENT_BOARD_GALAXY_EVENT, {
    detail: {
      version: 1,
      emittedAt: Date.now(),
      ...signal,
    },
  }));
}
