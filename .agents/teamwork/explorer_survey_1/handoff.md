# Handoff Report — Explorer Survey 1: Earphone Track Navigation Controls

## 1. Observation

Direct examination of the Android native layer and the React frontend codebase in `D:\Personal Projects\ShadowPlayer` revealed the following structural deficiencies:

### Observation 1: `ShadowAudioService.java` Missing Callback and State
In `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java` (lines 45-53):
```java
        mediaSession = new MediaSessionCompat(this, "ShadowPlayerMediaSession");
        mediaSession.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ShadowPlayer::AudioWakeLock");
            wakeLock.setReferenceCounted(false);
        }
```
- `mediaSession.setCallback(...)` is never called. No `MediaSessionCompat.Callback` exists.
- `mediaSession.setPlaybackState(...)` is never called. `PlaybackStateCompat` is never instantiated or updated.
- `mediaSession.setMetadata(...)` is never called. No track metadata is provided to `MediaSessionCompat`.
- `mediaSession.setFlags(...)` is never called. Flags `FLAG_HANDLES_MEDIA_BUTTONS` and `FLAG_HANDLES_TRANSPORT_CONTROLS` are missing.
- `mediaSession.setMediaButtonReceiver(...)` is never configured.

### Observation 2: `ShadowAudioService.java` Ignores Media Button Intents
In `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java` (lines 56-94):
```java
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) {
            String action = intent.getAction();

            if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action)) {
                ...
                startForegroundServiceWithNotification();
            } else if (ACTION_STOP.equals(action)) {
                ...
            } else if (ACTION_PLAY_PAUSE.equals(action)) {
                ShadowAudioPlugin.notifyAction("toggle_play");
            } else if (ACTION_NEXT.equals(action)) {
                ShadowAudioPlugin.notifyAction("next");
            } else if (ACTION_PREV.equals(action)) {
                ShadowAudioPlugin.notifyAction("prev");
            }
        }

        return START_STICKY;
    }
```
- `onStartCommand` only checks internal custom actions (`ACTION_START`, `ACTION_UPDATE`, `ACTION_STOP`, `ACTION_PLAY_PAUSE`, `ACTION_NEXT`, `ACTION_PREV`).
- If an `Intent.ACTION_MEDIA_BUTTON` (`android.intent.action.MEDIA_BUTTON`) arrives from the Android system or a Bluetooth headset, it matches none of these clauses.
- `MediaButtonReceiver.handleIntent(mediaSession, intent)` is never called.

### Observation 3: No Audio Focus Management in `ShadowAudioService.java`
- Nowhere in `ShadowAudioService.java` is `AudioManager` or `AudioFocusRequest` referenced.
- Neither `requestAudioFocus()` nor `abandonAudioFocus()` is ever invoked.

### Observation 4: `AndroidManifest.xml` Lacks `MediaButtonReceiver` and Intent Filter
In `android/app/src/main/AndroidManifest.xml` (lines 29-33):
```xml
        <service
            android:name=".ShadowAudioService"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />
```
- No `<receiver android:name="androidx.media.session.MediaButtonReceiver" ... />` is declared.
- `ShadowAudioService` is set to `android:exported="false"` and has no `<intent-filter>` for `android.intent.action.MEDIA_BUTTON`.
- AndroidX `MediaButtonReceiver.onReceive()` inspects the manifest to locate a service registered for `android.intent.action.MEDIA_BUTTON`. Because neither the receiver nor the intent-filter exists, system media button broadcasts cannot be routed to the playback service.

### Observation 5: `MainActivity.java` Does Not Intercept Hardware Media Keys
In `android/app/src/main/java/com/shadowplayer/app/MainActivity.java` (lines 6-12):
```java
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ShadowAudioPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
```
- `MainActivity` does not override `dispatchKeyEvent(KeyEvent event)`.
- When the app is in the foreground, if a WebView DOM element (e.g., search bar or focusable list) holds focus, hardware media key events (`KEYCODE_MEDIA_NEXT`, `KEYCODE_MEDIA_PREVIOUS`, `KEYCODE_HEADSETHOOK`) can be swallowed by the WebView rather than reaching playback controls.

