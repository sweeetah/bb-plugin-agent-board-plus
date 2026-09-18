import { useEffect, useMemo, useState } from "react";
import type { TimelineEvent } from "@/contract/rpc";
import { useExecutionTimeline } from "@/hooks/useExecutionTimeline";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Icon, type IconName } from "@/components/ui/icon";
import type { ExecutionTimelineTarget } from "@/components/timeline/execution-timeline-dialog";
import { formatElapsed } from "@/lib/board-model";
import { cn } from "@/lib/utils";

type ReplaySpeed = "slow" | "normal" | "fast";

const SPEED_MS: Record<ReplaySpeed, number> = {
  slow: 1300,
  normal: 760,
  fast: 380,
};

function kindLabel(kind: TimelineEvent["kind"]): string {
  return kind.replaceAll("-", " ");
}

function eventIcon(event: TimelineEvent): IconName {
  if (event.kind.includes("failed")) return "AlertCircle";
  if (event.kind.includes("complete")) return "CircleCheck";
  if (event.kind === "delegation" || event.kind.startsWith("child-")) return "UserRoundPlus";
  if (event.kind.startsWith("tool-")) return "ToolCase";
  if (event.kind === "model-selected") return "Bot";
  if (event.kind === "public-update" || event.kind === "question-requested") return "MessageSquare";
  if (event.kind === "approval-requested" || event.kind === "waiting") return "AlertTriangle";
  if (event.kind.startsWith("phase-")) return "Workflow";
  return "Circle";
}

