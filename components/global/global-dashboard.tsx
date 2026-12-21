import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate, experimental_useSidebarThreads } from "@get-bb/plugin-sdk/app";
import type { AttentionItem, GlobalExecution } from "@/contract/rpc";
import { useGlobalDashboard } from "@/hooks/useGlobalDashboard";
import { revealLastResponseOnPhone } from "@/lib/reveal-last-response";
import { PauseAllControl } from "@/components/board/pause-all-control";
import { AGO_STEP_MS, cardElapsedMs, formatAgo, formatElapsed } from "@/lib/board-model";
import { useSecondClock } from "@/lib/second-clock";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { useIsCompactViewport } from "@/components/ui/hooks/use-compact-viewport";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusChip } from "@/components/board/status-chip";
import { ProviderMark } from "@/components/board/provider-mark";
import { LiveIndicator, LiveStrip } from "@/components/board/live-execution-cue";
import { cn } from "@/lib/utils";
import { CLICKABLE_SURFACE_TRANSITION, CONTROL_HOVER_TRANSITION, ROW_PRESS_TRANSITION, listEnterDelayMs } from "@/components/ui/motion";
import { ExecutionTimelineDialog, timelineTargetForCard } from "@/components/timeline/execution-timeline-dialog";

/** Finished work: minute-grained, so its rows repaint once a minute, not every second. */
function relativeAge(at: number, now: number): string {
  return formatAgo(Math.max(0, now - at));
}

/**
 * A card's place in its section's cascade, published as `--ab-enter-delay`
 * rather than as an `animation-delay`. The stylesheet adds the page's own
 * band to it (app.css section 17's `.ab-dashboard-cascade`), and an inline
 * `animation-delay` would outrank that sum and pull every card back in front
 * of the summary strip it is supposed to follow. The custom property composes
 * instead of competing -- the same reason section 16's lift rides `translate`
 * rather than `transform`.
 */
function cardEnterDelayStyle(reducedMotion: boolean, enterDelayMs: number): CSSProperties | undefined {
  if (reducedMotion || enterDelayMs <= 0) return undefined;
  return { "--ab-enter-delay": `${enterDelayMs}ms` } as CSSProperties;
}

/**
 * The whole card is the affordance for opening its thread, so the redundant
 * "Open" button is gone. Keyboard parity (Enter/Space) keeps it reachable.
 */
function cardOpenProps(onOpen: (() => void) | null, label: string) {
  if (onOpen === null) return {} as const;
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    onClick: onOpen,
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      onOpen();
    },
  } as const;
}

/** Controls inside a clickable card must not also trigger the card. */
const stopCardActivation = {
  onClick: (event: ReactMouseEvent<HTMLElement>) => event.stopPropagation(),
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => event.stopPropagation(),
} as const;

/**
 * The two clickable surfaces on this screen are different objects and get
 * deliberately different answers from the pointer (app.css section 16).
 *
 * An Active Work card is a focal object in a two-column grid: it RISES 2px to
 * meet the pointer, with its depth arriving a beat late, and lands flat under
 * a press. A Recently Completed row is one of up to twelve stacked 8px apart
 * in a column the pointer crosses in one flick: it stays perfectly still on
 * hover (tone only) and depresses 1px only on the row actually being pressed.
 * A rippling list is nausea, and a lift would claim finished work is live.
 *
 * Both classes own their element's entire `transition` shorthand AND its
 * focus ring, so neither string may carry a `transition-*` utility (the loser
 * of a shorthand collision silently never animates) nor a `ring-*` utility
 * (Tailwind rings are box-shadows and would wipe the card's elevation the
 * moment it took keyboard focus). Add layout and colour here, never timing.
 */
const CLICKABLE_CARD = `${CLICKABLE_SURFACE_TRANSITION} cursor-pointer hover:border-primary/40`;

const CLICKABLE_ROW = `${ROW_PRESS_TRANSITION} cursor-pointer hover:border-primary/40 hover:bg-card`;