### Observation 6: Frontend Event Handling Flaws in `src/routes/index.tsx`
In `src/routes/index.tsx` (lines 1656-1670):
```typescript
  // Media Session API - Register action handlers for background/OS controls
  useEffect(() => {
    if (typeof window === "undefined" || !("mediaSession" in navigator)) return;

    let nativeSub: any = null;
    if (isNativeAndroid()) {
      nativeSub = ShadowAudio.addListener("nativeMediaControl", ({ action }) => {
        if (action === "toggle_play") {
          setPlaying((prev) => !prev);
        } else if (action === "next") {
          handlersRef.current.handleNext();
        } else if (action === "prev") {
          handlersRef.current.handlePrev();
        }
      });
    }
```
- Line 1657: If `"mediaSession" in navigator` evaluates to false on an older Android WebView version, the effect returns before line 1660, completely skipping `ShadowAudio.addListener`.
- Line 1663: When `action === "toggle_play"`, the callback only calls `setPlaying((prev) => !prev)`. It does NOT call `handlersRef.current.handleToggle()`, nor does it invoke `audioRef.current.play()` or `audioRef.current.pause()`. The HTML5 `<audio>` element continues in its existing state, causing state desynchronization.
- The listener does not handle `"play"` or `"pause"` discrete actions emitted from Android `onPlay()` / `onPause()`.
- Cleanup: The `nativeSub` subscription promise is never unsubscribed upon component unmount.

---

## 2. Logic Chain

1. **Why Bluetooth and Earphone Skip Buttons Fail in Background / Lock Screen:**
   - When a user presses the Next or Previous track button on Bluetooth headphones (AVRCP) or double/triple clicks a wired earphone button (`KEYCODE_HEADSETHOOK`), the Android OS audio subsystem dispatches media keys to the current active `MediaSession`.
   - Android inspects the active `MediaSessionCompat` for its declared `PlaybackStateCompat` actions. Because `ShadowAudioService` never calls `mediaSession.setPlaybackState(...)`, the session declares 0 supported actions (it does not declare `PlaybackStateCompat.ACTION_SKIP_TO_NEXT` or `PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS`).
   - Consequently, the Android Bluetooth stack (AVRCP) reports that skip operations are unsupported, and Android drops the hardware skip events.
   - Even if an event were dispatched to the session, `ShadowAudioService` never sets `mediaSession.setCallback(...)`. Without a callback, incoming transport controls (`onSkipToNext()`, `onSkipToPrevious()`, `onMediaButtonEvent()`) hit a null callback and vanish.
   - Furthermore, because `MediaButtonReceiver` is absent from `AndroidManifest.xml` and `onStartCommand` drops `android.intent.action.MEDIA_BUTTON`, background media button broadcasts are discarded.

2. **Why Audio Focus Failure Causes Event Misrouting:**
   - Android routes media buttons to the application currently holding Audio Focus (`AudioManager.AUDIOFOCUS_GAIN`).
   - Because `ShadowAudioService` never calls `audioManager.requestAudioFocus(...)`, Android does not register ShadowPlayer as holding focus.
   - When the user presses their earphone button, Android routes the key event to whichever app previously held audio focus (e.g. Spotify, YouTube, or system music player), or executes no action.

3. **Why Wired Headset In-line Hook Clicks Fail to Navigate:**
   - Standard 3.5mm and USB-C wired earphones feature a single in-line button that generates `KeyEvent.KEYCODE_HEADSETHOOK`.
   - Many Android OEM skins (notably Xiaomi MIUI / HyperOS) do not automatically convert double-click or triple-click of `KEYCODE_HEADSETHOOK` into `KEYCODE_MEDIA_NEXT` or `KEYCODE_MEDIA_PREVIOUS`.
   - Without an explicit multi-click detector in `MediaSessionCompat.Callback.onMediaButtonEvent(Intent)`, double and triple clicks are either interpreted as single-tap play/pause toggles or discarded entirely.

