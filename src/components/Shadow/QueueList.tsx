import { Reorder, useDragControls } from "framer-motion";
import { GripVertical, Play, ArrowUpToLine, X } from "lucide-react";
import { ARTIST, type Track } from "@/lib/shadow-data";
import { cn } from "@/lib/utils";

type QueueRowProps = {
  track: Track;
  positionLabel: string;
  onSelect: () => void;
  onMoveToTop?: () => void;
  onRemove?: () => void;
};

function QueueRow({
  track,
  positionLabel,
  onSelect,
  onMoveToTop,
  onRemove,
}: QueueRowProps) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      value={track}
      dragListener={false}
      dragControls={dragControls}
      data-vaul-no-drag
      className="group flex items-center gap-1.5 sm:gap-2 px-2 py-1.5 bg-background/45 hover:bg-primary/5 border border-border/25 rounded-sm select-none transition-colors"
    >
      <button
        type="button"
        aria-label={`Drag to reorder ${track.title}`}
        data-vaul-no-drag
        onPointerDown={(e) => {
          e.preventDefault();
          dragControls.start(e);
        }}
        className="touch-none cursor-grab active:cursor-grabbing p-1.5 min-h-[36px] min-w-[32px] grid place-items-center text-muted-foreground hover:text-primary shrink-0"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onSelect}
        className="flex-1 flex items-center gap-2 text-left min-w-0 min-h-[36px] cursor-pointer tap-press"
      >
        <span className="font-mono text-[10px] text-muted-foreground w-5 shrink-0">
          {positionLabel}
        </span>
        <div className="flex-1 min-w-0 pr-1">
          <div className="font-display font-semibold truncate text-xs text-foreground group-hover:text-primary transition-colors">
            {track.title}
          </div>
          <div className="font-mono text-[9px] text-muted-foreground truncate">
            {ARTIST} • {track.duration}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-1 shrink-0">
        {onMoveToTop && (
          <button
            type="button"
            onClick={onMoveToTop}
            title="Play next"
            aria-label={`Play ${track.title} next`}
            className="p-1.5 min-h-[32px] min-w-[32px] grid place-items-center text-muted-foreground hover:text-primary rounded-xs border border-transparent hover:border-primary/40 transition-colors cursor-pointer"
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            title="Remove from queue"
            aria-label={`Remove ${track.title} from queue`}
            className="p-1.5 min-h-[32px] min-w-[32px] grid place-items-center text-muted-foreground hover:text-red-400 rounded-xs border border-transparent hover:border-red-500/40 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </Reorder.Item>
  );
}

type Props = {
  queue: Track[];
  currentIndex: number;
  sourceName: string;
  isShuffled: boolean;
  onSelectIndex: (index: number) => void;
  onReorderUpcoming: (newUpcoming: Track[]) => void;
  onRemoveFromQueue?: (index: number) => void;
};

export function QueueList({
  queue,
  currentIndex,
  sourceName,
  isShuffled,
  onSelectIndex,
  onReorderUpcoming,
  onRemoveFromQueue,
}: Props) {
  const currentTrack = queue[currentIndex] ?? null;
  const upcoming = currentTrack ? queue.slice(currentIndex + 1) : queue;

  if (queue.length === 0) {
    return (
      <div className="border border-border/20 bg-background/30 rounded-sm px-4 py-8 text-center">
        <div className="font-mono text-[10px] text-muted-foreground tracking-[0.25em]">
          // QUEUE EMPTY
        </div>
        <div className="font-mono text-[9px] text-border mt-2 tracking-[0.15em]">
          SELECT A TRACK OR SHUFFLE A GATE TO POPULATE
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header badge */}
      <div className="flex items-center justify-between border-b border-border/40 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-xs tracking-wider font-semibold text-foreground truncate">
            {sourceName || "SYSTEM QUEUE"}
          </span>
          <span
            className={cn(
              "font-mono text-[9px] px-1.5 py-0.5 border rounded-xs shrink-0",
              isShuffled
                ? "border-primary/50 text-primary bg-primary/10"
                : "border-border/50 text-muted-foreground",
            )}
          >
            {isShuffled ? "SHUFFLED" : "ORDER"}
          </span>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground shrink-0">
          {upcoming.length} NEXT
        </span>
      </div>

      {/* NOW PLAYING */}
      {currentTrack && (
        <div className="space-y-1.5">
          <div className="font-mono text-[9px] text-primary tracking-[0.25em]">
            NOW PLAYING
          </div>
          <div className="flex items-center gap-2.5 px-3 py-2 bg-primary/10 border border-primary/50 rounded-sm shadow-[0_0_12px_oklch(0.82_0.16_220/0.2)]">
            <Play className="h-3.5 w-3.5 text-primary shrink-0" fill="currentColor" />
            <div className="flex-1 min-w-0">
              <div className="font-display text-xs sm:text-sm font-bold text-foreground truncate text-glow-purple">
                {currentTrack.title}
              </div>
              <div className="font-mono text-[9px] text-muted-foreground truncate">
                {ARTIST} • {currentTrack.duration}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NEXT UP (Hold & Drag Reorderable) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[9px] text-muted-foreground tracking-[0.25em]">
            NEXT UP // HOLD ≡ TO REORDER
          </span>
        </div>
        {upcoming.length === 0 ? (
          <div className="border border-border/20 bg-background/30 rounded-sm px-3 py-4 text-center font-mono text-[10px] text-muted-foreground">
            // END OF QUEUE
          </div>
        ) : (
          <Reorder.Group
            axis="y"
            values={upcoming}
            onReorder={onReorderUpcoming}
            data-vaul-no-drag
            className="space-y-1.5"
          >
            {upcoming.map((track, idx) => {
              const absoluteIdx = currentIndex + 1 + idx;
              return (
                <QueueRow
                  key={track.id}
                  track={track}
                  positionLabel={String(idx + 1).padStart(2, "0")}
                  onSelect={() => onSelectIndex(absoluteIdx)}
                  onMoveToTop={
                    idx > 0
                      ? () => {
                          const next = [
                            track,
                            ...upcoming.slice(0, idx),
                            ...upcoming.slice(idx + 1),
                          ];
                          onReorderUpcoming(next);
                        }
                      : undefined
                  }
                  onRemove={
                    onRemoveFromQueue
                      ? () => onRemoveFromQueue(absoluteIdx)
                      : undefined
                  }
                />
              );
            })}
          </Reorder.Group>
        )}
      </div>
    </div>
  );
}