/** BB is the surrounding app, so its name adds nothing on a BB card. */
function sourceLabel(source: GlobalExecution["card"]["source"]): string | null {
  if (source === "bb") return null;
  return source === "ollama-fleet" ? "Ollama Fleet" : "Redteam";
}

/**
 * A real project's name for this execution, or null when it has none. The
 * lookup only ever contains non-personal projects (see `GlobalDashboard`),
 * so a `projectId` that is null, unresolved (e.g. a cross-machine or
 * Redteam/Fleet execution the sidebar doesn't know about), or pointing at
 * the implicit personal project all fall through to the same "no badge"
 * outcome -- exactly the behavior wanted here.
 */
function resolveProjectName(projectId: string | null, projectNames: ReadonlyMap<string, string>): string | null {
  if (projectId === null) return null;
  return projectNames.get(projectId) ?? null;
}

/**
 * Small tag/chip treatment for a resolved project name -- a step up from the
 * plain uppercase `label` caption above, and deliberately in a hue (sky) that
 * nothing else nearby uses: primary/blue is live work, light violet is
 * waiting, amber is attention, emerald is completed (both the tile/dot and
 * recent success), red is failure, orange is interrupted.
 */
function ProjectBadge({ name, className }: { name: string; className?: string }) {
  return (
    <span
      data-part="project-badge"
      className={cn(
        "max-w-[9rem] shrink-0 truncate rounded-full bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal text-sky-600 [overflow-wrap:anywhere] dark:text-sky-400",
        className,
      )}
      title={name}
    >
      {name}
    </span>
  );
}

/**
 * The one part of a live card that changes every second. It ticks on the
 * shared clock by itself, so the card around it only re-renders when the
 * data does. Finished or untimed cards never subscribe.
 */
function LiveElapsed({ card }: { card: GlobalExecution["card"] }) {
  const live = (card.durationMs === null || card.durationMs === undefined) &&
    card.startedAt !== null && card.startedAt !== undefined &&
    (card.completedAt === null || card.completedAt === undefined);
  const now = useSecondClock(live);
  const elapsed = cardElapsedMs(card, now);
  return elapsed !== null ? <span className="font-mono">{formatElapsed(elapsed)}</span> : null;
}

/** "Waiting 1m 42s": ticks on the shared clock by itself. */
function WaitingFor({ since }: { since: number }) {
  const now = useSecondClock(true);
  return <>{`Waiting ${formatElapsed(now - since)}`}</>;
}

