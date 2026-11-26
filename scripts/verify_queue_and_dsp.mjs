import assert from "node:assert/strict";
import {
  fisherYatesShuffle,
  buildSequentialQueue,
  buildShuffledQueue,
  reorderUpcomingTracks,
  unshuffleQueueKeepingCurrent,
} from "../src/lib/queue-engine.ts";
import {
  computeEffectiveDspParams,
  makeOverdriveCurve,
} from "../src/lib/dsp-engine.ts";

function makeSeededRng(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const bossTracks = [
  { id: "b1", index: "01", title: "Boss 1", duration: "2:00" },
  { id: "b2", index: "02", title: "Boss 2", duration: "2:10" },
  { id: "b3", index: "03", title: "Boss 3", duration: "2:20" },
  { id: "b4", index: "04", title: "Boss 4", duration: "2:30" },
  { id: "b5", index: "05", title: "Boss 5", duration: "2:40" },
];

const otherGateTracks = [
  { id: "o1", index: "01", title: "Other 1", duration: "1:50" },
  { id: "o2", index: "02", title: "Other 2", duration: "1:55" },
];

// 1. fisherYatesShuffle: non-mutating & preserves elements
const origCopy = [...bossTracks];
const shuffled = fisherYatesShuffle(bossTracks, makeSeededRng(123));
assert.deepEqual(bossTracks, origCopy, "fisherYatesShuffle must not mutate input");
assert.equal(shuffled.length, bossTracks.length, "shuffled length must match");
assert.deepEqual(
  shuffled.map((t) => t.id).sort(),
  bossTracks.map((t) => t.id).sort(),
  "shuffled items must match original set",
);
console.log("PASS: fisherYatesShuffle non-mutating & preserves elements");

// 2. buildSequentialQueue: wraps around from startTrackId
const seq = buildSequentialQueue(bossTracks, "b3");
assert.deepEqual(
  seq.map((t) => t.id),
  ["b3", "b4", "b5", "b1", "b2"],
  "buildSequentialQueue must start at b3 and wrap around",
);
console.log("PASS: buildSequentialQueue wraps around from startTrackId");

// 3. buildShuffledQueue: pins startTrackId at 0 & zero cross-gate leakage
const shufPinned = buildShuffledQueue(bossTracks, "b4", makeSeededRng(99));
assert.equal(shufPinned[0].id, "b4", "startTrackId must be pinned at index 0");
assert.equal(shufPinned.length, bossTracks.length, "length must match gate");
for (const t of shufPinned) {
  assert.ok(
    !otherGateTracks.some((o) => o.id === t.id),
    "no cross-gate leakage allowed",
  );
}
console.log("PASS: buildShuffledQueue pins startTrackId & zero cross-gate leakage");

// 4. reorderUpcomingTracks: preserves 0..currentIndex & replaces upcoming
const reordered = reorderUpcomingTracks(seq, 1, [seq[4], seq[2], seq[3]]);
assert.deepEqual(
  reordered.map((t) => t.id),
  ["b3", "b4", "b2", "b5", "b1"],
  "reorderUpcomingTracks must preserve prefix 0..1 and update upcoming",
);
console.log("PASS: reorderUpcomingTracks preserves prefix & updates upcoming");

// 5. unshuffleQueueKeepingCurrent: restores sequential order keeping current at 0
const unshuffled = unshuffleQueueKeepingCurrent(bossTracks, bossTracks[2]);
assert.deepEqual(
  unshuffled.map((t) => t.id),
  ["b3", "b4", "b5", "b1", "b2"],
  "unshuffleQueueKeepingCurrent must restore sequential order from currentTrack",
);
console.log("PASS: unshuffleQueueKeepingCurrent restores sequential order");

console.log("ALL QUEUE ENGINE TESTS PASSED");

// 6. computeEffectiveDspParams: reverbEnabled=false MUST yield reverbWet=0 even when reverbDepth=35 & dspEnabled=true
const dspNoReverb = computeEffectiveDspParams({
  dspEnabled: true,
  mobileAudioMode: false,
  monarchMode: false,
  bassGain: 12,
  midGain: -3,
  trebleGain: 8,
  overdriveGain: 4,
  reverbEnabled: false,
  reverbDepth: 35,
});
assert.equal(dspNoReverb.active, true);
assert.equal(dspNoReverb.reverbWet, 0, "reverbWet must be 0 when reverbEnabled is false");
assert.equal(dspNoReverb.bassDb, 12);
assert.equal(dspNoReverb.trebleDb, 8);
assert.ok(dspNoReverb.preDriveGain > 1, "preDriveGain should boost when drive > 0");
console.log("PASS: computeEffectiveDspParams gates reverbWet strictly on reverbEnabled");

// 7. computeEffectiveDspParams: mobileAudioMode=true zeroes all DSP
const dspBypassed = computeEffectiveDspParams({
  dspEnabled: true,
  mobileAudioMode: true,
  monarchMode: true,
  bassGain: 15,
  midGain: 5,
  trebleGain: 15,
  overdriveGain: 10,
  reverbEnabled: true,
  reverbDepth: 100,
});
assert.equal(dspBypassed.active, false);
assert.equal(dspBypassed.bassDb, 0);
assert.equal(dspBypassed.reverbWet, 0);
console.log("PASS: computeEffectiveDspParams zeroes all DSP when mobileAudioMode=true");

// 8. makeOverdriveCurve: linear at 0, non-linear saturation at 5
const linearCurve = makeOverdriveCurve(0, 101);
assert.ok(Math.abs(linearCurve[0] + 1) < 1e-6);
assert.ok(Math.abs(linearCurve[50] - 0) < 1e-6);
assert.ok(Math.abs(linearCurve[100] - 1) < 1e-6);

const driveCurve = makeOverdriveCurve(5, 101);
// At x = 0.5 (index 75), soft-clipping pushes output well above 0.5
assert.ok(driveCurve[75] > 0.8, `Expected driveCurve[75] > 0.8, got ${driveCurve[75]}`);
console.log("PASS: makeOverdriveCurve linear at 0 & soft-clipping at drive=5");

console.log("ALL QUEUE & DSP UNIT TESTS PASSED");
