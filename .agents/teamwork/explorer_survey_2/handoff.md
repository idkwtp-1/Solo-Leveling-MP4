# Offline DSP Engine & Manual Equalizer Adjustments Survey Report (Requirement R2)

**Explorer**: Explorer Survey 2 (Offline DSP Explorer)  
**Date**: 2026-11-11  
**Target Milestone**: Survey & Architectural Synthesis  
**Scope**: Requirement R2 (Monarch DSP Audio Engine, Manual EQ Sliders, Reverb, Overdrive, Background Audio Coexistence, Android Offline Execution, and Desktop PyWebView Non-Regression)

---

## 1. Observation

### 1.1 Web Audio Engine and Audio Routing (`src/routes/index.tsx`)

Direct inspection of `src/routes/index.tsx` revealed the following audio initialization and routing implementation:

- **Web Audio Node References (lines 452-462)**:
  ```typescript
  // Web Audio refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const bassFilterRef = useRef<BiquadFilterNode | null>(null);
  const midFilterRef = useRef<BiquadFilterNode | null>(null);
  const trebleFilterRef = useRef<BiquadFilterNode | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const reverbRef = useRef<GainNode | null>(null);
  const normalizationGainRef = useRef<GainNode | null>(null);
  ```

- **Audio Context Initialization (`initAudioContext`, lines 543-626)**:
  ```typescript
  const initAudioContext = () => {
    if (mobileAudioMode) return;
    if (audioContextRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;

    const AudioContextClass =
      window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    audioContextRef.current = ctx;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyserRef.current = analyser;
    (window as any).audioAnalyser = analyser;

    const bass = ctx.createBiquadFilter();
    bass.type = "peaking";
    bass.frequency.value = 100;
    bass.Q.value = 1.0;
    bass.gain.value = dspEnabled ? bassGain : 0;
    bassFilterRef.current = bass;

    const mid = ctx.createBiquadFilter();
    mid.type = "peaking";
    mid.frequency.value = 1000;
    mid.Q.value = 1.0;
    mid.gain.value = dspEnabled ? midGain : 0;
    midFilterRef.current = mid;

    const treble = ctx.createBiquadFilter();
    treble.type = "peaking";
    treble.frequency.value = 5000;
    treble.Q.value = 1.0;
    treble.gain.value = dspEnabled ? trebleGain : 0;
    trebleFilterRef.current = treble;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-24, ctx.currentTime);
    compressor.knee.setValueAtTime(30, ctx.currentTime);
    compressor.ratio.setValueAtTime(12, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.25, ctx.currentTime);
    compressorRef.current = compressor;

    // Simple Feedback Delay for Dungeon Reverb
    const delay = ctx.createDelay();
    delay.delayTime.value = 0.18;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.35;

    delay.connect(feedback);
    feedback.connect(delay);

    try {
      const source = ctx.createMediaElementSource(audio);
      sourceRef.current = source;

      const normGain = ctx.createGain();
      normGain.gain.value = 1.0;
      normalizationGainRef.current = normGain;

      source.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(compressor);
      compressor.connect(normGain);
      normGain.connect(analyser);

      // Create Dry/Wet mix for reverb
      const wetGain = ctx.createGain();
      wetGain.gain.value = dspEnabled && reverbEnabled ? 0.35 : 0.0;
      reverbRef.current = wetGain;

      analyser.connect(ctx.destination);
      analyser.connect(delay);
      delay.connect(wetGain);
      wetGain.connect(ctx.destination);
    } catch (err) {
      console.error("Failed to connect Web Audio API:", err);
    }
  };
  ```

- **Overdrive / WaveShaper Node Omission**:
  Noticeably, in `initAudioContext()`, there is **no `WaveShaperNode`** instantiated. "Monarch Overdrive" was implemented only as static equalizer gain offsets in `useEffect` (lines 631, 646, 661):
  ```typescript
  const effectiveBass = monarchMode
    ? Math.max(15, dspEnabled ? bassGain + 10 : 15)
    : (dspEnabled ? bassGain : 0);
  ```
  There is no non-linear saturation transfer function or genuine distortion curve.

