import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import {
  ALL_SONGS_GATE_ID,
  GATES,
  NEW_UNASSIGNED_TRACKS,
  ARTIST,
  type Gate,
  type Track,
} from "@/lib/shadow-data";
import { SystemHeader } from "@/components/Shadow/SystemHeader";
import { GatesGrid } from "@/components/Shadow/GatesGrid";
import { TrackList } from "@/components/Shadow/TrackList";
import { StatusWindow } from "@/components/Shadow/StatusWindow";
import { MonarchPlayer } from "@/components/Shadow/MonarchPlayer";
import { MiniPlayerView } from "@/components/Shadow/MiniPlayerView";
import { SidebarQueue } from "@/components/Shadow/SidebarQueue";
import { MobileQueueDrawer } from "@/components/Shadow/MobileQueueDrawer";
import { ShadowCursor } from "@/components/Shadow/ShadowCursor";
import { OfflinePlayer } from "@/components/Shadow/OfflinePlayer";
import { useIsMobile } from "@/hooks/use-mobile";
import bgImage from "@/assets/shadow-bg.jpg";
import { AnimatedBackground } from "@/components/Shadow/AnimatedBackground";
import { SettingsDrawer } from "@/components/Shadow/SettingsDrawer";
import { toast } from "sonner";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { ExitConfirmDialog } from "@/components/Shadow/ExitConfirmDialog";
import { CreateGateDialog } from "@/components/Shadow/CreateGateDialog";
import { ConfirmDialog } from "@/components/Shadow/ConfirmDialog";
import { Play, Trash2 } from "lucide-react";
import { YouTubeSearchDrawer } from "@/components/Shadow/YouTubeSearchDrawer";
import { GlobalDownloadProgress } from "@/components/Shadow/GlobalDownloadProgress";
import {
  GlobalOfflineProgress,
  type OfflineCacheProgress,
} from "@/components/Shadow/GlobalOfflineProgress";
import { GateSelectDropdown } from "@/components/Shadow/GateSelectDropdown";
import { getAudioUrl, isNativeAndroid, loadNativeAssignments, saveNativeAssignments, loadNativeCustomTracks, saveNativeCustomTrack, ShadowAudio } from "@/lib/storage/nativeLibrary";
import {
  buildSequentialQueue,
  buildShuffledQueue,
  reorderUpcomingTracks,
  unshuffleQueueKeepingCurrent,
} from "@/lib/queue-engine";
import {
  computeEffectiveDspParams,
  makeOverdriveCurve,
  createDungeonImpulseResponse,
} from "@/lib/dsp-engine";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Shadow Player // System Online" },
      {
        name: "description",
        content:
          "Shadow Player — a holographic system interface music player inspired by the Shadow Monarch. Open the gates, awaken the queue.",
      },
      { property: "og:title", content: "Shadow Player // System Online" },
      {
        property: "og:description",
        content: "Holographic system interface music player. Arise.",
      },
    ],
  }),
  component: ShadowPlayerPage,
});

const getApiBase = () => {
  if (typeof window === "undefined") return "http://localhost:3001";
  const storedHost = localStorage.getItem("slplayer-pc-host");
  if (storedHost && storedHost.trim()) {
    return `http://${storedHost.trim()}:3001`;
  }
  const hostname = window.location.hostname;
  if (isNativeAndroid()) {
    return "http://10.87.168.83:3001";
  }
  return `http://${hostname}:3001`;
};

const API_BASE = getApiBase();

const DEFAULT_ASSIGNMENTS: Record<string, string> = {
  "tiki-tiki-slowed": "monarch",
  "veki-veki-slowed": "boss",
  "worry-slowed": "boss",
  "babydoll-perfect-girl": "monarch",
  "one-of-the-girls-mashup": "monarch",
  "sexy-back-slowed": "boss",
};

const fetchGates = async (): Promise<Gate[]> => {
  if (import.meta.env.PROD) {
    return GATES;
  }
  const res = await fetch(`${API_BASE}/api/gates`);
  if (!res.ok) throw new Error("Backend connection failed");
  return res.json();
};

const fetchDrops = async (): Promise<Record<string, number[]>> => {
  try {
    const url = import.meta.env.PROD
      ? `${import.meta.env.BASE_URL}media/beat_drops.json`
      : `${API_BASE}/api/drops`;
    const res = await fetch(url);
    if (!res.ok) return {};
    return res.json();
  } catch {
    return {};
  }
};

const fetchTracks = async (): Promise<Track[]> => {
  let data;
  try {
    const res = await fetch(`${API_BASE}/api/tracks`);
    if (!res.ok) throw new Error();
    data = await res.json();
  } catch {
    try {
      const res = await fetch(
        `${import.meta.env.BASE_URL}media/tracks_inventory.json`,
      );
      if (!res.ok) return NEW_UNASSIGNED_TRACKS;
      data = await res.json();
    } catch {
      return NEW_UNASSIGNED_TRACKS;
    }
  }

  try {
    const tracks: Track[] = Array.isArray(data) ? data : Object.entries(data).map(([id, t]: [string, any]) => ({
      id, index: "??", title: t.title, duration: "??", filename: t.filename,
    }));

    if (isNativeAndroid()) {
      const downloaded = await loadNativeCustomTracks();
      const byId = new Map(tracks.map((track) => [track.id, track]));
      downloaded.forEach((track) => byId.set(track.id, { ...byId.get(track.id), ...track }));
      return Array.from(byId.values());
    }
    return tracks;
  } catch {
    return NEW_UNASSIGNED_TRACKS;
  }
};

const isMobileDevice = () => {
  if (typeof window === "undefined") return false;
  return (
    window.innerWidth < 768 ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent,
    ) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent))
  );
};

export const isTrackAvailableOffline = (
  t: Track,
  cachedSet?: Set<string>,
): boolean => {
  if (isNativeAndroid()) return true;
  if (!cachedSet || cachedSet.size === 0) return true;
  return (
    cachedSet.has(t.id) ||
    (!!t.filename && cachedSet.has(t.filename)) ||
    cachedSet.has(`${t.id}.mp3`) ||
    cachedSet.has(`${t.id}.m4a`)
  );
};