function eventDetail(event: TimelineEvent): string | null {
  const parts = [event.model, event.toolName, event.target, event.phase].filter((part): part is string => Boolean(part));
  if (event.durationMs !== null) parts.push(formatElapsed(event.durationMs));
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function ExecutionReplayDialog({
  target,
  compact = false,
}: {
  target: ExecutionTimelineTarget;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>("normal");
  const reducedMotion = usePrefersReducedMotion();
  const { timeline, loading, refreshing, error, refetch } = useExecutionTimeline(target, open);
  const events = timeline?.events ?? [];
  const lastIndex = Math.max(0, events.length - 1);
  const safeCursor = Math.min(cursor, lastIndex);
  const current = events[safeCursor] ?? null;

  useEffect(() => {
    if (!open) {
      setPlaying(false);
      setCursor(0);
    }
  }, [open, target.executionKey]);

  useEffect(() => {
    if (events.length === 0) return;
    setCursor((value) => Math.min(value, events.length - 1));
  }, [events.length]);

  useEffect(() => {
    if (!playing || reducedMotion || events.length === 0) return;
    if (safeCursor >= lastIndex) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setCursor((value) => Math.min(value + 1, lastIndex)), SPEED_MS[speed]);
    return () => clearTimeout(timer);
  }, [playing, reducedMotion, safeCursor, lastIndex, events.length, speed]);

  const visibleTail = useMemo(() => events.slice(Math.max(0, safeCursor - 4), safeCursor + 1), [events, safeCursor]);
  const progress = events.length <= 1 ? 100 : Math.round((safeCursor / lastIndex) * 100);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className={compact ? "h-5 px-1.5 text-[9px]" : "h-7 px-2 text-[10px]"} aria-label={`Replay observed execution for ${target.title}`}>
          Replay
        </Button>
      </DialogTrigger>
      <DialogContent className="min-w-0 max-w-full max-h-[90dvh] gap-3 overflow-hidden p-4 sm:max-w-3xl sm:p-5" data-motion={reducedMotion ? "reduced" : "full"}>
        <DialogHeader className="min-w-0 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>Execution replay</DialogTitle>
            {timeline?.active ? (
              <span
                className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-primary"
                title="This thread is still live; replay shows the bounded public trail available so far"
              >
                <span className={cn("size-1.5 rounded-full bg-primary", !reducedMotion && "ab-live-dot")} aria-hidden="true" />
                Live thread
              </span>
            ) : null}
            {refreshing ? <span className="text-[9px] text-muted-foreground">Updating…</span> : null}
          </div>
          <DialogDescription className="truncate">{target.title} · replays only bounded public operational events</DialogDescription>
        </DialogHeader>

        {error !== null ? <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">Replay unavailable: {error}<Button variant="ghost" size="sm" className="ml-2 h-6 px-2 text-[10px]" onClick={refetch}>Retry</Button></div> : null}
        {loading && timeline === null ? <div className="grid min-h-56 place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Icon name="Loading" className="size-4 animate-spin" aria-hidden="true" />Loading observed events…</span></div> : null}

        {timeline !== null ? (
          <div className="min-h-0 space-y-3 overflow-y-auto pr-1">
            {timeline.truncated ? <p className="rounded-lg border border-dashed border-border px-2.5 py-1.5 text-[10px] text-muted-foreground">Earlier source activity was truncated. Replay begins at the oldest event still available.</p> : null}
            {timeline.sourceWarning !== null ? <p className="text-[10px] text-muted-foreground">{timeline.sourceWarning}</p> : null}
            {events.length === 0 ? <p className="grid min-h-48 place-items-center text-sm text-muted-foreground">No replayable public events are available.</p> : (
              <>
                <section className="ab-replay-stage rounded-2xl border border-border/70 bg-card/55 p-4" aria-live="polite">
                  <div className="flex items-start gap-3">
                    <span className={cn("ab-replay-orb grid size-10 shrink-0 place-items-center rounded-xl border border-border/70 bg-background/70", !reducedMotion && playing && "ab-replay-orb-live")}><Icon name={current ? eventIcon(current) : "Circle"} className="size-4 text-primary" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-primary">{current ? kindLabel(current.kind) : "event"}</span><span className="font-mono text-[9px] text-muted-foreground">{safeCursor + 1}/{events.length}</span></div>
                      <h3 className="mt-1 min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{current?.title ?? "Observed event"}</h3>
                      {current && eventDetail(current) ? <p className="mt-1 font-mono text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{eventDetail(current)}</p> : null}
                      {current?.summary ? <p className="mt-2 text-xs leading-5 text-foreground/80 [overflow-wrap:anywhere]">{current.summary}</p> : null}
                    </div>
                  </div>
                </section>

                <div className="space-y-1.5">
                  <div className="ab-replay-track"><span className="ab-replay-fill" style={{ width: `${progress}%` }} /></div>
                  <input className="ab-replay-range w-full" type="range" min={0} max={lastIndex} value={safeCursor} onChange={(event) => { setPlaying(false); setCursor(Number(event.currentTarget.value)); }} aria-label="Replay position" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button variant="outline" size="sm" className="h-7 px-2 text-[10px]" disabled={safeCursor === 0} onClick={() => { setPlaying(false); setCursor((value) => Math.max(0, value - 1)); }}>Back</Button>
                    <Button variant="outline" size="sm" className="h-7 px-2 text-[10px]" disabled={reducedMotion || safeCursor >= lastIndex} onClick={() => setPlaying((value) => !value)} aria-label={reducedMotion ? "Play unavailable under reduced motion; use Back and Next to step" : playing ? "Pause replay" : "Play replay"}>{playing ? "Pause" : "Play"}</Button>
                    <Button variant="outline" size="sm" className="h-7 px-2 text-[10px]" disabled={safeCursor >= lastIndex} onClick={() => { setPlaying(false); setCursor((value) => Math.min(lastIndex, value + 1)); }}>Next</Button>
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" onClick={() => { setPlaying(false); setCursor(0); }}>Restart</Button>
                    <span className="flex-1" />
                    <div className="flex items-center gap-1" role="group" aria-label="Replay speed">{(["slow", "normal", "fast"] as ReplaySpeed[]).map((value) => <button key={value} type="button" className={cn("ab-replay-speed", speed === value && "ab-replay-speed-active")} onClick={() => setSpeed(value)}>{value === "slow" ? "0.6×" : value === "normal" ? "1×" : "2×"}</button>)}</div>
                  </div>
                </div>

                <section className="rounded-xl border border-border/70 bg-background/45 p-2.5" aria-label="Replay event tail">
                  <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Observed trail</p>
                  <ol className="space-y-1">
                    {visibleTail.map((event, index) => {
                      const absoluteIndex = Math.max(0, safeCursor - 4) + index;
                      return <li key={event.id} className={cn("ab-replay-row flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-[10px]", absoluteIndex === safeCursor && "ab-replay-row-current")}><Icon name={eventIcon(event)} className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{event.title}</span><span className="shrink-0 font-mono text-[9px] text-muted-foreground">{new Date(event.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span></li>;
                    })}
                  </ol>
                </section>
              </>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