- **The `mobileAudioMode` Gate (lines 194-204 & lines 1212, 1289, 1529)**:
  ```typescript
  const [mobileAudioMode, setMobileAudioMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const stored = localStorage.getItem("slplayer-mobile-audio-mode");
    if (stored !== null) return stored === "true";
    return isMobileDevice(); // <--- ALWAYS TRUE on Android and screens < 768px!
  });
  ```
  In lines 544:
  ```typescript
  if (mobileAudioMode) return;
  ```
  And in lines 1212-1220, 1289-1297, and 1529-1537:
  ```typescript
  if (!mobileAudioMode) {
    initAudioContext();
    if (
      audioContextRef.current &&
      audioContextRef.current.state === "suspended"
    ) {
      audioContextRef.current.resume();
    }
  }
  ```

### 1.2 Android Native Playback Architecture (`ShadowAudioService.java` & `ShadowAudioPlugin.java`)

Inspection of the Java sources in `android/app/src/main/java/com/shadowplayer/app/`:

- **`ShadowAudioService.java` (lines 18-95)**:
  `ShadowAudioService` is an Android `Service` (not a player). It manages:
  1. `MediaSessionCompat` (line 45): `mediaSession = new MediaSessionCompat(this, "ShadowPlayerMediaSession");`
  2. `PowerManager.WakeLock` (line 50): `wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ShadowPlayer::AudioWakeLock");`
  3. `NotificationCompat.Builder` (MediaStyle) with actions for Previous, Play/Pause, Next (lines 130-144).
  4. Foreground service execution (line 148): `startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);`
  5. It does **not** create or contain `MediaPlayer`, `ExoPlayer`, `AudioTrack`, or any native audio decoder.

- **Playback Execution**:
  Actual audio playback is decoded and rendered by the WebView's HTML5 `<audio>` tag (`audioRef.current` in `src/routes/index.tsx`).
  The audio URL on native Android is resolved in `src/lib/storage/nativeLibrary.ts` (lines 46-48):
  ```typescript
  if (import.meta.env.PROD || isNativeAndroid()) {
    return `./media/${filename}`;
  }
  ```
  With `capacitor.config.ts` specifying `server: { androidScheme: "https" }`, the asset is served from `https://localhost/media/${filename}` within the local APK (`android/app/src/main/assets/public/media/`, containing 97 songs). Both the web application (`https://localhost/`) and the media files (`https://localhost/media/...`) share the exact same origin.

- **Android AudioFx Compatibility**:
  Android's `android.media.audiofx.Equalizer` and `BassBoost` require a valid native `audioSessionId` from a Java `MediaPlayer` or `AudioTrack`. Android WebView does not expose its internal audio session ID to the host application or JavaScript. Global session ID 0 (`SESSION_OUTPUT_MIX`) is deprecated and rejected on Android 9+ / modern Xiaomi MIUI & HyperOS. Thus, Android `audiofx` cannot intercept WebView audio. Conversely, Web Audio API within WebView has direct, native access to the PCM stream.

### 1.3 Offline Routing & Settings Modal Accessibility (`src/routes/index.tsx` & `src/components/Shadow/OfflinePlayer.tsx`)

- **Early Return on Offline (`src/routes/index.tsx`, lines 1728-1783)**:
  ```typescript
  // ─── Offline mode: render simple flat player ───
  if (isOffline && hasMounted) {
    return (
      <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
        {/* Audio element (shared) */}
        <audio
          ref={audioRef}
          playsInline
          preload="auto"
          crossOrigin="anonymous"
          src={activeTrack ? getAudioUrl(activeTrack, API_BASE) : undefined}
          ...
        />
        <OfflinePlayer
          tracks={trackInventory}
          gates={gates}
          activeGateId={activeGateId}
          onSelectGate={setActiveGateId}
          cachedTrackIds={cachedTrackIds}
          activeTrack={activeTrack}
          playing={playing}
          currentTime={currentTime}
          duration={duration}
          onPlay={handlePlay}
          onToggle={handleToggle}
          onNext={() => handleNext()}
          onPrev={handlePrev}
          onSeek={handleSeek}
          shuffle={shuffle}
          onToggleShuffle={() => setShuffle(!shuffle)}
          repeatMode={repeatMode}
          onToggleRepeat={() => ...}
        />
      </div>
    );
  }
  ```
- **Total Absence of DSP Settings in `OfflinePlayer.tsx`**:
  Inspection of `src/components/Shadow/OfflinePlayer.tsx` confirms that it only renders:
  1. A simple header with "Offline" badge (lines 181-196)
  2. Gate filter chips (lines 199-285)
  3. Search input (lines 288-335)
  4. Track list (lines 338-413)
  5. Transport bottom bar (lines 416-489)
  There is **no Settings icon, no DSP button, no modal trigger, and no equalizer controls** anywhere in `OfflinePlayer.tsx`.
  Furthermore, `SettingsDrawer` is rendered at line 2074 in `src/routes/index.tsx`, which is completely unreachable when `isOffline && hasMounted` is true due to the early return.

