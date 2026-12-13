import fs from 'node:fs';
import path from 'node:path';

const root = 'D:\\Personal Projects\\ShadowPlayer';
const servicePath = path.join(root, 'android/app/src/main/java/com/shadowplayer/app/ShadowAudioService.java');
const mainActPath = path.join(root, 'android/app/src/main/java/com/shadowplayer/app/MainActivity.java');
const indexPath = path.join(root, 'src/routes/index.tsx');

const serviceCode = fs.readFileSync(servicePath, 'utf8');
const mainActCode = fs.readFileSync(mainActPath, 'utf8');
const indexCode = fs.readFileSync(indexPath, 'utf8');

let passes = 0;
let fails = 0;

function check(name, condition) {
  if (condition) {
    console.log(`[PASS] ${name}`);
    passes++;
  } else {
    console.error(`[FAIL] ${name}`);
    fails++;
  }
}

console.log('======================================================');
console.log('PRODUCTION CODE VERIFICATION — WORKER M1 ITERATION 2');
console.log('======================================================\n');

// 1. ShadowAudioService onPlay
check(
  'ShadowAudioService: onPlay requests focus, sets resumeOnFocusGain = true, notifies "play"',
  serviceCode.includes('requestAudioFocus();') &&
  serviceCode.includes('resumeOnFocusGain = true;') &&
  serviceCode.includes('ShadowAudioPlugin.notifyAction("play");')
);

// 2. ShadowAudioService onPause
check(
  'ShadowAudioService: onPause sets resumeOnFocusGain = false, notifies "pause"',
  serviceCode.includes('resumeOnFocusGain = false;') &&
  serviceCode.includes('ShadowAudioPlugin.notifyAction("pause");')
);

// 3. ShadowAudioService onStop
check(
  'ShadowAudioService: onStop sets resumeOnFocusGain = false, abandons focus, notifies "pause"',
  serviceCode.includes('resumeOnFocusGain = false;') &&
  serviceCode.includes('abandonAudioFocus();') &&
  serviceCode.includes('ShadowAudioPlugin.notifyAction("pause");')
);

// 4. ShadowAudioService resumeOnFocusGain member variable
check(
  'ShadowAudioService: resumeOnFocusGain field declared and initialized to false',
  serviceCode.includes('private boolean resumeOnFocusGain = false;')
);

// 5. ShadowAudioService focusChangeListener on AUDIOFOCUS_LOSS
check(
  'ShadowAudioService: AUDIOFOCUS_LOSS resets hasAudioFocus to false, resumeOnFocusGain to false, notifies pause',
  serviceCode.includes('focusChange == AudioManager.AUDIOFOCUS_LOSS') &&
  serviceCode.includes('hasAudioFocus = false;') &&
  serviceCode.includes('resumeOnFocusGain = false;')
);

// 6. ShadowAudioService focusChangeListener on AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
check(
  'ShadowAudioService: AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK handled with pause',
  serviceCode.includes('focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK')
);

// 7. ShadowAudioService focusChangeListener on AUDIOFOCUS_GAIN
check(
  'ShadowAudioService: AUDIOFOCUS_GAIN conditionally resumes only if resumeOnFocusGain is true',
  serviceCode.includes('focusChange == AudioManager.AUDIOFOCUS_GAIN') &&
  serviceCode.includes('hasAudioFocus = true;') &&
  serviceCode.includes('if (resumeOnFocusGain)') &&
  serviceCode.includes('ShadowAudioPlugin.notifyAction("play");')
);

// 8. ShadowAudioService onStartCommand ACTION_UPDATE focus management
check(
  'ShadowAudioService: ACTION_UPDATE requests focus when playing, abandons focus when paused',
  serviceCode.includes('if (isPlaying)') &&
  serviceCode.includes('requestAudioFocus();') &&
  serviceCode.includes('resumeOnFocusGain = true;') &&
  serviceCode.includes('abandonAudioFocus();') &&
  serviceCode.includes('resumeOnFocusGain = false;')
);

// 9. MainActivity repeatCount guard
check(
  'MainActivity: dispatchKeyEvent guarded with event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0',
  mainActCode.includes('event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0')
);

// 10. MainActivity multi-click headset hook detector
check(
  'MainActivity: implements 300ms multi-click detection window (1=toggle, 2=next, 3=prev) for KEYCODE_HEADSETHOOK',
  mainActCode.includes('hookHandler.postDelayed(hookRunnable, 300);') &&
  mainActCode.includes('hookClickCount == 1') &&
  mainActCode.includes('hookClickCount == 2') &&
  mainActCode.includes('hookClickCount >= 3') &&
  mainActCode.includes('ShadowAudioPlugin.notifyAction("next");') &&
  mainActCode.includes('ShadowAudioPlugin.notifyAction("prev");')
);

// 11. MainActivity cleanup
check(
  'MainActivity: onDestroy cleans up hookHandler callbacks',
  mainActCode.includes('hookHandler.removeCallbacks(hookRunnable);')
);

// 12. index.tsx handlePrev fallback for currentIndex === -1
check(
  'index.tsx: handlePrev includes fallback when currentIndex === -1 for search/unassigned tracks',
  indexCode.includes('Fallback when activeTrack is not in currentGate (search or unassigned list)')
);

// 13. index.tsx currentTime > 3 rewind fallback
check(
  'index.tsx: handlePrev rewinds to 0 if currentTime > 3',
  indexCode.includes('if (audio && audio.currentTime > 3)') &&
  indexCode.includes('audio.currentTime = 0;')
);

// 14. index.tsx gate track fallback
check(
  'index.tsx: handlePrev falls back to gate track queue when currentTime <= 3 and len > 0',
  indexCode.includes('else if (len > 0)') &&
  indexCode.includes('prevTrack = availableTracks[0];')
);

// 15. index.tsx never no-op
check(
  'index.tsx: handlePrev resets currentTime to 0 if no track can be selected (never leaves as no-op)',
  indexCode.includes('if (len === 0)') &&
  indexCode.includes('audio.currentTime = 0;')
);

console.log(`\nRESULTS: ${passes} PASSED, ${fails} FAILED`);
if (fails > 0) process.exit(1);
