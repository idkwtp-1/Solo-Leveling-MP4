# Project: Shadow Player Audio & UX Enhancement

## Architecture
Shadow Player is a dual-target hybrid audio system (Desktop PyWebView + Native Android Capacitor PWA) built around the Solo Leveling anime aesthetic.
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, Lucide icons, Framer Motion.
- **Audio Engine**: HTML5 `<audio>` element decoding bundled local assets (`https://localhost/media/...`), routed into Web Audio API node graph (`AudioContext`, `BiquadFilterNode` for Bass/Mid/Treble, `ConvolverNode`/Feedback for Reverb, `WaveShaperNode` for Overdrive saturation, `DynamicsCompressorNode`, `AnalyserNode` for FFT frequency visualizers).
- **Android Native Layer**: Capacitor bridge (`ShadowAudioPlugin.java`), Android Foreground Service (`ShadowAudioService.java`) with `FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK` and CPU `WakeLock`, `MediaSessionCompat` and `MediaButtonReceiver` for lockscreen and Bluetooth/earphone hardware button controls.
- **Desktop Layer**: Python PyWebView (`run_pywebview.py`) wrapping local Node.js Express server (`backend/server.js`) on port 3001.

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Hardware MediaSession Callbacks | Wire `MediaSessionCompat.Callback` in `ShadowAudioService.java` for next, previous, play/pause, and headset hook clicks | M1 | R1 / Survey |
| 2 | PlaybackStateCompat Action Registration | Set `PlaybackStateCompat` with `ACTION_SKIP_TO_NEXT`, `ACTION_SKIP_TO_PREVIOUS`, `ACTION_PLAY`, `ACTION_PAUSE` so Android and Bluetooth AVRCP route skip events | M1 | R1 / Survey |
| 3 | MediaButtonReceiver & Manifest Filter | Register `androidx.media.session.MediaButtonReceiver` and `android.intent.action.MEDIA_BUTTON` in `AndroidManifest.xml` | M1 | R1 / Survey |
| 4 | Audio Focus Management | Request audio focus via `AudioManager` in `ShadowAudioService.java` so OS prioritizes Shadow Player hardware keys | M1 | R1 / Survey |
| 5 | Foreground KeyEvent Interception | Intercept `dispatchKeyEvent` in `MainActivity.java` so focused WebView inputs do not swallow media keys | M1 | R1 / Survey |
| 6 | Frontend Media Action Dispatcher | Ensure `nativeMediaControl` event listener in `src/routes/index.tsx` and `src/lib/nativeLibrary.ts` triggers track navigation | M1 | R1 / Survey |
| 7 | Android Web Audio DSP Unblock | Remove `if (mobileAudioMode) return;` guard in `initAudioContext()` so Web Audio node graph initializes on native Android | M2 | R2 / Survey |
| 8 | WaveShaper Overdrive Node | Implement continuous `WaveShaperNode` with hyperbolic tangent soft saturation distortion curve | M2 | R2 / Survey |
| 9 | Continuous DSP Sliders | Add continuous sliders for Bass, Mid, Treble, Reverb Depth, and Monarch Overdrive in `SettingsDrawer.tsx` | M2 | R2 / Survey |
| 10 | Offline Holographic HUD Unification | Prevent `OfflinePlayer.tsx` from hijacking native Android when offline so full HUD and DSP settings drawer remain accessible | M2 | R2 / Survey |
| 11 | AudioContext Background Wake | Ensure `audioContext.resume()` triggers on user playback actions and visibility state changes | M2 | R2 / Survey |
| 12 | Multi-User Simulated Testing | Execute simulated user testing across 4 personas (Tariq, Marcus, Elena, Kenji) covering all core flows | M3 | R3 / Survey |
| 13 | Comprehensive IMPROVEMENT_AUDIT.md | Produce exhaustive audit adhering to Universal Project Improvement Audit Prompt and Project Enhancement Guide | M3 | R3 / Survey |
| 14 | PortalVisualizer Live FFT Reactivity | Connect `PortalVisualizer.tsx` spikes to `audioAnalyser.getByteFrequencyData()` rather than synthetic sine math | M3 | R3 / Survey |
| 15 | Catalog & Cursor Quick Wins | Ensure complete track inventory is bundled in `shadow-data.ts` and add cursor fail-safe in `ShadowCursor.tsx` | M3 | R3 / Survey |
| 16 | Full Build Compilation | Verify clean compilation of `npm run build`, `npx cap sync android`, and `android\gradlew.bat assembleDebug` | M4 | R4 / Survey |
| 17 | Desktop & PyWebView Non-Regression | Verify desktop and PyWebView (`run_pywebview.py`) playback without regressions | M4 | R4 / Survey |
| 18 | Changelog Documentation | Update `changelog.md` detailing all fixes, architecture upgrades, and deliverables | M4 | R4 / Survey |
| 19 | On-Device Staging & User Handoff | Prepare debug APK on disk and signal Sentinel/User to plug in Xiaomi phone for physical testing | M4 | R4 / System Message |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Earphone Navigation Controls | Android MediaSessionCompat callbacks, PlaybackState actions, MediaButtonReceiver, audio focus, frontend media listeners | Survey | DONE |
| M2 | Offline DSP Engine & Manual Equalizer | Web Audio API routing on Android, WaveShaperNode overdrive, continuous EQ/reverb/overdrive sliders, offline HUD unification | M1 | DONE |
| M3 | Simulated Multi-User Audit & Quick Wins | Execute multi-persona simulation, create `IMPROVEMENT_AUDIT.md`, wire live FFT to PortalVisualizer, catalog & cursor fixes | M2 | DONE |
| M4 | Build, Non-Regression & Changelog | Full build verification (web, cap, gradlew), desktop non-regression, `changelog.md` update, staging for on-device test | M3 | DONE |