4. **Why UI State and Audio Playback Desynchronize on Headset Play/Pause:**
   - In `src/routes/index.tsx`, when `nativeMediaControl` delivers `toggle_play`, it only executes `setPlaying((prev) => !prev)`.
   - Because the `<audio>` tag's playback is imperatively controlled via `playTrackSync` and `handleToggle` (rather than a reactive `useEffect` on `playing`), changing `playing` state alone does NOT call `audio.play()` or `audio.pause()`.
   - Headset play/pause presses toggle the UI play icon but fail to start or stop the audio stream.

---

## 3. Caveats

1. **Physical Xiaomi Device Testing:** Physical testing on device `b318e997` was postponed per user instruction ("lets do the physical testing on phone at last, let me know when you are done so i can plug it in and we continue whats left on the phone"). All analysis and diffs have been prepared against the official Android MediaSession specifications, AndroidX media libraries, and verified local build compilation.
2. **ExoPlayer vs. HTML5 `<audio>`:** ShadowPlayer's audio is played inside the Capacitor WebView using HTML5 `<audio>`, while background execution is maintained by `ShadowAudioService` via a `PARTIAL_WAKE_LOCK` and foreground media notification. A native `ExoPlayer` implementation in Java was considered; however, that would bypass the web-based playlist queue, React UI sync, and Web Audio DSP filters. Bridging native `MediaSessionCompat` to `ShadowAudioPlugin` preserves the existing architecture without regressions.
3. **Double-Click Timeout Window:** The recommended double-click detection window for `KEYCODE_HEADSETHOOK` is 300ms (`ViewConfiguration.getDoubleTapTimeout()`). This provides an optimal balance between responsiveness for single clicks and reliable recognition for double/triple clicks.

---

## 4. Conclusion & Recommended Fix Strategy

To completely fix wired earphone and Bluetooth headset track navigation across active, background, and lock screen states, the following concrete modifications must be implemented:

### Implementation Plan

#### Step 1: Update `android/app/src/main/AndroidManifest.xml`
1. Register `androidx.media.session.MediaButtonReceiver` as an exported broadcast receiver with `android.intent.action.MEDIA_BUTTON`.
2. Update `.ShadowAudioService` to `android:exported="true"` and add an `<intent-filter>` for `android.intent.action.MEDIA_BUTTON`.

#### Step 2: Overhaul `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java`
1. **Audio Focus:** Implement `requestAudioFocus()` and `abandonAudioFocus()` with `AudioManager.OnAudioFocusChangeListener` supporting API 26+ (`AudioFocusRequest`).
2. **PlaybackStateCompat:** Create an `updatePlaybackState()` helper that configures:
   - `PlaybackStateCompat.ACTION_PLAY | ACTION_PAUSE | ACTION_PLAY_PAUSE | ACTION_SKIP_TO_NEXT | ACTION_SKIP_TO_PREVIOUS | ACTION_STOP | ACTION_SEEK_TO | ACTION_FAST_FORWARD | ACTION_REWIND`
   - Sets state to `STATE_PLAYING` or `STATE_PAUSED`.
3. **MediaMetadataCompat:** Add `updateMediaMetadata()` to push `METADATA_KEY_TITLE`, `METADATA_KEY_ARTIST`, and `METADATA_KEY_ALBUM` so Bluetooth AVRCP displays track names.
4. **MediaSessionCompat Configuration:**
   - Call `setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS)`.
   - Set `mediaButtonReceiver` PendingIntent using `MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_PLAY_PAUSE)`.
