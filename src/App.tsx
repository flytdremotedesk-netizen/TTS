import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioPlayerDock } from './components/AudioPlayerDock';
import { DirectorView } from './components/DirectorView';
import { LibraryView } from './components/LibraryView';
import { StudioView, type GenerationProgressState } from './components/StudioView';
import { TopBar, type ActiveTab } from './components/TopBar';
import {
  getCoverUrlById,
  getVoiceDisplayName,
  SAMPLE_MANUSCRIPTS,
  type SampleManuscript,
} from './data/studioPresets';
import { masterBrowserSegmentsToMp3 } from './lib/browserAudio';
import { formatTimecode } from './lib/format';
import {
  deleteAudiobookFromLibrary,
  getAllLibraryAudiobooks,
  getAudiobookParts,
  saveAudiobookToLibrary,
  triggerAudiobookZipDownload,
  triggerPartMp3Download,
  triggerSmartAudiobookDownload,
} from './lib/libraryDb';
import {
  detectLocalComputeDevice,
  ensureLocalModelLoaded,
  isLocalModelLoaded,
  synthesizeBeatLocally,
  synthesizeVoicePreviewLocally,
  type LocalModelStatus,
} from './lib/localTts';
import { buildPartFilename, splitScriptIntoParts } from './lib/scriptSplitter';
import { deriveTitleFromScript, detectScriptLanguage } from './lib/scriptTitle';
import type {
  AudiobookBookmark,
  AudiobookPart,
  AudiobookRecord,
  LanguageCode,
  LanguageMode,
  PacePreset,
  PartLengthPreset,
  PlaybackPosition,
  StoryAnalysis,
  StoryBeat,
  ThemeMode,
  TtsModelId,
  VoiceId,
} from './types/audiobook';

const SPEED_STORAGE_KEY = 'katha_studio_playback_speed';
const MODEL_STORAGE_KEY = 'katha_studio_tts_model';
const THEME_STORAGE_KEY = 'katha_studio_theme';
const DRAFT_STORAGE_KEY = 'katha_studio_draft_v1';

interface SavedDraft {
  title: string;
  isTitleManual: boolean;
  projectName: string;
  script: string;
  language: LanguageCode;
  voiceId: VoiceId;
  partLength: PartLengthPreset;
}

function loadSavedTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  return 'light';
}

function loadSavedDraft(): SavedDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDraft>;
    if (typeof parsed.script !== 'string' || parsed.script.trim().length === 0) return null;
    const lang: LanguageCode = parsed.language === 'hi' ? 'hi' : 'en';
    const voice: VoiceId =
      parsed.voiceId === 'Kore' ||
      parsed.voiceId === 'Charon' ||
      parsed.voiceId === 'Zephyr' ||
      parsed.voiceId === 'Fenrir' ||
      parsed.voiceId === 'Puck'
        ? parsed.voiceId
        : 'Kore';
    const partLen: PartLengthPreset =
      parsed.partLength === 'short' ||
      parsed.partLength === 'standard' ||
      parsed.partLength === 'extended'
        ? parsed.partLength
        : 'standard';
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      isTitleManual: Boolean(parsed.isTitleManual),
      projectName: typeof parsed.projectName === 'string' ? parsed.projectName : '',
      script: parsed.script,
      language: lang,
      voiceId: voice,
      partLength: partLen,
    };
  } catch {
    return null;
  }
}

function loadSavedSpeed(): number {
  try {
    const raw = localStorage.getItem(SPEED_STORAGE_KEY);
    if (!raw) return 1.0;
    const num = parseFloat(raw);
    if (Number.isFinite(num) && num >= 0.5 && num <= 2.5) return num;
  } catch {
    // ignore storage failures
  }
  return 1.0;
}

