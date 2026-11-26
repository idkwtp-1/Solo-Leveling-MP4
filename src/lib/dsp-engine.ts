export interface DspState {
  dspEnabled: boolean;
  mobileAudioMode: boolean;
  monarchMode: boolean;
  bassGain: number;
  midGain: number;
  trebleGain: number;
  overdriveGain: number;
  reverbEnabled: boolean;
  reverbDepth: number;
}

export interface EffectiveDspParams {
  active: boolean;
  bassDb: number;
  midDb: number;
  trebleDb: number;
  drive: number;
  preDriveGain: number;
  postDriveGain: number;
  reverbWet: number;
  reverbDry: number;
}

/**
 * Single source of truth for effective Web Audio DSP parameters.
 * Guarantees `reverbWet === 0` whenever `reverbEnabled === false`,
 * and zeroes all processing when `mobileAudioMode === true` or DSP & Monarch are both OFF.
 */
export function computeEffectiveDspParams(state: DspState): EffectiveDspParams {
  if (state.mobileAudioMode || (!state.dspEnabled && !state.monarchMode)) {
    return {
      active: false,
      bassDb: 0,
      midDb: 0,
      trebleDb: 0,
      drive: 0,
      preDriveGain: 1,
      postDriveGain: 1,
      reverbWet: 0,
      reverbDry: 1,
    };
  }

  const bassDb = state.monarchMode
    ? Math.min(18, Math.max(10, state.dspEnabled ? state.bassGain + 6 : 10))
    : state.bassGain;

  const midDb = state.monarchMode
    ? Math.max(-15, Math.min(-2, state.dspEnabled ? state.midGain - 2 : -2))
    : state.midGain;

  const trebleDb = state.monarchMode
    ? Math.min(18, Math.max(4, state.dspEnabled ? state.trebleGain + 2 : 4))
    : state.trebleGain;

  const drive = state.monarchMode
    ? Math.max(state.overdriveGain, 4.5)
    : state.overdriveGain;

  const preDriveGain = drive > 0 ? 1 + drive * 0.35 : 1.0;
  const postDriveGain = drive > 0 ? 1 / (1 + drive * 0.14) : 1.0;

  const clampedDepth = Math.max(0, Math.min(100, state.reverbDepth));
  const reverbWet = state.reverbEnabled ? (clampedDepth / 100) * 0.85 : 0;
  const reverbDry = 1 - reverbWet * 0.35;

  return {
    active: true,
    bassDb,
    midDb,
    trebleDb,
    drive,
    preDriveGain,
    postDriveGain,
    reverbWet,
    reverbDry,
  };
}

/**
 * Asymmetric soft-clipping WaveShaper curve for warm harmonic saturation.
 * Strictly linear identity when `drive <= 0`.
 */
export function makeOverdriveCurve(
  drive: number,
  samples = 4096,
): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples);
  if (drive <= 0) {
    for (let i = 0; i < samples; i++) {
      curve[i] = (i * 2) / (samples - 1) - 1;
    }
    return curve;
  }

  const k = 1 + drive * 3.2;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const shaped =
      x >= 0 ? Math.tanh(k * x) : Math.tanh(k * 0.85 * x) * 0.95;
    curve[i] = shaped / norm;
  }
  return curve;
}

/**
 * Synthesize a dark, spacious stereo dungeon impulse response for ConvolverNode
 * (100% offline, zero external audio assets).
 */
export function createDungeonImpulseResponse(
  ctx: BaseAudioContext,
  durationSec = 2.4,
  decay = 2.8,
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      const noise = (Math.random() * 2 - 1) * env;
      // Subtle low-pass smoothing for natural dark dungeon ambience
      prev = prev * 0.65 + noise * 0.35;
      data[i] = prev;
    }
  }
  return impulse;
}
