# Handoff Report — Reviewer M1_2 (MediaSession & Protocol Reviewer)

## 1. Observation

### Build & Verification Commands Executed
1. **Web Production Build**:
   - Command: `npm run build` in `D:\Personal Projects\ShadowPlayer`
   - Output: `✓ built in 21.68s`, `[prerender] Prerendered 1 pages: - /` (Exit code: 0)
2. **Capacitor Sync**:
   - Command: `npx cap sync android` in `D:\Personal Projects\ShadowPlayer`
   - Output: `[info] Sync finished in 0.837s` (Exit code: 0)
3. **Android Gradle Clean Build**:
   - Command: `.\gradlew.bat clean assembleDebug` in `D:\Personal Projects\ShadowPlayer\android`
   - Output: `BUILD SUCCESSFUL in 2m 48s`, `160 actionable tasks: 141 executed, 19 up-to-date` (Exit code: 0)
   - Generated Artifact: `android/app/build/outputs/apk/debug/app-debug.apk` (190,685,451 bytes, ~181.8 MB), `output-metadata.json` (402 bytes). Note: An incremental assembleDebug without a prior clean fails due to Gradle 8.14 `ListingFileRedirectTask` missing `output-metadata.json` when APK exists.

### Codebase Observations

1. **MediaSessionCompat.Callback explicit state mapping**:
   - In `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:100-136`:
     ```java
     @Override
     public void onPlay() {
         requestAudioFocus();
         ShadowAudioPlugin.notifyAction("toggle_play");
     }

     @Override
     public void onPause() {
         ShadowAudioPlugin.notifyAction("toggle_play");
     }
     ...
     @Override
     public void onStop() {
         abandonAudioFocus();
         ShadowAudioPlugin.notifyAction("toggle_play");
     }
     ```
   - Whereas in `src/routes/index.tsx:1672-1685`:
     ```ts
     if (action === "toggle_play") {
       handlersRef.current.handleToggle();
     } else if (action === "play") {
       setPlaying(true);
       audioRef.current?.play().catch(console.warn);
     } else if (action === "pause") {
       setPlaying(false);
       audioRef.current?.pause();
     } else if (action === "next") {
       handlersRef.current.handleNext();
     } else if (action === "prev") {
       handlersRef.current.handlePrev();
     }
     ```
   - And in `ShadowAudioService.java:256-267`:
     ```java
     if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
         ShadowAudioPlugin.notifyAction("pause");
     } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
         ShadowAudioPlugin.notifyAction("pause");
     } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
         ShadowAudioPlugin.notifyAction("play");
     }
     ```

2. **Audio Focus tracking state on `AUDIOFOCUS_LOSS`**:
   - In `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:256-285`:
     ```java
     private final AudioManager.OnAudioFocusChangeListener focusChangeListener = new AudioManager.OnAudioFocusChangeListener() {
         @Override
         public void onAudioFocusChange(int focusChange) {
             if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                 ShadowAudioPlugin.notifyAction("pause");
             } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                 ShadowAudioPlugin.notifyAction("pause");
             } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                 ShadowAudioPlugin.notifyAction("play");
             }
         }
     };

     private boolean requestAudioFocus() {
         if (audioManager == null || hasAudioFocus) return hasAudioFocus;
         ...
     ```
   - `hasAudioFocus` is initialized to `false` and set to `true` when focus is granted.
   - On `AUDIOFOCUS_LOSS`, `hasAudioFocus` is NOT reset to `false`.

3. **Foreground `MainActivity.dispatchKeyEvent` vs Background `ShadowAudioService` headset hook detection**:
   - In `android/app/src/main/java/com/shadowplayer/app/MainActivity.java:18-43`:
     ```java
     @Override
     public boolean dispatchKeyEvent(KeyEvent event) {
         int keyCode = event.getKeyCode();
         if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT ||
             keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS ||
             keyCode == KeyEvent.KEYCODE_MEDIA_PLAY ||
             keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE ||
             keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ||
             keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {

             if (event.getAction() == KeyEvent.ACTION_DOWN) {
                 if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) {
                     ShadowAudioPlugin.notifyAction("next");
                 } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS) {
                     ShadowAudioPlugin.notifyAction("prev");
                 } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY) {
                     ShadowAudioPlugin.notifyAction("play");
                 } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                     ShadowAudioPlugin.notifyAction("pause");
                 } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {
                     ShadowAudioPlugin.notifyAction("toggle_play");
                 }
             }
             return true;
         }
         return super.dispatchKeyEvent(event);
     }
     ```
   - In `ShadowAudioService.java:150-155`:
     ```java
     } else if (keyCode == KeyEvent.KEYCODE_HEADSETHOOK || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
         hookClickCount++;
         hookHandler.removeCallbacks(hookRunnable);
         hookHandler.postDelayed(hookRunnable, 300);
         return true;
     }
     ```
     Where `hookRunnable` maps 1 click -> `toggle_play`, 2 clicks -> `next`, 3+ clicks -> `prev`.
   - In `MainActivity.java:27`, there is no `event.getRepeatCount() == 0` guard, and `KEYCODE_HEADSETHOOK` immediately fires `toggle_play`.