- **SettingsDrawer DSP Interface (`src/components/Shadow/SettingsDrawer.tsx`, lines 232-370)**:
  `SettingsDrawer` contains:
  - `dspEnabled` checkbox (lines 237-246)
  - `bassGain` slider (-10 to +15 dB, step 1) (lines 254-277)
  - `midGain` slider (-10 to +10 dB, step 1) (lines 280-303)
  - `trebleGain` slider (-10 to +10 dB, step 1) (lines 306-329)
  - `reverbEnabled` checkbox ("DUNGEON REVERB") (lines 333-346)
  - `normalizationEnabled` checkbox ("LOUDNESS LEVELING") (lines 349-369)
  - `mobileAudioMode` toggle ("MOBILE BACKGROUND PLAY") (lines 205-230)
  Missing:
  - An Overdrive slider (only a boolean Crown toggle exists in `MonarchPlayer.tsx`)
  - A continuous Reverb depth/mix slider

### 1.4 Desktop PyWebView Execution (`run_pywebview.py`)

- Desktop runs `run_pywebview.py` using pywebview (Microsoft Edge WebView2 on Windows) pointing to `http://127.0.0.1:3001`.
- `isMobileDevice()` evaluates to `false` on desktop.
- `mobileAudioMode` defaults to `false`.
- `initAudioContext()` is invoked and the Web Audio node graph functions properly.
- All desktop features (audio analyser visualizers, holographic HUD, mini-player PiP) depend directly on Web Audio API.

---

## 2. Logic Chain

```
[Observation: Git commit 052521b4 & SettingsDrawer:227]
Author introduced `mobileAudioMode` as a PWA workaround for mobile browsers (Chrome mobile PWA)
suspending background audio when Web Audio API was piped through createMediaElementSource.
                ↓
[Observation: src/routes/index.tsx:198]
`mobileAudioMode` was set to initialize with `isMobileDevice()`, which returns true
for all Android devices and screen widths < 768px.
                ↓
[Observation: changelog.md [2.0.0] & ShadowAudioService.java]
App migrated from mobile PWA to native Android APK with Capacitor.
`ShadowAudioService.java` was added as an Android Foreground Service
with FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK and PowerManager.PARTIAL_WAKE_LOCK.
This guarantees the Android OS will NOT suspend the app or WebView during background playback.
                ↓
[Observation: src/routes/index.tsx:544]
Despite the native foreground service, `mobileAudioMode` remained defaulting to true on Android.
Line 544 (`if (mobileAudioMode) return;`) immediately aborts `initAudioContext()`.
Web Audio nodes (bass, mid, treble, reverb, compressor) are NEVER CREATED on Android.
Sliders in SettingsDrawer update React state and localStorage, but the AudioParam refs
(`bassFilterRef.current`, etc.) are null. Result: Sliders produce ZERO audible effect.
                ↓
[Observation: src/routes/index.tsx:791 & line:1729]
When Android is offline, `navigator.onLine` is false.
Line 1729 intercepts execution and returns `<OfflinePlayer />`.
`<OfflinePlayer />` has no Settings button, no DSP modal, and does not mount `SettingsDrawer`.
Result: The user cannot even open or view the DSP settings interface while offline.
                ↓
[Observation: src/lib/storage/nativeLibrary.ts & capacitor.config.ts]
All 97 songs are bundled in `assets/public/media/` and served over `https://localhost/media/`.
The web page is hosted at `https://localhost/`.
Web Audio API has ZERO CORS restrictions in Capacitor Android.
Audio playback is done by WebView's `<audio>`, NOT native Java MediaPlayer/ExoPlayer.
WebView does not expose an audioSessionId, so native Android `audiofx` is impossible.
                ↓
