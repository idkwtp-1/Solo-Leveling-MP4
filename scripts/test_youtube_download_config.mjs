import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const server = readFileSync(new URL("../backend/server.js", import.meta.url), "utf8");
const bulkDownloader = readFileSync(
  new URL("../backend/download_and_sync_all.js", import.meta.url),
  "utf8",
);
const downloadRoute = server.slice(
  server.indexOf('app.post("/api/youtube/download"'),
  server.indexOf("// Assignments endpoints"),
);

assert.ok(downloadRoute.includes('"-f"'), "download route must select audio formats");
assert.ok(
  !downloadRoute.includes("youtube:player_client="),
  "download route must let yt-dlp choose working default clients",
);
assert.ok(
  !bulkDownloader.includes("youtube:player_client="),
  "bulk downloader must let yt-dlp choose working default clients",
);
assert.ok(
  downloadRoute.includes("stderrData.trim()"),
  "download failures must retain yt-dlp's actionable stderr details",
);
assert.ok(
  server.includes('process.env.SHADOWPLAYER_DISABLE_GIT_SYNC === "1"'),
  "local verification must be able to suppress automatic repository pushes",
);

console.log("YouTube download configuration regression check passed.");
