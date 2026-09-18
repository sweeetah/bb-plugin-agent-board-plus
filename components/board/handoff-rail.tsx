import { useMemo } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type { BoardCard, BoardSnapshot } from "@/contract/rpc";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusChip } from "@/components/board/status-chip";
import { indexCards, resolveParentCard } from "@/lib/lineage";
import { cn } from "@/lib/utils";

function rank(card: BoardCard): number {
  if (card.status === "running" || card.status === "starting") return 0;
  if (card.status === "waiting") return 1;
  if (card.status === "failed") return 2;
  if (card.status === "completed") return 3;
  return 4;
}

export function HandoffRail({ snapshot }: { snapshot: BoardSnapshot }) {
  const navigate = useBbNavigate();
  const links = useMemo(() => {
    const { byKey, byThreadId } = indexCards(snapshot.cards);
    return snapshot.cards
      .filter((child) => child.kind === "thread" || child.kind === "delegation" || child.kind === "workflow-agent")
      .map((child) => {
        const parent = resolveParentCard(child, byKey, byThreadId);
        return parent && parent.key !== child.key ? { parent, child } : null;
      })
      .filter((link): link is { parent: BoardCard; child: BoardCard } => link !== null)
      .sort((a, b) => rank(a.child) - rank(b.child) || (b.child.startedAt ?? 0) - (a.child.startedAt ?? 0))
      .slice(0, 6);
  }, [snapshot.cards]);

  if (links.length === 0) return null;

  return (
    <section className="ab-handoff-rail rounded-xl border border-border/70 bg-card/45 p-2.5" aria-label="Agent handoffs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Icon name="UserRoundPlus" className="size-3.5 text-primary" aria-hidden="true" />
          <h3 className="text-[10px] font-semibold uppercase tracking-wider">Handoff trail</h3>
        </div>
        <span className="text-[9px] text-muted-foreground">truthful parent → child lineage</span>
      </div>
      <div className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
        {links.map(({ parent, child }) => {
          const live = child.status === "running" || child.status === "starting";
          return (
            <article key={`${parent.key}->${child.key}`} className={cn("ab-handoff-chip min-w-0 rounded-lg border border-border/60 bg-background/55 p-2", live && "ab-handoff-chip-live")}>
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground" title={parent.title}>{parent.title}</span>
                <span className={cn("ab-handoff-arrow shrink-0 text-primary/70", live && "ab-handoff-arrow-live")} aria-hidden="true">→</span>
                <span className="min-w-0 flex-1 truncate text-[10px] font-medium" title={child.title}>{child.title}</span>
              </div>
              <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
                <StatusChip status={child.status} />
                <span className="min-w-0 flex-1 truncate font-mono text-[9px] text-muted-foreground" title={child.model ?? child.kind}>{child.model ?? child.kind}</span>
                {child.threadId ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 px-1.5 text-[9px]"
                    onClick={() => navigate.toThread(child.threadId!)}
                    aria-label={`Open ${child.title} in the main panel`}
                  >
                    Open
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
