import { useState } from "react";
import { type Gate, type Track } from "@/lib/shadow-data";
import { isNativeAndroid } from "@/lib/storage/nativeLibrary";
import { TrackList } from "./TrackList";
import { QueueList } from "./QueueList";

type Props = {
  gate: Gate;
  gates: Gate[];
  allSongsGate?: Gate;
  activeId: string | null;
  onPlay: (t: Track) => void;
  onPickGate: (g: Gate) => void;
  isOffline?: boolean;
  cachedTrackIds?: Set<string>;
  queue?: Track[];
  currentIndex?: number;
  sourceName?: string;
  isShuffled?: boolean;
  onSelectIndex?: (index: number) => void;
  onReorderUpcoming?: (newUpcoming: Track[]) => void;
  onRemoveFromQueue?: (index: number) => void;
};

export function SidebarQueue({
  gate,
  gates,
  allSongsGate,
  activeId,
  onPlay,
  onPickGate,
  isOffline = false,
  cachedTrackIds = new Set(),
  queue = [],
  currentIndex = 0,
  sourceName = "",
  isShuffled = false,
  onSelectIndex,
  onReorderUpcoming,
  onRemoveFromQueue,
}: Props) {
  const [tab, setTab] = useState<"up_next" | "gates">("up_next");
  const queueGates = allSongsGate ? [allSongsGate, ...gates] : gates;
  const hasLiveQueue = queue.length > 0 && onSelectIndex && onReorderUpcoming;

  return (
    <aside className="panel-clip neon-border bg-surface/60 backdrop-blur p-4 h-full overflow-y-auto">
      <div className="flex items-center justify-between mb-3 gap-2">
        <span className="font-mono text-[10px] text-primary tracking-[0.25em]">
          {tab === "up_next" ? "QUEUE // UP NEXT" : "QUEUE // GATES"}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("up_next")}
            className={`font-mono text-[9px] px-2 py-0.5 border rounded-xs cursor-pointer transition-colors ${
              tab === "up_next"
                ? "border-primary text-primary bg-primary/10"
                : "border-border/50 text-muted-foreground hover:text-foreground"
            }`}
          >
            UP NEXT
          </button>
          <button
            type="button"
            onClick={() => setTab("gates")}
            className={`font-mono text-[9px] px-2 py-0.5 border rounded-xs cursor-pointer transition-colors ${
              tab === "gates"
                ? "border-primary text-primary bg-primary/10"
                : "border-border/50 text-muted-foreground hover:text-foreground"
            }`}
          >
            GATES
          </button>
        </div>
      </div>

      {tab === "up_next" && hasLiveQueue ? (
        <QueueList
          queue={queue}
          currentIndex={currentIndex}
          sourceName={sourceName || gate.name}
          isShuffled={isShuffled}
          onSelectIndex={onSelectIndex}
          onReorderUpcoming={onReorderUpcoming}
          onRemoveFromQueue={onRemoveFromQueue}
        />
      ) : (
        <>
          <div className="flex gap-1 mb-4 overflow-x-auto -mx-1 px-1 pb-1">
            {queueGates.map((g) => {
              const hasCached = g.tracks.some((t) => cachedTrackIds.has(t.id));
              const isGateDisabled = !isNativeAndroid() && isOffline && !hasCached;

              return (
                <button
                  key={g.id}
                  onClick={() => !isGateDisabled && onPickGate(g)}
                  disabled={isGateDisabled}
                  className={`tap-press shrink-0 font-mono text-[10px] px-2 py-1 border cursor-pointer ${
                    g.id === gate.id
                      ? "border-primary text-primary"
                      : "border-border text-muted-foreground hover:border-shadow"
                  } ${isGateDisabled ? "opacity-25 cursor-not-allowed pointer-events-none" : ""}`}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
          <TrackList
            gate={gate}
            activeId={activeId}
            onPlay={onPlay}
            compact
            isOffline={isOffline}
            cachedTrackIds={cachedTrackIds}
          />
        </>
      )}
    </aside>
  );
}