function ShadowPlayerPage() {
  const [hasMounted, setHasMounted] = useState(false);
  const [showExitDialog, setShowExitDialog] = useState(false);
  const [isCreateGateOpen, setIsCreateGateOpen] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);



  useEffect(() => {
    if (typeof window === "undefined" || !(window as any).pywebview) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowExitDialog((prev) => {
          if (!prev) {
            e.preventDefault();
            return true;
          }
          return prev;
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const isMobile = useIsMobile();
  const [rawIsOffline, setRawIsOffline] = useState(false);
  const isOffline = isNativeAndroid() ? false : rawIsOffline;
  const [cachedTrackIds, setCachedTrackIds] = useState<Set<string>>(new Set());
  const [mobileAudioMode, setMobileAudioMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const stored = localStorage.getItem("slplayer-mobile-audio-mode");
    if (stored !== null) return stored === "true";
    return false;
  });

  const handleSetMobileAudioMode = (enabled: boolean) => {
    setMobileAudioMode(enabled);
    localStorage.setItem("slplayer-mobile-audio-mode", String(enabled));
  };

  // TanStack Query to fetch gates, fallback to static mock data
  const { data: gatesData, refetch: refetchGates } = useQuery<Gate[]>({
    queryKey: ["gates"],
    queryFn: fetchGates,
    retry: false,
    initialData: GATES,
  });

  const { data: trackInventory = NEW_UNASSIGNED_TRACKS, refetch: refetchTracks } = useQuery<Track[]>({
    queryKey: ["tracks"],
    queryFn: fetchTracks,
    retry: false,
    initialData: NEW_UNASSIGNED_TRACKS,
  });

  const { data: beatDropsData } = useQuery<Record<string, number[]>>({
    queryKey: ["beat-drops"],
    queryFn: fetchDrops,
    retry: false,
    initialData: {},
  });

  const { data: assignmentsData, refetch: refetchAssignments } = useQuery<
    Record<string, string>
  >({
    queryKey: ["assignments"],
    queryFn: async () => {
      try {
        const res = await fetch(`${API_BASE}/api/assignments`);
        if (!res.ok) throw new Error("Failed to fetch assignments");
        return res.json();
      } catch (err) {
        console.warn(
          "Failed to fetch assignments from API, trying static media:",
          err,
        );
        const staticUrl = `${import.meta.env.BASE_URL}media/assignments.json`;
        const res = await fetch(staticUrl);
        if (!res.ok) throw new Error("Failed to fetch static assignments");
        return res.json();
      }
    },
    initialData: {},
  });

  // Load track assignments from localStorage on mount
  const [assignments, setAssignments] = useState<Record<string, string>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const stored = localStorage.getItem("slplayer-track-assignments");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const merged = { ...DEFAULT_ASSIGNMENTS, ...parsed };
          if (Object.keys(merged).length !== Object.keys(parsed).length) {
            localStorage.setItem(
              "slplayer-track-assignments",
              JSON.stringify(merged),
            );
          }
          return merged;
        }
      }
      localStorage.setItem(
        "slplayer-track-assignments",
        JSON.stringify(DEFAULT_ASSIGNMENTS),
      );
      return DEFAULT_ASSIGNMENTS;
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (assignmentsData && Object.keys(assignmentsData).length > 0) {
      setAssignments((prev) => {
        let localState = prev;
        try {
          const stored = localStorage.getItem("slplayer-track-assignments");
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              localState = parsed;
            }
          }
        } catch {}
        const merged = { ...assignmentsData, ...localState };
        localStorage.setItem(
          "slplayer-track-assignments",
          JSON.stringify(merged),
        );
        return merged;
      });
    }
  }, [assignmentsData]);

  const handleAssignTrack = async (trackId: string, gateId: string) => {
    setAssignments((prev) => {
      const next = { ...prev, [trackId]: gateId };
      localStorage.setItem("slplayer-track-assignments", JSON.stringify(next));
      return next;
    });
    try {
      const res = await fetch(`${API_BASE}/api/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId, gateId }),
      });
      if (res.ok) {
        refetchAssignments();
      }
    } catch (e) {
      console.warn("Failed to sync track assignment to server:", e);
    }
  };

  const handleUnassignTrack = async (trackId: string) => {
    setAssignments((prev) => {
      const next = { ...prev };
      delete next[trackId];
      localStorage.setItem("slplayer-track-assignments", JSON.stringify(next));
      return next;
    });
    try {
      const res = await fetch(`${API_BASE}/api/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId, gateId: null }),
      });
      if (res.ok) {
        refetchAssignments();
      }
    } catch (e) {
      console.warn("Failed to sync track unassignment to server:", e);
    }
  };

  const handleDeleteTrack = async (trackId: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/tracks/${trackId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success("SYSTEM: Track purged from library");
        refetchTracks();
        refetchAssignments();
      } else {
        toast.error("Failed to delete track");
      }
    } catch (e) {
      console.error("Failed to delete track:", e);
      toast.error("Error connecting to server");
    }
  };

  const handleCreateGateSubmit = async (name: string, rank: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/gates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), rank: rank.trim() }),
      });
      if (res.ok) {
        toast.success(`SYSTEM: GATE [${name.trim().toUpperCase()}] AWAKENED`);
        refetchGates();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to create gate");
      }
    } catch (e) {
      console.error("Failed to create gate:", e);
      toast.error("Error creating gate");
    }
  };

  const handleDeleteGate = async (gateId: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/gates/${gateId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success("SYSTEM: Gate closed and removed");
        refetchGates();
        refetchAssignments();
      } else {
        toast.error("Failed to delete gate");
      }
    } catch (e) {
      console.error("Failed to delete gate:", e);
      toast.error("Error deleting gate");
    }
  };

  const baseGates = gatesData || GATES;

  const gates = useMemo(() => {
    return baseGates.map((gate) => {
      const assigned = trackInventory.filter(
        (t) => assignments[t.id] === gate.id,
      );
      if (assigned.length === 0) return gate;
      const reindexed = [...gate.tracks, ...assigned].map((track, i) => ({
        ...track,
        index: String(i + 1).padStart(2, "0"),
      }));
      return { ...gate, tracks: reindexed };
    });
  }, [baseGates, assignments, trackInventory]);

  const [allSongsOrder, setAllSongsOrder] = useState<"oldest" | "newest">("oldest");

  const allSongsGate = useMemo<Gate>(() => {
    const ordered =
      allSongsOrder === "oldest" ? trackInventory : [...trackInventory].reverse();
    const indexed = ordered.map((track, i) => ({
      ...track,
      index: String(i + 1).padStart(2, "0"),
    }));
    return {
      id: ALL_SONGS_GATE_ID,
      name: "ALL SONGS",
      rank: "ALL",
      code: "SYS-ALL",
      tracks: indexed,
    };
  }, [trackInventory, allSongsOrder]);

  const unassignedTracks = useMemo(() => {
    return trackInventory.filter((t) => !assignments[t.id]);
  }, [assignments, trackInventory]);



  const allGateTracks = useMemo(() => {
    const seen = new Set<string>();
    const uniqueTracks: Track[] = [];
    gates.forEach((gate) => {
      gate.tracks.forEach((track) => {
        if (!seen.has(track.id)) {
          seen.add(track.id);
          uniqueTracks.push(track);
        }
      });
    });
    return uniqueTracks;
  }, [gates]);

  const [activeGateId, setActiveGateId] = useState<string | null>(null);
  const [activeQueueGateId, setActiveQueueGateId] = useState<string | null>(null);
  const [playbackQueue, setPlaybackQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(0);
  const [queueSourceGateId, setQueueSourceGateId] = useState<string | null>(null);
  const [queueSourceName, setQueueSourceName] = useState<string>("");
  const [isQueueShuffled, setIsQueueShuffled] = useState<boolean>(false);
  const [activeTrack, setActiveTrack] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const savedScrollYRef = useRef<number>(0);
  const returningFromPlayerRef = useRef<boolean>(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [monarchMode, setMonarchMode] = useState(false);
  const [ariseTrigger, setAriseTrigger] = useState(0);

  useEffect(() => {
    if (activeTrack) {
      setAriseTrigger((prev) => prev + 1);
    }
  }, [activeTrack?.id]);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Web Audio refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const preAnalyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const bassFilterRef = useRef<BiquadFilterNode | null>(null);
  const midFilterRef = useRef<BiquadFilterNode | null>(null);
  const trebleFilterRef = useRef<BiquadFilterNode | null>(null);
  const preDriveGainRef = useRef<GainNode | null>(null);
  const waveShaperRef = useRef<WaveShaperNode | null>(null);
  const postDriveGainRef = useRef<GainNode | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const reverbRef = useRef<GainNode | null>(null);
  const dryGainRef = useRef<GainNode | null>(null);
  const convolverRef = useRef<ConvolverNode | null>(null);
  const normalizationGainRef = useRef<GainNode | null>(null);

  // Hidden references for Picture-in-Picture Mini-Player
  const pipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const [pipActive, setPipActive] = useState(false);

  // Settings states
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [mobileBackendHost, setMobileBackendHost] = useState(() =>
    typeof window === "undefined" ? "" : localStorage.getItem("slplayer-pc-host") || "",
  );
  const [cursorMode, setCursorMode] = useState("monarch");
  const [globalDownloads, setGlobalDownloads] = useState<Record<string, import("@/components/Shadow/YouTubeSearchDrawer").DownloadStatus>>({});
  const [offlineCacheProgress, setOfflineCacheProgress] =
    useState<OfflineCacheProgress | null>(null);

  const isLocalApp = useMemo(() => {
    if (typeof window === "undefined") return false;
    const hostname = window.location.hostname;
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname.startsWith("192.168.") ||
      hostname.startsWith("10.") ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname)
    );
  }, []);
  const [bgIntensity, setBgIntensity] = useState("subtle");
  const [dspEnabled, setDspEnabled] = useState(false);
  const [normalizationEnabled, setNormalizationEnabled] = useState(true);
  const [bassGain, setBassGain] = useState(0);
  const [midGain, setMidGain] = useState(0);
  const [trebleGain, setTrebleGain] = useState(0);
  const [overdriveGain, setOverdriveGain] = useState(0);
  const [reverbEnabled, setReverbEnabled] = useState(false);
  const [reverbDepth, setReverbDepth] = useState(35);

  const [shuffle, setShuffle] = useState(false);
  const [globalShuffleActive, setGlobalShuffleActive] = useState(false);
  const [repeatMode, setRepeatMode] = useState<"none" | "all" | "one">("none");
  const [playedShuffleIds, setPlayedShuffleIds] = useState<string[]>([]);

  const isLoadedRef = useRef(false);

  useEffect(() => {
    if (!isLocalApp) return;

    const prevDownloads: Record<string, import("@/components/Shadow/YouTubeSearchDrawer").DownloadStatus> = {};

    const fetchDownloads = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/youtube/downloads`);
        if (!res.ok) return;
        const list = await res.json();
        
        const newDownloads: Record<string, import("@/components/Shadow/YouTubeSearchDrawer").DownloadStatus> = {};
        let triggerRefresh = false;

        for (const item of list) {
          newDownloads[item.videoId] = item;
          if (
            item.status === "completed" &&
            prevDownloads[item.videoId]?.status !== "completed"
          ) {
            if (isNativeAndroid() && item.trackId && item.filename) {
              try {
                const path = `downloads/${item.filename}`;
                await Filesystem.downloadFile({
                  url: `${API_BASE}/api/stream/${encodeURIComponent(item.trackId)}?full=true`,
                  path,
                  directory: Directory.Data,
                });
                const { uri } = await Filesystem.getUri({ path, directory: Directory.Data });
                await saveNativeCustomTrack({
                  id: item.trackId,
                  index: "NEW",
                  title: item.title,
                  duration: item.duration || "??",
                  filename: item.filename,
                  localUri: uri,
                });
                toast.success(`Saved "${item.title}" on this phone.`);
              } catch (error) {
                console.error("Failed to save download on phone:", error);
                toast.error(`Could not save "${item.title}" on this phone.`);
              }
            } else {
              triggerRefresh = true;
              toast.success(`SYSTEM: "${item.title}" successfully added and synced!`);
            }
          }
          prevDownloads[item.videoId] = item;
        }

        setGlobalDownloads(newDownloads);

        if (triggerRefresh) {
          refetchTracks();
        }
      } catch (err) {
        console.warn("Failed to fetch active downloads status:", err);
      }
    };

    fetchDownloads();
    const interval = setInterval(fetchDownloads, 2000);
    return () => clearInterval(interval);
  }, [isLocalApp, refetchTracks]);

  const handleSetDspEnabled = (enabled: boolean) => {
    setDspEnabled(enabled);
    if (enabled && mobileAudioMode) {
      handleSetMobileAudioMode(false);
      toast.info("MONARCH DSP: Direct Audio Bypass disabled");
    }
  };

  const handleResetDsp = () => {
    setBassGain(0);
    setMidGain(0);
    setTrebleGain(0);
    setOverdriveGain(0);
    setReverbEnabled(false);
    setReverbDepth(35);
    toast.success("MONARCH DSP: EQ & FX reset to flat");
  };

  const initAudioContext = () => {
    if (audioContextRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;

    const AudioContextClass =
      window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    audioContextRef.current = ctx;

    const preAnalyser = ctx.createAnalyser();
    preAnalyser.fftSize = 256;
    preAnalyserRef.current = preAnalyser;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyserRef.current = analyser;
    (window as any).audioAnalyser = analyser;

    const params = computeEffectiveDspParams({
      dspEnabled,
      mobileAudioMode,
      monarchMode,
      bassGain,
      midGain,
      trebleGain,
      overdriveGain,
      reverbEnabled,
      reverbDepth,
    });

    const bass = ctx.createBiquadFilter();
    bass.type = "lowshelf";
    bass.frequency.value = 110;
    bass.gain.value = params.bassDb;
    bassFilterRef.current = bass;

    const mid = ctx.createBiquadFilter();
    mid.type = "peaking";
    mid.frequency.value = 1000;
    mid.Q.value = 0.9;
    mid.gain.value = params.midDb;
    midFilterRef.current = mid;

    const treble = ctx.createBiquadFilter();
    treble.type = "highshelf";
    treble.frequency.value = 4500;
    treble.gain.value = params.trebleDb;
    trebleFilterRef.current = treble;

    const preDriveGain = ctx.createGain();
    preDriveGain.gain.value = params.preDriveGain;
    preDriveGainRef.current = preDriveGain;

    const waveShaper = ctx.createWaveShaper();
    waveShaper.oversample = "2x";
    waveShaper.curve = makeOverdriveCurve(params.drive);
    waveShaperRef.current = waveShaper;

    const postDriveGain = ctx.createGain();
    postDriveGain.gain.value = params.postDriveGain;
    postDriveGainRef.current = postDriveGain;

    // Transparent safety peak limiter (-2 dB threshold) — prevents digital clipping without squashing EQ boosts
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2, ctx.currentTime);
    limiter.knee.setValueAtTime(6, ctx.currentTime);
    limiter.ratio.setValueAtTime(20, ctx.currentTime);
    limiter.attack.setValueAtTime(0.002, ctx.currentTime);
    limiter.release.setValueAtTime(0.15, ctx.currentTime);
    compressorRef.current = limiter;

    // Real stereo ConvolverNode for Dungeon Reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = createDungeonImpulseResponse(ctx, 2.4, 2.8);
    convolverRef.current = convolver;

    const dryGain = ctx.createGain();
    dryGain.gain.value = params.reverbDry;
    dryGainRef.current = dryGain;

    const wetGain = ctx.createGain();
    wetGain.gain.value = params.reverbWet;
    reverbRef.current = wetGain;

    try {
      const source = ctx.createMediaElementSource(audio);
      sourceRef.current = source;

      const normGain = ctx.createGain();
      normGain.gain.value = 1.0;
      normalizationGainRef.current = normGain;

      // Signal chain:
      // source -> preAnalyser -> normGain -> bass -> mid -> treble -> preDriveGain -> waveShaper -> postDriveGain
      // -> [dryGain + convolver -> wetGain] -> limiter -> analyser -> destination
      source.connect(preAnalyser);
      preAnalyser.connect(normGain);
      normGain.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(preDriveGain);
      preDriveGain.connect(waveShaper);
      waveShaper.connect(postDriveGain);

      postDriveGain.connect(dryGain);
      dryGain.connect(limiter);

      postDriveGain.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(limiter);

      limiter.connect(analyser);
      analyser.connect(ctx.destination);
    } catch (err) {
      console.error("Failed to connect Web Audio API:", err);
    }
  };

  // Unified real-time DSP parameter sync
  useEffect(() => {
    const ctx = audioContextRef.current;
    const params = computeEffectiveDspParams({
      dspEnabled,
      mobileAudioMode,
      monarchMode,
      bassGain,
      midGain,
      trebleGain,
      overdriveGain,
      reverbEnabled,
      reverbDepth,
    });

    if (ctx) {
      if (params.active && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const tc = 0.015;
      bassFilterRef.current?.gain.setTargetAtTime(params.bassDb, now, tc);
      midFilterRef.current?.gain.setTargetAtTime(params.midDb, now, tc);
      trebleFilterRef.current?.gain.setTargetAtTime(params.trebleDb, now, tc);
      preDriveGainRef.current?.gain.setTargetAtTime(params.preDriveGain, now, tc);
      postDriveGainRef.current?.gain.setTargetAtTime(params.postDriveGain, now, tc);
      if (waveShaperRef.current) {
        waveShaperRef.current.curve = makeOverdriveCurve(params.drive);
      }
      dryGainRef.current?.gain.setTargetAtTime(params.reverbDry, now, tc);
      reverbRef.current?.gain.setTargetAtTime(params.reverbWet, now, tc);
    }

    if (isLoadedRef.current) {
      localStorage.setItem("slplayer-dsp-bass", String(bassGain));
      localStorage.setItem("slplayer-dsp-mid", String(midGain));
      localStorage.setItem("slplayer-dsp-treble", String(trebleGain));
      localStorage.setItem("slplayer-dsp-overdrive", String(overdriveGain));
      localStorage.setItem("slplayer-dsp-reverb", String(reverbEnabled));
      localStorage.setItem("slplayer-dsp-reverb-depth", String(reverbDepth));
      localStorage.setItem("slplayer-dsp-enabled", String(dspEnabled));
    }
  }, [
    bassGain,
    midGain,
    trebleGain,
    overdriveGain,
    reverbEnabled,
    reverbDepth,
    dspEnabled,
    monarchMode,
    mobileAudioMode,
  ]);

  // Expose live DSP inspection helper for verification
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__shadowDspDebug = () => ({
      ctxState: audioContextRef.current?.state ?? "uninitialized",
      bass: bassFilterRef.current?.gain.value ?? null,
      bassType: bassFilterRef.current?.type ?? null,
      mid: midFilterRef.current?.gain.value ?? null,
      treble: trebleFilterRef.current?.gain.value ?? null,
      trebleType: trebleFilterRef.current?.type ?? null,
      preDrive: preDriveGainRef.current?.gain.value ?? null,
      reverbWet: reverbRef.current?.gain.value ?? null,
      limiterThreshold: compressorRef.current?.threshold.value ?? null,
      mobileAudioMode,
      dspEnabled,
    });
  }, [mobileAudioMode, dspEnabled]);

  useEffect(() => {
    if (isLoadedRef.current) {
      localStorage.setItem(
        "slplayer-dsp-normalization",
        String(normalizationEnabled),
      );
    }
    if (!normalizationEnabled && normalizationGainRef.current) {
      normalizationGainRef.current.gain.setTargetAtTime(
        1.0,
        audioContextRef.current?.currentTime || 0,
        0.1,
      );
    }
  }, [normalizationEnabled]);

  useEffect(() => {
    if (isLoadedRef.current) {
      localStorage.setItem("slplayer-cursor-mode", cursorMode);
    }
  }, [cursorMode]);

  useEffect(() => {
    if (isLoadedRef.current) {
      localStorage.setItem("slplayer-bg-intensity", bgIntensity);
    }
  }, [bgIntensity]);

  useEffect(() => {
    if (isLoadedRef.current) {
      localStorage.setItem("slplayer-shuffle", String(shuffle));
    }
  }, [shuffle]);

  useEffect(() => {
    if (isLoadedRef.current) {
      localStorage.setItem("slplayer-repeat-mode", repeatMode);
    }
  }, [repeatMode]);

  // Hydration sync: load from localStorage ONLY on client mount to prevent SSR mismatch
  useEffect(() => {
    try {
      const storedCursor = localStorage.getItem("slplayer-cursor-mode");
      if (storedCursor) setCursorMode(storedCursor);

      const storedBg = localStorage.getItem("slplayer-bg-intensity");
      if (storedBg) setBgIntensity(storedBg);

      const storedDsp = localStorage.getItem("slplayer-dsp-enabled");
      if (storedDsp) setDspEnabled(storedDsp === "true");

      const storedNorm = localStorage.getItem("slplayer-dsp-normalization");
      if (storedNorm) setNormalizationEnabled(storedNorm !== "false");

      const storedBass = localStorage.getItem("slplayer-dsp-bass");
      if (storedBass) setBassGain(Number(storedBass));

      const storedMid = localStorage.getItem("slplayer-dsp-mid");
      if (storedMid) setMidGain(Number(storedMid));

      const storedTreble = localStorage.getItem("slplayer-dsp-treble");
      if (storedTreble) setTrebleGain(Number(storedTreble));

      const storedOverdrive = localStorage.getItem("slplayer-dsp-overdrive");
      if (storedOverdrive) setOverdriveGain(Number(storedOverdrive));

      const storedReverb = localStorage.getItem("slplayer-dsp-reverb");
      if (storedReverb) setReverbEnabled(storedReverb === "true");

      const storedReverbDepth = localStorage.getItem("slplayer-dsp-reverb-depth");
      if (storedReverbDepth) setReverbDepth(Number(storedReverbDepth));

      const storedShuffle = localStorage.getItem("slplayer-shuffle");
      if (storedShuffle) setShuffle(storedShuffle === "true");

      const storedRepeat = localStorage.getItem("slplayer-repeat-mode");
      if (storedRepeat) setRepeatMode((storedRepeat as any) || "none");
    } catch (e) {
      console.warn("Failed to load settings from localStorage:", e);
    } finally {
      isLoadedRef.current = true;
    }
  }, []);

  // Guarantee Web Audio context resumes if suspended on visibility changes
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleVisibility = () => {
      if (document.visibilityState === "visible" || !document.hidden) {
        if (
          audioContextRef.current &&
          audioContextRef.current.state === "suspended"
        ) {
          audioContextRef.current.resume().catch(() => {});
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  const activeGate = useMemo(
    () => {
      if (activeGateId === ALL_SONGS_GATE_ID) return allSongsGate;
      return gates.find((g) => g.id === activeGateId) ?? gates[0] ?? GATES[0];
    },
    [activeGateId, gates, allSongsGate],
  );

  // Native connection listeners & clean up legacy service workers
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const reg of registrations) {
          reg.unregister().catch(() => {});
        }
      });
    }

    const handleOnline = () => setRawIsOffline(false);
    const handleOffline = () => setRawIsOffline(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    setRawIsOffline(!navigator.onLine);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const handleSyncOfflineCache = async () => {
    toast.success(`SYSTEM: All ${trackInventory.length} tracks are bundled natively for offline use.`);
  };

  const saveMobileBackendHost = (host: string) => {
    const normalizedHost = host.trim();
    setMobileBackendHost(normalizedHost);
    localStorage.setItem("slplayer-pc-host", normalizedHost);
    if (normalizedHost) window.location.reload();
  };

  // Update cached tracks list scanned from Service Worker
  const updateCachedTracks = async () => {
    if (typeof window === "undefined" || !("caches" in window)) return;
    try {
      const ids = new Set<string>();

      const registerKey = (key: string) => {
        if (!key) return;
        ids.add(key);
        const match = trackInventory.find(
          (t) =>
            t.id === key ||
            t.filename === key ||
            `${t.id}.mp3` === key ||
            `${t.id}.m4a` === key,
        );
        if (match) {
          ids.add(match.id);
          if (match.filename) ids.add(match.filename);
        }
      };

      // Check audio cache (API-streamed tracks & pre-cached static media)
      try {
        const audioCache = await caches.open("slplayer-audio-v3");
        const audioRequests = await audioCache.keys();
        audioRequests.forEach((req) => {
          const url = new URL(req.url);
          const parts = url.pathname.split("/");
          const lastPart = decodeURIComponent(parts[parts.length - 1]);
          registerKey(lastPart);
        });
      } catch {}

      // Check static cache for media files (fallback)
      try {
        const staticCache = await caches.open("slplayer-static-v3");
        const staticRequests = await staticCache.keys();
        staticRequests.forEach((req) => {
          const url = new URL(req.url);
          if (
            url.pathname.includes("/media/") &&
            (url.pathname.endsWith(".m4a") || url.pathname.endsWith(".mp3"))
          ) {
            const filename = decodeURIComponent(
              url.pathname.split("/").pop() || "",
            );
            registerKey(filename);
          }
        });
      } catch {}

      setCachedTrackIds(ids);
    } catch (e) {
      console.warn("Failed to retrieve cached track list:", e);
    }
  };

  useEffect(() => {
    updateCachedTracks();
    const interval = setInterval(updateCachedTracks, 4000);
    return () => clearInterval(interval);
  }, [activeTrack, isOffline, trackInventory]);

  // Handle activeGate selection adjustment if current gate is offline-disabled
  useEffect(() => {
    if (isOffline && cachedTrackIds.size > 0 && activeGateId) {
      const activeGateHasCached = activeGate.tracks.some((t) =>
        isTrackAvailableOffline(t, cachedTrackIds),
      );
      if (!activeGateHasCached) {
        // Find first gate that has cached tracks
        const fallbackGate = gates.find((g) =>
          g.tracks.some((t) => isTrackAvailableOffline(t, cachedTrackIds)),
        );
        if (fallbackGate) {
          setActiveGateId(fallbackGate.id);
        }
      }
    }
  }, [isOffline, cachedTrackIds, activeGate, gates]);

  // Automatic Gain Control (Loudness Leveling) Tick Loop
  useEffect(() => {
    if (!playing || !normalizationEnabled) return;

    let rafId: number;
    let avgRMS = 0.16; // starting target
    const timeDomainData = new Uint8Array(256); // match analyser.fftSize

    const tick = () => {
      const analyser = preAnalyserRef.current ?? analyserRef.current;
      const normGain = normalizationGainRef.current;
      const ctx = audioContextRef.current;

      if (analyser && normGain && ctx) {
        analyser.getByteTimeDomainData(timeDomainData);

        // Calculate Root Mean Square (RMS)
        let sumSquares = 0;
        for (let i = 0; i < timeDomainData.length; i++) {
          const val = (timeDomainData[i] - 128) / 128;
          sumSquares += val * val;
        }
        const instantRMS = Math.sqrt(sumSquares / timeDomainData.length);

        // Exponential Moving Average filter
        if (instantRMS > 0.012) {
          avgRMS = avgRMS * 0.994 + instantRMS * 0.006;

          const targetRMS = 0.16;
          let targetGain = targetRMS / avgRMS;

          // Safe dynamic range cap
          targetGain = Math.max(0.45, Math.min(1.85, targetGain));

          // Smooth volume adjustments
          normGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.45);
        } else {
          // Silent / Voice pause drift back
          normGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.45);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, normalizationEnabled]);

  // Register PiP video event syncs
  useEffect(() => {
    const video = pipVideoRef.current;
    if (!video) return;

    const handleEnter = () => setPipActive(true);
    const handleLeave = () => setPipActive(false);

    video.addEventListener("enterpictureinpicture", handleEnter);
    video.addEventListener("leavepictureinpicture", handleLeave);

    return () => {
      video.removeEventListener("enterpictureinpicture", handleEnter);
      video.removeEventListener("leavepictureinpicture", handleLeave);
    };
  }, []);

  // Keep PiP video running so canvas renders continuously
  useEffect(() => {
    const video = pipVideoRef.current;
    if (!video || !pipActive) return;
    video
      .play()
      .catch((err) => console.warn("PiP video play interrupted:", err));
  }, [playing, pipActive]);

  const togglePip = async () => {
    const nextState = !pipActive;

    // Check if pywebview is available (running inside desktop app)
    const pywebview = (window as any).pywebview;
    if (pywebview && pywebview.api && pywebview.api.toggle_mini_mode) {
      setPipActive(nextState);
      try {
        await pywebview.api.toggle_mini_mode(nextState);
      } catch (err) {
        console.error("Failed to toggle pywebview mini mode:", err);
      }
      return;
    }

    // Fallback to browser picture-in-picture
    const video = pipVideoRef.current;
    const canvas = pipCanvasRef.current;
    if (!video || !canvas) {
      setPipActive(nextState);
      return;
    }

    try {
      if (document.pictureInPictureElement) {
        if (document.pictureInPictureElement === video) {
          await document.exitPictureInPicture();
        }
      } else {
        if (!video.srcObject) {
          const stream = canvas.captureStream(30);
          video.srcObject = stream;
        }
        await video.play();
        await video.requestPictureInPicture();
      }
    } catch (err) {
      console.error("Failed to toggle Picture-in-Picture:", err);
      setPipActive(nextState);
      toast.error(
        "SYSTEM ALERT: Native PiP failed, switching to local mini mode",
      );
    }
  };

  // Render to hidden canvas for PiP Mini-Player
  useEffect(() => {
    if (!pipActive || isMobile) return;

    let rafId: number;
    const canvas = pipCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frequencyData = new Uint8Array(128);
    let marqueeOffset = 0;

    const render = () => {
      const analyser = preAnalyserRef.current ?? analyserRef.current;
      if (analyser) {
        analyser.getByteFrequencyData(frequencyData);
      } else {
        frequencyData.fill(0);
      }

      // BG obsidian tone
      ctx.fillStyle = "#090c10";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Active Gate visual context
      const currentGate =
        gates.find((g) => g.tracks.some((t) => t.id === activeTrack?.id)) ||
        activeGate;
      let themeColor = "#8a2be2"; // Default Purple (S-Rank)
      let borderGlow = "rgba(138, 43, 226, 0.4)";
      if (currentGate?.rank === "S-RANK" && currentGate.id === "boss") {
        themeColor = "#ef4444"; // Red for Boss S-Rank
        borderGlow = "rgba(239, 68, 68, 0.4)";
      } else if (currentGate?.rank === "A-RANK" || currentGate?.id === "hype") {
        themeColor = "#00d2ff"; // Cyan for Shadow Hype
        borderGlow = "rgba(0, 210, 255, 0.4)";
      } else if (currentGate?.rank === "B-RANK") {
        themeColor = "#a855f7"; // Purple
        borderGlow = "rgba(168, 85, 247, 0.4)";
      } else if (currentGate?.rank === "C-RANK") {
        themeColor = "#6b7280"; // Gray
        borderGlow = "rgba(107, 114, 128, 0.4)";
      }

      // Radial gradient bg glow
      const radial = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        10,
        canvas.width / 2,
        canvas.height / 2,
        120,
      );
      radial.addColorStop(0, borderGlow.replace("0.4", "0.2"));
      radial.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = radial;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Neon border
      ctx.strokeStyle = themeColor;
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, canvas.width, canvas.height);

      // Gate Info
      ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
      ctx.font = "bold 9px 'Orbitron', sans-serif";
      ctx.textAlign = "center";
      const gateTag = currentGate
        ? `[${currentGate.rank}] ${currentGate.name}`
        : "SYSTEM OFFLINE";
      ctx.fillText(gateTag, canvas.width / 2, 28);

      // Title Text
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 13px 'Orbitron', sans-serif";
      const titleText = activeTrack ? activeTrack.title : "NO CONNECTION";
      const textWidth = ctx.measureText(titleText).width;

      ctx.save();
      ctx.beginPath();
      ctx.rect(15, 38, canvas.width - 30, 24);
      ctx.clip();

      if (textWidth > canvas.width - 45) {
        marqueeOffset -= 0.7;
        if (marqueeOffset < -textWidth - 30) {
          marqueeOffset = canvas.width - 45;
        }
        ctx.textAlign = "left";
        ctx.fillText(titleText, 20 + marqueeOffset, 53);
      } else {
        ctx.textAlign = "center";
        ctx.fillText(titleText, canvas.width / 2, 53);
      }
      ctx.restore();

      // Center status dot/pause lines
      ctx.fillStyle = themeColor;
      const playIconX = canvas.width / 2;
      const playIconY = 78;

      if (playing) {
        ctx.beginPath();
        ctx.arc(
          playIconX,
          playIconY,
          3 + Math.sin(Date.now() / 120) * 1.2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      } else {
        ctx.fillRect(playIconX - 4, playIconY - 4, 2, 8);
        ctx.fillRect(playIconX + 2, playIconY - 4, 2, 8);
      }

      // Visualizer bars (8 bars)
      const barCount = 8;
      const barSpacing = 4;
      const totalWidth = barCount * 12 + (barCount - 1) * barSpacing;
      const startX = (canvas.width - totalWidth) / 2;
      const baselineY = canvas.height - 28;

      for (let i = 0; i < barCount; i++) {
        const freqIndex = Math.floor(
          i * (frequencyData.length / barCount) * 0.65,
        );
        const freqVal = frequencyData[freqIndex] || 0;
        const barHeight = Math.max(3, (freqVal / 255) * 45);

        const barGrad = ctx.createLinearGradient(
          0,
          baselineY,
          0,
          baselineY - barHeight,
        );
        barGrad.addColorStop(0, themeColor);
        barGrad.addColorStop(1, "#ffffff");

        ctx.fillStyle = barGrad;
        const rx = startX + i * (12 + barSpacing);
        const ry = baselineY - barHeight;
        ctx.beginPath();
        ctx.roundRect(rx, ry, 12, barHeight, [2, 2, 0, 0]);
        ctx.fill();
      }

      // Progress line & times
      const progressPercent = duration > 0 ? currentTime / duration : 0;
      ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
      ctx.fillRect(0, canvas.height - 6, canvas.width, 6);

      ctx.fillStyle = themeColor;
      ctx.fillRect(0, canvas.height - 6, canvas.width * progressPercent, 6);

      const formatTimeStr = (secs: number) => {
        if (isNaN(secs)) return "0:00";
        const m = Math.floor(secs / 60);
        const s = Math.floor(secs % 60);
        return `${m}:${String(s).padStart(2, "0")}`;
      };
      ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
      ctx.font = "9px 'Roboto Mono', monospace";
      ctx.textAlign = "left";
      ctx.fillText(formatTimeStr(currentTime), 10, canvas.height - 14);

      ctx.textAlign = "right";
      ctx.fillText(
        formatTimeStr(duration),
        canvas.width - 10,
        canvas.height - 14,
      );

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [
    pipActive,
    activeTrack,
    playing,
    currentTime,
    duration,
    gates,
    activeGate,
  ]);

  const handleSelectGate = (g: Gate) => {
    setActiveGateId((prev) => (prev === g.id ? null : g.id));
  };

  const playTrackSync = (track: Track) => {
    const audio = audioRef.current;
    if (!audio) return;

    const srcUrl = getAudioUrl(track, API_BASE);

    // Resolve to absolute URL to avoid duplicate loads when comparing with audio.src
    const absoluteSrcUrl = new URL(srcUrl, window.location.href).href;
    if (audio.src !== absoluteSrcUrl && audio.src !== srcUrl) {
      audio.src = srcUrl;
      audio.load();
    }

    initAudioContext();
    if (
      audioContextRef.current &&
      audioContextRef.current.state === "suspended"
    ) {
      audioContextRef.current.resume().catch(() => {});
    }

    audio.play().catch((err) => {
      console.warn("playTrackSync failed:", err);
    });
  };

  const openPlayer = () => {
    if (!isPlayerOpen && typeof window !== "undefined") {
      savedScrollYRef.current = window.scrollY;
    }
    setIsPlayerOpen(true);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  };

  const resolveGateById = (id: string | null): Gate => {
    if (id === ALL_SONGS_GATE_ID) return allSongsGate;
    if (id) {
      const found = gates.find((g) => g.id === id);
      if (found) return found;
    }
    return allSongsGate;
  };

  const getPlayableTracks = (tracks: Track[]): Track[] =>
    tracks.filter((t) => !isOffline || isTrackAvailableOffline(t, cachedTrackIds));

  const handlePlay = (t: Track, sourceGateOverride?: Gate) => {
    const sourceGate =
      sourceGateOverride ?? (activeGateId ? activeGate : allSongsGate);
    const playable = getPlayableTracks(sourceGate.tracks);
    const baseTracks = playable.length > 0 ? playable : [t];
    const nextQueue =
      isQueueShuffled || shuffle
        ? buildShuffledQueue(baseTracks, t.id)
        : buildSequentialQueue(baseTracks, t.id);

    setGlobalShuffleActive(false);
    setPlaybackQueue(nextQueue);
    setQueueIndex(0);
    setQueueSourceGateId(sourceGate.id);
    setQueueSourceName(sourceGate.name);
    setActiveQueueGateId(sourceGate.id);
    setActiveTrack(t);
    setPlayedShuffleIds([t.id]);
    setPlaying(true);
    openPlayer();
    playTrackSync(t);
  };

  const handleContextShuffle = (targetGate?: Gate) => {
    const resolvedGate =
      targetGate ??
      (activeGateId && activeGate.tracks.length > 0 ? activeGate : allSongsGate);
    const playable = getPlayableTracks(resolvedGate.tracks);
    if (playable.length === 0) {
      toast.error(`SYSTEM ERROR: No tracks available in ${resolvedGate.name}`);
      return;
    }
    const shuffled = buildShuffledQueue(playable);
    const firstTrack = shuffled[0];
    setPlaybackQueue(shuffled);
    setQueueIndex(0);
    setQueueSourceGateId(resolvedGate.id);
    setQueueSourceName(resolvedGate.name);
    setActiveQueueGateId(resolvedGate.id);
    setIsQueueShuffled(true);
    setShuffle(true);
    setGlobalShuffleActive(resolvedGate.id === ALL_SONGS_GATE_ID);
    setActiveTrack(firstTrack);
    setPlayedShuffleIds([firstTrack.id]);
    setPlaying(true);
    openPlayer();
    playTrackSync(firstTrack);
    toast.success(`SHUFFLE: ${resolvedGate.name} (${shuffled.length} tracks)`);
  };

  const handleGlobalShuffle = () => handleContextShuffle();

  const handleGateShuffle = () => handleContextShuffle(activeGate);

  const handleToggleShuffle = () => {
    if (!activeTrack) {
      const next = !isQueueShuffled;
      setIsQueueShuffled(next);
      setShuffle(next);
      return;
    }
    const sourceGate = resolveGateById(queueSourceGateId ?? activeGateId);
    const playable = getPlayableTracks(sourceGate.tracks);
    const baseTracks = playable.length > 0 ? playable : playbackQueue;

    if (!isQueueShuffled) {
      const shuffled = buildShuffledQueue(baseTracks, activeTrack.id);
      setPlaybackQueue(shuffled);
      setQueueIndex(0);
      setQueueSourceGateId(sourceGate.id);
      setQueueSourceName(sourceGate.name);
      setIsQueueShuffled(true);
      setShuffle(true);
      toast.success(`SHUFFLE ON: ${sourceGate.name}`);
    } else {
      const sequential = unshuffleQueueKeepingCurrent(baseTracks, activeTrack);
      setPlaybackQueue(sequential);
      setQueueIndex(0);
      setQueueSourceGateId(sourceGate.id);
      setQueueSourceName(sourceGate.name);
      setIsQueueShuffled(false);
      setShuffle(false);
      setGlobalShuffleActive(false);
      toast.success(`SHUFFLE OFF: ${sourceGate.name} order restored`);
    }
  };

  const handleSelectQueueIndex = (idx: number) => {
    const target = playbackQueue[idx];
    if (!target) return;
    setQueueIndex(idx);
    setActiveTrack(target);
    setPlaying(true);
    playTrackSync(target);
  };

  const handleReorderUpcoming = (newUpcoming: Track[]) => {
    setPlaybackQueue((prev) => reorderUpcomingTracks(prev, queueIndex, newUpcoming));
  };

  const handleRemoveFromQueue = (idx: number) => {
    if (idx <= queueIndex) return;
    setPlaybackQueue((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleToggle = () => {
    if (!activeTrack) {
      const firstAvailable =
        activeGate.tracks.find(
          (t) => !isOffline || isTrackAvailableOffline(t, cachedTrackIds),
        ) || activeGate.tracks[0];
      if (firstAvailable) {
        handlePlay(firstAvailable);
      }
      return;
    }
    const nextPlaying = !playing;
    setPlaying(nextPlaying);

    const audio = audioRef.current;
    if (audio) {
      if (nextPlaying) {
        initAudioContext();
        if (
          audioContextRef.current &&
          audioContextRef.current.state === "suspended"
        ) {
          audioContextRef.current.resume().catch(() => {});
        }
        audio.play().catch((err) => console.warn(err));
      } else {
        audio.pause();
      }
    }
  };

  const handleNext = (isAutoEnd = false) => {
    if (!activeTrack) return;
    const audio = audioRef.current;

    // Loop single track if repeatMode is "one" and it ended naturally
    if (isAutoEnd === true && repeatMode === "one") {
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch((err) => console.warn(err));
      }
      return;
    }

    if (playbackQueue.length > 0) {
      let nextIdx = queueIndex + 1;
      if (nextIdx >= playbackQueue.length) {
        if (isAutoEnd === true && repeatMode === "none") {
          setPlaying(false);
          if (audio) {
            audio.pause();
            audio.currentTime = 0;
          }
          return;
        }
        nextIdx = 0;
      }
      const nextTrack = playbackQueue[nextIdx];
      if (nextTrack) {
        if (nextTrack.id === activeTrack.id) {
          if (audio) {
            audio.currentTime = 0;
            audio.play().catch((err) => console.warn("Track loop replay failed:", err));
          }
        } else {
          setQueueIndex(nextIdx);
          setActiveTrack(nextTrack);
          setPlaying(true);
          playTrackSync(nextTrack);
        }
        return;
      }
    }

    let nextTrack: Track | null = null;

    if (globalShuffleActive || shuffle) {
      const playable = globalShuffleActive
        ? allGateTracks.filter(
            (t) => !isOffline || isTrackAvailableOffline(t, cachedTrackIds),
          )
        : (
            (activeQueueGateId === ALL_SONGS_GATE_ID || activeGateId === ALL_SONGS_GATE_ID
              ? allSongsGate
              : gates.find((g) => g.tracks.some((t) => t.id === activeTrack.id)) ||
                activeGate)
          ).tracks.filter(
            (t) => !isOffline || isTrackAvailableOffline(t, cachedTrackIds),
          );

      if (playable.length > 0) {
        if (playable.length === 1) {
          nextTrack = playable[0];
        } else {
          let unplayed = playable.filter(
            (t) => !playedShuffleIds.includes(t.id) && t.id !== activeTrack.id,
          );
          let newPlayedIds = [...playedShuffleIds];

          if (unplayed.length === 0) {
            unplayed = playable.filter((t) => t.id !== activeTrack.id);
            if (unplayed.length === 0) unplayed = playable; // Fallback
            newPlayedIds = []; // Reset cycle
          }

          nextTrack = unplayed[Math.floor(Math.random() * unplayed.length)];
          newPlayedIds.push(nextTrack.id);
          setPlayedShuffleIds(newPlayedIds);
        }
      }
    } else {
      const currentGate =
        activeQueueGateId === ALL_SONGS_GATE_ID || activeGateId === ALL_SONGS_GATE_ID
          ? allSongsGate
          : gates.find((g) => g.tracks.some((t) => t.id === activeTrack.id)) ||
            activeGate;
      const availableTracks = currentGate.tracks;
      const len = availableTracks.length;
      if (len === 0) return;

      const currentIndex = availableTracks.findIndex(
        (t) => t.id === activeTrack.id,
      );
      if (currentIndex !== -1) {
        let nextIndex = (currentIndex + 1) % len;
        let attempts = 0;
        while (
          isOffline &&
          !isTrackAvailableOffline(availableTracks[nextIndex], cachedTrackIds) &&
          attempts < len
        ) {
          nextIndex = (nextIndex + 1) % len;
          attempts++;
        }

        // If auto-ended at the end of playlist and repeat is none, stop playing
        if (isAutoEnd === true && nextIndex === 0 && repeatMode === "none") {
          setPlaying(false);
          if (audio) {
            audio.pause();
            audio.currentTime = 0;
          }
          return;
        }

        if (attempts < len) {
          nextTrack = availableTracks[nextIndex];
        }
      } else {
        // If track is not in currentGate, pick the first playable track in availableTracks
        let nextIndex = 0;
        let attempts = 0;
        while (
          isOffline &&
          !isTrackAvailableOffline(availableTracks[nextIndex], cachedTrackIds) &&
          attempts < len
        ) {
          nextIndex = (nextIndex + 1) % len;
          attempts++;
        }
        if (attempts < len) {
          nextTrack = availableTracks[nextIndex];
        }
      }
    }

    if (nextTrack) {
      if (nextTrack.id === activeTrack.id) {
        if (isAutoEnd === true && repeatMode === "none") {
          setPlaying(false);
          if (audio) {
            audio.pause();
            audio.currentTime = 0;
          }
        } else {
          if (audio) {
            audio.currentTime = 0;
            audio.play().catch((err) => console.warn("Track loop replay failed:", err));
          }
        }
      } else {
        setActiveTrack(nextTrack);
        setPlaying(true);
        playTrackSync(nextTrack);
      }
    } else if (isAutoEnd) {
      setPlaying(false);
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    }
  };

  const handlePrev = () => {
    if (!activeTrack) return;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    if (playbackQueue.length > 0) {
      const prevIdx = queueIndex > 0 ? queueIndex - 1 : playbackQueue.length - 1;
      const prevTrack = playbackQueue[prevIdx];
      if (prevTrack) {
        if (prevTrack.id === activeTrack.id) {
          if (audio) {
            audio.currentTime = 0;
            setCurrentTime(0);
            audio.play().catch((err) => console.warn("Prev track loop replay failed:", err));
          }
        } else {
          setQueueIndex(prevIdx);
          setActiveTrack(prevTrack);
          setPlaying(true);
          playTrackSync(prevTrack);
        }
        return;
      }
    }

    let prevTrack: Track | null = null;

    if (globalShuffleActive) {
      const playable = allGateTracks.filter(
        (t) => !isOffline || isTrackAvailableOffline(t, cachedTrackIds),
      );
      if (playable.length > 0) {
        if (playable.length === 1) {
          prevTrack = playable[0];
        } else {
          const filtered = playable.filter((t) => t.id !== activeTrack.id);
          const candidates = filtered.length > 0 ? filtered : playable;
          prevTrack = candidates[Math.floor(Math.random() * candidates.length)];
        }
      }
    } else {
      const currentGate =
        activeQueueGateId === ALL_SONGS_GATE_ID || activeGateId === ALL_SONGS_GATE_ID
          ? allSongsGate
          : gates.find((g) => g.tracks.some((t) => t.id === activeTrack.id)) ||
            activeGate;
      const availableTracks = currentGate.tracks;
      const len = availableTracks.length;
      if (len === 0) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          setCurrentTime(0);
        }
        return;
      }

      if (shuffle) {
        const playable = availableTracks.filter(
          (t) => !isOffline || isTrackAvailableOffline(t, cachedTrackIds),
        );
        if (playable.length > 0) {
          if (playable.length === 1) {
            prevTrack = playable[0];
          } else {
            const filtered = playable.filter((t) => t.id !== activeTrack.id);
            const candidates = filtered.length > 0 ? filtered : playable;
            prevTrack =
              candidates[Math.floor(Math.random() * candidates.length)];
          }
        }
      } else {
        const currentIndex = availableTracks.findIndex(
          (t) => t.id === activeTrack.id,
        );
        if (currentIndex !== -1) {
          let prevIndex = (currentIndex - 1 + len) % len;
          let attempts = 0;
          while (
            isOffline &&
            !isTrackAvailableOffline(availableTracks[prevIndex], cachedTrackIds) &&
            attempts < len
          ) {
            prevIndex = (prevIndex - 1 + len) % len;
            attempts++;
          }

          if (attempts < len) {
            prevTrack = availableTracks[prevIndex];
          }
        } else {
          // Fallback when activeTrack is not in currentGate (search or unassigned list)
          const audio = audioRef.current;
          if (audio && audio.currentTime > 3) {
            audio.currentTime = 0;
            setCurrentTime(0);
            return;
          } else if (len > 0) {
            let prevIndex = len - 1;
            let attempts = 0;
            while (
              isOffline &&
              !isTrackAvailableOffline(availableTracks[prevIndex], cachedTrackIds) &&
              attempts < len
            ) {
              prevIndex = (prevIndex - 1 + len) % len;
              attempts++;
            }
            if (attempts < len) {
              prevTrack = availableTracks[prevIndex];
            } else {
              prevTrack = availableTracks[0];
            }
          } else {
            if (audio) {
              audio.currentTime = 0;
              setCurrentTime(0);
            }
            return;
          }
        }
      }
    }

    if (prevTrack) {
      if (prevTrack.id === activeTrack.id) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          setCurrentTime(0);
          audio.play().catch((err) => console.warn("Prev track loop replay failed:", err));
        }
      } else {
        setActiveTrack(prevTrack);
        setPlaying(true);
        playTrackSync(prevTrack);
      }
    } else {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        setCurrentTime(0);
      }
    }
  };

  const handleClose = () => {
    returningFromPlayerRef.current = true;
    setIsPlayerOpen(false);
  };

  const syncNativePlayback = (isPlay: boolean, posSeconds?: number) => {
    if (!isNativeAndroid() || !activeTrack) return;
    const currentPos =
      posSeconds !== undefined
        ? posSeconds
        : audioRef.current?.currentTime || currentTime || 0;
    const trackDur =
      activeTrack.endTime ||
      duration ||
      (audioRef.current && isFinite(audioRef.current.duration)
        ? audioRef.current.duration
        : 0);
    ShadowAudio.updatePlayback({
      title: activeTrack.title,
      artist: "Solo Leveling // System Online",
      isPlaying: isPlay,
      position: Math.round(currentPos * 1000),
      duration: Math.round(trackDur * 1000),
    }).catch(() => {});
  };

  const handleSeek = (time: number) => {
    const audio = audioRef.current;
    if (audio && isFinite(time) && time >= 0) {
      audio.currentTime = time;
      setCurrentTime(time);
      syncNativePlayback(playing, time);
    }
  };

  // Sync actual HTML5 audio object with playing state
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (playing && activeTrack) {
      initAudioContext();
      if (
        audioContextRef.current &&
        audioContextRef.current.state === "suspended"
      ) {
        audioContextRef.current.resume().catch(() => {});
      }
      audio.play().catch((err) => {
        if (err.name !== "AbortError") {
          console.warn("Audio play interrupted:", err);
          setPlaying(false);
        }
      });
    } else {
      audio.pause();
    }
  }, [playing, activeTrack]);

  // Keyboard shortcuts (Space/ESC) - desktop only
  useEffect(() => {
    if (isMobile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeTrack) handleClose();
      if (e.code === "Space" && activeTrack) {
        const activeEl = document.activeElement;
        const isInput =
          activeEl &&
          (activeEl.tagName === "INPUT" ||
            activeEl.tagName === "SELECT" ||
            activeEl.tagName === "TEXTAREA" ||
            activeEl.getAttribute("contenteditable") === "true");
        if (isInput) return;

        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTrack, isMobile]);

  // Keep a reference to latest control handlers to avoid stale closures in MediaSession events
  const handlersRef = useRef({
    handlePlay,
    handleToggle,
    handleNext,
    handlePrev,
  });
  useEffect(() => {
    handlersRef.current = { handlePlay, handleToggle, handleNext, handlePrev };
  });

  // Media Session API - Sync track metadata
  useEffect(() => {
    if (typeof window === "undefined" || !("mediaSession" in navigator)) return;

    if (activeTrack) {
      const currentGate =
        gates.find((g) => g.tracks.some((t) => t.id === activeTrack.id)) ||
        activeGate;
      const base = import.meta.env.BASE_URL || "/";
      const icon192 = new URL(`${base}icon-192.png`, window.location.href).href;
      const icon512 = new URL(`${base}icon-512.png`, window.location.href).href;

      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeTrack.title,
        artist: ARTIST,
        album: currentGate.name,
        artwork: [
          { src: icon192, sizes: "192x192", type: "image/png" },
          { src: icon512, sizes: "512x512", type: "image/png" },
        ],
      });
    } else {
      navigator.mediaSession.metadata = null;
    }
  }, [activeTrack, gates, activeGate]);

  // Media Session API - Sync playback state & Native Foreground Service
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    }

    if (isNativeAndroid()) {
      if (activeTrack) {
        syncNativePlayback(playing);
      } else {
        ShadowAudio.stopPlayback().catch(() => {});
      }
    }
  }, [playing, activeTrack, duration]);

  // Media Session API - Sync position state (timers/scrub progress)
  useEffect(() => {
    const audio = audioRef.current;
    if (
      !audio ||
      typeof window === "undefined" ||
      !("mediaSession" in navigator) ||
      !navigator.mediaSession.setPositionState
    )
      return;

    if (activeTrack && duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: duration,
          playbackRate: audio.playbackRate || 1.0,
          position: currentTime,
        });
      } catch (e) {
        console.warn("Failed to set MediaSession position state:", e);
      }
    }
  }, [currentTime, duration, activeTrack]);

  // Media Session API - Register action handlers for background/OS controls
  useEffect(() => {
    if (typeof window === "undefined") return;

    let nativeSubControl: any = null;
    let nativeSubAction: any = null;
    let lastActionTime = 0;
    let lastAction = "";

    const handleMediaAction = (data: { action: string; position?: number }) => {
      const now = Date.now();
      if (lastAction === data.action && now - lastActionTime < 60) {
        return; // debounce duplicate events from dual notification
      }
      lastActionTime = now;
      lastAction = data.action;

      if (data.action === "toggle_play") {
        handlersRef.current.handleToggle();
      } else if (data.action === "play") {
        setPlaying(true);
        audioRef.current?.play().catch(console.warn);
      } else if (data.action === "pause") {
        setPlaying(false);
        audioRef.current?.pause();
      } else if (data.action === "next") {
        handlersRef.current.handleNext();
      } else if (data.action === "prev") {
        handlersRef.current.handlePrev();
      } else if (data.action === "seek" && data.position !== undefined) {
        handleSeek(data.position / 1000);
      }
    };

    if (isNativeAndroid()) {
      nativeSubControl = (ShadowAudio as any).addListener("nativeMediaControl", handleMediaAction);
      nativeSubAction = (ShadowAudio as any).addListener("mediaAction", handleMediaAction);
    }

    if (!("mediaSession" in navigator)) return;

    try {
      navigator.mediaSession.setActionHandler("play", () => {
        setPlaying(true);
        audioRef.current?.play().catch(console.warn);
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        setPlaying(false);
        audioRef.current?.pause();
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        handlersRef.current.handlePrev();
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        handlersRef.current.handleNext();
      });
      navigator.mediaSession.setActionHandler("seekto", (details) => {
        const audio = audioRef.current;
        if (audio && details.seekTime !== undefined) {
          audio.currentTime = details.seekTime;
          setCurrentTime(details.seekTime);
        }
      });
    } catch (e) {
      console.warn("MediaSession action handler registration failed:", e);
    }

    return () => {
      if (nativeSubControl) {
        nativeSubControl.then((sub: any) => sub?.remove?.()).catch(() => {});
      }
      if (nativeSubAction) {
        nativeSubAction.then((sub: any) => sub?.remove?.()).catch(() => {});
      }
      if (!("mediaSession" in navigator)) return;
      const actions: any[] = [
        "play",
        "pause",
        "previoustrack",
        "nexttrack",
        "seekto",
      ];
      actions.forEach((action) => {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          // ignore unsupported browsers
        }
      });
    };
  }, []);

  const systemActive = isPlayerOpen && activeTrack !== null;

  useLayoutEffect(() => {
    if (!systemActive && returningFromPlayerRef.current && typeof window !== "undefined") {
      const targetY = savedScrollYRef.current;
      window.scrollTo({ top: targetY, behavior: "instant" as ScrollBehavior });
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: "instant" as ScrollBehavior });
        returningFromPlayerRef.current = false;
      });
    }
  }, [systemActive]);

  const playingGateName = useMemo(() => {
    if (queueSourceName) {
      return isQueueShuffled ? `${queueSourceName} // SHUFFLED` : queueSourceName;
    }
    if (globalShuffleActive) return "GLOBAL SHUFFLE";
    if (!activeTrack) return activeGate.name;
    return (
      gates.find((g) => g.tracks.some((t) => t.id === activeTrack.id))?.name ||
      activeGate.name
    );
  }, [activeTrack, gates, activeGate, globalShuffleActive, queueSourceName, isQueueShuffled]);

  // ─── Offline mode: render simple flat player only for Web PWA, NOT native Android! ───
  if (isOffline && hasMounted && !isNativeAndroid()) {
    return (
      <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
        {/* Audio element (shared) */}
        <audio
          ref={audioRef}
          playsInline
          preload="auto"
          crossOrigin="anonymous"
          src={activeTrack ? getAudioUrl(activeTrack, API_BASE) : undefined}
          onTimeUpdate={(e) => {
            const time = e.currentTarget.currentTime;
            setCurrentTime(time);
            if (activeTrack?.endTime && time >= activeTrack.endTime) {
              handleNext(true);
            }
          }}
          onDurationChange={(e) => {
            setDuration(activeTrack?.endTime || e.currentTarget.duration || 0);
          }}
          onEnded={() => handleNext(true)}
          onError={(e) => {
            if (activeTrack) {
              console.error("Audio stream error:", e);
              setPlaying(false);
            }
          }}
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
          onToggleRepeat={() =>
            setRepeatMode((prev) =>
              prev === "none" ? "all" : prev === "all" ? "one" : "none",
            )
          }
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
        <SettingsDrawer
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          cursorMode={cursorMode}
          setCursorMode={setCursorMode}
          bgIntensity={bgIntensity}
          setBgIntensity={setBgIntensity}
          dspEnabled={dspEnabled}
          setDspEnabled={handleSetDspEnabled}
          onResetDsp={handleResetDsp}
          bassGain={bassGain}
          setBassGain={setBassGain}
          midGain={midGain}
          setMidGain={setMidGain}
          trebleGain={trebleGain}
          setTrebleGain={setTrebleGain}
          overdriveGain={overdriveGain}
          setOverdriveGain={setOverdriveGain}
          reverbEnabled={reverbEnabled}
          setReverbEnabled={setReverbEnabled}
          reverbDepth={reverbDepth}
          setReverbDepth={setReverbDepth}
          normalizationEnabled={normalizationEnabled}
          setNormalizationEnabled={setNormalizationEnabled}
          mobileAudioMode={mobileAudioMode}
          setMobileAudioMode={handleSetMobileAudioMode}
          isMobile={isMobile}
          backendHost={mobileBackendHost}
          onBackendHostChange={setMobileBackendHost}
          onSaveBackendHost={saveMobileBackendHost}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
      {/* HTML5 Audio Stream Instance */}
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        crossOrigin="anonymous"
        src={activeTrack ? getAudioUrl(activeTrack, API_BASE) : undefined}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          const time = e.currentTarget.currentTime;
          setCurrentTime(time);
          if (activeTrack?.endTime && time >= activeTrack.endTime) {
            handleNext(true);
          }
        }}
        onDurationChange={(e) => {
          setDuration(activeTrack?.endTime || e.currentTarget.duration || 0);
        }}
        onEnded={() => handleNext(true)}
        onError={(e) => {
          if (activeTrack) {
            console.error("Audio stream error:", e);
            setPlaying(false);
            toast.error("SYSTEM ERROR: Audio stream connection failed");
          }
        }}
      />

      {pipActive ? (
        <MiniPlayerView
          track={activeTrack}
          playing={playing}
          currentTime={currentTime}
          duration={duration}
          shuffle={globalShuffleActive || shuffle}
          repeatMode={repeatMode}
          onToggle={handleToggle}
          onPrev={handlePrev}
          onNext={handleNext}
          onSeek={handleSeek}
          onRestore={togglePip}
          onToggleShuffle={() => {
            if (globalShuffleActive) {
              setGlobalShuffleActive(false);
            } else {
              setShuffle(!shuffle);
            }
          }}
          onToggleRepeat={() =>
            setRepeatMode((prev) =>
              prev === "none" ? "all" : prev === "all" ? "one" : "none",
            )
          }
          gates={gates}
          activeGate={activeGate}
        />
      ) : (
        <>
          {/* Background image layer */}
          <div
            aria-hidden
            className="fixed inset-0 z-0 bg-center bg-cover"
            style={{ backgroundImage: `url(${bgImage})` }}
          />
          {/* Reactive background canvas */}
          <AnimatedBackground
            intensity={bgIntensity}
            audioRef={audioRef}
            beatDrops={
              activeTrack && beatDropsData
                ? beatDropsData[activeTrack.id]
                : undefined
            }
            gateId={activeTrack ? (gates.find((g) => g.tracks.some((t) => t.id === activeTrack.id))?.id || activeGate.id) : activeGateId}
            ariseTrigger={ariseTrigger}
            monarchMode={monarchMode}
          />
          {/* Radial gradient mask (exact spec) */}
          <div
            aria-hidden
            className="fixed inset-0 z-[2] pointer-events-none"
            style={{
              background:
                "radial-gradient(circle at center, rgba(11,14,20,0.6) 0%, rgba(11,14,20,0.97) 100%)",
            }}
          />
          {/* subtle grid lines */}
          <div
            aria-hidden
            className="fixed inset-0 z-[3] pointer-events-none opacity-[0.08]"
            style={{
              backgroundImage:
                "linear-gradient(oklch(0.82 0.16 220) 1px, transparent 1px), linear-gradient(90deg, oklch(0.82 0.16 220) 1px, transparent 1px)",
              backgroundSize: "80px 80px",
            }}
          />

          {/* Connectivity Banner for Offline Mode */}
          {isOffline && (
            <div className="relative z-50 bg-red-950/70 border-b border-red-500/35 px-4 py-1 text-center font-mono text-[10px] text-red-400 tracking-[0.25em] backdrop-blur-sm animate-pulse">
              SYSTEM ERROR: OFFLINE MODE ACTIVE // LOCAL CACHE ONLY
            </div>
          )}

          <main className="relative z-10 mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10 pt-[max(env(safe-area-inset-top,34px),34px)] pb-6 sm:py-8 flex flex-col min-h-screen">
            {!hasMounted ? (
              <div className="flex flex-col items-center justify-center min-h-[60vh] font-mono text-xs text-primary gap-4">
                <span className="h-8 w-8 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
                <div className="flex flex-col items-center gap-1.5 mt-2">
                  <span className="tracking-[0.3em] uppercase text-primary font-semibold animate-pulse">
                    [SYSTEM INITIALIZING]
                  </span>
                  <span className="tracking-[0.15em] text-[10px] text-muted-foreground uppercase text-center max-w-xs leading-relaxed">
                    Loading gate conflict arrays & database...
                  </span>
                </div>
              </div>
            ) : (
              <>
                <SystemHeader
                  onOpenSettings={() => setIsSettingsOpen(true)}
                  onOpenSearch={() => setIsSearchOpen(true)}
                  onSyncCache={handleSyncOfflineCache}
                  isSyncingCache={offlineCacheProgress !== null}
                  showSearchButton={isLocalApp}
                />

                <LayoutGroup>
                  {!systemActive ? (
                    <motion.div
                      key="state-a"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.35 }}
                      className="mt-8 grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-6 lg:gap-8"
                    >
                      <div className="space-y-10 min-w-0">
                        <GatesGrid
                          gates={gates}
                          allSongsGate={allSongsGate}
                          activeId={activeGateId}
                          activeGateName={activeGateId ? activeGate.name : null}
                          hasActiveGateTracks={activeGateId ? activeGate.tracks.length > 0 : false}
                          onSelect={handleSelectGate}
                          isOffline={isOffline}
                          cachedTrackIds={cachedTrackIds}
                          globalShuffleActive={globalShuffleActive}
                          onGlobalShuffle={handleGlobalShuffle}
                          onCreateGate={isLocalApp ? () => setIsCreateGateOpen(true) : undefined}
                          onDeleteGate={isLocalApp ? handleDeleteGate : undefined}
                        />
                        <AnimatePresence mode="wait">
                          {activeGateId && (
                            <motion.div
                              key={activeGateId}
                              initial={
                                returningFromPlayerRef.current
                                  ? false
                                  : { opacity: 0, scale: 0.96, y: 10, filter: "blur(6px)" }
                              }
                              animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
                              exit={{ opacity: 0, scale: 0.97, y: -6, filter: "blur(4px)" }}
                              transition={
                                returningFromPlayerRef.current
                                  ? { duration: 0 }
                                  : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
                              }
                            >
                              <TrackList
                                gate={activeGate}
                                activeId={activeTrack?.id ?? null}
                                onPlay={handlePlay}
                                isOffline={isOffline}
                                cachedTrackIds={cachedTrackIds}
                                onReassign={handleAssignTrack}
                                onUnassign={handleUnassignTrack}
                                onDelete={isLocalApp ? handleDeleteTrack : undefined}
                                gates={gates}
                                assignments={assignments}
                                sortOrder={allSongsOrder}
                                onToggleSortOrder={() =>
                                  setAllSongsOrder((prev) =>
                                    prev === "oldest" ? "newest" : "oldest",
                                  )
                                }
                                skipEntranceAnimation={returningFromPlayerRef.current}
                                onClose={() => setActiveGateId(null)}
                                onGateShuffle={handleGateShuffle}
                              />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className="lg:sticky lg:top-8 self-start space-y-6 min-w-0">
                        <StatusWindow
                          track={activeTrack}
                          playing={playing}
                          onToggle={handleToggle}
                          onPrev={handlePrev}
                          onNext={handleNext}
                          currentTime={currentTime}
                          duration={duration}
                          onExpand={openPlayer}
                          onSeek={handleSeek}
                        />
                        <AnimatePresence>
                          {unassignedTracks.length > 0 && (
                            <UnassignedPanel
                              tracks={unassignedTracks}
                              gates={gates}
                              onAssign={handleAssignTrack}
                              onPlay={handlePlay}
                              onDelete={handleDeleteTrack}
                            />
                          )}
                        </AnimatePresence>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="state-b"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.4 }}
                      className="mt-8 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 lg:gap-8 lg:min-h-[calc(100vh-160px)]"
                    >
                      <div className="flex items-center justify-center py-4">
                        <MonarchPlayer
                          track={activeTrack!}
                          gateName={playingGateName}
                          playing={playing}
                          onToggle={handleToggle}
                          onPrev={handlePrev}
                          onNext={handleNext}
                          onClose={handleClose}
                          currentTime={currentTime}
                          duration={duration}
                          onSeek={handleSeek}
                          shuffle={isQueueShuffled || shuffle}
                          onToggleShuffle={handleToggleShuffle}
                          repeatMode={repeatMode}
                          onToggleRepeat={() =>
                            setRepeatMode((prev) =>
                              prev === "none"
                                ? "all"
                                : prev === "all"
                                  ? "one"
                                  : "none",
                            )
                          }
                          pipActive={pipActive}
                          onTogglePip={togglePip}
                          monarchMode={monarchMode}
                          onToggleMonarchMode={() => setMonarchMode(!monarchMode)}
                        />
                      </div>
                      {/* Desktop queue */}
                      <div className="hidden lg:block max-h-[calc(100vh-160px)]">
                        <SidebarQueue
                          gate={activeGate}
                          gates={gates}
                          allSongsGate={allSongsGate}
                          activeId={activeTrack?.id ?? null}
                          onPlay={handlePlay}
                          onPickGate={handleSelectGate}
                          isOffline={isOffline}
                          cachedTrackIds={cachedTrackIds}
                          queue={playbackQueue}
                          currentIndex={queueIndex}
                          sourceName={queueSourceName}
                          isShuffled={isQueueShuffled}
                          onSelectIndex={handleSelectQueueIndex}
                          onReorderUpcoming={handleReorderUpcoming}
                          onRemoveFromQueue={handleRemoveFromQueue}
                        />
                      </div>
                      {/* Mobile drawer trigger */}
                      <div className="lg:hidden flex justify-center pb-8">
                        <MobileQueueDrawer
                          gate={activeGate}
                          activeId={activeTrack?.id ?? null}
                          onPlay={handlePlay}
                          isOffline={isOffline}
                          cachedTrackIds={cachedTrackIds}
                          queue={playbackQueue}
                          currentIndex={queueIndex}
                          sourceName={queueSourceName}
                          isShuffled={isQueueShuffled}
                          onSelectIndex={handleSelectQueueIndex}
                          onReorderUpcoming={handleReorderUpcoming}
                          onRemoveFromQueue={handleRemoveFromQueue}
                        />
                      </div>
                    </motion.div>
                  )}
                </LayoutGroup>
              </>
            )}

            <footer className="mt-auto pt-6 border-t border-border flex items-center justify-between font-mono text-[10px] text-muted-foreground">
              <span>© SHADOW PLAYER SYSTEM</span>
              <span className="text-primary">v1.0.0</span>
            </footer>
          </main>

          {hasMounted && !isMobile && <ShadowCursor mode={cursorMode} />}

          <SettingsDrawer
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            cursorMode={cursorMode}
            setCursorMode={setCursorMode}
            bgIntensity={bgIntensity}
            setBgIntensity={setBgIntensity}
            dspEnabled={dspEnabled}
            setDspEnabled={handleSetDspEnabled}
            onResetDsp={handleResetDsp}
            bassGain={bassGain}
            setBassGain={setBassGain}
            midGain={midGain}
            setMidGain={setMidGain}
            trebleGain={trebleGain}
            setTrebleGain={setTrebleGain}
            overdriveGain={overdriveGain}
            setOverdriveGain={setOverdriveGain}
            reverbEnabled={reverbEnabled}
            setReverbEnabled={setReverbEnabled}
            reverbDepth={reverbDepth}
            setReverbDepth={setReverbDepth}
            normalizationEnabled={normalizationEnabled}
            setNormalizationEnabled={setNormalizationEnabled}
            mobileAudioMode={mobileAudioMode}
            setMobileAudioMode={handleSetMobileAudioMode}
            isMobile={isMobile}
            backendHost={mobileBackendHost}
            onBackendHostChange={setMobileBackendHost}
            onSaveBackendHost={saveMobileBackendHost}
          />

          <YouTubeSearchDrawer
            isOpen={isSearchOpen}
            onClose={() => setIsSearchOpen(false)}
            apiBase={API_BASE}
            downloads={globalDownloads}
          />
          <GlobalDownloadProgress downloads={globalDownloads} />
          <GlobalOfflineProgress progress={offlineCacheProgress} />
        </>
      )}

      {/* Hidden Canvas & Video for Picture-in-Picture Mini-Player */}
      {!isMobile && (
        <>
          <canvas
            ref={pipCanvasRef}
            width="320"
            height="180"
            className="hidden"
            style={{ display: "none" }}
          />
          <video
            ref={pipVideoRef}
            autoPlay
            muted
            playsInline
            className="pointer-events-none fixed opacity-0 z-[-100]"
            style={{
              width: "320px",
              height: "180px",
              top: "-9999px",
              left: "-9999px",
            }}
          />
        </>
      )}

      {typeof window !== "undefined" && Boolean((window as any).pywebview) && (
        <ExitConfirmDialog
          open={showExitDialog}
          onOpenChange={setShowExitDialog}
        />
      )}

      <CreateGateDialog
        open={isCreateGateOpen}
        onOpenChange={setIsCreateGateOpen}
        onCreateGate={handleCreateGateSubmit}
      />
    </div>
  );
}