function loadSavedModel(): TtsModelId {
  try {
    const raw = localStorage.getItem(MODEL_STORAGE_KEY);
    if (
      raw === 'edge-neural' ||
      raw === 'local-gpu' ||
      raw === 'gemini-3.8-flash-lite-tts' ||
      raw === 'gemini-3.8-flash-tts'
    ) {
      return raw;
    }
  } catch {
    // ignore storage failures
  }
  return 'edge-neural';
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `katha-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && (err.name === 'AbortError' || err.message.includes('aborted'))) {
    return true;
  }
  return false;
}

/**
 * Local offline fallback passage splitter so Local PC GPU mode still works even if
 * /api/story/analyze is temporarily unavailable or offline.
 */
function buildLocalFallbackAnalysis(
  partScript: string,
  title: string,
  language: LanguageCode,
  pace: PacePreset,
  expressiveMode: boolean
): StoryAnalysis {
  const paragraphs = partScript
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const passages: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= 750) {
      passages.push(para);
    } else {
      const sentences = para.split(/(?<=[.!?।॥]["”’')\]]*)\s+/).filter(Boolean);
      let chunk = '';
      for (const s of sentences) {
        if (chunk && chunk.length + s.length + 1 > 750) {
          passages.push(chunk);
          chunk = s;
        } else {
          chunk = chunk ? `${chunk} ${s}` : s;
        }
      }
      if (chunk) passages.push(chunk);
    }
  }

  const beats: StoryBeat[] = (passages.length ? passages : [partScript.trim()]).map((text, idx) => ({
    id: `beat-${idx + 1}`,
    index: idx,
    sceneTitle: `Scene ${idx + 1}`,
    emotion: expressiveMode ? 'Expressive & Natural' : 'Warm & Steady',
    pacing: pace,
    directionStyle:
      language === 'hi'
        ? 'Warm, lifelike Hindi audiobook narrator'
        : 'Warm, lifelike English audiobook narrator',
    spokenText: text,
    pauseAfterMs: 520,
  }));

  return {
    inferredTitle: title.trim() || 'Untitled Audiobook',
    genre: language === 'hi' ? 'Hindi Narration' : 'Literary Narration',
    toneSummary: 'Natural, story-aware narration.',
    emotionalArc: 'Follows the natural cadence of your manuscript.',
    narratorBrief: 'Clear, engaging storytelling tone.',
    beats,
  };
}

export default function App() {
  const initialSample = SAMPLE_MANUSCRIPTS[0];
  const initialDraft = useMemo(() => loadSavedDraft(), []);

  const [theme, setTheme] = useState<ThemeMode>(loadSavedTheme);
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [title, setTitle] = useState<string>(initialDraft?.title ?? initialSample.title);
  const [isTitleManual, setIsTitleManual] = useState<boolean>(
    initialDraft?.isTitleManual ?? false
  );
  const [projectName, setProjectName] = useState<string>(initialDraft?.projectName ?? '');
  const [script, setScript] = useState<string>(initialDraft?.script ?? initialSample.script);
  const [language, setLanguage] = useState<LanguageCode>(
    initialDraft?.language ?? initialSample.language
  );
  const [languageMode, setLanguageMode] = useState<LanguageMode>('original');
  const [voiceId, setVoiceId] = useState<VoiceId>(
    initialDraft?.voiceId ?? initialSample.suggestedVoice
  );
  const [ttsModel, setTtsModel] = useState<TtsModelId>(loadSavedModel);
  const [pace, setPace] = useState<PacePreset>(initialSample.suggestedPace);
  const [expressiveMode, setExpressiveMode] = useState<boolean>(true);
  const [partLength, setPartLength] = useState<PartLengthPreset>(
    initialDraft?.partLength ?? 'standard'
  );
  const [coverArtId, setCoverArtId] = useState<string>(initialSample.coverArtId);

  const [storyAnalysis, setStoryAnalysis] = useState<StoryAnalysis | null>(null);
  const [progress, setProgress] = useState<GenerationProgressState | null>(null);
  const [isAnalyzingOnly, setIsAnalyzingOnly] = useState<boolean>(false);
  const [isImportingFile, setIsImportingFile] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  // Local PC GPU / On-Device model state
  const [localModelStatus, setLocalModelStatus] = useState<LocalModelStatus>({
    device: null,
    enReady: false,
    hiReady: false,
    loadingLanguage: null,
    downloadPercent: 0,
    statusText: '',
  });

  // Cancellation refs for instant Stop/Cancel during generation or analysis
  const generationAbortRef = useRef<AbortController | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const cancelRequestedRef = useRef<boolean>(false);

  // Voice audition preview state
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlCacheRef = useRef<Map<string, string>>(new Map());
  const [previewingVoiceId, setPreviewingVoiceId] = useState<VoiceId | null>(null);
  const [previewLoadingVoiceId, setPreviewLoadingVoiceId] = useState<VoiceId | null>(null);

  // Library & main multi-part audiobook player state
  const [library, setLibrary] = useState<AudiobookRecord[]>([]);
  const [activeAudiobook, setActiveAudiobook] = useState<AudiobookRecord | null>(null);
  const [activePartIndex, setActivePartIndex] = useState<number>(0);
  const [latestAudiobook, setLatestAudiobook] = useState<AudiobookRecord | null>(null);

  const mainAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const pendingAutoPlayRef = useRef<boolean>(false);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const lastSavedPosTsRef = useRef<number>(0);
  const activeAudiobookRef = useRef<AudiobookRecord | null>(null);
  const activePartIndexRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [playbackRate, setPlaybackRate] = useState<number>(loadSavedSpeed);
  const [volume, setVolume] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // Sleep timer state
  const [sleepTimerChoice, setSleepTimerChoice] = useState<number | 'end' | null>(null);
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    activeAudiobookRef.current = activeAudiobook;
  }, [activeAudiobook]);

  useEffect(() => {
    activePartIndexRef.current = activePartIndex;
  }, [activePartIndex]);

  const activeParts = useMemo(
    () => (activeAudiobook ? getAudiobookParts(activeAudiobook) : []),
    [activeAudiobook]
  );

  const currentPlayingPart: AudiobookPart | null =
    activeParts[Math.max(0, Math.min(activeParts.length - 1, activePartIndex))] ?? null;

  const existingProjects = useMemo(() => {
    const names = new Set<string>();
    for (const book of library) {
      if (book.projectName?.trim()) names.add(book.projectName.trim());
    }
    if (projectName.trim()) names.add(projectName.trim());
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [library, projectName]);

  const resumeCandidate = useMemo(() => {
    const eligible = library.filter(
      (book) =>
        book.lastPosition &&
        !book.lastPosition.completed &&
        (book.lastPosition.timeSec >= 2 || book.lastPosition.partIndex > 0)
    );
    if (eligible.length === 0) return null;
    eligible.sort(
      (a, b) => (b.lastPosition?.updatedAt ?? 0) - (a.lastPosition?.updatedAt ?? 0)
    );
    return eligible[0];
  }, [library]);

  // Apply light/dark theme class cleanly to <html>
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Auto-save Studio manuscript draft (debounced)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (script.length <= 150000) {
          const draft: SavedDraft = {
            title,
            isTitleManual,
            projectName,
            script,
            language,
            voiceId,
            partLength,
          };
          localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
        }
      } catch {
        // ignore quota errors
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [title, isTitleManual, projectName, script, language, voiceId, partLength]);

  // Detect local PC GPU (WebGPU) vs CPU (WASM) capability on mount
  useEffect(() => {
    let active = true;
    detectLocalComputeDevice().then((device) => {
      if (!active) return;
      setLocalModelStatus((prev) => ({
        ...prev,
        device,
        enReady: isLocalModelLoaded('en'),
        hiReady: isLocalModelLoaded('hi'),
      }));
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist selected TTS model choice
  useEffect(() => {
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, ttsModel);
    } catch {
      // ignore
    }
  }, [ttsModel]);

  // Load saved library from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    getAllLibraryAudiobooks()
      .then((records) => {
        if (!cancelled) {
          setLibrary(records);
          if (records.length > 0) {
            setLatestAudiobook(records[0]);
          }
        }
      })
      .catch((err) => {
        console.error('Could not load local audiobook library:', err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Revoke preview URLs on unmount
  useEffect(() => {
    const cache = previewUrlCacheRef.current;
    return () => {
      for (const url of cache.values()) {
        URL.revokeObjectURL(url);
      }
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, []);

  // Sync audio element source when activeAudiobook or activePartIndex changes
  useEffect(() => {
    const audio = mainAudioRef.current;
    if (!audio) return;

    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }

    if (!currentPlayingPart) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    let nextSrc = '';
    if (currentPlayingPart.audioBlob) {
      nextSrc = URL.createObjectURL(currentPlayingPart.audioBlob);
      activeObjectUrlRef.current = nextSrc;
    } else if (currentPlayingPart.serverDownloadUrl) {
      nextSrc = currentPlayingPart.serverDownloadUrl.replace(/\?download=1$/, '');
    }

    if (!nextSrc) return;

    audio.src = nextSrc;
    audio.playbackRate = playbackRate;
    const pitchAudio = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if (typeof pitchAudio.preservesPitch === 'boolean') {
      pitchAudio.preservesPitch = true;
    }
    if (typeof pitchAudio.webkitPreservesPitch === 'boolean') {
      pitchAudio.webkitPreservesPitch = true;
    }
    audio.volume = isMuted ? 0 : volume;
    const targetStart = pendingSeekTimeRef.current;
    setCurrentTime(targetStart ?? 0);
    setDuration(currentPlayingPart.durationSec || 0);

    // If there is NO pending seek, we can start playback immediately; otherwise wait for loadedmetadata
    if (targetStart === null && pendingAutoPlayRef.current) {
      pendingAutoPlayRef.current = false;
      audio.play().catch(() => {
        // Browser autoplay policy may require explicit tap
      });
    }
  }, [currentPlayingPart?.id]);

  // Apply playbackRate & pitch preservation immediately whenever speed changes
  useEffect(() => {
    const audio = mainAudioRef.current;
    if (audio) {
      audio.playbackRate = playbackRate;
      const pitchAudio = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      if (typeof pitchAudio.preservesPitch === 'boolean') {
        pitchAudio.preservesPitch = true;
      }
      if (typeof pitchAudio.webkitPreservesPitch === 'boolean') {
        pitchAudio.webkitPreservesPitch = true;
      }
    }
    try {
      localStorage.setItem(SPEED_STORAGE_KEY, String(playbackRate));
    } catch {
      // ignore
    }
  }, [playbackRate]);

  // Apply volume & mute
  useEffect(() => {
    const audio = mainAudioRef.current;
    if (audio) {
      audio.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepSecondsLeft === null || !isPlaying) return;
    const timer = window.setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          mainAudioRef.current?.pause();
          setSleepTimerChoice(null);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepSecondsLeft, isPlaying]);

  const stopPreviewAudio = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPreviewingVoiceId(null);
  }, []);

  const handleTogglePlay = useCallback(() => {
    const audio = mainAudioRef.current;
    if (!audio || !currentPlayingPart) return;
    stopPreviewAudio();
    if (audio.paused) {
      audio.play().catch((err) => {
        console.error('Playback error:', err);
      });
    } else {
      audio.pause();
    }
  }, [currentPlayingPart, stopPreviewAudio]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const audio = mainAudioRef.current;
      if (!audio) return;
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
      const clamped = Math.max(0, Math.min(maxDur || timeSec, timeSec));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [duration]
  );

  const handleSkip = useCallback(
    (deltaSec: number) => {
      const audio = mainAudioRef.current;
      if (!audio) return;
      handleSeek(audio.currentTime + deltaSec);
    },
    [handleSeek]
  );

  const updateAudiobookRecord = useCallback(
    (bookId: string, updater: (prev: AudiobookRecord) => AudiobookRecord) => {
      let updatedRecord: AudiobookRecord | null = null;
      setLibrary((prev) =>
        prev.map((item) => {
          if (item.id !== bookId) return item;
          updatedRecord = updater(item);
          return updatedRecord;
        })
      );
      setActiveAudiobook((prev) => {
        if (!prev || prev.id !== bookId) return prev;
        const next = updatedRecord ?? updater(prev);
        updatedRecord = next;
        return next;
      });
      setLatestAudiobook((prev) => {
        if (!prev || prev.id !== bookId) return prev;
        return updatedRecord ?? updater(prev);
      });
      if (updatedRecord) {
        saveAudiobookToLibrary(updatedRecord).catch((err) => {
          console.error('Failed saving audiobook update to local library:', err);
        });
      }
    },
    []
  );

  const persistPlaybackPosition = useCallback(
    (bookId: string, partIndex: number, timeSec: number, completed = false, force = false) => {
      const now = Date.now();
      if (!force && now - lastSavedPosTsRef.current < 3000) return;
      lastSavedPosTsRef.current = now;
      const nextPosition: PlaybackPosition = {
        partIndex,
        timeSec: Math.max(0, Number(timeSec.toFixed(1))),
        updatedAt: now,
        completed,
      };
      updateAudiobookRecord(bookId, (prev) => ({
        ...prev,
        lastPosition: nextPosition,
      }));
    },
    [updateAudiobookRecord]
  );

  // Persist current playback position whenever user switches tab / closes app on mobile or desktop
  useEffect(() => {
    const flushPosition = () => {
      const book = activeAudiobookRef.current;
      const audio = mainAudioRef.current;
      if (!book || !audio) return;
      if (audio.currentTime > 0.5) {
        persistPlaybackPosition(book.id, activePartIndexRef.current, audio.currentTime, false, true);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPosition();
    };
    window.addEventListener('pagehide', flushPosition);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushPosition);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [persistPlaybackPosition]);

  const handleSelectPart = useCallback(
    (nextIndex: number, autoPlay = true) => {
      if (!activeAudiobook) return;
      const parts = getAudiobookParts(activeAudiobook);
      const clamped = Math.max(0, Math.min(parts.length - 1, nextIndex));
      pendingSeekTimeRef.current = null;
      pendingAutoPlayRef.current = autoPlay;
      setActivePartIndex(clamped);
      persistPlaybackPosition(activeAudiobook.id, clamped, 0, false, true);
      if (parts[clamped]?.storyAnalysis) {
        setStoryAnalysis(parts[clamped].storyAnalysis);
      }
    },
    [activeAudiobook, persistPlaybackPosition]
  );

  // Media Session API for on-the-go headphone & lock-screen controls
  useEffect(() => {
    if (!activeAudiobook || !currentPlayingPart || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title:
          activeParts.length > 1
            ? `${activeAudiobook.title} — Part ${currentPlayingPart.partNumber}`
            : activeAudiobook.title,
        artist: `${getVoiceDisplayName(activeAudiobook.voiceId)} · Katha Studio`,
        album: activeAudiobook.language === 'hi' ? 'Hindi Audiobook' : 'English Audiobook',
        artwork: activeAudiobook.coverArtUrl
          ? [{ src: activeAudiobook.coverArtUrl, sizes: '512x680', type: 'image/jpeg' }]
          : [],
      });
      navigator.mediaSession.setActionHandler('play', () => mainAudioRef.current?.play());
      navigator.mediaSession.setActionHandler('pause', () => mainAudioRef.current?.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => handleSkip(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => handleSkip(30));
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          handleSeek(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler(
        'previoustrack',
        activePartIndex > 0 ? () => handleSelectPart(activePartIndex - 1, true) : null
      );
      navigator.mediaSession.setActionHandler(
        'nexttrack',
        activePartIndex < activeParts.length - 1
          ? () => handleSelectPart(activePartIndex + 1, true)
          : null
      );
    } catch {
      // MediaSession not supported in some sandboxed iframes
    }
  }, [
    activeAudiobook,
    activePartIndex,
    activeParts.length,
    currentPlayingPart,
    handleSeek,
    handleSelectPart,
    handleSkip,
  ]);

  const handleSelectSleepTimer = (minutes: number | 'end' | null) => {
    setSleepTimerChoice(minutes);
    if (typeof minutes === 'number') {
      setSleepSecondsLeft(minutes * 60);
    } else {
      setSleepSecondsLeft(null);
    }
  };

  const sleepTimerLabel =
    sleepTimerChoice === 'end'
      ? 'End'
      : sleepSecondsLeft !== null
        ? formatTimecode(sleepSecondsLeft)
        : null;

  const handleLoadSample = (sample: SampleManuscript) => {
    stopPreviewAudio();
    setTitle(sample.title);
    setIsTitleManual(false);
    setScript(sample.script);
    setLanguage(sample.language);
    setLanguageMode('original');
    setVoiceId(sample.suggestedVoice);
    setPace(sample.suggestedPace);
    setCoverArtId(sample.coverArtId);
    setStoryAnalysis(null);
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleChangeTitle = (nextTitle: string) => {
    setTitle(nextTitle);
    setIsTitleManual(nextTitle.trim().length > 0);
  };

  const handleAutoRefreshTitle = () => {
    const derived = deriveTitleFromScript(script);
    setTitle(derived);
    setIsTitleManual(false);
  };

  const handleChangeScript = (nextScript: string) => {
    const prevWasEmpty = script.trim().length === 0;
    const largeReplacement =
      Math.abs(nextScript.length - script.length) >= 100 &&
      nextScript.trim().slice(0, 48) !== script.trim().slice(0, 48);

    setScript(nextScript);
    if (storyAnalysis) setStoryAnalysis(null);

    // Auto-detect Hindi / English when pasting a brand-new script
    if ((prevWasEmpty || largeReplacement) && languageMode === 'original') {
      const detectedLang = detectScriptLanguage(nextScript);
      if (detectedLang && detectedLang !== language) {
        stopPreviewAudio();
        setLanguage(detectedLang);
      }
    }

    // Automatically derive title from script unless user explicitly locked a custom title
    if (!isTitleManual || (prevWasEmpty && nextScript.trim().length > 0)) {
      const derived = deriveTitleFromScript(nextScript);
      setTitle(derived);
      if (prevWasEmpty) setIsTitleManual(false);
    }
  };

  const handleClearManuscript = () => {
    setScript('');
    setTitle('');
    setIsTitleManual(false);
    setStoryAnalysis(null);
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleImportDocument = async (file: File) => {
    const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
    if (!['.pdf', '.docx', '.txt', '.md'].includes(ext)) {
      setErrorMessage('Unsupported file type. Please choose a .pdf, .docx, .txt, or .md file.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setErrorMessage('File is too large. Please keep uploaded documents under 20 MB.');
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);
    setIsImportingFile(true);
    try {
      const res = await fetch('/api/document/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-filename': encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.text !== 'string') {
        throw new Error(data.error || `Could not extract text from ${file.name}.`);
      }

      const extractedText = data.text.trim();
      setScript(extractedText);
      setStoryAnalysis(null);

      const detectedLang = detectScriptLanguage(extractedText);
      if (detectedLang && detectedLang !== language) {
        stopPreviewAudio();
        setLanguage(detectedLang);
      }

      const derivedTitle = deriveTitleFromScript(extractedText, file.name);
      setTitle(derivedTitle);
      setIsTitleManual(false);

      const pageNote = data.pageCount ? `${data.pageCount} pages · ` : '';
      const wordCount =
        typeof data.wordCount === 'number'
          ? data.wordCount.toLocaleString()
          : extractedText.split(/\s+/).length.toLocaleString();
      setInfoMessage(`Imported ${file.name} (${pageNote}${wordCount} words). Title auto-updated.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : `Failed to import ${file.name}.`
      );
    } finally {
      setIsImportingFile(false);
    }
  };

  const handlePreloadLocalModel = async (targetLang: LanguageCode) => {
    if (localModelStatus.loadingLanguage) return;
    setErrorMessage(null);
    setInfoMessage(null);
    setLocalModelStatus((prev) => ({
      ...prev,
      loadingLanguage: targetLang,
      downloadPercent: 2,
      statusText:
        targetLang === 'en'
          ? 'Preparing Kokoro-82M neural model download...'
          : 'Preparing Meta MMS Hindi ONNX download...',
    }));
    try {
      const { device } = await ensureLocalModelLoaded(targetLang, (pct, msg) => {
        setLocalModelStatus((prev) => ({
          ...prev,
          loadingLanguage: targetLang,
          downloadPercent: pct,
          statusText: msg,
        }));
      });
      setLocalModelStatus((prev) => ({
        ...prev,
        device,
        enReady: targetLang === 'en' ? true : prev.enReady,
        hiReady: targetLang === 'hi' ? true : prev.hiReady,
        loadingLanguage: null,
        downloadPercent: 100,
        statusText:
          targetLang === 'en'
            ? `Kokoro-82M cached on PC (${device === 'webgpu' ? 'Local GPU' : 'Local CPU'})`
            : 'Meta MMS Hindi cached on PC',
      }));
    } catch (err) {
      setLocalModelStatus((prev) => ({
        ...prev,
        loadingLanguage: null,
        downloadPercent: 0,
        statusText: '',
      }));
      setErrorMessage(
        err instanceof Error
          ? `Could not load local model: ${err.message}`
          : 'Could not download local model to PC cache.'
      );
    }
  };

  const handleCancelGeneration = useCallback(() => {
    cancelRequestedRef.current = true;
    generationAbortRef.current?.abort();
    const sid = activeSessionIdRef.current;
    if (sid) {
      activeSessionIdRef.current = null;
      fetch('/api/audiobook/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => {});
    }
  }, []);

  const handleAuditionVoice = async (targetVoice: VoiceId) => {
    if (previewingVoiceId === targetVoice) {
      stopPreviewAudio();
      return;
    }

    stopPreviewAudio();
    mainAudioRef.current?.pause();
    setErrorMessage(null);

    const cacheKey = `${ttsModel}:${targetVoice}:${language}`;
    const cachedUrl = previewUrlCacheRef.current.get(cacheKey);
    if (cachedUrl) {
      const audio = new Audio(cachedUrl);
      previewAudioRef.current = audio;
      audio.onended = () => setPreviewingVoiceId(null);
      audio.onerror = () => setPreviewingVoiceId(null);
      setPreviewingVoiceId(targetVoice);
      audio.play().catch(() => setPreviewingVoiceId(null));
      return;
    }

    setPreviewLoadingVoiceId(targetVoice);
    try {
      let blob: Blob;
      if (ttsModel === 'local-gpu') {
        blob = await synthesizeVoicePreviewLocally(targetVoice, language, (pct, msg) => {
          setLocalModelStatus((prev) => ({
            ...prev,
            loadingLanguage: pct < 100 ? language : null,
            downloadPercent: pct,
            statusText: msg,
            enReady: language === 'en' && pct >= 100 ? true : prev.enReady,
            hiReady: language === 'hi' && pct >= 100 ? true : prev.hiReady,
          }));
        });
        setLocalModelStatus((prev) => ({
          ...prev,
          loadingLanguage: null,
          downloadPercent: 100,
          enReady: language === 'en' ? true : prev.enReady,
          hiReady: language === 'hi' ? true : prev.hiReady,
        }));
      } else {
        const res = await fetch('/api/tts/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voiceId: targetVoice, language, ttsModel }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({ error: 'Voice preview failed.' }));
          throw new Error(errData.error || 'Voice preview failed.');
        }

        blob = await res.blob();
      }

      const url = URL.createObjectURL(blob);
      previewUrlCacheRef.current.set(cacheKey, url);

      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => setPreviewingVoiceId(null);
      audio.onerror = () => setPreviewingVoiceId(null);
      setPreviewingVoiceId(targetVoice);
      await audio.play();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to preview voice.');
      setPreviewingVoiceId(null);
    } finally {
      setPreviewLoadingVoiceId(null);
    }
  };

  /**
   * Core helper that analyzes, synthesizes all beats (on-device GPU or cloud engine),
   * and masters one MP3 part while honoring AbortSignal at every step.
   */
  const renderSinglePartMp3 = async (opts: {
    bookTitle: string;
    partNumber: number;
    totalParts: number;
    suggestedPartTitle: string;
    partScript: string;
    customAnalysis?: StoryAnalysis;
    completedPartsSoFar: AudiobookPart[];
    signal: AbortSignal;
  }): Promise<AudiobookPart> => {
    const {
      bookTitle,
      partNumber,
      totalParts,
      suggestedPartTitle,
      partScript,
      customAnalysis,
      completedPartsSoFar,
      signal,
    } = opts;

    const assertNotCancelled = () => {
      if (signal.aborted || cancelRequestedRef.current) {
        throw new DOMException('Generation stopped by user.', 'AbortError');
      }
    };

    assertNotCancelled();

    const partPrefix = totalParts > 1 ? `Part ${partNumber}/${totalParts} · ` : '';
    const basePct = Math.round(((partNumber - 1) / totalParts) * 100);
    const spanPct = 100 / totalParts;

    // 1. Analyze part script into emotional beats
    let analysisToRender: StoryAnalysis;
    if (customAnalysis && customAnalysis.beats.length > 0) {
      analysisToRender = customAnalysis;
    } else {
      setProgress({
        active: true,
        stage: 'analyzing',
        message: `${partPrefix}Mapping emotional beats and pacing...`,
        percent: Math.min(98, Math.round(basePct + spanPct * 0.08)),
        currentPart: partNumber,
        totalParts,
        completedParts: completedPartsSoFar,
      });

      try {
        const analyzeRes = await fetch('/api/story/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            title: totalParts > 1 ? `${bookTitle} — ${suggestedPartTitle}` : bookTitle,
            script: partScript,
            language,
            languageMode,
            pace,
            expressiveMode,
          }),
        });
        const analyzeData = await analyzeRes.json().catch(() => ({}));
        if (!analyzeRes.ok || !analyzeData.analysis) {
          throw new Error(
            analyzeData.error || `Could not analyze ${partPrefix || 'your script'}.`
          );
        }
        analysisToRender = analyzeData.analysis as StoryAnalysis;
      } catch (err) {
        if (isAbortError(err) || cancelRequestedRef.current) {
          throw err;
        }
        // If running Local PC GPU mode (or offline), gracefully fall back to local beat splitting
        if (ttsModel === 'local-gpu') {
          analysisToRender = buildLocalFallbackAnalysis(
            partScript,
            totalParts > 1 ? `${bookTitle} — ${suggestedPartTitle}` : bookTitle,
            language,
            pace,
            expressiveMode
          );
        } else {
          throw err;
        }
      }
    }

    assertNotCancelled();

    const beats = analysisToRender.beats.filter((b) => b.spokenText.trim().length > 0);
    if (beats.length === 0) {
      throw new Error(`No narratable text found in ${suggestedPartTitle}.`);
    }

    const resolvedBookTitle =
      bookTitle.trim() || analysisToRender.inferredTitle || 'Untitled Audiobook';
    const partFilename = buildPartFilename(
      resolvedBookTitle,
      partNumber,
      totalParts,
      suggestedPartTitle
    );

    // LOCAL PC GPU / ON-DEVICE SYNTHESIS + BROWSER MP3 MASTERING
    if (ttsModel === 'local-gpu') {
      const totalBeats = beats.length;
      const localSegments: Array<{ pcm: Int16Array; pauseAfterMs: number }> = [];
      let sampleRate = language === 'hi' ? 16000 : 24000;

      for (let idx = 0; idx < totalBeats; idx++) {
        assertNotCancelled();
        const beat = beats[idx];
        const frac = 0.14 + (idx / totalBeats) * 0.74;
        setProgress({
          active: true,
          stage: 'narrating',
          message: `${partPrefix}Local ${localModelStatus.device === 'webgpu' ? 'GPU' : 'CPU'} narrating scene ${idx + 1}/${totalBeats}: ${beat.sceneTitle}`,
          percent: Math.min(96, Math.round(basePct + spanPct * frac)),
          currentPart: partNumber,
          totalParts,
          completedParts: completedPartsSoFar,
        });

        const result = await synthesizeBeatLocally({
          text: beat.spokenText,
          directionStyle: beat.directionStyle,
          voiceId,
          language,
          pace: beat.pacing || pace,
          expressiveMode,
          signal,
          onModelProgress: (pct, msg) => {
            setLocalModelStatus((prev) => ({
              ...prev,
              loadingLanguage: pct < 100 ? language : null,
              downloadPercent: pct,
              statusText: msg,
              enReady: language === 'en' && pct >= 100 ? true : prev.enReady,
              hiReady: language === 'hi' && pct >= 100 ? true : prev.hiReady,
            }));
            setProgress({
              active: true,
              stage: 'narrating',
              message: `${partPrefix}${msg}`,
              percent: Math.min(96, Math.round(basePct + spanPct * 0.14)),
              currentPart: partNumber,
              totalParts,
              completedParts: completedPartsSoFar,
            });
          },
        });

        setLocalModelStatus((prev) => ({
          ...prev,
          loadingLanguage: null,
          downloadPercent: 100,
          enReady: language === 'en' ? true : prev.enReady,
          hiReady: language === 'hi' ? true : prev.hiReady,
        }));

        sampleRate = result.sampleRate;
        localSegments.push({
          pcm: result.pcm,
          pauseAfterMs: beat.pauseAfterMs,
        });
      }

      assertNotCancelled();

      setProgress({
        active: true,
        stage: 'mastering',
        message: `${partPrefix}Encoding 128 kbps MP3 locally on PC...`,
        percent: Math.min(99, Math.round(basePct + spanPct * 0.94)),
        currentPart: partNumber,
        totalParts,
        completedParts: completedPartsSoFar,
      });

      const mastered = masterBrowserSegmentsToMp3(localSegments, sampleRate, 128, 140);
      const timedBeats: StoryBeat[] = beats.map((b, i) => ({
        ...b,
        startTimeSec: mastered.timings[i]?.startTimeSec ?? 0,
        endTimeSec: mastered.timings[i]?.endTimeSec ?? mastered.durationSec,
      }));
      const partTitle = totalParts > 1 ? suggestedPartTitle : resolvedBookTitle;

      return {
        id: makeUuid(),
        partNumber,
        title: partTitle,
        filename: partFilename,
        durationSec: mastered.durationSec,
        fileSizeBytes: mastered.mp3Blob.size,
        bitrateKbps: mastered.bitrateKbps,
        storyAnalysis: {
          ...analysisToRender,
          inferredTitle: partTitle,
          beats: timedBeats,
        },
        beats: timedBeats,
        waveform: mastered.waveform,
        scriptText: partScript,
        audioBlob: mastered.mp3Blob,
      };
    }

    // SERVER-SIDE SYNTHESIS (Neural Studio Free Unlimited / Gemini 3.8 TTS Models)
    const sessionId = makeUuid();
    activeSessionIdRef.current = sessionId;
    const totalBeats = beats.length;
    let completedBeats = 0;

    setProgress({
      active: true,
      stage: 'narrating',
      message: `${partPrefix}Narrating scene 1 of ${totalBeats}: ${beats[0].sceneTitle}`,
      percent: Math.min(98, Math.round(basePct + spanPct * 0.16)),
      currentPart: partNumber,
      totalParts,
      completedParts: completedPartsSoFar,
    });

    const synthesizeOneBeat = async (beat: StoryBeat, idx: number) => {
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        assertNotCancelled();
        try {
          const beatRes = await fetch('/api/audiobook/beat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              sessionId,
              beatIndex: idx,
              text: beat.spokenText,
              directionStyle: beat.directionStyle,
              voiceId,
              ttsModel,
              language,
              pace: beat.pacing || pace,
              expressiveMode,
              pauseAfterMs: beat.pauseAfterMs,
            }),
          });
          const beatData = await beatRes.json().catch(() => ({}));
          if (!beatRes.ok) {
            throw new Error(beatData.error || `Failed to narrate scene ${idx + 1}.`);
          }
          assertNotCancelled();
          completedBeats += 1;
          const nextBeatIdx = Math.min(totalBeats, completedBeats + 1);
          const nextBeat = beats[Math.min(totalBeats - 1, completedBeats)];
          const frac = 0.16 + (completedBeats / totalBeats) * 0.72;
          setProgress({
            active: true,
            stage: 'narrating',
            message:
              completedBeats < totalBeats
                ? `${partPrefix}Narrating scene ${nextBeatIdx} of ${totalBeats}: ${nextBeat.sceneTitle}`
                : `${partPrefix}Mastering 128 kbps MP3...`,
            percent: Math.min(98, Math.round(basePct + spanPct * frac)),
            currentPart: partNumber,
            totalParts,
            completedParts: completedPartsSoFar,
          });
          return;
        } catch (err) {
          if (isAbortError(err) || cancelRequestedRef.current) {
            throw err;
          }
          lastErr = err instanceof Error ? err : new Error(String(err));
          // Do not retry daily quota errors
          if (lastErr.message.includes('daily quota') || lastErr.message.includes('Free Tier')) {
            throw lastErr;
          }
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 900));
          }
        }
      }
      throw lastErr ?? new Error(`Failed to narrate scene ${idx + 1}.`);
    };

    const concurrency = ttsModel === 'edge-neural' ? 3 : 2;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, totalBeats) }, async () => {
      while (cursor < totalBeats) {
        assertNotCancelled();
        const currentIdx = cursor++;
        await synthesizeOneBeat(beats[currentIdx], currentIdx);
      }
    });
    await Promise.all(workers);

    assertNotCancelled();

    // 3. Master this part into its own named 128 kbps MP3
    setProgress({
      active: true,
      stage: 'mastering',
      message: `${partPrefix}Encoding 128 kbps MP3...`,
      percent: Math.min(99, Math.round(basePct + spanPct * 0.92)),
      currentPart: partNumber,
      totalParts,
      completedParts: completedPartsSoFar,
    });

    const masterRes = await fetch('/api/audiobook/master', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        sessionId,
        title: totalParts > 1 ? suggestedPartTitle : resolvedBookTitle,
        filename: partFilename,
        language,
        voiceId,
        storyAnalysis: { ...analysisToRender, beats },
      }),
    });
    activeSessionIdRef.current = null;
    const masterData = await masterRes.json().catch(() => ({}));
    if (!masterRes.ok || !masterData.downloadUrl) {
      throw new Error(masterData.error || `Failed to master ${suggestedPartTitle} MP3.`);
    }

    const audioFetch = await fetch(masterData.downloadUrl, { signal });
    if (!audioFetch.ok) {
      throw new Error(`Could not retrieve mastered MP3 for ${suggestedPartTitle}.`);
    }
    const mp3Blob = await audioFetch.blob();

    return {
      id: masterData.audiobookId,
      partNumber,
      title: totalParts > 1 ? suggestedPartTitle : resolvedBookTitle,
      filename: partFilename,
      durationSec: masterData.durationSec,
      fileSizeBytes: masterData.fileSizeBytes,
      bitrateKbps: masterData.bitrateKbps,
      storyAnalysis: masterData.storyAnalysis,
      beats: masterData.beats,
      waveform: masterData.waveform,
      scriptText: partScript,
      audioBlob: mp3Blob,
      serverDownloadUrl: `${masterData.downloadUrl}?download=1`,
    };
  };

  const handleAnalyzeOnly = async () => {
    if (script.trim().length < 3) {
      setErrorMessage('Please paste or type your script before analyzing.');
      return;
    }
    setErrorMessage(null);
    setInfoMessage(null);
    cancelRequestedRef.current = false;
    const controller = new AbortController();
    generationAbortRef.current = controller;
    setIsAnalyzingOnly(true);
    try {
      const plans = splitScriptIntoParts(script, title || 'Audiobook', partLength, language);
      const firstPlan = plans[0];
      const res = await fetch('/api/story/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          title: title || firstPlan?.suggestedTitle,
          script: firstPlan?.scriptText || script,
          language,
          languageMode,
          pace,
          expressiveMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Story analysis failed.');
      }
      setStoryAnalysis(data.analysis);
      if (!title.trim() && data.analysis?.inferredTitle) {
        setTitle(data.analysis.inferredTitle);
      }
      setActiveTab('director');
    } catch (err) {
      if (isAbortError(err) || cancelRequestedRef.current) {
        setInfoMessage('Story analysis cancelled.');
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Could not analyze script.');
      }
    } finally {
      generationAbortRef.current = null;
      setIsAnalyzingOnly(false);
    }
  };

  const handleGenerateAudiobook = async (useCustomDirectorAnalysis = false) => {
    if (!useCustomDirectorAnalysis && script.trim().length < 3) {
      setErrorMessage('Please paste or type your script to generate an audiobook.');
      return;
    }

    stopPreviewAudio();
    setErrorMessage(null);
    setInfoMessage(null);
    cancelRequestedRef.current = false;
    const controller = new AbortController();
    generationAbortRef.current = controller;

    const completedParts: AudiobookPart[] = [];

    try {
      // If rendering directly from edited Story Director for the currently inspected part
      if (useCustomDirectorAnalysis && storyAnalysis && storyAnalysis.beats.length > 0) {
        const renderedPart = await renderSinglePartMp3({
          bookTitle: title.trim() || storyAnalysis.inferredTitle || 'Untitled Audiobook',
          partNumber: 1,
          totalParts: 1,
          suggestedPartTitle: title.trim() || storyAnalysis.inferredTitle || 'Part 1',
          partScript: storyAnalysis.beats.map((b) => b.spokenText).join('\n\n'),
          customAnalysis: storyAnalysis,
          completedPartsSoFar: [],
          signal: controller.signal,
        });

        const record: AudiobookRecord = {
          id: renderedPart.id,
          title: renderedPart.title,
          projectName: projectName.trim() || undefined,
          language,
          voiceId,
          ttsModel,
          coverArtUrl: getCoverUrlById(coverArtId),
          createdAt: Date.now(),
          durationSec: renderedPart.durationSec,
          fileSizeBytes: renderedPart.fileSizeBytes,
          bitrateKbps: renderedPart.bitrateKbps,
          storyAnalysis: renderedPart.storyAnalysis,
          beats: renderedPart.beats,
          waveform: renderedPart.waveform,
          scriptText: renderedPart.scriptText,
          audioBlob: renderedPart.audioBlob,
          serverDownloadUrl: renderedPart.serverDownloadUrl,
          parts: [renderedPart],
          bookmarks: [],
        };

        await saveAudiobookToLibrary(record).catch((e) =>
          console.error('Failed saving to local library:', e)
        );
        setStoryAnalysis(renderedPart.storyAnalysis);
        setLatestAudiobook(record);
        pendingAutoPlayRef.current = true;
        setActiveAudiobook(record);
        setActivePartIndex(0);
        setLibrary((prev) => [record, ...prev.filter((item) => item.id !== record.id)]);
        return;
      }

      // Full automatic breakdown into part-wise MP3s!
      const plans = splitScriptIntoParts(script, title || 'Audiobook', partLength, language);
      if (plans.length === 0) {
        throw new Error('Please paste or type your script before generating.');
      }

      const bookId = makeUuid();
      let resolvedBookTitle = title.trim();

      for (const plan of plans) {
        if (controller.signal.aborted || cancelRequestedRef.current) {
          throw new DOMException('Generation stopped by user.', 'AbortError');
        }

        const renderedPart = await renderSinglePartMp3({
          bookTitle: resolvedBookTitle || 'Audiobook',
          partNumber: plan.partNumber,
          totalParts: plan.totalParts,
          suggestedPartTitle: plan.suggestedTitle,
          partScript: plan.scriptText,
          completedPartsSoFar: [...completedParts],
          signal: controller.signal,
        });

        // Capture inferred title from Part 1 if user left title blank
        if (!resolvedBookTitle && renderedPart.storyAnalysis?.inferredTitle) {
          resolvedBookTitle = renderedPart.storyAnalysis.inferredTitle
            .replace(/\s*[—-]\s*(?:Part|भाग)\s*\d+$/i, '')
            .trim();
          if (resolvedBookTitle) {
            setTitle(resolvedBookTitle);
            renderedPart.filename = buildPartFilename(
              resolvedBookTitle,
              renderedPart.partNumber,
              plan.totalParts,
              plan.suggestedTitle
            );
          }
        }

        completedParts.push(renderedPart);

        // Save incremental progress to library & latestAudiobook so completed parts are immediately safe
        const totalDuration = Number(
          completedParts.reduce((sum, p) => sum + p.durationSec, 0).toFixed(2)
        );
        const totalBytes = completedParts.reduce((sum, p) => sum + p.fileSizeBytes, 0);
        const firstPart = completedParts[0];
        const finalTitle = resolvedBookTitle || firstPart.title || 'Untitled Audiobook';

        const partialRecord: AudiobookRecord = {
          id: bookId,
          title: finalTitle,
          projectName: projectName.trim() || undefined,
          language,
          voiceId,
          ttsModel,
          coverArtUrl: getCoverUrlById(coverArtId),
          createdAt: Date.now(),
          durationSec: totalDuration,
          fileSizeBytes: totalBytes,
          bitrateKbps: firstPart.bitrateKbps,
          storyAnalysis: firstPart.storyAnalysis,
          beats: firstPart.beats,
          waveform: firstPart.waveform,
          scriptText: script,
          audioBlob: firstPart.audioBlob,
          serverDownloadUrl: firstPart.serverDownloadUrl,
          parts: [...completedParts],
          bookmarks: [],
        };

        await saveAudiobookToLibrary(partialRecord).catch((e) =>
          console.error('Failed saving incremental audiobook to local library:', e)
        );

        setLatestAudiobook(partialRecord);
        setLibrary((prev) => [
          partialRecord,
          ...prev.filter((item) => item.id !== partialRecord.id),
        ]);

        if (completedParts.length === 1) {
          setStoryAnalysis(firstPart.storyAnalysis);
        }

        // On final part, load into player and begin playback!
        if (plan.partNumber === plan.totalParts) {
          pendingAutoPlayRef.current = true;
          setActiveAudiobook(partialRecord);
          setActivePartIndex(0);
        }
      }
    } catch (err) {
      if (isAbortError(err) || cancelRequestedRef.current) {
        if (completedParts.length > 0) {
          setInfoMessage(
            `Generation stopped. ${completedParts.length} completed MP3 ${
              completedParts.length === 1 ? 'part was' : 'parts were'
            } saved to your library and can be played or downloaded below.`
          );
        } else {
          setInfoMessage('Generation stopped.');
        }
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to generate audiobook.');
      }
    } finally {
      generationAbortRef.current = null;
      activeSessionIdRef.current = null;
      cancelRequestedRef.current = false;
      setProgress(null);
    }
  };

  const handleDownloadZip = async (record: AudiobookRecord) => {
    setIsZipping(true);
    setErrorMessage(null);
    try {
      await triggerAudiobookZipDownload(record);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to build ZIP archive.');
    } finally {
      setIsZipping(false);
    }
  };

  const handleSmartDownload = async (record: AudiobookRecord) => {
    setIsZipping(true);
    setErrorMessage(null);
    try {
      await triggerSmartAudiobookDownload(record);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setIsZipping(false);
    }
  };

  const handleUpdateBeat = (beatId: string, patch: Partial<StoryBeat>) => {
    setStoryAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        beats: prev.beats.map((b) => (b.id === beatId ? { ...b, ...patch } : b)),
      };
    });
  };

  const handlePlayOrToggleRecord = useCallback(
    (record: AudiobookRecord, partIndex?: number, startTimeSec?: number) => {
      stopPreviewAudio();
      const parts = getAudiobookParts(record);
      const targetIdx = Math.max(
        0,
        Math.min(parts.length - 1, typeof partIndex === 'number' ? partIndex : 0)
      );

      if (activeAudiobook?.id === record.id && activePartIndex === targetIdx) {
        if (typeof startTimeSec === 'number') {
          handleSeek(startTimeSec);
          if (mainAudioRef.current?.paused) {
            mainAudioRef.current.play().catch(() => {});
          }
          return;
        }
        handleTogglePlay();
        return;
      }

      // Flush position of previously active audiobook before switching
      if (activeAudiobook && mainAudioRef.current && mainAudioRef.current.currentTime > 0.5) {
        persistPlaybackPosition(
          activeAudiobook.id,
          activePartIndex,
          mainAudioRef.current.currentTime,
          false,
          true
        );
      }

      pendingSeekTimeRef.current = typeof startTimeSec === 'number' ? Math.max(0, startTimeSec) : null;
      pendingAutoPlayRef.current = true;
      setActiveAudiobook(record);
      setActivePartIndex(targetIdx);
      if (parts[targetIdx]?.storyAnalysis) {
        setStoryAnalysis(parts[targetIdx].storyAnalysis);
      }
    },
    [activeAudiobook, activePartIndex, handleSeek, handleTogglePlay, persistPlaybackPosition, stopPreviewAudio]
  );

  const handleResumeAudiobook = useCallback(
    (record: AudiobookRecord) => {
      const pos = record.lastPosition;
      const targetPart = pos?.partIndex ?? 0;
      const targetSec = pos?.completed ? 0 : pos?.timeSec ?? 0;
      handlePlayOrToggleRecord(record, targetPart, targetSec);
    },
    [handlePlayOrToggleRecord]
  );

  const handleAddBookmark = useCallback(
    (note: string, sceneTitle?: string) => {
      const book = activeAudiobookRef.current;
      if (!book) return;
      const audio = mainAudioRef.current;
      const timestamp = audio ? audio.currentTime : currentTime;
      const parts = getAudiobookParts(book);
      const partIdx = activePartIndexRef.current;
      const nextBookmark: AudiobookBookmark = {
        id: makeUuid(),
        partIndex: partIdx,
        partNumber: parts[partIdx]?.partNumber ?? partIdx + 1,
        timeSec: Math.max(0, Number(timestamp.toFixed(1))),
        note: note.trim() || `Bookmark at ${formatTimecode(timestamp)}`,
        sceneTitle,
        createdAt: Date.now(),
      };
      updateAudiobookRecord(book.id, (prev) => ({
        ...prev,
        bookmarks: [...(prev.bookmarks ?? []), nextBookmark],
      }));
    },
    [currentTime, updateAudiobookRecord]
  );

  const handleJumpToBookmark = useCallback(
    (bookmark: AudiobookBookmark) => {
      if (!activeAudiobook) return;
      handlePlayOrToggleRecord(activeAudiobook, bookmark.partIndex, bookmark.timeSec);
    },
    [activeAudiobook, handlePlayOrToggleRecord]
  );

  const handleJumpToBookBookmark = useCallback(
    (record: AudiobookRecord, bookmark: AudiobookBookmark) => {
      handlePlayOrToggleRecord(record, bookmark.partIndex, bookmark.timeSec);
    },
    [handlePlayOrToggleRecord]
  );

  const handleDeleteBookmark = useCallback(
    (bookmarkId: string) => {
      if (!activeAudiobook) return;
      updateAudiobookRecord(activeAudiobook.id, (prev) => ({
        ...prev,
        bookmarks: (prev.bookmarks ?? []).filter((b) => b.id !== bookmarkId),
      }));
    },
    [activeAudiobook, updateAudiobookRecord]
  );

  const handleUpdateBookProject = useCallback(
    (bookId: string, nextProject: string) => {
      updateAudiobookRecord(bookId, (prev) => ({
        ...prev,
        projectName: nextProject.trim() || undefined,
      }));
    },
    [updateAudiobookRecord]
  );

  // Desktop keyboard shortcuts when player is open (Space, ArrowLeft/Right, B for bookmark)
  useEffect(() => {
    if (!activeAudiobook) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleSkip(-15);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleSkip(30);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleAddBookmark('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeAudiobook, handleAddBookmark, handleSkip, handleTogglePlay]);

  const handleJumpToTime = (timeSec: number) => {
    if (!activeAudiobook) return;
    handleSeek(timeSec);
    if (mainAudioRef.current?.paused) {
      mainAudioRef.current.play().catch(() => {});
    }
  };

  const handleOpenInDirector = (record: AudiobookRecord) => {
    const parts = getAudiobookParts(record);
    const first = parts[0];
    setStoryAnalysis(first?.storyAnalysis ?? record.storyAnalysis);
    setTitle(record.title);
    setIsTitleManual(true);
    setProjectName(record.projectName || '');
    setScript(record.scriptText || '');
    setLanguage(record.language);
    setVoiceId(record.voiceId);
    setActiveAudiobook(record);
    setActivePartIndex(0);
    setActiveTab('director');
  };

  const handleDeleteFromLibrary = async (id: string) => {
    await deleteAudiobookFromLibrary(id).catch((e) => console.error('Delete failed:', e));
    setLibrary((prev) => prev.filter((item) => item.id !== id));
    if (activeAudiobook?.id === id) {
      setActiveAudiobook(null);
      setActivePartIndex(0);
    }
    if (latestAudiobook?.id === id) {
      setLatestAudiobook(null);
    }
  };

  const handleNewManuscript = () => {
    setTitle('');
    setIsTitleManual(false);
    setScript('');
    setStoryAnalysis(null);
    setErrorMessage(null);
    setInfoMessage(null);
    setActiveTab('studio');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] dark:bg-[#0B0D12] text-[#111318] dark:text-[#F3F5F8] overflow-x-hidden transition-colors">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        libraryCount={library.length}
        hasAnalysis={Boolean(storyAnalysis)}
        activeAudiobook={activeAudiobook}
        onDownloadActive={() => {
          if (activeAudiobook) handleSmartDownload(activeAudiobook);
        }}
        onNewManuscript={handleNewManuscript}
      />

      <main className="flex-1">
        {activeTab === 'studio' && (
          <StudioView
            title={title}
            isTitleManual={isTitleManual}
            projectName={projectName}
            existingProjects={existingProjects}
            script={script}
            language={language}
            languageMode={languageMode}
            voiceId={voiceId}
            ttsModel={ttsModel}
            localModelStatus={localModelStatus}
            pace={pace}
            expressiveMode={expressiveMode}
            partLength={partLength}
            coverArtId={coverArtId}
            theme={theme}
            progress={progress}
            isAnalyzingOnly={isAnalyzingOnly}
            isImportingFile={isImportingFile}
            isZipping={isZipping}
            errorMessage={errorMessage}
            infoMessage={infoMessage}
            previewingVoiceId={previewingVoiceId}
            previewLoadingVoiceId={previewLoadingVoiceId}
            latestAudiobook={latestAudiobook}
            resumeCandidate={resumeCandidate}
            activeAudiobookId={activeAudiobook?.id ?? null}
            activePartIndex={activePartIndex}
            isPlaying={isPlaying}
            onChangeTitle={handleChangeTitle}
            onAutoRefreshTitle={handleAutoRefreshTitle}
            onChangeProjectName={setProjectName}
            onChangeScript={handleChangeScript}
            onImportDocument={handleImportDocument}
            onClearManuscript={handleClearManuscript}
            onChangeLanguage={(nextLang) => {
              stopPreviewAudio();
              setLanguage(nextLang);
            }}
            onChangeLanguageMode={setLanguageMode}
            onChangeVoice={setVoiceId}
            onChangeTtsModel={(nextModel) => {
              stopPreviewAudio();
              setTtsModel(nextModel);
              setErrorMessage(null);
            }}
            onPreloadLocalModel={handlePreloadLocalModel}
            onChangePace={setPace}
            onChangeExpressiveMode={setExpressiveMode}
            onChangePartLength={setPartLength}
            onChangeCoverArtId={setCoverArtId}
            onToggleTheme={handleToggleTheme}
            onLoadSample={handleLoadSample}
            onAuditionVoice={handleAuditionVoice}
            onAnalyzeOnly={handleAnalyzeOnly}
            onGenerateAudiobook={() => handleGenerateAudiobook(false)}
            onCancelGeneration={handleCancelGeneration}
            onPlayAudiobook={handlePlayOrToggleRecord}
            onResumeAudiobook={handleResumeAudiobook}
            onDownloadAudiobookZip={handleDownloadZip}
            onDownloadPart={triggerPartMp3Download}
            onOpenDirector={() => {
              if (latestAudiobook) {
                const parts = getAudiobookParts(latestAudiobook);
                setStoryAnalysis(parts[0]?.storyAnalysis ?? latestAudiobook.storyAnalysis);
                setActiveAudiobook(latestAudiobook);
                setActivePartIndex(0);
              }
              setActiveTab('director');
            }}
            onDismissError={() => setErrorMessage(null)}
            onDismissInfo={() => setInfoMessage(null)}
          />
        )}

        {activeTab === 'director' && (
          <DirectorView
            analysis={storyAnalysis}
            language={language}
            voiceId={voiceId}
            ttsModel={ttsModel}
            theme={theme}
            activeAudiobook={activeAudiobook}
            activePartIndex={activePartIndex}
            currentTime={currentTime}
            isPlaying={isPlaying}
            progress={progress}
            errorMessage={errorMessage}
            infoMessage={infoMessage}
            isAnalyzing={isAnalyzingOnly}
            hasScript={script.trim().length >= 3}
            onToggleTheme={handleToggleTheme}
            onSelectDirectorPart={(idx) => handleSelectPart(idx, false)}
            onUpdateBeat={handleUpdateBeat}
            onJumpToTime={handleJumpToTime}
            onRenderFromDirector={() => handleGenerateAudiobook(true)}
            onCancelGeneration={handleCancelGeneration}
            onAnalyzeCurrentScript={handleAnalyzeOnly}
            onDownloadPart={triggerPartMp3Download}
            onDownloadZip={handleDownloadZip}
            onDismissError={() => setErrorMessage(null)}
            onDismissInfo={() => setInfoMessage(null)}
            onBackToStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'library' && (
          <LibraryView
            audiobooks={library}
            activeAudiobookId={activeAudiobook?.id ?? null}
            activePartIndex={activePartIndex}
            isPlaying={isPlaying}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onPlayOrToggle={handlePlayOrToggleRecord}
            onResumeBook={handleResumeAudiobook}
            onJumpToBookBookmark={handleJumpToBookBookmark}
            onUpdateBookProject={handleUpdateBookProject}
            onDownloadZipOrMp3={handleSmartDownload}
            onDownloadPart={triggerPartMp3Download}
            onOpenInDirector={handleOpenInDirector}
            onDelete={handleDeleteFromLibrary}
            onCreateNew={() => setActiveTab('studio')}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer
        className={`border-t border-[#E5E7EB] dark:border-[#1E2330] bg-white/60 dark:bg-[#0E1117]/70 ${
          activeAudiobook ? 'pb-44 sm:pb-36' : 'pb-8'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6B7280] dark:text-[#8E96A8]">
          <p className="font-serif text-[#111318] dark:text-[#D9DEE7]">
            Katha Studio{' '}
            <span className="font-sans text-[#6B7280] dark:text-[#8E96A8]">
              · Hindi &amp; English Audiobook Studio
            </span>
          </p>
          <p className="hidden md:block font-mono text-[11px] text-[#6B7280] dark:text-[#7E8799]">
            Shortcuts: Space Play/Pause · ← -15s · → +30s · B Bookmark
          </p>
        </div>
      </footer>

      {/* Hidden HTML5 Audio Engine */}
      <audio
        ref={mainAudioRef}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={(e) => {
          setIsPlaying(false);
          if (activeAudiobook) {
            persistPlaybackPosition(
              activeAudiobook.id,
              activePartIndex,
              e.currentTarget.currentTime,
              false,
              true
            );
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          if (sleepTimerChoice === 'end') {
            setSleepTimerChoice(null);
            setSleepSecondsLeft(null);
            if (activeAudiobook) {
              persistPlaybackPosition(
                activeAudiobook.id,
                activePartIndex,
                duration,
                activePartIndex >= activeParts.length - 1,
                true
              );
            }
            return;
          }
          // Seamlessly advance to the next part in multi-part audiobooks
          if (activePartIndex < activeParts.length - 1) {
            handleSelectPart(activePartIndex + 1, true);
          } else if (activeAudiobook) {
            persistPlaybackPosition(activeAudiobook.id, activePartIndex, 0, true, true);
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          if (activeAudiobook && t > 1) {
            persistPlaybackPosition(activeAudiobook.id, activePartIndex, t, false, false);
          }
        }}
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          const dur = audio.duration;
          if (Number.isFinite(dur) && dur > 0) {
            setDuration(dur);
          }
          if (pendingSeekTimeRef.current !== null) {
            const target = Math.max(
              0,
              Math.min(Number.isFinite(dur) && dur > 0 ? dur - 0.25 : pendingSeekTimeRef.current, pendingSeekTimeRef.current)
            );
            pendingSeekTimeRef.current = null;
            audio.currentTime = target;
            setCurrentTime(target);
          }
          if (pendingAutoPlayRef.current) {
            pendingAutoPlayRef.current = false;
            audio.play().catch(() => {
              // Autoplay may be blocked on mobile until direct tap
            });
          }
        }}
      />

      {/* Persistent On-the-Go Audiobook Player */}
      {activeAudiobook && (
        <AudioPlayerDock
          audiobook={activeAudiobook}
          activePartIndex={activePartIndex}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          playbackRate={playbackRate}
          volume={volume}
          isMuted={isMuted}
          sleepTimerLabel={sleepTimerLabel}
          sleepTimerChoice={sleepTimerChoice}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onSkip={handleSkip}
          onSelectPart={(idx) => handleSelectPart(idx, true)}
          onChangePlaybackRate={setPlaybackRate}
          onChangeVolume={(vol) => {
            setVolume(vol);
            if (vol > 0 && isMuted) setIsMuted(false);
          }}
          onToggleMute={() => setIsMuted((m) => !m)}
          onSelectSleepTimer={handleSelectSleepTimer}
          onAddBookmark={handleAddBookmark}
          onJumpToBookmark={handleJumpToBookmark}
          onDeleteBookmark={handleDeleteBookmark}
          onDownloadCurrentPart={triggerPartMp3Download}
          onDownloadZip={() => handleDownloadZip(activeAudiobook)}
          onClosePlayer={() => {
            if (mainAudioRef.current) {
              if (mainAudioRef.current.currentTime > 0.5) {
                persistPlaybackPosition(
                  activeAudiobook.id,
                  activePartIndex,
                  mainAudioRef.current.currentTime,
                  false,
                  true
                );
              }
              mainAudioRef.current.pause();
            }
            setActiveAudiobook(null);
            setActivePartIndex(0);
          }}
        />
      )}
    </div>
  );
}
