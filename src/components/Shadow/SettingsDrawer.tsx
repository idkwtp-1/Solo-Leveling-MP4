import { motion, AnimatePresence } from "framer-motion";
import { X, Sliders, Monitor, MousePointer, Volume2 } from "lucide-react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  cursorMode: string;
  setCursorMode: (mode: string) => void;
  bgIntensity: string;
  setBgIntensity: (intensity: string) => void;
  dspEnabled: boolean;
  setDspEnabled: (enabled: boolean) => void;
  bassGain: number;
  setBassGain: (gain: number) => void;
  midGain: number;
  setMidGain: (gain: number) => void;
  trebleGain: number;
  setTrebleGain: (gain: number) => void;
  reverbEnabled: boolean;
  setReverbEnabled: (enabled: boolean) => void;
  reverbDepth?: number;
  setReverbDepth?: (depth: number) => void;
  overdriveGain?: number;
  setOverdriveGain?: (gain: number) => void;
  normalizationEnabled: boolean;
  setNormalizationEnabled: (enabled: boolean) => void;
  mobileAudioMode?: boolean;
  setMobileAudioMode?: (enabled: boolean) => void;
  onResetDsp?: () => void;
  isMobile?: boolean;
  backendHost?: string;
  onBackendHostChange?: (host: string) => void;
  onSaveBackendHost?: (host: string) => void;
};

const CURSOR_OPTIONS = [
  {
    id: "monarch",
    name: "🔮 Shadow Monarch",
    desc: "Dark purple flames + lightning arcs",
  },
  {
    id: "kamish",
    name: "⚔️ Kamish's Wrath",
    desc: "Red/gold blade shards + shatter blast",
  },
  {
    id: "gate",
    name: "🌀 System Gate",
    desc: "Swirling black portal + spatial fragments",
  },
  {
    id: "sovereign",
    name: "👑 Sovereignty",
    desc: "Golden crown + bowing subject dust",
  },
  {
    id: "beru",
    name: "💀 Shadow Army",
    desc: "Claw scratch + green matrix escorts",
  },
  {
    id: "default",
    name: "🖱️ Default System",
    desc: "Standard browser cursor (no visual effects)",
  },
];

const BG_OPTIONS = [
  { id: "off", name: "OFF" },
  { id: "subtle", name: "SUBTLE" },
  { id: "medium", name: "MEDIUM" },
  { id: "intense", name: "INTENSE" },
];