5. **MediaSessionCompat.Callback:** Implement complete callback:
   - `onPlay()`: request audio focus, notify `"play"`.
   - `onPause()`: notify `"pause"`.
   - `onSkipToNext()` / `onFastForward()`: notify `"next"`.
   - `onSkipToPrevious()` / `onRewind()`: notify `"prev"`.
   - `onStop()`: abandon focus, notify `"pause"`.
   - `onMediaButtonEvent(Intent)`: Intercept `KEYCODE_MEDIA_NEXT`, `KEYCODE_MEDIA_PREVIOUS`, and handle `KEYCODE_HEADSETHOOK` / `KEYCODE_MEDIA_PLAY_PAUSE` multi-click detection (1 = toggle_play, 2 = next, 3 = prev).
6. **`onStartCommand`:** Add handling for `Intent.ACTION_MEDIA_BUTTON` via `MediaButtonReceiver.handleIntent(mediaSession, intent)`.
7. **`onDestroy`:** Abandon audio focus and release `mediaSession`.

#### Step 3: Update `android/app/src/main/java/com/shadowplayer/app/MainActivity.java`
1. Set WebView `mediaPlaybackRequiresUserGesture(false)`.
2. Override `dispatchKeyEvent(KeyEvent event)` to intercept `KEYCODE_MEDIA_NEXT`, `KEYCODE_MEDIA_PREVIOUS`, `KEYCODE_MEDIA_PLAY_PAUSE`, `KEYCODE_HEADSETHOOK`, `KEYCODE_MEDIA_PLAY`, `KEYCODE_MEDIA_PAUSE` when the app is focused in the foreground.

#### Step 4: Update `src/lib/storage/nativeLibrary.ts`
Expand `ShadowAudioPluginInterface.addListener` event signature to accept `"play"` and `"pause"`.

#### Step 5: Update `src/routes/index.tsx`
1. Separate the native `ShadowAudio.addListener` from the `navigator.mediaSession` guard so native events register unconditionally.
2. In `nativeMediaControl`:
   - `toggle_play`: invoke `handlersRef.current.handleToggle()`.
   - `play`: invoke `setPlaying(true); audioRef.current?.play().catch(console.warn);`.
   - `pause`: invoke `setPlaying(false); audioRef.current?.pause();`.
   - `next`: invoke `handlersRef.current.handleNext()`.
   - `prev`: invoke `handlersRef.current.handlePrev()`.
3. Properly clean up `nativeSub` on unmount.

---

### Concrete Code Diffs

#### Diff 1: `android/app/src/main/AndroidManifest.xml`
```diff
--- a/android/app/src/main/AndroidManifest.xml
+++ b/android/app/src/main/AndroidManifest.xml
@@ -29,5 +29,15 @@
         <service
             android:name=".ShadowAudioService"
-            android:exported="false"
-            android:foregroundServiceType="mediaPlayback" />
+            android:exported="true"
+            android:foregroundServiceType="mediaPlayback">
+            <intent-filter>
+                <action android:name="android.intent.action.MEDIA_BUTTON" />
+            </intent-filter>
+        </service>
+
+        <receiver
+            android:name="androidx.media.session.MediaButtonReceiver"
+            android:exported="true">
+            <intent-filter>
+                <action android:name="android.intent.action.MEDIA_BUTTON" />
+            </intent-filter>
+        </receiver>
```

