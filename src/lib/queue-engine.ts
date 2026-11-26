import type { Track } from "@/lib/shadow-data";

/**
 * Deduplicate tracks by id while preserving first-seen order.
 */
function deduplicateTracks(tracks: readonly Track[]): Track[] {
  const seen = new Set<string>();
  const result: Track[] = [];
  for (const track of tracks) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      result.push(track);
    }
  }
  return result;
}

/**
 * Non-mutating Fisher-Yates shuffle.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random,
): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Build a sequential queue starting at `startTrackId`, wrapping around so all tracks in the gate are queued once.
 */
export function buildSequentialQueue(
  tracks: readonly Track[],
  startTrackId: string,
): Track[] {
  const unique = deduplicateTracks(tracks);
  if (unique.length === 0) return [];
  const startIdx = unique.findIndex((t) => t.id === startTrackId);
  if (startIdx === -1) return unique;
  return [...unique.slice(startIdx), ...unique.slice(0, startIdx)];
}

/**
 * Build a shuffled queue. If `startTrackId` exists in `tracks`, it is pinned at index 0 and the rest are shuffled.
 */
export function buildShuffledQueue(
  tracks: readonly Track[],
  startTrackId?: string,
  rng: () => number = Math.random,
): Track[] {
  const unique = deduplicateTracks(tracks);
  if (unique.length === 0) return [];
  if (!startTrackId) {
    return fisherYatesShuffle(unique, rng);
  }
  const startTrack = unique.find((t) => t.id === startTrackId);
  if (!startTrack) {
    return fisherYatesShuffle(unique, rng);
  }
  const rest = unique.filter((t) => t.id !== startTrackId);
  return [startTrack, ...fisherYatesShuffle(rest, rng)];
}

/**
 * Preserve history and currently playing track (`0..currentIndex`), replacing upcoming tracks with `newUpcoming`.
 */
export function reorderUpcomingTracks(
  queue: readonly Track[],
  currentIndex: number,
  newUpcoming: readonly Track[],
): Track[] {
  if (queue.length === 0) return [...newUpcoming];
  const clampedIndex = Math.max(0, Math.min(currentIndex, queue.length - 1));
  const prefix = queue.slice(0, clampedIndex + 1);
  const prefixIds = new Set(prefix.map((t) => t.id));
  const filteredUpcoming = deduplicateTracks(newUpcoming).filter(
    (t) => !prefixIds.has(t.id),
  );
  return [...prefix, ...filteredUpcoming];
}

/**
 * Restore sequential gate order starting from `currentTrack` at index 0.
 */
export function unshuffleQueueKeepingCurrent(
  originalTracks: readonly Track[],
  currentTrack: Track,
): Track[] {
  const unique = deduplicateTracks(originalTracks);
  const idx = unique.findIndex((t) => t.id === currentTrack.id);
  if (idx === -1) {
    return [currentTrack, ...unique];
  }
  return [...unique.slice(idx), ...unique.slice(0, idx)];
}