[Conclusion / Solution]
Web Audio API inside Android WebView is the only viable, unified, zero-latency DSP engine.
Removing the `mobileAudioMode` blocker, enabling Web Audio on Android, instantiating
a WaveShaperNode for genuine Overdrive, providing continuous sliders, preventing
native Android from dropping into the stripped-down `<OfflinePlayer />`, and ensuring
AudioContext resume on user gestures & visibility changes completely solves R2
without breaking background audio playback or desktop PyWebView.
```

---

## 3. Caveats

1. **Autoplay Policy & AudioContext Suspension**:
   Web Audio contexts in Chromium start in `"suspended"` state until the first user gesture. Any playback initiation (`handlePlay`, `handleToggle`, `handleNext`, `handlePrev`) MUST ensure `audioContext.resume()` is called synchronously within or immediately following user action.
2. **Foreground Service Requirement for Background Audio**:
   Web Audio background playback on Android depends entirely on `ShadowAudioService` running with `FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK` and acquiring `PARTIAL_WAKE_LOCK`. If the service is stopped or destroyed, the OS may pause WebView processing. As long as `ShadowAudioService` is kept running while `isPlaying` is true, background audio will continue smoothly.
3. **Web Browser PWA Fallback**:
   While native Android Capacitor does not need `mobileAudioMode`, standard web browsers running the PWA on low-end mobile devices without a native foreground service might still benefit from a low-power bypass option. The toggle in `SettingsDrawer` can be retained as an explicit "Direct Audio Bypass (Low-Power / Battery Saver)" mode, but must NEVER be forced to `true` by default on native Android.

---

## 4. Conclusion & Recommended Architecture

To satisfy Requirement R2 cleanly, robustly, and without regressions, implement the following architectural enhancements:

### 4.1 Audio Routing & DSP Engine Overhaul (`src/routes/index.tsx`)

1. **Decouple `initAudioContext()` from `mobileAudioMode`**:
   - Change `mobileAudioMode` default:
     ```typescript
     const [mobileAudioMode, setMobileAudioMode] = useState<boolean>(() => {
       if (typeof window === "undefined") return false;
       const stored = localStorage.getItem("slplayer-mobile-audio-mode");
       if (stored !== null) return stored === "true";
       // On native Android, default to false so full Monarch DSP is enabled out-of-the-box!
       if (isNativeAndroid()) return false;
       return false; // Enable DSP by default across all environments
     });
     ```
   - In `initAudioContext()`: Remove the early return `if (mobileAudioMode) return;`. Instead, initialize the Web Audio graph whenever playback starts or DSP is activated. When `dspEnabled` is false, filters remain at neutral gain (0 dB) with overdrive and reverb bypassed.

2. **Implement WaveShaperNode for Monarch Overdrive**:
   - Add `waveShaperRef = useRef<WaveShaperNode | null>(null)` and `overdriveGainRef = useRef<GainNode | null>(null)`.
   - Add state: `const [overdriveGain, setOverdriveGain] = useState(0);` (persisted in `slplayer-dsp-overdrive`).
   - Create the transfer curve generator:
     ```typescript
     const makeOverdriveCurve = (k: number) => {
       const n_samples = 2048;
       const curve = new Float32Array(n_samples);
       if (k <= 0) {
         for (let i = 0; i < n_samples; ++i) curve[i] = (i * 2) / n_samples - 1;
         return curve;
       }
       const deg = Math.PI / 180;
       for (let i = 0; i < n_samples; ++i) {
         const x = (i * 2) / n_samples - 1;
         curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
       }
       return curve;
     };
     ```
   - In `initAudioContext()`, create `const waveShaper = ctx.createWaveShaper(); waveShaper.oversample = "2x"; waveShaper.curve = makeOverdriveCurve(dspEnabled ? overdriveGain : 0);`.
   - Insert into the processing chain:
     `source -> bass -> mid -> treble -> waveShaper -> compressor -> normGain -> analyser -> destination`
     `analyser -> delay -> wetGain -> destination`

3. **Reverb Wet Depth Slider**:
   - Add state: `const [reverbDepth, setReverbDepth] = useState(35);` (0% to 100%, persisted in `slplayer-dsp-reverb-depth`).
   - Synchronize with `reverbRef.current.gain.setValueAtTime(dspEnabled && reverbEnabled ? reverbDepth / 100 : 0, ctx.currentTime)`.

4. **Background & Interruption Resilience**:
   - In `playTrackSync`, `handleToggle`, `handleNext`, `handlePrev`, and in `document.addEventListener("visibilitychange")`, ensure:
     ```typescript
     if (audioContextRef.current && audioContextRef.current.state === "suspended") {
       audioContextRef.current.resume();
     }
     ```

### 4.2 Offline View & Settings Modal Unlocking (`src/routes/index.tsx` & `src/components/Shadow/OfflinePlayer.tsx`)

1. **Native Android Should Always Render Full Holographic UI**:
   - In `src/routes/index.tsx`, update line 1729:
     ```typescript
     // ─── Offline mode: only render simple flat player for Web PWA, NOT native Android! ───
     if (isOffline && hasMounted && !isNativeAndroid()) {
       ...
     }
     ```
   - On native Android, all 97 songs, gates, and holographic visualizer components are local assets. Native Android will always render the full HUD (`SystemHeader`, `MonarchPlayer`, `SettingsDrawer`), ensuring the DSP settings drawer can be opened at any time regardless of internet connectivity.

2. **Add Settings & DSP Modal Access to `OfflinePlayer.tsx`**:
   - Pass `onOpenSettings={() => setIsSettingsOpen(true)}` to `OfflinePlayer`.
   - In `OfflinePlayer.tsx`, add a Settings icon button to the header next to the Offline badge.
   - Render `SettingsDrawer` at the root of `src/routes/index.tsx` so that it is always mounted and accessible in both the full HUD and the offline player.

### 4.3 SettingsDrawer UI Enhancement (`src/components/Shadow/SettingsDrawer.tsx`)

In `SettingsDrawer.tsx`, Section 3 ("Audio DSP & Playback Engine"):
- Add **MONARCH OVERDRIVE** slider (0% to 100%, default 0% or boosted when Monarch Mode is active).
- Add **DUNGEON REVERB DEPTH** slider (0% to 100%, default 35%) alongside the Reverb toggle.
- Keep the three EQ sliders:
  - **BASS BOOST** (-10 dB to +15 dB)
  - **VOCAL MID** (-10 dB to +10 dB)
  - **TREBLE SHINE** (-10 dB to +10 dB)
- Relabel `mobileAudioMode` toggle to: "DIRECT AUDIO BYPASS (BATTERY SAVER)" so users understand it disables DSP processing if desired, but keep it off by default.

---

## 5. Verification Method

### 5.1 Independent Code & Build Verification Commands

1. **Frontend Compilation Check**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer"
   npm run build
   ```
   *Expected Result*: Build completes with exit code 0, bundling into `dist/client/`.