4. **Dual event listeners**:
   - In `ShadowAudioPlugin.java:25-26`:
     ```java
     instance.notifyListeners("nativeMediaControl", ret);
     instance.notifyListeners("mediaAction", ret);
     ```
   - In `src/routes/index.tsx:1688-1689`:
     ```ts
     nativeSubControl = (ShadowAudio as any).addListener("nativeMediaControl", handleMediaAction);
     nativeSubAction = (ShadowAudio as any).addListener("mediaAction", handleMediaAction);
     ```

---

## 2. Logic Chain

1. **Semantic Inversion in MediaSession Transport Controls (Observation 1)**:
   - Modern Bluetooth devices (AVRCP), Android Automotive, smartwatches, and system services send distinct, idempotent `ACTION_PLAY`, `ACTION_PAUSE`, and `ACTION_STOP` commands.
   - When the user is already paused, an incoming `onPause()` or system shutdown `onStop()` event will invoke `handleToggle()`, causing playback to start unexpectedly.
   - Conversely, when audio is playing, an explicit `onPlay()` command (e.g. sent by Bluetooth reconnection or voice assistant) will invoke `handleToggle()`, inadvertently pausing playback.
   - Because `index.tsx` already implements distinct `"play"` and `"pause"` actions, routing `onPlay` to `"play"`, `onPause` to `"pause"`, and `onStop` to `"pause"` is required to ensure idempotent state behavior.

2. **Audio Focus Deadlock and Key Event Routing Loss (Observation 2)**:
   - When a third-party app (e.g. YouTube or incoming phone call) claims audio focus, Android issues `AUDIOFOCUS_LOSS`.
   - Because `hasAudioFocus` is not reset to `false` in `focusChangeListener`, subsequent calls to `requestAudioFocus()` (when the user resumes playing) short-circuit at `if (audioManager == null || hasAudioFocus) return hasAudioFocus;`.
   - Because `audioManager.requestAudioFocus(...)` is never called, Android's `MediaSessionManager` does not grant media focus to Shadow Player, and subsequent Bluetooth AVRCP / headset button presses are permanently misrouted to the previous third-party app.

3. **Inconsistent Headset Hook Navigation in Foreground vs Background (Observation 3)**:
   - Standard wired earphones have a single in-line hook button (`KEYCODE_HEADSETHOOK`). Requirement R1 mandates forward and backward navigation across wired and Bluetooth earphones in foreground, background, and lock screen.
   - In the background, `ShadowAudioService` provides double-click (`next`) and triple-click (`prev`).
   - However, when the app is in the foreground, `MainActivity.dispatchKeyEvent` intercepts `KEYCODE_HEADSETHOOK` and immediately emits `toggle_play` on the first `ACTION_DOWN`.
   - A user double-clicking their earphone hook while looking at the app will pause and unpause the song instead of skipping forward, directly violating R1 acceptance criteria.

4. **Unchecked Key Repeat Count (Observation 3)**:
   - When a user presses and holds a physical key (e.g. Next on keyboard or Bluetooth controller), Android fires continuous `ACTION_DOWN` events with increasing `repeatCount`.
   - Without `event.getRepeatCount() == 0`, and given the 60ms debounce in `index.tsx`, holding the button will trigger runaway track skipping.

5. **Integrity Assessment**:
   - Code changes were reviewed against anti-patterns: no hardcoded test outputs, no facade stubs, and no bypassed logic were found.
   - Full build compilation succeeded cleanly when running `gradlew clean assembleDebug`.
   - The flaws identified are implementation bugs in lifecycle and protocol routing, not integrity violations.

---

## 3. Caveats