const GlobalExecutionCard = memo(function GlobalExecutionCard({ execution, reducedMotion, onAttend, enterDelayMs = 0, projectNames }: { execution: GlobalExecution; reducedMotion: boolean; onAttend: (threadId: string | null) => void; enterDelayMs?: number; projectNames: ReadonlyMap<string, string> }) {
  const navigate = useBbNavigate();
  const card = execution.card;
  const executing = card.status === "running" || card.status === "starting";
  const model = [card.providerLabel ?? card.providerId, card.model].filter(Boolean).join(" · ");
  const timelineTarget = timelineTargetForCard(card, execution.key);
  const openThread = card.threadId !== null
    ? () => {
        // Opening it IS attending to it: clear the marker before we leave.
        onAttend(card.threadId);
        navigate.toThread(card.threadId!);
        revealLastResponseOnPhone(card.threadId!);
      }
    : null;
  const label = sourceLabel(card.source);
  const projectName = resolveProjectName(execution.projectId, projectNames);
  return (
    <article
      {...cardOpenProps(openThread, `Open ${card.title}`)}
      className={cn(
        "ab-elevate ab-elevate-primary min-w-0 max-w-full rounded-xl border border-border bg-card p-4",
        executing && "ab-elevate-live border-primary/25",
        card.status === "failed" && "ab-wash-fail border-destructive/40",
        openThread !== null && CLICKABLE_CARD,
        !reducedMotion && "ab-card-enter",
      )}
      style={cardEnterDelayStyle(reducedMotion, enterDelayMs)}
      data-global-card="active"
      data-source={card.source}
      data-status={card.status}
      data-live-state={executing ? "executing" : "static"}
    >
      <div className="flex min-w-0 max-w-full items-start gap-3">
        {card.source === "redteam"
          ? <Icon name="Bug" className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          : <ProviderMark providerId={card.providerId} model={card.model} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-2">
            <h3 key={card.title} className={cn("min-w-0 flex-1 truncate text-sm font-semibold", !reducedMotion && "ab-activity-in")} title={card.title}>{card.title}</h3>
            {executing ? <LiveIndicator reducedMotion={reducedMotion} /> : <StatusChip status={card.status} />}
          </div>
          {label !== null || projectName !== null ? (
            <div className="mt-0.5 flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {label !== null ? <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span> : null}
              {projectName !== null ? <ProjectBadge name={projectName} /> : null}
            </div>
          ) : null}
        </div>
      </div>
      {card.phaseTitle !== null || model !== "" ? (
        <p data-part="execution-model" className="mt-2 min-w-0 max-w-full line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {card.phaseTitle !== null ? <span className="text-foreground/90">{card.phaseTitle}</span> : null}
          {card.phaseTitle !== null && model !== "" ? <span aria-hidden="true"> · </span> : null}
          {model !== "" ? <span className="font-mono">{model}</span> : null}
        </p>
      ) : null}
      {card.serverName ? <p className="mt-1 min-w-0 max-w-full truncate text-xs text-muted-foreground">{card.serverName}</p> : null}
      {(execution.delegatedWorkers?.length ?? 0) > 0 ? (
        <div data-part="delegated-workers" className="mt-3 min-w-0 max-w-full space-y-1 overflow-hidden">
          <p className="text-[11px] text-muted-foreground">{execution.activeDelegatedWorkerCount ?? 0} delegated local workers active</p>
          {execution.delegatedWorkers!.slice(0,4).map(worker => (
            <div key={worker.key} data-fleet-worker={worker.jobId} className="flex min-w-0 max-w-full items-start gap-1.5 text-[11px]">
              <span className="shrink-0" aria-label={worker.status}>{worker.status === "completed" ? "✓" : worker.status === "failed" ? "!" : worker.status === "interrupted" ? "−" : "●"}</span>
              <span className="min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere]">
                <span className="font-mono">{worker.model ?? "Selecting model"}</span> · {worker.title}
                {worker.serverName ? <span className="text-muted-foreground"> · {worker.serverName}</span> : null}
              </span>
            </div>
          ))}
          {(execution.delegatedWorkerCount ?? 0) > 4 ? <p className="text-[10px] text-muted-foreground">+{execution.delegatedWorkerCount! - 4} more</p> : null}
        </div>
      ) : null}
      {card.latestPublicUpdate != null ? (
        <p key={card.latestPublicUpdate} data-part="public-update" className={cn("mt-2 min-w-0 max-w-full line-clamp-3 text-xs text-foreground/80 [overflow-wrap:anywhere]", !reducedMotion && "ab-activity-in")} title={card.latestPublicUpdate}>
          {card.latestPublicUpdate}
        </p>
      ) : null}
      {card.activity !== null ? (
        <p key={card.activity.text} data-part="execution-activity" className={cn("mt-2 min-w-0 max-w-full line-clamp-2 text-xs [overflow-wrap:anywhere]", executing && !reducedMotion && "ab-activity-in")} title={card.activity.text}>
          {card.activity.text}
        </p>
      ) : card.waitingOn !== null ? (
        <p className="mt-2 min-w-0 max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">{card.waitingOn}</p>
      ) : null}
      {executing ? <div className="mt-3 min-w-0 max-w-full"><LiveStrip identity={execution.key} reducedMotion={reducedMotion} /></div> : null}
      <div data-part="card-actions" {...stopCardActivation} className="mt-3 flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
        <LiveElapsed card={card} />
        {execution.activeChildCount > 0 ? <span>{execution.activeChildCount} active child{execution.activeChildCount === 1 ? "" : "ren"}</span> : null}
        {execution.childCount > 0 && execution.activeChildCount === 0 ? <span>{execution.childCount} child{execution.childCount === 1 ? "" : "ren"}</span> : null}
        {card.toolCalls !== null ? <span>{card.toolCalls} tools</span> : null}
        {card.tokens !== null ? <span>{card.tokens.toLocaleString()} tok</span> : null}
        <span className="flex-1" />
        {timelineTarget !== null ? <ExecutionTimelineDialog target={timelineTarget} /> : null}
      </div>
    </article>
  );
});

const ATTENTION_LABEL: Record<AttentionItem["type"], string> = {
  "action-required": "Action required",
  failed: "Failed",
  waiting: "Waiting",
  interrupted: "Interrupted",
  warning: "Warning",
};

function AttentionCard({ item, now, onDismiss, reducedMotion, enterDelayMs = 0 }: { item: AttentionItem; now: number; onDismiss: (item: AttentionItem) => void; reducedMotion: boolean; enterDelayMs?: number }) {
  const navigate = useBbNavigate();
  const destructive = item.type === "failed";
  const openThread = item.threadId !== null
    ? () => {
        navigate.toThread(item.threadId!);
        revealLastResponseOnPhone(item.threadId!);
      }
    : null;
  return (
    <article
      {...cardOpenProps(openThread, `Open ${item.title}`)}
      className={cn(
        "ab-elevate ab-elevate-primary min-w-0 max-w-full rounded-lg border bg-card p-3",
        destructive ? "ab-wash-fail border-destructive/40" : "ab-elevate-attention border-amber-500/35",
        openThread !== null && CLICKABLE_CARD,
        !reducedMotion && "ab-card-enter",
      )}
      style={cardEnterDelayStyle(reducedMotion, enterDelayMs)}
      data-global-card="attention"
      data-attention-type={item.type}
    >
      <div className="flex min-w-0 max-w-full items-start gap-2.5">
        <Icon name={destructive ? "AlertCircle" : "AlertTriangle"} className={cn("mt-0.5 size-4 shrink-0", destructive ? "text-destructive" : "text-amber-600 dark:text-amber-400")} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 data-part="attention-title" className="min-w-0 max-w-full flex-[1_1_12rem] text-sm font-medium [overflow-wrap:anywhere]">{item.title}</h3>
            <span className={cn("shrink-0 text-[9px] font-semibold uppercase tracking-wider", destructive ? "text-destructive" : "text-amber-700 dark:text-amber-300")}>{ATTENTION_LABEL[item.type]}</span>
          </div>
          <p data-part="attention-message" className="mt-1 min-w-0 max-w-full line-clamp-3 text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.message}</p>
          <p className="mt-1 min-w-0 max-w-full text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
            {item.type === "action-required" || item.type === "waiting" ? <WaitingFor since={item.firstObservedAt} /> : relativeAge(item.updatedAt, now)}
            {sourceLabel(item.source) !== null ? <><span aria-hidden="true"> · </span>{sourceLabel(item.source)}</> : null}
          </p>
        </div>
        <div data-part="card-actions" {...stopCardActivation} className="flex max-w-full shrink-0 flex-col gap-1">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => onDismiss(item)} aria-label={`Dismiss ${item.title}`}
            aria-description="Hide from Needs attention (presentation only; reappears when the condition changes)"
          >Dismiss</Button>
        </div>
      </div>
    </article>
  );
}