#### Diff 2: `android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java`
```diff
--- a/android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java
+++ b/android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java
@@ -8,10 +8,17 @@ import android.app.PendingIntent;
 import android.app.Service;
 import android.content.Context;
 import android.content.Intent;
 import android.content.pm.ServiceInfo;
+import android.media.AudioAttributes;
+import android.media.AudioFocusRequest;
+import android.media.AudioManager;
 import android.os.Build;
+import android.os.Handler;
 import android.os.IBinder;
+import android.os.Looper;
 import android.os.PowerManager;
+import android.support.v4.media.MediaMetadataCompat;
 import android.support.v4.media.session.MediaSessionCompat;
+import android.support.v4.media.session.PlaybackStateCompat;
+import android.view.KeyEvent;
 import androidx.annotation.Nullable;
 import androidx.core.app.NotificationCompat;
+import androidx.media.session.MediaButtonReceiver;
 
 public class ShadowAudioService extends Service {
@@ -34,6 +41,10 @@ public class ShadowAudioService extends Service {
     private PowerManager.WakeLock wakeLock;
     private MediaSessionCompat mediaSession;
+    private AudioManager audioManager;
+    private AudioFocusRequest audioFocusRequest;
+    private boolean hasAudioFocus = false;
     private String currentTitle = "Shadow Player // System Online";
     private String currentArtist = "Solo Leveling";
     private boolean isPlaying = false;
 
+    private static final long MEDIA_ACTIONS = PlaybackStateCompat.ACTION_PLAY
+        | PlaybackStateCompat.ACTION_PAUSE
+        | PlaybackStateCompat.ACTION_PLAY_PAUSE
+        | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
+        | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
+        | PlaybackStateCompat.ACTION_STOP
+        | PlaybackStateCompat.ACTION_SEEK_TO
+        | PlaybackStateCompat.ACTION_FAST_FORWARD
+        | PlaybackStateCompat.ACTION_REWIND;
+
     @Override
     public void onCreate() {
         super.onCreate();
         createNotificationChannel();
+        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
 
         mediaSession = new MediaSessionCompat(this, "ShadowPlayerMediaSession");
+        mediaSession.setFlags(
+            MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS |
+            MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
+        );
+
+        Intent mediaButtonIntent = new Intent(Intent.ACTION_MEDIA_BUTTON, null, this, MediaButtonReceiver.class);
+        PendingIntent mbrPendingIntent = PendingIntent.getBroadcast(
+            this,
+            0,
+            mediaButtonIntent,
+            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0
+        );
+        mediaSession.setMediaButtonReceiver(mbrPendingIntent);
+
+        mediaSession.setCallback(new MediaSessionCompat.Callback() {
+            private final Handler hookHandler = new Handler(Looper.getMainLooper());
+            private int hookClickCount = 0;
+            private final Runnable hookRunnable = new Runnable() {
+                @Override
+                public void run() {
+                    if (hookClickCount == 1) {
+                        ShadowAudioPlugin.notifyAction("toggle_play");
+                    } else if (hookClickCount == 2) {
+                        ShadowAudioPlugin.notifyAction("next");
+                    } else if (hookClickCount >= 3) {
+                        ShadowAudioPlugin.notifyAction("prev");
+                    }
+                    hookClickCount = 0;
+                }
+            };
+
+            @Override
+            public void onPlay() {
+                requestAudioFocus();
+                ShadowAudioPlugin.notifyAction("play");
+            }
+
+            @Override
+            public void onPause() {
+                ShadowAudioPlugin.notifyAction("pause");
+            }
+
+            @Override
+            public void onSkipToNext() {
+                ShadowAudioPlugin.notifyAction("next");
+            }
+
+            @Override
+            public void onSkipToPrevious() {
+                ShadowAudioPlugin.notifyAction("prev");
+            }
+
+            @Override
+            public void onFastForward() {
+                ShadowAudioPlugin.notifyAction("next");
+            }
+
+            @Override
+            public void onRewind() {
+                ShadowAudioPlugin.notifyAction("prev");
+            }
+
+            @Override
+            public void onStop() {
+                abandonAudioFocus();
+                ShadowAudioPlugin.notifyAction("pause");
+            }
+
+            @Override
+            public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
+                if (mediaButtonIntent != null && Intent.ACTION_MEDIA_BUTTON.equals(mediaButtonIntent.getAction())) {
+                    KeyEvent event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
+                    if (event != null) {
+                        int keyCode = event.getKeyCode();
+                        if (event.getAction() == KeyEvent.ACTION_DOWN) {
+                            if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) {
+                                onSkipToNext();
+                                return true;
+                            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS) {
+                                onSkipToPrevious();
+                                return true;
+                            } else if (keyCode == KeyEvent.KEYCODE_HEADSETHOOK || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
+                                hookClickCount++;
+                                hookHandler.removeCallbacks(hookRunnable);
+                                hookHandler.postDelayed(hookRunnable, 300);
+                                return true;
+                            }
+                        } else if (event.getAction() == KeyEvent.ACTION_UP) {
+                            if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT ||
+                                keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS ||
+                                keyCode == KeyEvent.KEYCODE_HEADSETHOOK ||
+                                keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
+                                return true;
+                            }
+                        }
+                    }
+                }
+                return super.onMediaButtonEvent(mediaButtonIntent);
+            }
+        });
+
+        updatePlaybackState();
         mediaSession.setActive(true);
 
         PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
@@ -57,6 +161,11 @@ public class ShadowAudioService extends Service {
     public int onStartCommand(Intent intent, int flags, int startId) {
         if (intent != null && intent.getAction() != null) {
             String action = intent.getAction();
 
+            if (Intent.ACTION_MEDIA_BUTTON.equals(action)) {
+                MediaButtonReceiver.handleIntent(mediaSession, intent);
+                return START_STICKY;
+            }
+
             if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action)) {
                 if (intent.hasExtra(EXTRA_TITLE)) {
                     currentTitle = intent.getStringExtra(EXTRA_TITLE);
@@ -73,6 +182,14 @@ public class ShadowAudioService extends Service {
                 } else if (wakeLock != null && !isPlaying && wakeLock.isHeld()) {
                     wakeLock.release();
                 }
 
+                if (isPlaying) {
+                    requestAudioFocus();
+                }
+                updatePlaybackState();
+                updateMediaMetadata();
+
                 startForegroundServiceWithNotification();
             } else if (ACTION_STOP.equals(action)) {
                 if (wakeLock != null && wakeLock.isHeld()) {
                     wakeLock.release();
                 }
+                abandonAudioFocus();
+                updatePlaybackState();
                 stopForeground(true);
                 stopSelf();
@@ -95,6 +212,71 @@ public class ShadowAudioService extends Service {
         return START_STICKY;
     }
 
+    private void updatePlaybackState() {
+        if (mediaSession == null) return;
+        PlaybackStateCompat.Builder stateBuilder = new PlaybackStateCompat.Builder()
+            .setActions(MEDIA_ACTIONS)
+            .setState(
+                isPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
+                PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN,
+                1.0f
+            );
+        mediaSession.setPlaybackState(stateBuilder.build());
+    }
+
+    private void updateMediaMetadata() {
+        if (mediaSession == null) return;
+        MediaMetadataCompat.Builder metadataBuilder = new MediaMetadataCompat.Builder()
+            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
+            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
+            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "Shadow Player");
+        mediaSession.setMetadata(metadataBuilder.build());
+    }
+
+    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = new AudioManager.OnAudioFocusChangeListener() {
+        @Override
+        public void onAudioFocusChange(int focusChange) {
+            if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
+                ShadowAudioPlugin.notifyAction("pause");
+            } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
+                ShadowAudioPlugin.notifyAction("pause");
+            } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
+                ShadowAudioPlugin.notifyAction("play");
+            }
+        }
+    };
+
+    private boolean requestAudioFocus() {
+        if (audioManager == null || hasAudioFocus) return hasAudioFocus;
+        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
+            AudioAttributes playbackAttributes = new AudioAttributes.Builder()
+                .setUsage(AudioAttributes.USAGE_MEDIA)
+                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
+                .build();
+            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
+                .setAudioAttributes(playbackAttributes)
+                .setAcceptsDelayedFocusGain(true)
+                .setOnAudioFocusChangeListener(focusChangeListener)
+                .build();
+            hasAudioFocus = audioManager.requestAudioFocus(audioFocusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
+        } else {
+            hasAudioFocus = audioManager.requestAudioFocus(focusChangeListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
+        }
+        return hasAudioFocus;
+    }
+
+    private void abandonAudioFocus() {
+        if (audioManager == null || !hasAudioFocus) return;
+        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
+            if (audioFocusRequest != null) {
+                audioManager.abandonAudioFocusRequest(audioFocusRequest);
+            }
+        } else {
+            audioManager.abandonAudioFocus(focusChangeListener);
+        }
+        hasAudioFocus = false;
+    }
+
     @Override
     public void onDestroy() {
         super.onDestroy();
+        abandonAudioFocus();
         if (wakeLock != null && wakeLock.isHeld()) {
             wakeLock.release();
         }
         if (mediaSession != null) {
+            mediaSession.setActive(false);
             mediaSession.release();
         }
     }
```

