// bb-plugin-agent-board — the multi-agent Kanban board (existing view).
//
// Extracted unchanged from board.tsx when the single-agent focus mode was
// added: whenever the board is watching more than one logical execution
// (or no execution at all), this is the view the user gets.
//
// Motion: the board fills in on two axes -- columns left to right, rows top
// to bottom -- with the tail compressed so a busy board still assembles
// inside the power-on budget. Below 768px there is no second axis: the three
// columns stack into one scroll, so the column offset collapses to zero and
// each section runs its own short cascade from the same start (app.css
// section 18). Cards that drop out of a column sink away
// instead of blinking out; because a card that finishes usually *moves*
// column, its exit from one column overlaps its arrival in the next, which
// reads as a handoff rather than a disappearance.
import { useMemo } from "react";
import type { BoardCard, BoardColumn, BoardSnapshot } from "@/contract/rpc";
import { BoardCardView } from "@/components/board/board-card-view";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { useIsCompactViewport } from "@/components/ui/hooks/use-compact-viewport";
import { useExitingItems } from "@/components/ui/hooks/use-stage-transition";
import { MOTION_MS, cardEnterDelayMs } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

const COLUMNS: ReadonlyArray<{ id: BoardColumn; title: string; hint: string }> = [
  { id: "plan", title: "PLAN / QUEUED", hint: "Not started, queued, or waiting" },
  { id: "active", title: "ACTIVE AGENTS", hint: "Running right now" },
  { id: "output", title: "OUTPUTS / DONE", hint: "Finished, failed, interrupted" },
];

function KanbanColumn({
  column,
  columnIndex,
  cards,
  now,
  reducedMotion,
  compact,
}: {
  column: (typeof COLUMNS)[number];
  columnIndex: number;
  cards: BoardCard[];
  now: number;
  reducedMotion: boolean;
  compact: boolean;
}) {
  const present = useExitingItems(cards, MOTION_MS.cardExit, !reducedMotion);

  return (
    <section aria-label={column.title} className="min-w-0">
      <div
        className={cn("mb-2 flex items-baseline justify-between px-0.5", !reducedMotion && "ab-col-enter")}
        style={
          !reducedMotion && !compact && columnIndex > 0
            ? { animationDelay: `${columnIndex * MOTION_MS.staggerBand}ms` }
            : undefined
        }
      >
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {column.title}
        </h3>
        <span className="text-[11px] tabular-nums text-muted-foreground/70" title={column.hint}>
          {cards.length}
        </span>
      </div>
      {present.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground/60">
          {column.id === "active" ? "Nothing running" : "Empty"}
        </div>
      ) : (
        <div className="space-y-2">
          {present.map(({ item, leaving }, index) => (
            <BoardCardView
              key={item.key}
              card={item}
              now={now}
              liveTreatment
              reducedMotion={reducedMotion}
              leaving={leaving}
              enterDelayMs={cardEnterDelayMs(columnIndex, index, compact)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function KanbanBoard({ snapshot, now }: { snapshot: BoardSnapshot; now: number }) {
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport();
  const byColumn = useMemo(() => {
    const map = new Map<BoardColumn, BoardCard[]>([
      ["plan", []],
      ["active", []],
      ["output", []],
    ]);
    for (const card of snapshot.cards) {
      map.get(card.column)?.push(card);
    }
    return map;
  }, [snapshot]);

  return (
    <div
      data-testid="kanban-board"
      data-motion={reducedMotion ? "reduced" : "full"}
      className="grid gap-3 md:grid-cols-3"
    >
      {COLUMNS.map((column, columnIndex) => (
        <KanbanColumn
          key={column.id}
          column={column}
          columnIndex={columnIndex}
          cards={byColumn.get(column.id) ?? []}
          now={now}
          reducedMotion={reducedMotion}
          compact={compact}
        />
      ))}
    </div>
  );
}