const CONFIRM_EXIT_MS = 180;

/**
 * Stays mounted for its exit so it can fade out and fold its width away
 * instead of snapping the title row sideways. While leaving it is hidden from
 * assistive tech and can't be clicked twice.
 */
function ConfirmButton({ visible, reducedMotion, title, onConfirm }: { visible: boolean; reducedMotion: boolean; title: string; onConfirm: () => void }) {
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    if (reducedMotion) {
      setMounted(false);
      return;
    }
    const timer = setTimeout(() => setMounted(false), CONFIRM_EXIT_MS);
    return () => clearTimeout(timer);
  }, [visible, reducedMotion]);
  if (!mounted && !visible) return null;
  const leaving = !visible;
  return (
    <span
      data-part="confirm-completed"
      className={cn("ab-confirm inline-flex overflow-hidden", !reducedMotion && (leaving ? "ab-confirm-out" : "ab-confirm-in"))}
      aria-hidden={leaving ? true : undefined}
    >
      <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" disabled={leaving} onClick={onConfirm} aria-label={`Confirm ${title}`}>
        Confirm
      </Button>
    </span>
  );
}

/**
 * Memoized and fed a minute-rounded clock, so finished rows only re-render
 * when their data or their "5m ago" minute changes.
 */
const RecentRow = memo(function RecentRow({ execution, now, reducedMotion, onAttend, enterDelayMs = 0, projectNames }: { execution: GlobalExecution; now: number; reducedMotion: boolean; onAttend: (threadId: string | null) => void; enterDelayMs?: number; projectNames: ReadonlyMap<string, string> }) {
  const navigate = useBbNavigate();
  const card = execution.card;
  const elapsed = cardElapsedMs(card, now);
  const finishedAt = card.completedAt ?? execution.updatedAt;
  const timelineTarget = timelineTargetForCard(card, execution.key);
  const openThread = card.threadId !== null
    ? () => {
        // Opening it IS attending to it: clear the marker before we leave.
        onAttend(card.threadId);
        navigate.toThread(card.threadId!);
        revealLastResponseOnPhone(card.threadId!);
      }
    : null;
  const label = sourceLabel(card.source);
  const projectName = resolveProjectName(execution.projectId, projectNames);
  return (
    <article
      {...cardOpenProps(openThread, `Open ${card.title}`)}
      className={cn(
        "ab-elevate flex min-w-0 max-w-full items-start gap-3 rounded-lg border border-border/70 bg-card/60 px-3 py-2.5",
        openThread !== null && CLICKABLE_ROW,
        !reducedMotion && "ab-card-enter",
      )}
      style={cardEnterDelayStyle(reducedMotion, enterDelayMs)}
      data-global-card="recent"
      data-source={card.source}
      data-status={card.status}
      data-unattended={card.unattended ? "true" : undefined}
    >
      <Icon name={card.status === "failed" ? "AlertCircle" : card.status === "interrupted" ? "AlertTriangle" : "CircleCheck"} className={cn("mt-0.5 size-4 shrink-0", card.status === "failed" ? "text-destructive" : card.status === "interrupted" ? "text-orange-600 dark:text-orange-400" : "text-emerald-600 dark:text-emerald-400")} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {/* Centered, not baseline: the dot has no text baseline to sit on. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <h3 data-part="recent-title" className="min-w-0 flex-1 truncate text-sm font-medium">{card.title}</h3>
          {card.unattended ? (
            <span
              data-part="unattended-indicator"
              role="img"
              aria-label="Completed: not opened since it finished"
              title="Not opened since it finished"
              className="size-1.5 shrink-0 rounded-full bg-emerald-500"
            />
          ) : null}
          {label !== null ? <span className="shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span> : null}
          {projectName !== null ? <ProjectBadge name={projectName} className="max-w-[8rem]" /> : null}
        </div>
        <p data-part="recent-metadata" className="mt-0.5 min-w-0 max-w-full line-clamp-2 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
          {elapsed !== null ? formatElapsed(elapsed) : card.status}
          {card.model !== null ? (
            <>
              {" · "}
              {/* The agent mark belongs to the model it drove, not to the status glyph. */}
              {card.source !== "redteam" ? (
                <ProviderMark
                  providerId={card.providerId}
                  model={card.model}
                  className="mr-1 inline size-3 align-[-0.125em] text-muted-foreground"
                />
              ) : null}
              <span className="font-mono">{card.model}</span>
            </>
          ) : null}
          <> · {relativeAge(finishedAt, now)}</>
        </p>
        {card.errorPreview !== null || card.outputPreview !== null ? <p data-part="recent-summary" className={cn("mt-1 min-w-0 max-w-full line-clamp-2 text-xs [overflow-wrap:anywhere]", card.errorPreview !== null ? "text-destructive" : "text-muted-foreground")}>{card.errorPreview ?? card.outputPreview}</p> : null}
      </div>
      {/* -mt-1 centres the 28px buttons on the 20px title line. */}
      <div data-part="card-actions" {...stopCardActivation} className="-mt-1 flex max-w-full shrink-0 flex-col gap-1 sm:flex-row">
        {/* Acknowledge a finished run without opening it; the optimistic
            attended state clears the marker, so the button leaves with it. */}
        <ConfirmButton
          visible={card.unattended && card.threadId !== null}
          reducedMotion={reducedMotion}
          title={card.title}
          onConfirm={() => onAttend(card.threadId)}
        />
        {timelineTarget !== null ? <ExecutionTimelineDialog target={timelineTarget} /> : null}
      </div>
    </article>
  );
});