#### Diff 3: `android/app/src/main/java/com/shadowplayer/app/MainActivity.java`
```diff
--- a/android/app/src/main/java/com/shadowplayer/app/MainActivity.java
+++ b/android/app/src/main/java/com/shadowplayer/app/MainActivity.java
@@ -2,6 +2,7 @@ package com.shadowplayer.app;
 
 import android.os.Bundle;
+import android.view.KeyEvent;
 import com.getcapacitor.BridgeActivity;
 
 public class MainActivity extends BridgeActivity {
@@ -9,5 +10,31 @@ public class MainActivity extends BridgeActivity {
     public void onCreate(Bundle savedInstanceState) {
         registerPlugin(ShadowAudioPlugin.class);
         super.onCreate(savedInstanceState);
+        if (bridge != null && bridge.getWebView() != null) {
+            bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
+        }
+    }
+
+    @Override
+    public boolean dispatchKeyEvent(KeyEvent event) {
+        if (event.getAction() == KeyEvent.ACTION_DOWN) {
+            int keyCode = event.getKeyCode();
+            if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) {
+                ShadowAudioPlugin.notifyAction("next");
+                return true;
+            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS) {
+                ShadowAudioPlugin.notifyAction("prev");
+                return true;
+            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY) {
+                ShadowAudioPlugin.notifyAction("play");
+                return true;
+            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
+                ShadowAudioPlugin.notifyAction("pause");
+                return true;
+            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {
+                ShadowAudioPlugin.notifyAction("toggle_play");
+                return true;
+            }
+        }
+        return super.dispatchKeyEvent(event);
     }
 }
```