2. **Capacitor Android Sync**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer"
   npx cap sync android
   ```
   *Expected Result*: Assets synced into `android/app/src/main/assets/public/`.

3. **Android Gradle Debug Assembly**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer\android"
   .\gradlew.bat assembleDebug
   ```
   *Expected Result*: `BUILD SUCCESSFUL` with `app-debug.apk` generated.

4. **Desktop PyWebView Execution Check**:
   ```powershell
   cd "D:\Personal Projects\ShadowPlayer"
   python run_pywebview.py
   ```
   *Expected Result*: Desktop HUD launches, backend connects on port 3001, music plays, and DSP equalizer sliders alter audio smoothly with zero console errors.

### 5.2 Offline & Background Audio Verification Protocol (Physical Phone via ADB)

When physical Xiaomi device (`b318e997`) is connected:
1. **Offline Mode**: Put device in Airplane Mode (Wi-Fi and Cellular OFF).
2. **Launch App**: Open Shadow Player APK.
3. **Open DSP Modal**: Tap Settings icon on the top header. Verify the `SettingsDrawer` opens smoothly with all sliders visible (Bass, Mid, Treble, Overdrive, Reverb).
4. **Audible Filter Verification**:
   - Play a song (e.g. "DARK ARIA" or "Echoes of the Void").
   - Move BASS BOOST slider from 0 dB to +15 dB: Verify audible, substantial low-frequency punch.
   - Move VOCAL MID slider from 0 dB to -10 dB: Verify scooped vocals.
   - Move TREBLE SHINE slider from 0 dB to +10 dB: Verify crisp high-end brilliance.
   - Move MONARCH OVERDRIVE slider to 70%: Verify rich harmonic saturation.
   - Toggle DUNGEON REVERB ON and adjust depth to 60%: Verify spatial feedback delay echo.
5. **Background Playback Verification**:
   - With DSP active and song playing, turn off the phone screen (power button to lock screen).
   - Verify audio continues playing without stutter, pause, or crash for >60 seconds.
   - Use headset or lock screen controls to advance to the next track: verify track transitions seamlessly and next song plays through the active DSP filter graph.

### 5.3 Invalidation Conditions
- If `audioContext.createMediaElementSource(audio)` throws `InvalidStateError`, verify it is only called once per `<audio>` element lifecycle.
- If audio goes silent in background on older Android devices, check `adb logcat -s ShadowAudioService:V Chromium:V` for wake lock or process priority drops.