1. **Hardware Device Execution**: On-device physical validation on the Xiaomi phone (`b318e997`) is deferred to Milestone 4 per explicit user instructions ("lets do the physical testing on phone at last").
2. **Audio Position State**: Native position state in `PlaybackStateCompat` remains set to `PLAYBACK_POSITION_UNKNOWN` because track scrubbing and timing are driven dynamically by the Web Audio / HTML5 audio element in the WebView.

---

## 4. Conclusion & Verdict

**Verdict**: **REQUEST_CHANGES**

### Findings Summary

#### [Major] Finding 1: `ShadowAudioService` Semantic Mapping Inversion on `onPlay`, `onPause`, and `onStop`
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:103, 108, 134`
- **Impact**: `onPlay()`, `onPause()`, and `onStop()` emit `"toggle_play"`, causing playback to start when pausing/stopping an already paused session or pause when playing an active session.
- **Remediation**:
  - `onPlay()` -> `requestAudioFocus(); ShadowAudioPlugin.notifyAction("play");`
  - `onPause()` -> `ShadowAudioPlugin.notifyAction("pause");`
  - `onStop()` -> `abandonAudioFocus(); ShadowAudioPlugin.notifyAction("pause");`

#### [Major] Finding 2: `hasAudioFocus` Not Reset on Permanent `AUDIOFOCUS_LOSS`
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:259-261`
- **Impact**: When another app claims audio focus, `hasAudioFocus` remains `true`. Resuming playback skips re-requesting audio focus from `AudioManager`, causing Android to misroute media keys away from Shadow Player.
- **Remediation**: In `focusChangeListener`, add `hasAudioFocus = false;` on `AUDIOFOCUS_LOSS`.

#### [Major] Finding 3: Foreground Headset Hook Inconsistency (`MainActivity.java`)
- **Location**: `android/app/src/main/java/com/shadowplayer/app/MainActivity.java:36-38`
- **Impact**: Double-click (`next`) and triple-click (`prev`) on single-button wired headsets work in the background but fail in the foreground because `MainActivity.dispatchKeyEvent` immediately emits `toggle_play`.
- **Remediation**: Apply the 300ms multi-click detection window to `KEYCODE_HEADSETHOOK` in `MainActivity.java`, or forward the event to the service/MediaSession to unify multi-click handling.

#### [Minor] Finding 4: Missing `getRepeatCount() == 0` in `MainActivity.dispatchKeyEvent`
- **Location**: `android/app/src/main/java/com/shadowplayer/app/MainActivity.java:27`
- **Impact**: Holding down a media button generates repeated `ACTION_DOWN` events, triggering unwanted rapid-fire track skips.
- **Remediation**: Guard key handling with `if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0)`.

#### [Minor] Finding 5: Missing Transient Audio Ducking
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:256-267`
- **Impact**: Short system notifications or navigation cues (`AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK`) are ignored.
- **Remediation**: Handle `AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK` by temporarily attenuating volume or pausing.

#### [Minor] Finding 6: Redundant Dual Event Listener Registration
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioPlugin.java:25-26`, `src/routes/index.tsx:1688-1689`
- **Impact**: Emitting both `nativeMediaControl` and `mediaAction` requires a 60ms timestamp debounce in the frontend.
- **Remediation**: Standardize on a single event name (`mediaAction`) across native plugin and frontend listener.

---

## 5. Verification Method

To verify the requested changes:
1. **Compilation Check**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer"
   npm run build
   npx cap sync android
   cd "D:\Personal Projects\ShadowPlayer\android"
   .\gradlew.bat clean assembleDebug
   ```
   Both commands must exit with code 0 and generate `android\app\build\outputs\apk\debug\app-debug.apk`.
2. **Audio Focus Recovery Verification**:
   Inspect `focusChangeListener` in `ShadowAudioService.java` to confirm `hasAudioFocus = false` is assigned on `AUDIOFOCUS_LOSS`.
3. **Transport Callback Idempotency Verification**:
   Inspect `ShadowAudioService.java` `setCallback(...)` to confirm `onPlay()` notifies `"play"`, `onPause()` notifies `"pause"`, and `onStop()` notifies `"pause"`.
4. **Foreground Headset Hook Verification**:
   Inspect `MainActivity.java` `dispatchKeyEvent` to verify multi-click detection (or delegation to `MediaSessionCompat`) and `event.getRepeatCount() == 0`.