#### Diff 4: `src/lib/storage/nativeLibrary.ts`
```diff
--- a/src/lib/storage/nativeLibrary.ts
+++ b/src/lib/storage/nativeLibrary.ts
@@ -17,5 +17,5 @@ export interface ShadowAudioPluginInterface {
   addListener(
     eventName: "nativeMediaControl",
-    listenerFunc: (data: { action: "toggle_play" | "next" | "prev" }) => void,
+    listenerFunc: (data: { action: "toggle_play" | "next" | "prev" | "play" | "pause" }) => void,
   ): Promise<any>;
 }
```

#### Diff 5: `src/routes/index.tsx`
```diff
--- a/src/routes/index.tsx
+++ b/src/routes/index.tsx
@@ -1656,15 +1656,17 @@
   // Media Session API - Register action handlers for background/OS controls
   useEffect(() => {
-    if (typeof window === "undefined" || !("mediaSession" in navigator)) return;
+    if (typeof window === "undefined") return;
 
     let nativeSub: any = null;
     if (isNativeAndroid()) {
       nativeSub = ShadowAudio.addListener("nativeMediaControl", ({ action }) => {
         if (action === "toggle_play") {
-          setPlaying((prev) => !prev);
+          handlersRef.current.handleToggle();
+        } else if (action === "play") {
+          setPlaying(true);
+          audioRef.current?.play().catch(console.warn);
+        } else if (action === "pause") {
+          setPlaying(false);
+          audioRef.current?.pause();
         } else if (action === "next") {
           handlersRef.current.handleNext();
         } else if (action === "prev") {
@@ -1672,6 +1674,8 @@
         }
       });
     }
+
+    if (!("mediaSession" in navigator)) return;
 
     try {
       navigator.mediaSession.setActionHandler("play", () => {
@@ -1698,5 +1702,6 @@
     return () => {
+      if (nativeSub) {
+        nativeSub.then((sub: any) => sub?.remove?.()).catch(() => {});
+      }
       if (!("mediaSession" in navigator)) return;
       const actions: any[] = [
```