/**
 * Motion: this page comes online the same way the thread panel does (app.css
 * sections 12, 17-18), scaled to what it actually is. The panel is an
 * instrument face with a chassis and a datum line; this is a page, and its
 * one instrument-shaped element is the four-number summary strip. So it takes
 * the header bands, the structural-label descent, and the readout print --
 * and none of the chassis hardware, which would be borrowed costume.
 *
 * Below 768px the strip is a 2x2 block rather than a row of four, so it
 * stops printing across and starts filling along its own diagonal, and every
 * list cascade shortens to roughly what fits above the fold. Both of those
 * live in CSS; the only thing React has to decide here is how many items in a
 * flat list are worth sequencing, which depends on the viewport.
 */
export function GlobalDashboard() {
  const { snapshot, loading, refreshing, error, refetch, dismissAttention, clearDismissedAttentions, markAttended, markAllAttended, connectionState } = useGlobalDashboard();
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport();
  const sidebarThreads = experimental_useSidebarThreads();
  /**
   * `projectId -> name`, real (non-personal) projects only. Cards look
   * their own `projectId` up in here rather than trusting the id alone, so
   * an id the sidebar doesn't know about (a cross-machine execution, or a
   * Redteam/Fleet execution whose id has no counterpart here) quietly
   * resolves to "no badge" instead of a stale or wrong name.
   */
  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of sidebarThreads.projects) {
      if (project.isPersonal) continue;
      map.set(project.id, project.name);
    }
    return map;
  }, [sidebarThreads.projects]);
  // Same rows that show a per-row Confirm button.
  const unconfirmedThreadIds = useMemo(
    () => (snapshot?.recent ?? []).flatMap((execution) => (execution.card.unattended && execution.card.threadId !== null ? [execution.card.threadId] : [])),
    [snapshot],
  );
  const enterDelay = (index: number) => (reducedMotion ? 0 : listEnterDelayMs(index, compact));
  // The departure beat lives on the board rather than on a card, because the
  // beat is the board's: the chosen card claims, everything else recedes.
  const now = Date.now();
  /** Finished rows' clock: steps once a minute (see RecentRow). */
  const minuteNow = Math.floor(now / AGO_STEP_MS) * AGO_STEP_MS;
  const mainRef = useRef<HTMLElement | null>(null);
  /**
   * The Completed tile's click: find the first unattended row inside this
   * page's own scroll container (never `window` -- section 25's comment on
   * the `<main>` element above is the actual scroller) and bring it to the
   * middle of view. The green pulse is added imperatively rather than
   * through React state because it is a one-shot decoration with no bearing
   * on render output; a class toggle plus a forced reflow lets repeat clicks
   * on the same row restart the animation instead of a no-op re-add.
   */
  const handleLocateUnattended = useCallback(() => {
    const root = mainRef.current;
    if (root === null) return;
    const target = root.querySelector<HTMLElement>('[data-global-card="recent"][data-unattended="true"]');
    if (target === null) return;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
    }
    if (!reducedMotion) {
      target.classList.remove("ab-row-locate");
      void target.offsetWidth; // force a reflow so re-adding the class replays the keyframes
      target.classList.add("ab-row-locate");
    }
  }, [reducedMotion]);
  return (
    <main ref={mainRef} className="ab-global-dashboard h-full min-h-0 w-full min-w-0 max-w-full overflow-y-auto bg-background" data-global-dashboard="" data-motion={reducedMotion ? "reduced" : "full"}>
      <div className="mx-auto w-full min-w-0 max-w-6xl p-3 sm:p-5 lg:p-6">
        <header className="flex min-w-0 max-w-full flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className={cn("flex min-w-0 flex-wrap items-center gap-2", !reducedMotion && "ab-boot-chassis")}>
              <Icon name="GridView" className="size-5 text-primary" aria-hidden="true" />
              <h1 className="text-lg font-semibold">Agent Board</h1>
              {snapshot !== null && snapshot.counts.active > 0 ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-primary"><span className={cn("size-1.5 rounded-full bg-primary", !reducedMotion && "ab-live-dot")} aria-hidden="true" />{snapshot.counts.active} live</span> : null}
            </div>
            <p className={cn("mt-1 text-xs text-muted-foreground", !reducedMotion && "ab-boot-trace")}>Global operations across BB and available observability sources.</p>
          </div>
          <PauseAllControl />
        </header>

        {snapshot !== null ? (
          <section aria-label="Operational summary" className={cn("mt-4 grid min-w-0 max-w-full grid-cols-[repeat(2,minmax(0,1fr))] gap-2 sm:grid-cols-[repeat(4,minmax(0,1fr))]", !reducedMotion && "ab-readout-grid")}>
            {(
              [
                ["Active", snapshot.counts.active, "border-l-primary"],
                ["Waiting", snapshot.counts.waiting, "border-l-violet-400"],
                ["Attention", snapshot.counts.attention, "border-l-amber-500"],
                ["Completed", snapshot.counts.unattended, "border-l-emerald-500"],
              ] as const
            ).map(([label, value, accent]) => {
              const tileClassName = cn(
                "ab-elevate min-w-0 rounded-lg border border-border/70 border-l-2 bg-card/50 px-3 py-2 text-left",
                value > 0 ? accent : "border-l-border/70",
                !reducedMotion && "ab-readout-tile",
              );
              const tileBody = (
                <>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
                  <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
                </>
              );
              // Only "Completed" has somewhere to send you, and only when
              // there is at least one: an empty tile has nothing to locate.
              if (label === "Completed" && value > 0) {
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={handleLocateUnattended}
                    aria-label={`Scroll to completed work (${value})`}
                    className={cn(
                      tileClassName,
                      CONTROL_HOVER_TRANSITION,
                      "cursor-pointer hover:border-primary/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    )}
                  >
                    {tileBody}
                  </button>
                );
              }
              return (
                <div key={label} className={tileClassName}>
                  {tileBody}
                </div>
              );
            })}
          </section>
        ) : null}

        {error !== null ? <div role="alert" className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">Could not refresh the global dashboard: {error}</div> : null}
        {loading && snapshot === null ? <div className="grid min-h-64 place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Icon name="Loading" className="size-4 animate-spin" aria-hidden="true" />Loading operations…</span></div> : null}

        {snapshot !== null ? <div className={cn("mt-5 min-w-0 max-w-full space-y-6", !reducedMotion && "ab-dashboard-cascade")}>
          <section aria-labelledby="attention-heading" className="min-w-0 max-w-full">
            <div className={cn("mb-2 flex min-w-0 max-w-full flex-wrap items-center gap-2", !reducedMotion && "ab-col-enter")}><h2 id="attention-heading" className="text-xs font-semibold uppercase tracking-wider">Needs attention</h2>{snapshot.counts.attention > 0 ? <span className="rounded-full bg-amber-500/15 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">{snapshot.counts.attention}</span> : null}
              {snapshot.dismissedCount > 0 ? (
                <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => void clearDismissedAttentions()}>Clear dismissed ({snapshot.dismissedCount})</Button>
              ) : null}
            </div>
            {snapshot.attention.length > 0 ? <div data-global-grid="attention" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-2">{snapshot.attention.map((item, index) => <AttentionCard key={item.id} item={item} now={now} onDismiss={(dismissed) => void dismissAttention(dismissed)} reducedMotion={reducedMotion} enterDelayMs={enterDelay(index)} />)}</div> : <p className="min-w-0 max-w-full rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">{snapshot.dismissedCount > 0 ? "No open items — dismissed conditions stay hidden until they change." : "Nothing currently requires your attention."}</p>}
          </section>

          <section aria-labelledby="active-heading" className="min-w-0 max-w-full">
            <div className={cn("mb-2 flex items-center gap-2", !reducedMotion && "ab-col-enter")}><h2 id="active-heading" className="text-xs font-semibold uppercase tracking-wider">Active work</h2><span className="text-[10px] text-muted-foreground">{snapshot.active.length}</span></div>
            {snapshot.active.length > 0 ? <div data-global-grid="active" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[repeat(2,minmax(0,1fr))]">{snapshot.active.map((execution, index) => <GlobalExecutionCard key={execution.key} execution={execution} reducedMotion={reducedMotion} onAttend={markAttended} enterDelayMs={enterDelay(index)} projectNames={projectNames} />)}</div> : <p className="min-w-0 max-w-full rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">No active executions.</p>}
          </section>

          <section aria-labelledby="recent-heading" className="min-w-0 max-w-full">
            <div className={cn("mb-2 flex items-center gap-2", !reducedMotion && "ab-col-enter")}><h2 id="recent-heading" className="text-xs font-semibold uppercase tracking-wider">Recently completed</h2><span className="text-[10px] text-muted-foreground">{snapshot.recent.length}</span>
              {unconfirmedThreadIds.length > 0 ? (
                <Button variant="ghost" size="sm" className="ml-auto h-6 px-2 text-[10px]" onClick={() => markAllAttended(unconfirmedThreadIds)}>Confirm all ({unconfirmedThreadIds.length})</Button>
              ) : null}
            </div>
            {snapshot.recent.length > 0 ? <div data-global-grid="recent" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-2">{snapshot.recent.map((execution, index) => <RecentRow key={execution.key} execution={execution} now={minuteNow} reducedMotion={reducedMotion} onAttend={markAttended} enterDelayMs={enterDelay(index)} projectNames={projectNames} />)}</div> : <p className="text-sm text-muted-foreground">No recent completions in the bounded window.</p>}
          </section>

          {snapshot.unavailableSources.length > 0 ? <p className="text-[11px] text-muted-foreground">Temporarily unavailable: {snapshot.unavailableSources.map((source) => source === "bb" ? "BB" : source === "ollama-fleet" ? "Ollama Fleet" : "Redteam").join(", ")}. Available sources remain live.</p> : null}
          {snapshot.partial ? <p className="text-[11px] italic text-muted-foreground">The global view is bounded; older or excess executions are not shown.</p> : null}
        </div> : null}
      </div>
    </main>
  );
}
