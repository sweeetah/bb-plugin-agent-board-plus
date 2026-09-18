import { useMemo } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type { BoardCard, BoardSnapshot } from "@/contract/rpc";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusChip } from "@/components/board/status-chip";
import { indexCards, resolveParentCard } from "@/lib/lineage";
import { cn } from "@/lib/utils";

interface NodePosition { x: number; y: number; card: BoardCard }

const WIDTH = 900;
const HEIGHT = 500;
const VISIBLE_LIMIT = 18;

function visibleCards(snapshot: BoardSnapshot): { cards: BoardCard[]; truncated: boolean } {
  const ranked = [...snapshot.cards].sort((a, b) => {
    const active = (c: BoardCard) => c.status === "running" || c.status === "starting" ? 0 : c.status === "waiting" ? 1 : 2;
    return active(a) - active(b) || a.depth - b.depth || (a.sequence ?? 999) - (b.sequence ?? 999);
  });
  const truncated = ranked.length > VISIBLE_LIMIT;
  const selected = ranked.slice(0, VISIBLE_LIMIT);
  // Keep parent nodes in the graph so edges don't silently vanish under truncation.
  const byKey = new Map(snapshot.cards.map((card) => [card.key, card]));
  const keep = new Map(selected.map((card) => [card.key, card]));
  for (const card of selected) {
    let parentKey = card.parentKey;
    // Cycle guard rather than a hop cap: a deep delegation chain would have hit
    // a fixed limit and silently dropped the rest of its lineage. Re-visiting a
    // key can't happen twice, so this still always terminates.
    const walked = new Set<string>();
    while (parentKey && !keep.has(parentKey) && !walked.has(parentKey)) {
      walked.add(parentKey);
      const parent = byKey.get(parentKey);
      if (!parent) break;
      keep.set(parent.key, parent);
      parentKey = parent.parentKey;
    }
    if (card.parentThreadId) {
      const parentThread = snapshot.cards.find(
        (candidate) => candidate.kind === "thread" && candidate.threadId === card.parentThreadId,
      );
      if (parentThread) keep.set(parentThread.key, parentThread);
    }
  }
  return { cards: [...keep.values()], truncated };
}

function buildPositions(cards: BoardCard[]): NodePosition[] {
  const levels = new Map<number, BoardCard[]>();
  for (const card of cards) {
    const list = levels.get(card.depth) ?? [];
    list.push(card);
    levels.set(card.depth, list);
  }
  const maxDepth = Math.max(0, ...cards.map(c => c.depth));
  const positions: NodePosition[] = [];
  for (const [depth, list] of levels) {
    const x = 90 + (depth / Math.max(1, maxDepth)) * (WIDTH - 180);
    list.forEach((card, index) => {
      const y = ((index + 1) / (list.length + 1)) * HEIGHT;
      positions.push({ x, y, card });
    });
  }
  return positions;
}

function nodeTone(status: BoardCard["status"]): string {
  if (status === "failed") return "ab-graph-node-failed";
  if (status === "waiting") return "ab-graph-node-waiting";
  if (status === "running" || status === "starting") return "ab-graph-node-active";
  if (status === "completed") return "ab-graph-node-complete";
  return "ab-graph-node-idle";
}

export function AgentConstellation({ snapshot }: { snapshot: BoardSnapshot }) {
  const navigate = useBbNavigate();
  const { cards, truncated } = useMemo(() => visibleCards(snapshot), [snapshot]);
  const positions = useMemo(() => buildPositions(cards), [cards]);
  const byKey = useMemo(() => new Map(positions.map(node => [node.card.key, node])), [positions]);
  const indexes = useMemo(() => indexCards(cards), [cards]);

  return (
    <section className="ab-constellation overflow-hidden rounded-xl border border-border bg-card/55" aria-label="Agent lineage graph">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div>
          <div className="flex items-center gap-1.5">
            <Icon name="Workflow" className="size-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Agent constellation</h3>
          </div>
          <p className="mt-0.5 text-[10px] text-muted-foreground">Live lineage from parent → child / delegation relationships</p>
        </div>
        <span className="rounded-full border border-border bg-background/60 px-2 py-1 text-[10px] text-muted-foreground">
          {cards.length} visible nodes{truncated ? ` · showing top ${VISIBLE_LIMIT}` : ""}
        </span>
      </div>

      <div className="relative min-h-[390px] overflow-auto bg-[radial-gradient(circle_at_center,color-mix(in_srgb,var(--primary)_5%,transparent),transparent_60%)]">
        <div className="relative mx-auto" style={{ width: WIDTH, height: HEIGHT }}>
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
            {positions.map(node => {
              const parentCard = resolveParentCard(node.card, indexes.byKey, indexes.byThreadId);
              const parent = parentCard ? byKey.get(parentCard.key) : undefined;
              if (!parent) return null;
              const active = node.card.status === "running" || node.card.status === "starting";
              return (
                <path
                  key={`${parent.card.key}->${node.card.key}`}
                  d={`M ${parent.x + 58} ${parent.y} C ${parent.x + 110} ${parent.y}, ${node.x - 110} ${node.y}, ${node.x - 58} ${node.y}`}
                  className={cn("ab-graph-edge", active && "ab-graph-edge-active")}
                  fill="none"
                />
              );
            })}
          </svg>

          {positions.map(({ x, y, card }) => {
            const executing = card.status === "running" || card.status === "starting";
            return (
              <article
                key={card.key}
                className={cn("ab-graph-node absolute w-[116px] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background/90 p-2 backdrop-blur", nodeTone(card.status))}
                style={{ left: x, top: y }}
                title={card.title}
              >
                <div className="flex items-center gap-1.5">
                  <span className={cn("size-1.5 shrink-0 rounded-full", executing ? "bg-primary ab-live-dot" : "bg-muted-foreground/50")} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[10px] font-semibold">{card.title}</span>
                </div>
                <p className="mt-1 truncate text-[9px] text-muted-foreground">{card.model ?? card.phaseTitle ?? card.kind}</p>
                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <StatusChip status={card.status} />
                  {card.threadId ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-5 px-1.5 text-[9px]"
                      onClick={() => navigate.toThread(card.threadId!)}
                      aria-label={`Open ${card.title} in the main panel`}
                    >
                      Open
                    </Button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