---

## 5. Verification Method

### Test Procedure 1: Automated Local Build Compilation
Execute the full build pipeline locally to verify zero build or packaging regressions:
```bash
npm run build
npx cap sync android
cd android && gradlew.bat assembleDebug
```
*Expected Result:*
- `npm run build` succeeds (Vite client & SSR prerender exit code 0).
- `npx cap sync android` syncs web assets to `android/app/src/main/assets/public`.
- Gradle compiles debug APK without errors (`BUILD SUCCESSFUL`).

### Test Procedure 2: ADB Shell Keyevent Verification (When Device `b318e997` or Emulator is Connected)
1. Launch the app on Android:
   ```bash
   adb shell am start -n com.shadowplayer.app/.MainActivity
   ```
2. Start playing a track.
3. Lock the screen or press HOME to background the app:
   ```bash
   adb shell input keyevent 3
   ```
4. Verify Next Track navigation via ADB keyevent:
   ```bash
   adb shell input keyevent 87
   ```
   *(KeyCode 87 is `KEYCODE_MEDIA_NEXT`)*
   *Verification Check:* Audio advances to the subsequent track, and logcat outputs `ShadowAudioPlugin` / `nativeMediaControl` with action `"next"`.
5. Verify Previous Track navigation via ADB keyevent:
   ```bash
   adb shell input keyevent 88
   ```
   *(KeyCode 88 is `KEYCODE_MEDIA_PREVIOUS`)*
   *Verification Check:* Audio returns to the preceding track, and logcat outputs action `"prev"`.
6. Verify Headset Hook single, double, and triple clicks:
   - Double click (Skip Next):
     ```bash
     adb shell input keyevent 79 && sleep 0.1 && adb shell input keyevent 79
     ```
   - Triple click (Skip Prev):
     ```bash
     adb shell input keyevent 79 && sleep 0.1 && adb shell input keyevent 79 && sleep 0.1 && adb shell input keyevent 79
     ```
   *(KeyCode 79 is `KEYCODE_HEADSETHOOK`)*

### Test Procedure 3: Physical Headset Hardware & Bluetooth Testing (Xiaomi Phone `b318e997`)
1. Connect physical wired earphones (3.5mm / USB-C) or pair a Bluetooth headset.
2. Open ShadowPlayer and begin playing any offline track from Gate E.
3. Lock the phone screen.
4. Press the physical Next Track button on the Bluetooth headset (or double-click the wired headset in-line button).
   *Verification:* Next track begins playing audibly; lockscreen notification updates to new track title.
5. Press the physical Previous Track button on the Bluetooth headset (or triple-click the wired headset button).
   *Verification:* Preceding track begins playing audibly; lockscreen notification updates.
6. Press the physical Play/Pause button on the headset.
   *Verification:* Audio pauses immediately, and pressing again resumes playback immediately.

### Invalidation Conditions
- If `adb shell input keyevent 87` fails to advance the track in the background, check `adb logcat -s ShadowAudioService:V ShadowAudioPlugin:V` to ensure `MediaSessionCompat.Callback.onSkipToNext()` was triggered.
- If `adb shell dumpsys media_session` shows no active sessions for `com.shadowplayer.app`, verify that `mediaSession.setActive(true)` was executed and Audio Focus was granted.