## Interface Contracts

### M1: Android Native ↔ Capacitor Frontend
- `ShadowAudioService.java` emits action strings to `ShadowAudioPlugin.notifyAction(String action)`.
  - Actions: `"next"`, `"prev"`, `"toggle_play"`.
- `ShadowAudioPlugin.java` sends Capacitor plugin event `mediaAction` with `{ action: String }`.
- `nativeLibrary.ts` / `src/routes/index.tsx` listens via `addListener("mediaAction", ({ action }) => ...)`:
  - `"next"`: executes `handlersRef.current.handleNext()`.
  - `"prev"`: executes `handlersRef.current.handlePrev()`.
  - `"toggle_play"`: executes `handlersRef.current.handleToggle()`.

### M2: Web Audio Node Graph ↔ DSP UI
- Audio source: `audioRef.current` (`HTMLAudioElement`) -> `createMediaElementSource(audio)`
- Signal Chain: `Source -> Bass (BiquadFilter) -> Mid (BiquadFilter) -> Treble (BiquadFilter) -> Overdrive (WaveShaper) -> Reverb (Delay/Gain or Convolver) -> Compressor (DynamicsCompressor) -> MasterGain -> Destination`
- Sliders in `SettingsDrawer.tsx`:
  - Bass: -15 dB to +15 dB
  - Mid: -15 dB to +15 dB
  - Treble: -15 dB to +15 dB
  - Overdrive: 0 to 10 (controls distortion curve coefficient and drive gain)
  - Reverb Depth: 0% to 100% (controls wet/dry gain)
- Analyser node tapped before master gain for `PortalVisualizer.tsx` FFT sampling.

## Code Layout
- Android Native:
  - `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java`
  - `android/app/src/main/java/com/shadowplayer/app/ShadowAudioPlugin.java`
  - `android/app/src/main/java/com/shadowplayer/app/MainActivity.java`
  - `android/app/src/main/AndroidManifest.xml`
- Frontend Core:
  - `src/routes/index.tsx` (Main route, player state, Web Audio initialization)
  - `src/lib/nativeLibrary.ts` (Capacitor bridge listeners)
  - `src/lib/shadow-data.ts` (Gate catalog and track inventory)
- UI Components:
  - `src/components/Shadow/SettingsDrawer.tsx` (DSP & Equalizer sliders)
  - `src/components/Shadow/PortalVisualizer.tsx` (Reactive FFT circular visualizer)
  - `src/components/Shadow/ShadowCursor.tsx` (Desktop custom cursor)
  - `src/components/OfflinePlayer.tsx` (Browser PWA fallback)
- Project Documentation & Audits:
  - `IMPROVEMENT_AUDIT.md` (Root level)
  - `changelog.md` (Root level)