type UnassignedPanelProps = {
  tracks: Track[];
  gates: Gate[];
  onAssign: (trackId: string, gateId: string) => void;
  onPlay: (t: Track) => void;
  onDelete: (trackId: string) => void;
};

function UnassignedPanel({ tracks, gates, onAssign, onPlay, onDelete }: UnassignedPanelProps) {
  const [trackToDelete, setTrackToDelete] = useState<Track | null>(null);

  return (
    <motion.aside
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      className="panel-clip-sm neon-border bg-surface/70 backdrop-blur-md p-5 relative overflow-hidden rounded-sm"
      style={{ boxShadow: "var(--glow-mixed)" }}
    >
      <div className="absolute inset-0 opacity-20 pointer-events-none scanlines" />

      <div className="flex items-center justify-between mb-4">
        <span className="font-mono text-[10px] text-primary tracking-[0.25em] flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 bg-primary animate-pulse" />
          UNASSIGNED ESSENCE
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {tracks.length} DETECTED
        </span>
      </div>

      <div className="space-y-4">
        <AnimatePresence mode="popLayout">
          {tracks.map((track) => (
            <motion.div
              key={track.id}
              layout
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 50, transition: { duration: 0.2 } }}
              className="border-b border-border/50 pb-3 last:border-0 last:pb-0"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onPlay(track)}
                      className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xs border border-primary/40 hover:border-primary hover:bg-primary/20 text-primary transition-all cursor-pointer shrink-0 tap-press"
                      title="Preview Track"
                      aria-label={`Preview ${track.title}`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                    </button>
                    <div className="font-display text-sm font-semibold text-foreground truncate">
                      {track.title}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                    {track.duration}
                  </span>
                </div>

                <div className="flex items-center gap-2 mt-1.5">
                  <span className="font-mono text-[9px] text-muted-foreground tracking-[0.1em] uppercase shrink-0 hidden sm:inline">
                    Destination:
                  </span>
                  <div className="flex-1 min-w-0">
                    <GateSelectDropdown
                      gates={gates}
                      onSelect={(gateId) => onAssign(track.id, gateId)}
                      placeholder="ASSIGN GATE"
                      ariaLabel={`Assign gate for ${track.title}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setTrackToDelete(track)}
                    title="Delete Track"
                    aria-label={`Delete ${track.title}`}
                    className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xs border border-red-500/40 hover:border-red-500 hover:bg-red-950/50 text-red-400 transition-all cursor-pointer shrink-0 tap-press"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <ConfirmDialog
        open={!!trackToDelete}
        onOpenChange={(open) => !open && setTrackToDelete(null)}
        title="PURGE ESSENCE PERMANENTLY?"
        description={
          trackToDelete
            ? `WARNING: Deleting "${trackToDelete.title}" will permanently remove its audio file and system bindings. Proceed?`
            : ""
        }
        confirmText="PURGE TRACK"
        cancelText="ABORT"
        onConfirm={() => {
          if (trackToDelete && onDelete) {
            onDelete(trackToDelete.id);
          }
        }}
      />
    </motion.aside>
  );
}
