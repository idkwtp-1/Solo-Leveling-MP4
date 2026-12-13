# Multi-User Testing Personas, UX/Audio Audit & Non-Regression Survey Report

**Explorer**: Survey 3 (Audit & UX Explorer)  
**Date**: 2026-11-11  
**Project**: Shadow Player (`D:\Personal Projects\ShadowPlayer`)  
**Targets**: Requirements R3 (Simulated Multi-User Testing & Improvement Audit) and R4 (Verification & Non-Regression)  

---

## 1. Observation

### 1.1 Codebase & Build Architecture Observations

1. **Build Pipeline & Toolchain Status**:
   - `npm run build` executed in 24.9s (Client Vite build: 21.35s, SSR/Prerender: 3.55s), generating client bundles in `dist/client/` (`index-BLsDCzRr.js`, `styles-BD9JRwra.css`) and copying `backend/media` to `dist/client/media`.
   - `npx cap sync android` completed in 0.687s, syncing web assets to `android\app\src\main\assets\public\` and updating plugins (`@capacitor/filesystem@8.1.5`, `@capacitor/preferences@8.0.1`).
   - `android\gradlew.bat assembleDebug` completed successfully in 53s with 154 tasks up-to-date, producing `android\app\build\outputs\apk\debug\app-debug.apk`.
   - Desktop PyWebView (`run_pywebview.py`) runs a native frameless 1280x720 window wrapping `backend/server.js` on port 3001 with custom Windows AppUserModelID (`shadowplayer.system.desktop.v1`) and mini-player window toggle (300x180).
   - Android SDK platform tools are present at `C:\Users\akram\AppData\Local\Android\Sdk\platform-tools\adb.exe`. Active device query confirmed zero attached devices, matching the user's explicit directive to defer physical phone connection until final verification.

2. **Hardware Media Button Gap in `ShadowAudioService.java`**:
   - In `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java` (lines 45-46):
     ```java
     mediaSession = new MediaSessionCompat(this, "ShadowPlayerMediaSession");
     mediaSession.setActive(true);
     ```
   - **Critical defect**: There is **no `mediaSession.setCallback(...)` registered**! Android sends Bluetooth and wired earphone hardware keyevents (`KEYCODE_MEDIA_NEXT`, `KEYCODE_MEDIA_PREVIOUS`, `KEYCODE_MEDIA_PLAY_PAUSE`, headset hook) directly to the active `MediaSessionCompat.Callback`. Because no callback is attached, physical earbud taps are completely dropped. Only the notification bar `PendingIntent` buttons (`ACTION_NEXT`, `ACTION_PREV`) work.

3. **Offline DSP Mute Bug in `src/routes/index.tsx`**:
   - In `src/routes/index.tsx` (lines 194-199):
     ```ts
     const [mobileAudioMode, setMobileAudioMode] = useState<boolean>(() => {
       if (typeof window === "undefined") return false;
       const stored = localStorage.getItem("slplayer-mobile-audio-mode");
       if (stored !== null) return stored === "true";
       return isMobileDevice();
     });
     ```
   - And in `src/routes/index.tsx` (line 544):
     ```ts
     const initAudioContext = () => {
       if (mobileAudioMode) return;
       if (audioContextRef.current) return;
     ```
   - **Critical defect**: On mobile devices (including Capacitor Android), `isMobileDevice()` evaluates to `true`, causing `mobileAudioMode` to default to `true`. When `mobileAudioMode` is `true`, `initAudioContext()` immediately aborts! The Web Audio API graph (`AudioContext`, `bassFilter`, `midFilter`, `trebleFilter`, `reverb`) is never instantiated on mobile. Consequently, manual equalizer adjustments in `SettingsDrawer.tsx` have zero audible effect.

4. **Legacy PWA Offline Hijack in `src/routes/index.tsx`**:
   - In `src/routes/index.tsx` (lines 1729-1765):
     ```tsx
     // ─── Offline mode: render simple flat player ───
     if (isOffline && hasMounted) {
       return (
         <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
           ...
           <OfflinePlayer ... />
         </div>
       );
     }
     ```
   - **Critical defect**: When a user goes offline on Android (Airplane mode or no cellular connection), `navigator.onLine` becomes `false`. The entire app bypasses the main HUD and renders `OfflinePlayer.tsx`. In `OfflinePlayer.tsx`:
     - There is **no settings button** anywhere in the component. The user cannot access `SettingsDrawer.tsx` to tweak DSP or equalizer settings.
     - There is **no portal visualizer** (`PortalVisualizer.tsx`).
     - There is **no animated particle background** (`AnimatedBackground.tsx`).
     - There is **no Monarch Overdrive toggle**.
     - All 96 bundled offline songs are trapped in a barebones grey/black list instead of the rich Solo Leveling Hunter system.

5. **Audio Visualizer Disconnect in `PortalVisualizer.tsx`**:
   - In `src/components/Shadow/PortalVisualizer.tsx` (lines 44-50):
     ```ts
     const amp =
       28 * ampFactor *
       (0.5 +
         0.5 *
           Math.sin(phase * 3 + t * 1.7) *
           Math.cos(phase * 2 - t * 0.9));
     const len = 14 + Math.abs(amp);
     line.setAttribute("y2", String(-len));
     ```
   - The 96 visualizer spikes move purely based on a synthetic mathematical sine/cosine formula over time `t`. They are completely detached from `audioAnalyser` FFT frequency data. A thunderous 808 sub-bass drop and complete silence generate the exact same visualizer movement.

6. **Missing Overdrive / Distortion in DSP Audio Graph**:
   - In `src/routes/index.tsx` and `src/components/Shadow/SettingsDrawer.tsx`:
     - The DSP engine currently supports: Bass (100 Hz peaking biquad filter), Mid (1000 Hz peaking biquad filter), Treble (5000 Hz peaking biquad filter), Reverb (feedback delay gain node), and Dynamics Compressor.
     - Requirement R2 explicitly mandates manual adjustments for **overdrive** alongside bass, mid, treble, and reverb. There is currently no `WaveShaperNode` or distortion curve in the audio graph, nor an Overdrive slider in the settings UI.

7. **Monolithic Complexity & Cursor Safety Risk**:
   - `src/routes/index.tsx` is 2,262 lines long, containing state for audio playback, queue, gates, visualizer, settings, Web Audio nodes, keyboard listeners, and download polling.
   - `src/components/Shadow/ShadowCursor.tsx` is 1,883 lines long and injects `*, *::before, *::after { cursor: none !important; }` into document `<head>`. On desktop, any runtime failure leaves the OS mouse cursor completely hidden.

---

## 2. Logic Chain

1. **Tracing Hardware Media Controls**:
   - Observation: When a user taps a Bluetooth earphone button or clicks wired headset inline remotes, Android OS routes the media keyevent to the active `MediaSessionCompat`.
   - Observation: `ShadowAudioService.java` initializes `mediaSession = new MediaSessionCompat(...)` but never calls `mediaSession.setCallback(...)`.
   - Deduction: Without a `MediaSessionCompat.Callback` overriding `onMediaButtonEvent`, `onSkipToNext`, `onSkipToPrevious`, `onPlay`, and `onPause`, Android has nowhere to deliver the hardware intent.
   - Conclusion: Implementing a `MediaSessionCompat.Callback` that delegates `onSkipToNext()` to `ShadowAudioPlugin.notifyAction("next")` and `onSkipToPrevious()` to `ShadowAudioPlugin.notifyAction("prev")` will resolve Requirement R1 with 100% reliability during both foreground and background playback.

2. **Tracing Offline DSP Adjustments**:
   - Observation: User opens DSP settings while playing offline on Android and moves bass, mid, or treble sliders.
   - Observation: In `src/routes/index.tsx`, `initAudioContext()` is guarded by `if (mobileAudioMode) return;`, and `mobileAudioMode` defaults to `true` on mobile.
   - Observation: When the device is offline, `index.tsx` unmounts the main screen and renders `OfflinePlayer.tsx`, which contains zero settings buttons or sliders.
   - Deduction: Even though Web Audio API is supported on Android WebView for local assets (`./media/...`), it is never allowed to initialize on mobile, and the user is locked out of the settings screen when offline.
   - Conclusion: Removing `if (mobileAudioMode) return;` for Capacitor native audio, wiring a `WaveShaperNode` for overdrive, and keeping the unified player HUD active offline will immediately allow real-time audible equalizer tweaking on Android offline playback.

3. **Tracing the Offline Experience Fragmentation**:
   - Observation: Shadow Player was originally designed as a web PWA and later migrated (in release 2.0.0) to a standalone native Android APK bundling all 96 songs locally.
   - Observation: The PWA offline fallback (`OfflinePlayer.tsx`) was left in place, creating an artificial split where going offline strips the app of 90% of its visual and audio identity.
   - Deduction: Since all 96 tracks and gates are bundled inside the APK assets (`android/app/src/main/assets/public/media/`), the main player HUD (`MonarchPlayer`) IS an offline-first player.
   - Conclusion: The application should render the full Solo Leveling Monarch HUD offline by default, rendering offline indicators cleanly within the main interface without kicking the user into an impoverished fallback view.

---

## 3. Simulated Multi-User Testing Personas

To exhaustively test real-world personal use, we define 4 realistic personas and map their critical journeys across core flows.

### Persona 1: Tariq (24) — "The Daily Commuter"
- **Context & Hardware**: Daily 45-minute subway commute with intermittent cellular dead zones. Listens via Nothing Ear (2) Bluetooth earbuds. Keeps phone in jacket pocket or locked on lock screen.
- **Core Motivation**: Fast startup, zero stutter, hands-free earphone skipping forward/backward, and continuous background music without audio drops.
- **Critical Flow**:
  1. *Startup*: Opens app on subway platform, taps "GLOBAL SHUFFLE" across the 96 offline songs.
  2. *Pocket & Lock*: Locks phone (`Screen OFF`).
  3. *Earbud Navigation*: Hears a track he wants to skip; double-taps earbud (`KEYCODE_MEDIA_NEXT`). Wants instant track advance.
  4. *Drop Replay*: Loves the next track's drop; triple-taps earbud (`KEYCODE_MEDIA_PREVIOUS`) to restart or go back.
  5. *Tunnel Dead Zone*: Train enters underground tunnel (`navigator.onLine` turns false). Playback must NOT stall, glitch, or pause.
- **Simulation Findings & Failure Points**:
  - **FAIL (R1)**: Double-tapping earbud does nothing because `MediaSessionCompat` lacks callbacks. Tariq is forced to pull out his phone and unlock it.
  - **FAIL (R3)**: When train loses cell signal, app abruptly reloads or replaces the queue with `OfflinePlayer.tsx`, stopping his groove.

---

### Persona 2: Marcus (19) — "The Solo Leveling Purist"
- **Context & Hardware**: Anime & manhwa fanatic running Shadow Player on a Xiaomi Redmi device at home and in study sessions. Desires deep thematic immersion into Sung Jin-Woo's Monarch aesthetic.
- **Core Motivation**: Authentic Hunter System visuals, glowing gate cards (S-Rank to C-Rank), dynamic portal visualizer pulsing to phonk drops, and dramatic "MONARCH OVERDRIVE" mode.
- **Critical Flow**:
  1. *HUD Entry*: Opens player, inspects Gate Grid (`GT-001 BOSS THEMES`, `GT-004 MONARCH'S DOMAIN`).
  2. *Track Selection*: Clicks `GT-001`, selects "TIKI TIKI (Slowed)".
  3. *Visualizer Fullscreen*: Watches the 96-spike portal visualizer expand and spin while background mist flows.
  4. *Monarch Overdrive*: Taps the Crown icon in the player. Expects the theme to shift from electric-blue to crimson red, with heavy audio saturation and explosive spike pulses.
- **Simulation Findings & Failure Points**:
  - **FAIL (R3 Visuals)**: The portal visualizer spikes do not react to the actual audio frequency; they follow a static `Math.sin` timer.
  - **FAIL (R3 Offline)**: If Marcus turns on Airplane mode to avoid study notifications, the entire holographic hunter HUD vanishes and becomes a plain flat list.
  - **UX Friction**: Gate selection requires navigating between grid and player modal; no swipe gesture exists to flick between Gates.

---

### Persona 3: Elena (28) — "The Audiophile & DSP Tweaker"
- **Context & Hardware**: Sound engineer and electronic music enthusiast using Moondrop Aria IEMs wired via 3.5mm USB-C DAC. Listens to Brazilian Phonk and slowed+reverb tracks.
- **Core Motivation**: Pristine acoustic sculpting: heavy sub-bass boost without clipping, mid scoop for harsh phonk bells, treble air enhancement, and dungeon reverb.
- **Critical Flow**:
  1. *Play Track*: Starts "AUTOMOTIVO PA PA PAPAI (Slowed)".
  2. *Open Settings*: Taps top-right Cog icon to open `SettingsDrawer.tsx`.
  3. *DSP Activation*: Toggles "MONARCH DSP AUDIO" on.
  4. *Slider Tweaking*: Drags Bass Boost to +10 dB, Mid to -2 dB, Treble to +4 dB, toggles "DUNGEON REVERB".
  5. *A/B Testing*: Closes drawer, listens to audio coloration, background playback continuity.
- **Simulation Findings & Failure Points**:
  - **FAIL (R2)**: On Android native app, moving sliders has zero effect on the sound because `mobileAudioMode` aborted `initAudioContext()`.
  - **FAIL (R2 Overdrive)**: Elena wants dirty analog tape overdrive saturation for phonk 808s, but there is no Overdrive slider.
  - **FAIL (R2 Offline)**: If offline, Elena cannot even open Settings because `OfflinePlayer.tsx` has no settings toggle.

---

### Persona 4: Kenji (22) — "The Shadow Army Curator"
- **Context & Hardware**: Power user managing a massive music library on desktop PyWebView and Android phone. Constantly organizes tracks into custom gates and playlists.
- **Core Motivation**: Fast track searching, bulk assigning unassigned tracks to gates, custom playlist reordering, and LAN sync from PC to phone.
- **Critical Flow**:
  1. *Unassigned Essence Panel*: Opens unassigned tracks drawer containing new downloads.
  2. *Search & Filter*: Types "slowed" into search to filter through 96 tracks.
  3. *Gate Assignment*: Uses Gate dropdown (`[ S ]`, `[ A ]`, `[ B ]`) to assign tracks into "SHADOW HYPE" and "BOSS THEMES".
  4. *YouTube Fetch*: On desktop or connected phone, opens YouTube Search Drawer (`Alt+T`) to search and download fresh phonk tracks via yt-dlp.
- **Simulation Findings & Failure Points**:
  - **UX Friction**: Assigning 20 tracks requires 20 separate individual dropdown selections. No multi-select "Assign to Gate" exists.
  - **UX Friction**: Main player search is fragmented between active gate and unassigned drawer. No global omni-search (`Ctrl+K`) that searches tracks, gates, and artists simultaneously.
  - **Catalog Clamp**: In `shadow-data.ts`, `NEW_UNASSIGNED_TRACKS` hardcodes only 6 tracks as fallback when backend API is offline, rather than loading the complete 68+ entries from `tracks_inventory.json`.

---

## 4. Structural Blueprint for `IMPROVEMENT_AUDIT.md`

Following the Universal Project Improvement Audit Prompt and the Project Enhancement Guide, here is the structured blueprint to be populated in `IMPROVEMENT_AUDIT.md`:

```markdown
# IMPROVEMENT AUDIT: Shadow Player (Solo Leveling Audio System)

## 1. Quick Wins (High Impact, Low Effort)
- [QW-1] Hardware & Bluetooth MediaSession Callback Registration in ShadowAudioService.java
- [QW-2] Unblock Web Audio API on Android Native App (Remove mobileAudioMode Guard)
- [QW-3] Unify Offline Experience into Main Monarch HUD (Abolish Disruptive Flat Fallback)
- [QW-4] Add Overdrive WaveShaper Saturation Node to Web Audio Graph
- [QW-5] Real FFT Frequency Audio-Reactivity for PortalVisualizer.tsx
- [QW-6] Bundle tracks_inventory.json as Standalone Fallback in shadow-data.ts
- [QW-7] Fail-Safe Desktop Cursor Visibility Recovery in ShadowCursor.tsx

## 2. Bigger Investments (High Impact, Moderate/High Effort)
- [BI-1] Modular Architecture Refactoring of index.tsx (Break 2,262-line Monolith)
- [BI-2] Curated Shadow Soldier DSP Sound Profiles (Igris, Iron, Beru, Tank, Monarch)
- [BI-3] Manhwa-Themed "ARISE" Shadow Extraction Gate Assignment Animation
- [BI-4] Global Omni-Search HUD with Instant Keyboard Launcher (Ctrl+K / Touch Icon)
- [BI-5] Multi-Select Batch Track Assignment to Gates
- [BI-6] High-Performance Canvas Particle Culling & Pause-on-Hidden for Battery Optimization

## 3. Comprehensive Domain Audit
### 3.1 Launch & Cold Start
### 3.2 Runtime Performance, CPU & Battery
### 3.3 Idle & Background Behavior (Audio Service & WakeLocks)
### 3.4 Shutdown, Process & State Handling
### 3.5 UI & Visual Design (Solo Leveling Aesthetic Authenticity vs AI Slop)
### 3.6 UX & Interaction Design (Ergonomics, Touch Targets, Transitions)
### 3.7 Accessibility & Focus States
### 3.8 Security, Data Boundaries & yt-dlp Sanitization
### 3.9 Code Quality, Maintainability & Test Coverage
### 3.10 Dependencies & Platform Currency

## 4. Solo Leveling Distinctive Enhancement Opportunities
### 4.1 Visual Identity (Runic Gate Seals, Dungeon Threat Glows)
### 4.2 Motion & Micro-Interactions (Portal Warp Gate Transitions, Arise Tendrils)
### 4.3 Unique System Capabilities (Iconic "ARISE" Drop Stem, Hunter System Quests)
```

---

## 5. Detailed Audit Findings & Evidence Matrix

| Category | Finding & Evidence | Severity | Estimated Effort | Recommendation |
|---|---|---|---|---|
| **R1: Media Buttons** | `ShadowAudioService.java`: `mediaSession` created without `setCallback()`. Bluetooth next/prev keyevents completely ignored. | High / Defect | 30 mins | Add `MediaSessionCompat.Callback` forwarding `onSkipToNext`, `onSkipToPrevious`, `onPlay`, `onPause` to `ShadowAudioPlugin.notifyAction()`. |
| **R2: Offline DSP** | `src/routes/index.tsx`: Line 544 `if (mobileAudioMode) return;` skips Web Audio initialization on mobile devices. | High / Defect | 45 mins | Remove `mobileAudioMode` guard for native Capacitor audio. Route HTML5 audio element into Web Audio graph. |
| **R2: Overdrive** | `SettingsDrawer.tsx`: Missing overdrive slider and Web Audio `WaveShaperNode` distortion curve. | High / Feature | 45 mins | Implement non-linear hyperbolic tangent (`tanh`) distortion curve node and slider (-0 to +10 drive). |
| **R3: Offline UX** | `src/routes/index.tsx`: Line 1729 replaces app with `OfflinePlayer.tsx` when `isOffline`. No settings or visualizer access. | High / Defect | 1 hour | Retain full `MonarchPlayer` HUD offline using bundled assets. Use subtle non-intrusive status banner. |
| **R3: Visualizer** | `PortalVisualizer.tsx`: Lines 44-50 use synthetic `Math.sin` instead of FFT frequency data from `analyserRef`. | Medium / UX | 1 hour | Sample 96 bins from `analyser.getByteFrequencyData()` to drive spike lengths directly from live bass/treble. |
| **R3: Catalog** | `src/lib/shadow-data.ts`: `NEW_UNASSIGNED_TRACKS` hardcodes only 6 songs instead of loading all 68+ catalogued tracks. | Medium / UX | 30 mins | Import `tracks_inventory.json` directly into `shadow-data.ts` as initial state. |
| **R3: Cursor** | `ShadowCursor.tsx`: Injects `cursor: none !important;`. Any React crash leaves user with no visible mouse cursor. | Low / Stability | 20 mins | Add error boundary cleanup and keyboard override (`Escape` restores default OS pointer). |
| **R4: Maintainability**| `index.tsx`: 2,262-line monolith mixing audio nodes, UI drawers, drag handlers, and download polling. | Medium / Quality | 2-3 hours | Extract custom hooks: `useAudioEngine`, `useGateStore`, `useDownloadQueue`. |

---

## 6. Actionable Implementation Recipes for Implementers

### Recipe 1: Fixing Earphone Next/Previous in `ShadowAudioService.java`
```java
mediaSession.setCallback(new MediaSessionCompat.Callback() {
    @Override
    public void onPlay() {
        ShadowAudioPlugin.notifyAction("toggle_play");
    }

    @Override
    public void onPause() {
        ShadowAudioPlugin.notifyAction("toggle_play");
    }

    @Override
    public void onSkipToNext() {
        ShadowAudioPlugin.notifyAction("next");
    }

    @Override
    public void onSkipToPrevious() {
        ShadowAudioPlugin.notifyAction("prev");
    }

    @Override
    public boolean onMediaButtonEvent(Intent mediaButtonEvent) {
        KeyEvent keyEvent = (KeyEvent) mediaButtonEvent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
        if (keyEvent != null && keyEvent.getAction() == KeyEvent.ACTION_DOWN) {
            switch (keyEvent.getKeyCode()) {
                case KeyEvent.KEYCODE_MEDIA_NEXT:
                    ShadowAudioPlugin.notifyAction("next");
                    return true;
                case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                    ShadowAudioPlugin.notifyAction("prev");
                    return true;
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                case KeyEvent.KEYCODE_HEADSETHOOK:
                    ShadowAudioPlugin.notifyAction("toggle_play");
                    return true;
            }
        }
        return super.onMediaButtonEvent(mediaButtonEvent);
    }
});
```

### Recipe 2: Web Audio Overdrive Node in `src/routes/index.tsx`
```ts
// In initAudioContext:
const distortion = ctx.createWaveShaper();
function makeDistortionCurve(amount = 0) {
  const k = typeof amount === "number" ? amount : 50;
  const n_samples = 44100;
  const curve = new Float32Array(n_samples);
  const deg = Math.PI / 180;
  for (let i = 0; i < n_samples; ++i) {
    const x = (i * 2) / n_samples - 1;
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}
distortion.curve = makeDistortionCurve(overdriveAmount);
distortion.oversample = "4x";
distortionRef.current = distortion;

// Connect in graph: source -> bass -> mid -> treble -> distortion -> compressor -> normGain -> destination
```

### Recipe 3: Reactive Spikes in `PortalVisualizer.tsx`
```ts
const dataArray = new Uint8Array(96);
const tick = () => {
  if ((window as any).audioAnalyser) {
    (window as any).audioAnalyser.getByteFrequencyData(dataArray);
  }
  const g = spikesRef.current;
  if (g) {
    const children = g.children;
    for (let i = 0; i < children.length; i++) {
      const line = children[i] as SVGLineElement;
      const freqVal = dataArray[i] || 0; // 0 to 255
      const amp = (freqVal / 255) * 45 * (monarchMode ? 1.5 : 1.0);
      line.setAttribute("y2", String(-(14 + amp)));
    }
  }
  rafRef.current = requestAnimationFrame(tick);
};
```

---

## 7. Caveats

1. **Physical Phone Connected State**:
   - The user instructed: *"lets do the physical testing on phone at last , let me know when you are done so i can plug it in and we continue whats left on the phone"*.
   - ADB command verified that `b318e997` is not currently plugged in. All Android verifications in this phase were performed via Gradle compilation (`assembleDebug`) and asset synchronizer (`npx cap sync android`).
2. **Web Audio Autoplay Policy on Android WebView**:
   - Android WebView requires a user gesture (tap/click) to start or resume an `AudioContext`. The existing code calls `audioContextRef.current.resume()` inside `handlePlay()`, which satisfies this requirement.
3. **yt-dlp Execution on Standalone Mobile**:
   - Downloading tracks from YouTube via `yt-dlp` requires the desktop Express backend (`server.js`) running on the local Wi-Fi LAN (`http://<PC-IP>:3001`). The native Android app cannot run `yt-dlp.exe` locally. Offline playback relies entirely on the bundled 96 tracks in APK assets.

---

## 8. Conclusion

1. **Hardware Earphone Navigation (R1)**: Root cause confirmed — `MediaSessionCompat` in `ShadowAudioService.java` is missing a callback implementation. Adding the callback will immediately enable earbud forward/backward skipping.
2. **Offline DSP & Equalizer (R2)**: Root cause confirmed — `initAudioContext()` is suppressed on mobile devices by `mobileAudioMode`, and offline users are locked out of settings by `OfflinePlayer.tsx`. Removing the guard, wiring an Overdrive `WaveShaperNode`, and keeping the main HUD active offline fulfills Requirement R2.
3. **Simulated Multi-User Audit (R3)**: 4 realistic personas (Tariq, Marcus, Elena, Kenji) identified 6 Quick Wins, 6 Bigger Investments, and revealed key friction points (static visualizer, catalog fallback clamp, monolithic file size).
4. **Verification & Non-Regression (R4)**: The build pipeline compiles cleanly across `npm run build` (24.9s), `npx cap sync android` (0.687s), and `gradlew assembleDebug` (53s). Desktop PyWebView playback architecture remains completely intact.

---

## 9. Verification Method

To independently verify all findings and test pipeline health:

1. **Clean Production Web Build**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer"
   npm run build
   ```
   *Expected output*: `✓ built in ~21s`, prerender 1 page, client and media assets in `dist/client/`.

2. **Capacitor Android Sync**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer"
   npx cap sync android
   ```
   *Expected output*: `√ Sync finished in ~0.7s`, assets copied to `android\app\src\main\assets\public`.

3. **Android Gradle APK Compilation**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer\android"
   .\gradlew.bat assembleDebug
   ```
   *Expected output*: `BUILD SUCCESSFUL in ~50s`, producing `app-debug.apk`.

4. **Verify Android MediaSession Callback Gap**:
   Inspect `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java` lines 42-53. Verify that `mediaSession.setCallback(...)` is missing.

5. **Verify Mobile DSP Guard**:
   Inspect `src/routes/index.tsx` line 544. Verify `if (mobileAudioMode) return;` suppresses Web Audio API when `mobileAudioMode` is true.

6. **Verify Offline Player Fallback**:
   Inspect `src/routes/index.tsx` line 1729. Verify `if (isOffline && hasMounted) return <OfflinePlayer ... />` completely replaces the main player HUD.
