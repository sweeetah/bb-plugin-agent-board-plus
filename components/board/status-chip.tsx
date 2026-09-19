// bb-plugin-agent-board — status chip used on every card.
//
// Dual-encoded (color + glyph, never color alone) so status scans at a
// glance and stays legible for colorblind users. On a genuine status change
// it plays one confirming settle pulse (~320ms, small overshoot) using
// `currentColor`, so the ring always matches whatever semantic color the
// chip is already showing -- one shared "state changed" language reused
// everywhere, disabled under reduced motion.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { BoardCardStatus } from "@/contract/rpc";
import { Icon, type IconName } from "@/components/ui/icon";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";

const STATUS_STYLE: Record<BoardCardStatus, string> = {
  queued: "bg-muted text-muted-foreground border-border",
  starting: "bg-muted text-muted-foreground border-border",
  running: "bg-primary/10 text-primary border-primary/30",
  waiting: "bg-violet-400/10 text-violet-500 dark:text-violet-300 border-violet-400/30",
  completed: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  failed: "bg-destructive/10 text-destructive border-destructive/30",
  interrupted: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/30",
  skipped: "bg-muted text-muted-foreground border-border",
};

const STATUS_LABEL: Record<BoardCardStatus, string> = {
  queued: "Queued",
  starting: "Starting",
  running: "Running",
  waiting: "Waiting",
  completed: "Done",
  failed: "Failed",
  interrupted: "Interrupted",
  skipped: "Skipped",
};

const STATUS_ICON: Record<BoardCardStatus, IconName> = {
  queued: "Circle",
  starting: "Loading",
  running: "Zap",
  waiting: "Info",
  completed: "CircleCheck",
  failed: "AlertCircle",
  interrupted: "AlertTriangle",
  skipped: "MoreHorizontal",
};

/** Settle-pulse lifetime in ms (matches app.css --ab-smooth). */
const SETTLE_MS = 320;

export function StatusChip({
  status,
  className,
}: {
  status: BoardCardStatus;
  className?: string;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const previousStatus = useRef(status);
  const [settling, setSettling] = useState(false);

  useEffect(() => {
    if (previousStatus.current === status) return;
    previousStatus.current = status;
    if (reducedMotion) return;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [status, reducedMotion]);

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        STATUS_STYLE[status],
        settling && "ab-chip-settle",
        className,
      )}
    >
      <Icon
        name={STATUS_ICON[status]}
        className={cn("size-2.5 shrink-0", status === "running" && !reducedMotion && "animate-pulse")}
        aria-hidden="true"
      />
      {STATUS_LABEL[status]}
    </span>
  );
}