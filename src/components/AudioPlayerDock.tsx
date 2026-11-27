import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bookmark,
  ChevronUp,
  Download,
  Gauge,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getVoiceDisplayName,
  SLEEP_TIMER_OPTIONS,
  SPEED_PRESETS,
} from '../data/studioPresets';
import { formatFileSize, formatTimecode, languageDisplayLabel } from '../lib/format';
import { getAudiobookParts } from '../lib/libraryDb';
import type {
  AudiobookBookmark,
  AudiobookPart,
  AudiobookRecord,
  StoryBeat,
} from '../types/audiobook';
import { CoverArtwork } from './CoverArtwork';

interface AudioPlayerDockProps {
  audiobook: AudiobookRecord;
  activePartIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  volume: number;
  isMuted: boolean;
  sleepTimerLabel: string | null;
  sleepTimerChoice: number | 'end' | null;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onSkip: (deltaSec: number) => void;
  onSelectPart: (partIndex: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onSelectSleepTimer: (minutes: number | 'end' | null) => void;
  onAddBookmark: (note: string, sceneTitle?: string) => void;
  onJumpToBookmark: (bookmark: AudiobookBookmark) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
  onDownloadCurrentPart: (part: AudiobookPart) => void;
  onDownloadZip: () => void;
  onClosePlayer: () => void;
}

export function AudioPlayerDock({
  audiobook,
  activePartIndex,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  volume,
  isMuted,
  sleepTimerLabel,
  sleepTimerChoice,
  onTogglePlay,
  onSeek,
  onSkip,
  onSelectPart,
  onChangePlaybackRate,
  onChangeVolume,
  onToggleMute,
  onSelectSleepTimer,
  onAddBookmark,
  onJumpToBookmark,
  onDeleteBookmark,
  onDownloadCurrentPart,
  onDownloadZip,
  onClosePlayer,
}: AudioPlayerDockProps) {
  const [openPopover, setOpenPopover] = useState<'speed' | 'sleep' | 'bookmarks' | null>(null);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const parts = useMemo(() => getAudiobookParts(audiobook), [audiobook]);
  const safePartIdx = Math.max(0, Math.min(parts.length - 1, activePartIndex));
  const currentPart = parts[safePartIdx];
  const isMultiPart = parts.length > 1;
  const bookmarks = audiobook.bookmarks ?? [];
  const currentPartBookmarks = useMemo(
    () => bookmarks.filter((b) => b.partIndex === safePartIdx),
    [bookmarks, safePartIdx]
  );

  const effectiveDuration = duration > 0 ? duration : currentPart?.durationSec || 1;
  const progressRatio = Math.max(0, Math.min(1, currentTime / effectiveDuration));

  const activeBeat: StoryBeat | undefined = useMemo(() => {
    const beats = currentPart?.beats ?? [];
    if (beats.length === 0) return undefined;
    return (
      beats.find(
        (b) =>
          typeof b.startTimeSec === 'number' &&
          typeof b.endTimeSec === 'number' &&
          currentTime >= b.startTimeSec - 0.1 &&
          currentTime <= b.endTimeSec + 0.5
      ) ?? beats[0]
    );
  }, [currentPart, currentTime]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    if (openPopover) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [openPopover]);

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * effectiveDuration);
  };

  const handleSaveBookmark = (e?: React.FormEvent) => {
    e?.preventDefault();
    onAddBookmark(bookmarkNote.trim(), activeBeat?.sceneTitle);
    setBookmarkNote('');
  };

  const waveform = currentPart?.waveform?.length
    ? currentPart.waveform
    : Array(100).fill(0.35);

  return (
    <section
      aria-label="Audiobook player"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/98 dark:bg-[#111520]/98 backdrop-blur-md border-t border-[#D9DFE8] dark:border-[#252D3D] shadow-[0_-6px_24px_rgba(17,19,24,0.08)] dark:shadow-[0_-8px_28px_rgba(0,0,0,0.45)] pb-[env(safe-area-inset-bottom)] transition-colors"
    >
      <div className="max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3">
        {/* Mobile Expandable Waveform, Speed & Bookmark Drawer */}
        {mobileExpanded && (
          <div className="md:hidden pb-3 mb-2.5 border-b border-[#E8ECF1] dark:border-[#222938] space-y-3">
            <div className="flex items-center justify-between text-xs text-[#5A6372] dark:text-[#9AA4B5]">
              <span className="truncate pr-2">
                {isMultiPart ? `Part ${safePartIdx + 1}/${parts.length} · ` : ''}
                {activeBeat ? `${activeBeat.sceneTitle} · ${activeBeat.emotion}` : audiobook.title}
              </span>
              <span className="font-mono tabular-nums shrink-0">
                {formatTimecode(currentTime)} / {formatTimecode(effectiveDuration)}
              </span>
            </div>

            <div
              role="slider"
              aria-label="Seek audiobook timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(effectiveDuration)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              onClick={handleWaveformClick}
              className="relative h-9 flex items-center gap-[2px] cursor-pointer select-none"
            >
              {waveform.slice(0, 72).map((amp, idx, arr) => {
                const ratio = idx / arr.length;
                const played = ratio <= progressRatio;
                return (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(16, Math.round(amp * 100))}%` }}
                    className={`flex-1 rounded-[1px] transition-colors ${
                      played
                        ? 'bg-[#1D4ED8] dark:bg-[#3B82F6]'
                        : 'bg-[#D5DCE6] dark:bg-[#2B3447]'
                    }`}
                  />
                );
              })}
              {currentPartBookmarks.map((bm) => {
                const pct = (bm.timeSec / effectiveDuration) * 100;
                if (pct < 0 || pct > 100) return null;
                return (
                  <span
                    key={bm.id}
                    style={{ left: `${pct}%` }}
                    className="absolute top-0 bottom-0 w-[2px] bg-[#D97706] dark:bg-[#F59E0B] pointer-events-none"
                  />
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {isMultiPart && (
                  <button
                    type="button"
                    disabled={safePartIdx === 0}
                    onClick={() => onSelectPart(safePartIdx - 1)}
                    className="px-2.5 py-2 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F1F3F5] dark:bg-[#1C2230] rounded-md disabled:opacity-40"
                  >
                    Prev
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSkip(-15)}
                  className="px-2.5 py-2 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F1F3F5] dark:bg-[#1C2230] rounded-md whitespace-nowrap"
                >
                  -15s
                </button>
                <button
                  type="button"
                  onClick={() => onSkip(30)}
                  className="px-2.5 py-2 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F1F3F5] dark:bg-[#1C2230] rounded-md whitespace-nowrap"
                >
                  +30s
                </button>
                {isMultiPart && (
                  <button
                    type="button"
                    disabled={safePartIdx >= parts.length - 1}
                    onClick={() => onSelectPart(safePartIdx + 1)}
                    className="px-2.5 py-2 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F1F3F5] dark:bg-[#1C2230] rounded-md disabled:opacity-40"
                  >
                    Next
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-1 min-w-[120px] max-w-[170px]">
                <span className="font-mono text-xs tabular-nums text-[#111318] dark:text-[#F3F5F8] w-11 text-right">
                  {playbackRate.toFixed(2)}×
                </span>
                <input
                  type="range"
                  aria-label="Playback speed"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={playbackRate}
                  onChange={(e) => onChangePlaybackRate(parseFloat(e.target.value))}
                  className="studio-slider flex-1"
                />
              </div>

              <button
                type="button"
                onClick={
                  isMultiPart
                    ? onDownloadZip
                    : () => currentPart && onDownloadCurrentPart(currentPart)
                }
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] dark:bg-[#2563EB] rounded-md whitespace-nowrap"
              >
                {isMultiPart ? (
                  <Archive className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{isMultiPart ? 'ZIP' : 'MP3'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Single-Row Desktop / Compact Mobile Dock */}
        <div className="flex items-center justify-between gap-2.5 sm:gap-5">
          {/* Left: Track Info */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 md:flex-none md:w-[250px] shrink-0">
            <CoverArtwork
              src={audiobook.coverArtUrl}
              alt={`${audiobook.title} cover art`}
              title={audiobook.title}
              className="w-9 h-11 sm:w-10 sm:h-12 rounded object-cover border border-[#E2E6EC] dark:border-[#252D3D] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#111318] dark:text-[#F3F5F8] truncate leading-tight">
                {audiobook.title}
              </p>
              <div className="flex items-center gap-1.5 text-xs text-[#5A6372] dark:text-[#9AA4B5] truncate mt-0.5">
                {isMultiPart && (
                  <>
                    <span className="font-mono tabular-nums font-medium text-[#1D4ED8] dark:text-[#60A5FA] shrink-0">
                      Part {safePartIdx + 1}/{parts.length}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="truncate">
                  {activeBeat
                    ? activeBeat.sceneTitle
                    : `${getVoiceDisplayName(audiobook.voiceId)} · ${languageDisplayLabel(audiobook.language)}`}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden sm:inline font-mono tabular-nums shrink-0">
                  {formatFileSize(currentPart?.fileSizeBytes ?? audiobook.fileSizeBytes)}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Transport + Interactive Waveform Timeline */}
          <div className="flex items-center gap-2 sm:gap-3.5 md:flex-1 max-w-[560px]">
            <div className="flex items-center gap-1 shrink-0">
              {isMultiPart && (
                <button
                  type="button"
                  disabled={safePartIdx === 0}
                  onClick={() => onSelectPart(safePartIdx - 1)}
                  title="Previous part"
                  aria-label="Previous part"
                  className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onSkip(-15)}
                title="Rewind 15 seconds"
                aria-label="Rewind 15 seconds"
                className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause audiobook' : 'Play audiobook'}
                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#111318] dark:bg-[#2563EB] hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111520]"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onSkip(30)}
                title="Forward 30 seconds"
                aria-label="Forward 30 seconds"
                className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] transition-colors cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              {isMultiPart && (
                <button
                  type="button"
                  disabled={safePartIdx >= parts.length - 1}
                  onClick={() => onSelectPart(safePartIdx + 1)}
                  title="Next part"
                  aria-label="Next part"
                  className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Desktop Interactive PCM Waveform with Scene & Bookmark Markers */}
            <div className="hidden md:flex items-center gap-3 flex-1 min-w-0">
              <span className="font-mono text-xs tabular-nums text-[#5A6372] dark:text-[#9AA4B5] w-11 text-right shrink-0">
                {formatTimecode(currentTime)}
              </span>

              <div
                role="slider"
                aria-label="Seek audiobook position"
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveDuration)}
                aria-valuenow={Math.round(currentTime)}
                tabIndex={0}
                onClick={handleWaveformClick}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') onSkip(5);
                  if (e.key === 'ArrowLeft') onSkip(-5);
                }}
                className="relative flex-1 h-9 flex items-center gap-[2px] cursor-pointer group select-none"
              >
                {waveform.map((amp, idx) => {
                  const barRatio = idx / waveform.length;
                  const isPlayed = barRatio <= progressRatio;
                  return (
                    <span
                      key={idx}
                      style={{ height: `${Math.max(18, Math.round(amp * 100))}%` }}
                      className={`flex-1 rounded-[1px] transition-colors ${
                        isPlayed
                          ? 'bg-[#1D4ED8] dark:bg-[#3B82F6]'
                          : 'bg-[#D6DCE5] dark:bg-[#2B3447] group-hover:bg-[#B8C4D4] dark:group-hover:bg-[#3E4B64]'
                      }`}
                    />
                  );
                })}
                {/* Scene beat markers */}
                {(currentPart?.beats ?? []).slice(1).map((beat) => {
                  if (typeof beat.startTimeSec !== 'number') return null;
                  const pct = (beat.startTimeSec / effectiveDuration) * 100;
                  if (pct <= 1 || pct >= 99) return null;
                  return (
                    <span
                      key={beat.id}
                      title={`${beat.sceneTitle} (${formatTimecode(beat.startTimeSec)})`}
                      style={{ left: `${pct}%` }}
                      className="absolute top-0 bottom-0 w-[1px] bg-[#111318]/25 dark:bg-white/20 pointer-events-none"
                    />
                  );
                })}
                {/* User bookmark markers */}
                {currentPartBookmarks.map((bm) => {
                  const pct = (bm.timeSec / effectiveDuration) * 100;
                  if (pct < 0 || pct > 100) return null;
                  return (
                    <span
                      key={bm.id}
                      title={`Bookmark: ${bm.note || bm.sceneTitle || formatTimecode(bm.timeSec)}`}
                      style={{ left: `${pct}%` }}
                      className="absolute top-0 bottom-0 w-[2px] bg-[#D97706] dark:bg-[#F59E0B] pointer-events-none"
                    />
                  );
                })}
              </div>

              <span className="font-mono text-xs tabular-nums text-[#5A6372] dark:text-[#9AA4B5] w-11 shrink-0">
                {formatTimecode(effectiveDuration)}
              </span>
            </div>
          </div>

          {/* Right: Bookmarks, Speed, Sleep Timer, Volume, Downloads */}
          <div ref={popoverRef} className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Bookmarks Popover Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover(openPopover === 'bookmarks' ? null : 'bookmarks')
                }
                title="Bookmarks"
                aria-label="Audiobook bookmarks"
                className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  openPopover === 'bookmarks' || bookmarks.length > 0
                    ? 'border-[#D97706]/40 bg-[#FFFBEB] dark:bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]'
                    : 'border-[#E2E6EC] dark:border-[#252D3D] bg-white dark:bg-[#181D29] text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230]'
                }`}
              >
                <Bookmark
                  className={`w-3.5 h-3.5 ${bookmarks.length > 0 ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                {bookmarks.length > 0 && (
                  <span className="font-mono tabular-nums">{bookmarks.length}</span>
                )}
              </button>

              {openPopover === 'bookmarks' && (
                <div className="absolute bottom-12 right-0 w-72 sm:w-80 bg-white dark:bg-[#161B26] border border-[#D8DFE8] dark:border-[#2B3447] rounded-xl shadow-xl p-4 z-50">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-[#111318] dark:text-[#F3F5F8]">
                      Bookmarks
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#5A6372] dark:text-[#9AA4B5]">
                      {isMultiPart ? `Part ${safePartIdx + 1} · ` : ''}
                      {formatTimecode(currentTime)}
                    </span>
                  </div>

                  <form onSubmit={handleSaveBookmark} className="flex items-center gap-1.5 mb-3">
                    <input
                      type="text"
                      value={bookmarkNote}
                      onChange={(e) => setBookmarkNote(e.target.value)}
                      placeholder="Add note (optional)..."
                      maxLength={80}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-[#111318] dark:text-[#F3F5F8] bg-[#F8F9FA] dark:bg-[#0F131C] border border-[#DCE2EA] dark:border-[#2B3447] rounded-lg placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6]"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#2563EB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save</span>
                    </button>
                  </form>

                  {bookmarks.length === 0 ? (
                    <p className="text-xs text-[#5A6372] dark:text-[#9AA4B5] py-3 text-center">
                      Save moments to jump back anytime. Your listening position is also
                      auto-saved automatically.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#EEF1F5] dark:divide-[#252D3D] max-h-52 overflow-y-auto">
                      {bookmarks.map((bm) => (
                        <li
                          key={bm.id}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToBookmark(bm);
                              setOpenPopover(null);
                            }}
                            className="flex-1 min-w-0 text-left hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5 font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] font-medium">
                              {isMultiPart && <span>Pt {bm.partNumber} ·</span>}
                              <span>{formatTimecode(bm.timeSec)}</span>
                            </div>
                            <p className="text-[#111318] dark:text-[#E5E9F0] truncate mt-0.5">
                              {bm.note || bm.sceneTitle || 'Saved moment'}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBookmark(bm.id)}
                            aria-label="Delete bookmark"
                            className="p-1.5 text-[#6B7280] hover:text-[#DC2626] dark:hover:text-[#F87171] rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Speed Control Button + Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === 'speed' ? null : 'speed')}
                aria-label="Customize playback speed"
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-mono tabular-nums font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  openPopover === 'speed' || playbackRate !== 1
                    ? 'border-[#1D4ED8]/40 bg-[#EFF6FF] dark:bg-[#2563EB]/20 text-[#1D4ED8] dark:text-[#60A5FA]'
                    : 'border-[#E2E6EC] dark:border-[#252D3D] bg-white dark:bg-[#181D29] text-[#111318] dark:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230]'
                }`}
              >
                <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{playbackRate.toFixed(2).replace(/\.00$/, '.0')}×</span>
              </button>

              {openPopover === 'speed' && (
                <div className="absolute bottom-12 right-0 w-72 bg-white dark:bg-[#161B26] border border-[#D8DFE8] dark:border-[#2B3447] rounded-xl shadow-xl p-4 z-50">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-[#111318] dark:text-[#F3F5F8]">
                      Playback Speed
                    </span>
                    <span className="font-mono text-sm font-medium tabular-nums text-[#1D4ED8] dark:text-[#60A5FA]">
                      {playbackRate.toFixed(2)}×
                    </span>
                  </div>

                  <div className="mb-4">
                    <input
                      type="range"
                      aria-label="Fine playback speed"
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      value={playbackRate}
                      onChange={(e) => onChangePlaybackRate(parseFloat(e.target.value))}
                      className="studio-slider w-full"
                    />
                    <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5] mt-1">
                      <span>0.50×</span>
                      <span>1.00×</span>
                      <span>1.50×</span>
                      <span>2.50×</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {SPEED_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => onChangePlaybackRate(preset)}
                        className={`py-1.5 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                          Math.abs(playbackRate - preset) < 0.01
                            ? 'bg-[#1D4ED8] dark:bg-[#2563EB] text-white border-[#1D4ED8] dark:border-[#2563EB]'
                            : 'bg-[#F8F9FA] dark:bg-[#111520] text-[#111318] dark:text-[#E5E9F0] border-[#E2E6EC] dark:border-[#252D3D] hover:bg-[#EFF2F6] dark:hover:bg-[#1C2230]'
                        }`}
                      >
                        {preset.toFixed(2).replace(/\.00$/, '.0')}×
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#5A6372] dark:text-[#9AA4B5] mt-3 leading-relaxed">
                    Pitch preservation is active so voices stay natural at every speed.
                  </p>
                </div>
              )}
            </div>

            {/* Sleep Timer */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === 'sleep' ? null : 'sleep')}
                title="Sleep timer for on-the-go listening"
                aria-label="Sleep timer"
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  sleepTimerChoice !== null
                    ? 'border-[#1D4ED8]/40 bg-[#EFF6FF] dark:bg-[#2563EB]/20 text-[#1D4ED8] dark:text-[#60A5FA]'
                    : 'border-[#E2E6EC] dark:border-[#252D3D] bg-white dark:bg-[#181D29] text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  {sleepTimerLabel ? sleepTimerLabel : 'Sleep'}
                </span>
              </button>

              {openPopover === 'sleep' && (
                <div className="absolute bottom-12 right-0 w-48 bg-white dark:bg-[#161B26] border border-[#D8DFE8] dark:border-[#2B3447] rounded-xl shadow-xl p-2 z-50">
                  <p className="px-2.5 py-1.5 text-xs font-semibold text-[#111318] dark:text-[#F3F5F8]">
                    Sleep Timer
                  </p>
                  {SLEEP_TIMER_OPTIONS.map((opt) => {
                    const active = sleepTimerChoice === opt.minutes;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          onSelectSleepTimer(opt.minutes);
                          setOpenPopover(null);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EFF6FF] dark:bg-[#2563EB]/20 text-[#1D4ED8] dark:text-[#60A5FA] font-medium'
                            : 'text-[#374151] dark:text-[#CBD5E1] hover:bg-[#F3F5F8] dark:hover:bg-[#1C2230]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Volume (Desktop) */}
            <div className="hidden xl:flex items-center gap-1.5 pl-1">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] transition-colors cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                className="studio-slider w-16"
              />
            </div>

            {/* Mobile Expand Toggle */}
            <button
              type="button"
              onClick={() => setMobileExpanded((v) => !v)}
              aria-label={mobileExpanded ? 'Collapse player controls' : 'Expand player controls'}
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E2E6EC] dark:border-[#252D3D] text-[#4B5563] dark:text-[#9AA4B5]"
            >
              <ChevronUp
                className={`w-4 h-4 transition-transform ${mobileExpanded ? 'rotate-180' : ''}`}
              />
            </button>

            {/* Download Current MP3 / All ZIP */}
            {currentPart && (
              <button
                type="button"
                onClick={() => onDownloadCurrentPart(currentPart)}
                title={
                  isMultiPart
                    ? `Download Part ${safePartIdx + 1} MP3`
                    : 'Download MP3 file'
                }
                aria-label="Download current MP3"
                className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E2E6EC] dark:border-[#252D3D] text-[#111318] dark:text-[#F3F5F8] hover:border-[#1D4ED8] dark:hover:border-[#3B82F6] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            {isMultiPart && (
              <button
                type="button"
                onClick={onDownloadZip}
                title={`Download all ${parts.length} parts as ZIP`}
                aria-label="Download all parts as ZIP"
                className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#1D4ED8]/40 dark:border-[#3B82F6]/40 bg-[#EFF6FF] dark:bg-[#2563EB]/20 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#DBEAFE] dark:hover:bg-[#2563EB]/30 transition-colors cursor-pointer"
              >
                <Archive className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onClosePlayer}
              title="Close player"
              aria-label="Close player"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
