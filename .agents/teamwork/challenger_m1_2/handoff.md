# Handoff Report — Challenger M1_2: Background & Edge Case Review

## Final Verdict: REQUEST_CHANGES

---

## 1. Observation

Direct examination and empirical test harness execution (`node scripts/test_queue_edge_cases.mjs` and `node scripts/test_android_edge_cases.mjs`) revealed five confirmed bugs and regressions across Android Native and Frontend queue controllers:

### Observation 1: Spurious Auto-Play on Audio Focus Gain
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:256-267`
- **Code**:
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
  ```
- **Empirical Test Output**:
  ```
  [FAIL] Audio Focus 1.3: Spurious auto-play after incoming phone call when user was paused
         -> CONFIRMED BUG: When phone call ends, service unconditionally emits 'play' action, restarting music playback even though the user had it paused prior to the call!
  ```

### Observation 2: Audio Focus Retained Indefinitely on Playback Pause
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:208-210` and `288-298`
- **Code**:
  ```java
  if (isPlaying) {
      requestAudioFocus();
  }
  updatePlaybackState();
  updateMediaMetadata();
  startForegroundServiceWithNotification();
  ```
  `abandonAudioFocus()` is never called when `isPlaying == false` in `ACTION_UPDATE`. It is only invoked on service termination (`ACTION_STOP` or `onDestroy()`).
- **Empirical Test Output**:
  ```
  [FAIL] Audio Focus 1.2: Pause retains audio focus indefinitely (Resource leak / Car headunit bug)
         -> CONFIRMED BUG: Service does not abandon audio focus on pause! It keeps holding focus indefinitely while idle.
  ```

### Observation 3: Headset Hook Double-Click Skipped / Broken in Foreground
- **Location**: `android/app/src/main/java/com/shadowplayer/app/MainActivity.java:18-43` vs `ShadowAudioService.java:83-98`
- **Code (`MainActivity.java`)**:
  ```java
  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
      int keyCode = event.getKeyCode();
      if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT || ... ||
          keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ||
          keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {

          if (event.getAction() == KeyEvent.ACTION_DOWN) {
              ...
              } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {
                  ShadowAudioPlugin.notifyAction("toggle_play");
              }
          }
          return true; // CONSUMES KEYEVENT
      }
      return super.dispatchKeyEvent(event);
  }
  ```
- **Code (`ShadowAudioService.java`)**:
  ```java
  private final Handler hookHandler = new Handler(Looper.getMainLooper());
  private int hookClickCount = 0;
  // 300ms window multi-click runnable: 1=toggle, 2=next, 3=prev
  ```
- **Empirical Test Output**:
  ```
  [FAIL] Hardware Button 2.2: Headset Hook multi-click (double-click next) is BROKEN in foreground
         -> CONFIRMED BUG: MainActivity.dispatchKeyEvent intercepts KEYCODE_HEADSETHOOK and immediately fires 'toggle_play'. Double-clicking earphone in foreground toggles play/pause twice instead of skipping to next track!
  ```

### Observation 4: Asymmetric Queue Navigation — `handlePrev()` Silently Drops Unassigned / Search Tracks
- **Location**: `src/routes/index.tsx:1388-1403` vs `1474-1493`
- **Code (`src/routes/index.tsx`)**:
  In `handleNext()` (Lines 1388-1403):
  ```ts
  } else {
    // If track is not in currentGate, pick the first playable track in availableTracks
    let nextIndex = 0;
    ...
    if (attempts < len) {
      nextTrack = availableTracks[nextIndex];
    }
  }
  ```
  In `handlePrev()` (Lines 1474-1493):
  ```ts
  const currentIndex = availableTracks.findIndex((t) => t.id === activeTrack.id);
  if (currentIndex !== -1) {
    let prevIndex = (currentIndex - 1 + len) % len;
    ...
    if (attempts < len) {
      prevTrack = availableTracks[prevIndex];
    }
  }
  // NO ELSE BLOCK!
  ```
- **Empirical Test Output**:
  ```
  [FAIL] BUG DETECTION - Unassigned Track / Search Track: handlePrev() FAILS when track is not in currentGate
         Error: CONFIRMED ASYMMETRY BUG: handleNext handles currentIndex === -1, but handlePrev SILENTLY DROPS navigation when activeTrack is not in gate!
  ```

### Observation 5: Audio Focus Ducking (`AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK`) Unhandled
- **Location**: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java:256-267`
- **Empirical Test Output**:
  ```
  [FAIL] Audio Focus 1.4: Transient ducking (AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK = -3) is unhandled
         -> CONFIRMED BUG: AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK (-3) is completely ignored in focusChangeListener! Audio will not duck or adjust volume during navigation/notification alerts.
  ```

---

## 2. Logic Chain

