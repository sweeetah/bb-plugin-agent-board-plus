import { useEffect, useId, useRef, useState } from "react";
import type { BoardCard } from "@/contract/rpc";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { emitGalaxyFocus } from "@/lib/galaxy-bridge";
import { cn } from "@/lib/utils";

export function GalaxySignalButton({
  executionKey,
  card,
  projectId,
  compact = false,
}: {
  executionKey: string;
  card: BoardCard;
  projectId: string | null;
  compact?: boolean;
}) {
  const [sent, setSent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const descriptionId = useId();

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  const emit = () => {
    emitGalaxyFocus({
      executionKey,
      threadId: card.threadId,
      projectId,
      source: card.source,
      status: card.status,
      title: card.title,
      model: card.model,
      kind: card.kind,
    });
    setSent(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSent(false), 1100);
  };

  return (
    <span title="Broadcast safe execution metadata to bb-agent-board:galaxy-focus">
      <Button
        variant="ghost"
        size="sm"
        className={cn(compact ? "h-5 px-1.5 text-[9px]" : "h-7 px-2 text-[10px]", sent && "text-primary")}
        onClick={emit}
        aria-label={`Send ${card.title} to the BB Galaxy bridge`}
        aria-describedby={descriptionId}
      >
        <Icon name="Workflow" className={cn("mr-1 size-3", sent && "ab-galaxy-ping")} aria-hidden="true" />
        {sent ? "Sent" : "Galaxy"}
      </Button>
      <span id={descriptionId} className="sr-only">
        Broadcasts safe execution metadata via bb-agent-board:galaxy-focus
      </span>
    </span>
  );
}