export function SettingsDrawer({
  isOpen,
  onClose,
  cursorMode,
  setCursorMode,
  bgIntensity,
  setBgIntensity,
  dspEnabled,
  setDspEnabled,
  bassGain,
  setBassGain,
  midGain,
  setMidGain,
  trebleGain,
  setTrebleGain,
  reverbEnabled,
  setReverbEnabled,
  reverbDepth = 35,
  setReverbDepth,
  overdriveGain = 0,
  setOverdriveGain,
  normalizationEnabled,
  setNormalizationEnabled,
  mobileAudioMode = false,
  setMobileAudioMode,
  onResetDsp,
  isMobile = false,
  backendHost = "",
  onBackendHostChange,
  onSaveBackendHost,
}: Props) {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop Blur Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs cursor-pointer"
          />

          {/* Settings Side Panel */}
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 220 }}
            className="fixed top-0 right-0 bottom-0 w-full sm:w-[400px] z-[55] bg-surface/95 border-l border-primary/25 backdrop-blur-xl px-6 pb-6 pt-[max(env(safe-area-inset-top,32px),32px)] overflow-y-auto flex flex-col font-mono"
            style={{
              boxShadow:
                "-8px 0 32px rgba(0, 0, 0, 0.5), -2px 0 10px oklch(0.82 0.16 220 / 0.15)",
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-border mb-6">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-primary animate-pulse" />
                <span className="font-display text-sm tracking-[0.2em] text-glow-blue">
                  // SYSTEM SETTINGS
                </span>
              </div>
              <button
                onClick={onClose}
                className="tap-press p-1 border border-border hover:border-primary text-muted-foreground hover:text-primary transition-all duration-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-8 pr-1">
              {isMobile && (
                <div className="space-y-3">
                  <div className="font-display text-[11px] text-primary tracking-[0.2em] border-b border-border/10 pb-1.5">
                    PC DOWNLOAD SERVER
                  </div>
                  <label className="block space-y-2 font-mono text-[10px] text-muted-foreground">
                    <span>PC ADDRESS ON YOUR WI-FI</span>
                    <input
                      type="text"
                      value={backendHost}
                      onChange={(event) => onBackendHostChange?.(event.target.value)}
                      placeholder="192.168.1.25"
                      autoCapitalize="none"
                      autoCorrect="off"
                      className="w-full bg-background/60 border border-primary/30 px-3 py-2 text-foreground outline-none focus:border-primary"
                    />
                  </label>
                  <p className="font-mono text-[9px] leading-relaxed text-muted-foreground">
                    Keep ShadowPlayer running on that PC. Save the address and reconnect to search and download tracks.
                  </p>
                  <button
                    type="button"
                    onClick={() => onSaveBackendHost?.(backendHost.trim())}
                    className="w-full border border-primary/50 px-3 py-2 font-mono text-[10px] tracking-widest text-primary hover:bg-primary/10"
                  >
                    SAVE & RECONNECT
                  </button>
                </div>
              )}

              {/* Section 1: Cursors (Desktop only) */}
              {!isMobile && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 font-display text-[11px] text-primary tracking-[0.2em] border-b border-border/10 pb-1.5">
                    <MousePointer className="h-3 w-3" />
                    CURSOR SYSTEM
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {CURSOR_OPTIONS.map((c) => {
                      const active = cursorMode === c.id;
                      return (
                        <button
                          key={c.id}
                          onClick={() => setCursorMode(c.id)}
                          className={`tap-press w-full text-left p-2.5 border transition-all duration-200 flex flex-col relative overflow-hidden group cursor-pointer ${
                            active
                              ? "bg-primary/5 border-primary"
                              : "bg-background/25 border-border/30 hover:border-primary/50"
                          }`}
                        >
                          {/* active diagonal corner glow */}
                          {active && (
                            <div className="absolute top-0 right-0 w-6 h-6 bg-primary opacity-20 rotate-45 translate-x-3 -translate-y-3" />
                          )}
                          <span
                            className={`text-[11px] font-bold ${active ? "text-primary" : "text-foreground"}`}
                          >
                            {c.name}
                          </span>
                          <span className="text-[9px] text-muted-foreground mt-0.5 group-hover:text-foreground/80 transition-colors">
                            {c.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section 2: Animated Background */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 font-display text-[11px] text-primary tracking-[0.2em] border-b border-border/10 pb-1.5">
                  <Monitor className="h-3 w-3" />
                  ATMOSPHERIC ABYSS
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {BG_OPTIONS.map((b) => {
                    const active = bgIntensity === b.id;
                    return (
                      <button
                        key={b.id}
                        onClick={() => setBgIntensity(b.id)}
                        className={`tap-press p-2 text-center border font-mono text-[9px] cursor-pointer transition-colors ${
                          active
                            ? "border-primary text-primary bg-primary/5 font-bold"
                            : "border-border/30 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                        }`}
                      >
                        {b.name}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[9px] text-muted-foreground leading-normal italic">
                  Abyss mist and rune particles. Reactive mode pulses to the
                  music frequency.
                </div>
              </div>

              {/* Section 3: Audio DSP & Playback Engine */}
              <div className="space-y-4">
                {/* Mobile / Direct Background Audio Toggle (Mobile only) */}
                {isMobile && setMobileAudioMode && (
                  <div className="p-2.5 rounded bg-surface/30 border border-border/40 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-display text-[11px] text-foreground tracking-wider">
                        <span>📱 DIRECT AUDIO BYPASS</span>
                        {mobileAudioMode && (
                          <span className="text-[8px] bg-primary/20 text-primary px-1.5 py-0.2 rounded border border-primary/30 font-mono">
                            BYPASSED
                          </span>
                        )}
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mobileAudioMode}
                          onChange={(e) => setMobileAudioMode(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-7 h-4 bg-border/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-background after:border-border after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary" />
                      </label>
                    </div>
                    <div className="text-[9px] text-muted-foreground leading-snug">
                      Bypasses Web Audio DSP processing for direct low-power battery-saver audio decoding. Keep OFF to enjoy full Monarch DSP effects.
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between border-b border-border/10 pb-1.5">
                  <div className="flex items-center gap-2 font-display text-[11px] text-primary tracking-[0.2em]">
                    <Volume2 className="h-3 w-3" />
                    MONARCH DSP ENGINE
                  </div>
                  <div className="flex items-center gap-2">
                    {onResetDsp && (
                      <button
                        type="button"
                        onClick={onResetDsp}
                        className="font-mono text-[8px] px-1.5 py-0.5 border border-border/50 hover:border-primary text-muted-foreground hover:text-primary rounded-xs transition-colors cursor-pointer"
                      >
                        RESET EQ
                      </button>
                    )}
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dspEnabled}
                        onChange={(e) => setDspEnabled(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-7 h-4 bg-border/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-background after:border-border after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary" />
                    </label>
                  </div>
                </div>

                {mobileAudioMode && (
                  <div className="p-2 rounded bg-amber-950/40 border border-amber-500/40 text-[9px] text-amber-300 leading-snug">
                    DIRECT AUDIO BYPASS ACTIVE — Turn OFF bypass to enable Monarch DSP.
                  </div>
                )}

                <div
                  className={`space-y-4 transition-all duration-200 ${dspEnabled && !mobileAudioMode ? "opacity-100 pointer-events-auto" : "opacity-30 pointer-events-none"}`}
                >
                  {/* EQ Sliders */}
                  <div className="space-y-3.5">
                    {/* Bass */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-foreground font-bold">
                          BASS BOOST
                        </span>
                        <span
                          className={
                            bassGain > 0
                              ? "text-primary text-glow-blue"
                              : "text-muted-foreground"
                          }
                        >
                          {bassGain > 0 ? `+${bassGain}` : bassGain} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-15"
                        max="15"
                        step="1"
                        aria-label="Bass Boost Gain"
                        aria-valuemin={-15}
                        aria-valuemax={15}
                        aria-valuenow={bassGain}
                        value={bassGain}
                        onChange={(e) => setBassGain(Number(e.target.value))}
                        className="w-full h-1 bg-border/40 rounded-lg appearance-none cursor-pointer accent-primary focus:outline-none"
                      />
                    </div>

                    {/* Mids */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-foreground font-bold">
                          VOCAL MID
                        </span>
                        <span
                          className={
                            midGain > 0
                              ? "text-primary text-glow-blue"
                              : "text-muted-foreground"
                          }
                        >
                          {midGain > 0 ? `+${midGain}` : midGain} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-15"
                        max="15"
                        step="1"
                        aria-label="Vocal Mid Gain"
                        aria-valuemin={-15}
                        aria-valuemax={15}
                        aria-valuenow={midGain}
                        value={midGain}
                        onChange={(e) => setMidGain(Number(e.target.value))}
                        className="w-full h-1 bg-border/40 rounded-lg appearance-none cursor-pointer accent-primary focus:outline-none"
                      />
                    </div>

                    {/* Treble */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-foreground font-bold">
                          TREBLE SHINE
                        </span>
                        <span
                          className={
                            trebleGain > 0
                              ? "text-primary text-glow-blue"
                              : "text-muted-foreground"
                          }
                        >
                          {trebleGain > 0 ? `+${trebleGain}` : trebleGain} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-15"
                        max="15"
                        step="1"
                        aria-label="Treble Shine Gain"
                        aria-valuemin={-15}
                        aria-valuemax={15}
                        aria-valuenow={trebleGain}
                        value={trebleGain}
                        onChange={(e) => setTrebleGain(Number(e.target.value))}
                        className="w-full h-1 bg-border/40 rounded-lg appearance-none cursor-pointer accent-primary focus:outline-none"
                      />
                    </div>

                    {/* Monarch Overdrive (WaveShaper Soft Saturation) */}
                    <div className="space-y-1 pt-1 border-t border-border/10">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-foreground font-bold flex items-center gap-1.5">
                          <span>⚔️ MONARCH OVERDRIVE</span>
                          {overdriveGain > 0 && (
                            <span className="text-[8px] bg-red-500/20 text-red-400 px-1 py-0.2 rounded border border-red-500/30">
                              WARM SATURATION
                            </span>
                          )}
                        </span>
                        <span
                          className={
                            overdriveGain > 0
                              ? "text-red-400 font-bold"
                              : "text-muted-foreground"
                          }
                        >
                          {overdriveGain.toFixed(1)} / 10.0
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="10"
                        step="0.1"
                        aria-label="Monarch Overdrive Saturation"
                        aria-valuemin={0}
                        aria-valuemax={10}
                        aria-valuenow={overdriveGain}
                        value={overdriveGain}
                        onChange={(e) => setOverdriveGain?.(Number(e.target.value))}
                        className="w-full h-1 bg-border/40 rounded-lg appearance-none cursor-pointer accent-red-500 focus:outline-none"
                      />
                      <div className="flex justify-between text-[8px] text-muted-foreground">
                        <span>CLEAN (0.0)</span>
                        <span>TUBE WARMTH</span>
                        <span>SHADOW DRIVE (10.0)</span>
                      </div>
                    </div>
                  </div>

                  {/* Dungeon Reverb */}
                  <div className="space-y-2 border-t border-border/10 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-foreground font-bold flex items-center gap-1.5">
                        <span>🌀 DUNGEON REVERB</span>
                        {reverbEnabled && (
                          <span className="text-[8px] bg-primary/20 text-primary px-1.5 py-0.2 rounded border border-primary/30">
                            ACTIVE
                          </span>
                        )}
                      </span>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reverbEnabled}
                          onChange={(e) => setReverbEnabled(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-7 h-4 bg-border/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-background after:border-border after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary" />
                      </label>
                    </div>

                    {/* Reverb Depth Slider */}
                    <div
                      className={`space-y-1 transition-opacity ${
                        reverbEnabled ? "opacity-100" : "opacity-40"
                      }`}
                    >
                      <div className="flex justify-between text-[10px]">
                        <span className="text-muted-foreground text-[9px]">
                          REVERB DEPTH (SPACE)
                        </span>
                        <span
                          className={
                            reverbEnabled && reverbDepth > 0
                              ? "text-primary font-bold"
                              : "text-muted-foreground"
                          }
                        >
                          {reverbDepth}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        aria-label="Dungeon Reverb Depth"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={reverbDepth}
                        disabled={!reverbEnabled}
                        value={reverbDepth}
                        onChange={(e) => setReverbDepth?.(Number(e.target.value))}
                        className="w-full h-1 bg-border/40 rounded-lg appearance-none cursor-pointer accent-primary focus:outline-none disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {/* Loudness Leveling */}
                  <div className="flex items-center justify-between border-t border-border/10 pt-3">
                    <div className="flex flex-col">
                      <span className="text-[10px] text-foreground font-bold">
                        LOUDNESS LEVELING
                      </span>
                      <span className="text-[8px] text-muted-foreground">
                        Normalize dynamic range spikes
                      </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={normalizationEnabled}
                        onChange={(e) =>
                          setNormalizationEnabled(e.target.checked)
                        }
                        className="sr-only peer"
                      />
                      <div className="w-7 h-4 bg-border/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-background after:border-border after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary" />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Status Indicators */}
            <div className="mt-8 pt-4 border-t border-border/20 text-[9px] text-muted-foreground flex flex-col gap-1">
              <div className="flex justify-between">
                <span>SYSTEM STATUS:</span>
                <span className="text-primary text-glow-blue animate-pulse">
                  OPTIMIZED
                </span>
              </div>
              <div className="flex justify-between">
                <span>DSP CORE:</span>
                <span
                  className={
                    mobileAudioMode
                      ? "text-amber-400"
                      : dspEnabled
                        ? "text-primary text-glow-blue"
                        : "text-muted-foreground"
                  }
                >
                  {mobileAudioMode
                    ? "DIRECT BYPASS"
                    : dspEnabled
                      ? "ACTIVE"
                      : "OFF"}
                </span>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