1. **Audio Focus State Desynchronization**:
   - In Step 1 of Observation 1, `ShadowAudioService` tracks audio focus via `AudioManager.OnAudioFocusChangeListener`.
   - When a user pauses playback manually, `isPlaying` becomes `false`. However, per Observation 2, `abandonAudioFocus()` is never called; the service holds audio focus while paused.
   - When an incoming phone call or alarm triggers `AUDIOFOCUS_LOSS_TRANSIENT` (-2), the listener emits `pause`.
   - When the phone call terminates, the OS sends `AUDIOFOCUS_GAIN` (+1).
   - In Observation 1, lines 263-265 execute `ShadowAudioPlugin.notifyAction("play")` unconditionally.
   - The plugin triggers `handlersRef.current.handleToggle()` / `audioRef.current.play()`.
   - Result: Playback resumes automatically even though the user had deliberately paused the player prior to the phone call.

2. **Foreground Media Key Consumption**:
   - In Observation 3, Worker M1 implemented a 300ms multi-click detector inside `ShadowAudioService.java` (`MediaSessionCompat.Callback`) to allow in-line earphone headset hook clicks (1 click = toggle, 2 clicks = next, 3 clicks = prev).
   - In `MainActivity.java`, `dispatchKeyEvent` was overridden to intercept `KEYCODE_HEADSETHOOK` and `KEYCODE_MEDIA_PLAY_PAUSE`.
   - However, on `ACTION_DOWN`, `dispatchKeyEvent` immediately emits `ShadowAudioPlugin.notifyAction("toggle_play")` and returns `true`.
   - Returning `true` consumes the event. It is never passed to `super.dispatchKeyEvent()` and never reaches `MediaSessionCompat`.
   - When the user double-clicks their earphone while the app is in the foreground, `dispatchKeyEvent` triggers two instantaneous `toggle_play` events, resulting in pause and immediate resume. Skipping to next track via earphone hook is completely broken in foreground.

3. **Queue Asymmetry on Unassigned / Search Tracks**:
   - In Observation 4, when playing tracks outside the gate catalog (e.g. from the Unassigned tracks pool or search results), `availableTracks.findIndex(t => t.id === activeTrack.id)` returns `-1`.
   - `handleNext()` handles this gracefully with an `else` branch, falling back to `availableTracks[0]`.
   - `handlePrev()` completely omits the `else` branch. `prevTrack` remains `null`.
   - When an unassigned song is active, hardware/Bluetooth/lockscreen "Previous Track" clicks are silently dropped.

---

## 3. Caveats

1. **Physical Xiaomi Phone Testing**: Physical validation on the Xiaomi device (`b318e997`) is deferred to final milestone verification per explicit user instruction ("lets do the physical testing on phone at last, let me know when you are done so i can plug it in and we continue whats left on the phone").
2. **Web Audio DSP Bridge on Android**: DSP filtering is addressed in Milestone 2.
3. **No Implementation Changes Made**: In strict adherence to the Challenger Key Constraint ("Review-only — do NOT modify implementation code"), no production files were modified.

---

## 4. Conclusion

**Verdict: REQUEST_CHANGES**

Milestone 1 cannot be approved in its current state due to critical edge-case flaws in audio focus management, headset button dispatching, and queue navigation asymmetry:
1. **Spurious Auto-Play**: Music resumes unexpectedly after phone calls if user paused beforehand.
2. **Focus Leak**: App retains OS audio focus indefinitely while paused.
3. **Broken Foreground Headset Hook Double-Click**: Earphone button cannot skip tracks in foreground.
4. **Queue Asymmetry**: Backward navigation drops silently on search and unassigned songs.
5. **Unhandled Ducking**: Navigation and alert notifications do not duck playback audio.

### Required Changes for Worker M1:
1. **In `ShadowAudioService.java`**:
   - Track `private boolean resumeOnFocusGain = false;`.
   - Set `resumeOnFocusGain = isPlaying` upon `AUDIOFOCUS_LOSS_TRANSIENT`.
   - On `AUDIOFOCUS_GAIN`, only emit `"play"` if `resumeOnFocusGain == true`, then reset it.
   - When `isPlaying == false` in `ACTION_UPDATE`, call `abandonAudioFocus()` and set `resumeOnFocusGain = false`.
   - Handle `AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK` (e.g., lower master gain or pause).
   - In `onStartCommand`, handle `intent == null` gracefully by returning `START_NOT_STICKY` or stopping self.
2. **In `MainActivity.java`**:
   - Remove `KEYCODE_HEADSETHOOK` and `KEYCODE_MEDIA_PLAY_PAUSE` from `dispatchKeyEvent` interception (allowing them to fall through to `MediaSessionCompat.Callback` for 300ms multi-click detection), OR duplicate the multi-click counter inside `MainActivity.java`.
3. **In `src/routes/index.tsx`**:
   - Add the missing `else` fallback to `handlePrev()` for `currentIndex === -1`, picking `availableTracks[len - 1]`.

---

## 5. Verification Method

To independently verify these findings, run the empirical test suites located in `scripts/`:

```powershell
cd "D:\Personal Projects\ShadowPlayer"

# 1. Run Queue & Boundary State Machine Test
node scripts/test_queue_edge_cases.mjs

# 2. Run Android Audio Focus & Hardware Key Dispatch Stress Test
node scripts/test_android_edge_cases.mjs
```

### Invalidation Conditions:
- If `node scripts/test_android_edge_cases.mjs` executes with 0 failures after Worker M1 applies the fixes, Findings 1-5 will be marked as resolved.
