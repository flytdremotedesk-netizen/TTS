import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Download,
  Headphones,
  Info,
  Loader2,
  Moon,
  Play,
  RotateCcw,
  Square,
  Sun,
} from 'lucide-react';
import { getTtsModelOption, getVoiceDisplayName } from '../data/studioPresets';
import { formatTimecode, languageDisplayLabel } from '../lib/format';
import { getAudiobookParts } from '../lib/libraryDb';
import type {
  AudiobookPart,
  AudiobookRecord,
  LanguageCode,
  PacePreset,
  StoryAnalysis,
  StoryBeat,
  ThemeMode,
  TtsModelId,
  VoiceId,
} from '../types/audiobook';

interface DirectorProgressState {
  active: boolean;
  message: string;
  percent: number;
}

interface DirectorViewProps {
  analysis: StoryAnalysis | null;
  language: LanguageCode;
  voiceId: VoiceId;
  ttsModel: TtsModelId;
  theme: ThemeMode;
  activeAudiobook: AudiobookRecord | null;
  activePartIndex: number;
  currentTime: number;
  isPlaying: boolean;
  progress: DirectorProgressState | null;
  errorMessage: string | null;
  infoMessage: string | null;
  isAnalyzing: boolean;
  hasScript: boolean;
  onToggleTheme: () => void;
  onSelectDirectorPart: (partIndex: number) => void;
  onUpdateBeat: (beatId: string, patch: Partial<StoryBeat>) => void;
  onJumpToTime: (timeSec: number) => void;
  onRenderFromDirector: () => void;
  onCancelGeneration: () => void;
  onAnalyzeCurrentScript: () => void;
  onDownloadPart: (part: AudiobookPart) => void;
  onDownloadZip: (record: AudiobookRecord) => void;
  onDismissError: () => void;
  onDismissInfo: () => void;
  onBackToStudio: () => void;
}

export function DirectorView({
  analysis,
  language,
  voiceId,
  ttsModel,
  theme,
  activeAudiobook,
  activePartIndex,
  currentTime,
  isPlaying,
  progress,
  errorMessage,
  infoMessage,
  isAnalyzing,
  hasScript,
  onToggleTheme,
  onSelectDirectorPart,
  onUpdateBeat,
  onJumpToTime,
  onRenderFromDirector,
  onCancelGeneration,
  onAnalyzeCurrentScript,
  onDownloadPart,
  onDownloadZip,
  onDismissError,
  onDismissInfo,
  onBackToStudio,
}: DirectorViewProps) {
  const isGenerating = Boolean(progress?.active);
  const parts = activeAudiobook ? getAudiobookParts(activeAudiobook) : [];
  const safePartIdx = Math.max(0, Math.min(Math.max(0, parts.length - 1), activePartIndex));
  const activePart = parts[safePartIdx];
  const modelOption = getTtsModelOption(ttsModel);

  if (!analysis) {
    return (
      <div className="max-w-[920px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
        <h1 className="font-serif text-3xl font-semibold text-[#111318] dark:text-[#F3F5F8]">
          Story Director
        </h1>
        <p className="mt-3 text-[15px] text-[#5A6372] dark:text-[#9AA4B5] max-w-lg mx-auto leading-relaxed">
          Before recording, Katha reads your script to understand its emotional turning points,
          character dialogue, and pacing pauses. Analyze a script to inspect or customize each
          scene direction here.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {hasScript && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onAnalyzeCurrentScript}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] dark:bg-[#2563EB] hover:bg-[#1E40AF] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {isAnalyzing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isAnalyzing ? 'Reading Manuscript...' : 'Analyze Current Manuscript'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToStudio}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#111318] dark:text-[#F3F5F8] bg-white dark:bg-[#131720] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Manuscript</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-32">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2E6EC] dark:border-[#252D3D]">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
            <span>{analysis.genre}</span>
            <span aria-hidden="true">·</span>
            <span>{languageDisplayLabel(language)}</span>
            <span aria-hidden="true">·</span>
            <span>Narrator: {getVoiceDisplayName(voiceId)}</span>
            <span aria-hidden="true">·</span>
            <span>{modelOption.shortLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{analysis.beats.length} scenes</span>
          </div>
          <h1 className="font-serif text-3xl font-semibold text-[#111318] dark:text-[#F3F5F8] mt-1.5">
            {analysis.inferredTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-9 h-9 text-[#111318] dark:text-[#F3F5F8] bg-white dark:bg-[#131720] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] rounded-lg transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-[#4B5563]" aria-hidden="true" />
            )}
          </button>

          {activeAudiobook && parts.length > 1 && (
            <button
              type="button"
              onClick={() => onDownloadZip(activeAudiobook)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-white dark:bg-[#131720] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download ZIP ({parts.length})</span>
            </button>
          )}
          {activePart && (
            <button
              type="button"
              onClick={() => onDownloadPart(activePart)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#374151] dark:text-[#CBD5E1] bg-white dark:bg-[#131720] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{parts.length > 1 ? `Part ${activePart.partNumber} MP3` : 'MP3'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={isGenerating || isAnalyzing}
            onClick={onAnalyzeCurrentScript}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#374151] dark:text-[#CBD5E1] bg-white dark:bg-[#131720] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Re-analyze</span>
          </button>
          {isGenerating ? (
            <button
              type="button"
              onClick={onCancelGeneration}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2B1419] hover:bg-[#FEE2E2] dark:hover:bg-[#3F1C24] border border-[#FECACA] dark:border-[#5C232D] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Stop / Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRenderFromDirector}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] dark:bg-[#2563EB] hover:bg-[#1E40AF] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Headphones className="w-4 h-4" aria-hidden="true" />
              <span>Render This Part MP3</span>
            </button>
          )}
        </div>
      </div>

      {/* Multi-Part Selector Bar */}
      {parts.length > 1 && (
        <div className="mt-5 flex items-center gap-1.5 overflow-x-auto pb-1">
          {parts.map((part, idx) => (
            <button
              key={part.id}
              type="button"
              onClick={() => onSelectDirectorPart(idx)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                idx === safePartIdx
                  ? 'bg-[#1D4ED8] dark:bg-[#2563EB] text-white border-[#1D4ED8] dark:border-[#2563EB]'
                  : 'bg-white dark:bg-[#131720] text-[#374151] dark:text-[#CBD5E1] border-[#E2E6EC] dark:border-[#252D3D] hover:border-[#B8C4D4] dark:hover:border-[#3E4B64]'
              }`}
            >
              Part {String(part.partNumber).padStart(2, '0')} · {formatTimecode(part.durationSec)}
            </button>
          ))}
        </div>
      )}

      {/* Alerts & Live Progress */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-5 flex items-start justify-between gap-4 px-4 py-3.5 bg-[#FEF2F2] dark:bg-[#2B1419] border border-[#FECACA] dark:border-[#5C232D] rounded-xl text-sm text-[#991B1B] dark:text-[#FCA5A5]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="text-xs font-medium underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {infoMessage && (
        <div
          role="status"
          className="mt-5 flex items-start justify-between gap-4 px-4 py-3.5 bg-[#EFF6FF] dark:bg-[#13213A] border border-[#BFDBFE] dark:border-[#1E3A6E] rounded-xl text-sm text-[#1E3A8A] dark:text-[#BFDBFE]"
        >
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{infoMessage}</span>
          </div>
          <button
            type="button"
            onClick={onDismissInfo}
            className="text-xs font-medium underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {progress?.active && (
        <div className="mt-5 bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-[#111318] dark:text-[#F3F5F8] truncate">
              {progress.message}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <span className="font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA]">
                {progress.percent}%
              </span>
              <button
                type="button"
                onClick={onCancelGeneration}
                className="text-[#B91C1C] dark:text-[#FCA5A5] font-medium hover:underline cursor-pointer"
              >
                Stop
              </button>
            </div>
          </div>
          <div className="w-full h-1.5 bg-[#E6ECF4] dark:bg-[#252D3D] rounded-full overflow-hidden">
            <div
              style={{ width: `${Math.max(4, progress.percent)}%` }}
              className="h-full bg-[#1D4ED8] dark:bg-[#3B82F6] transition-all duration-300"
            />
          </div>
        </div>
      )}

      {/* Story Understanding Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-6 border-b border-[#E2E6EC] dark:border-[#252D3D]">
        <div>
          <h2 className="font-sans text-xs font-semibold text-[#5A6372] dark:text-[#9AA4B5]">
            Tone &amp; Atmosphere
          </h2>
          <p className="mt-1.5 text-sm text-[#111318] dark:text-[#E5E9F0] leading-relaxed">
            {analysis.toneSummary}
          </p>
        </div>
        <div>
          <h2 className="font-sans text-xs font-semibold text-[#5A6372] dark:text-[#9AA4B5]">
            Emotional Journey
          </h2>
          <p className="mt-1.5 text-sm text-[#111318] dark:text-[#E5E9F0] leading-relaxed">
            {analysis.emotionalArc}
          </p>
        </div>
        <div>
          <h2 className="font-sans text-xs font-semibold text-[#5A6372] dark:text-[#9AA4B5]">
            Narrator Brief
          </h2>
          <p className="mt-1.5 text-sm text-[#111318] dark:text-[#E5E9F0] leading-relaxed">
            {analysis.narratorBrief}
          </p>
        </div>
      </div>

      {/* Scene-by-Scene Beats */}
      <div className="mt-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl font-semibold text-[#111318] dark:text-[#F3F5F8]">
            Scene-by-Scene Emotional Script
          </h2>
          <span className="text-xs text-[#5A6372] dark:text-[#9AA4B5]">
            Edit any direction, pause, or line before rendering
          </span>
        </div>

        <div className="space-y-4">
          {analysis.beats.map((beat, idx) => {
            const matchedTiming = activePart?.beats?.find((b) => b.id === beat.id);
            const startSec = matchedTiming?.startTimeSec ?? beat.startTimeSec;
            const endSec = matchedTiming?.endTimeSec ?? beat.endTimeSec;
            const isCurrentlySpeaking =
              Boolean(activePart) &&
              typeof startSec === 'number' &&
              typeof endSec === 'number' &&
              currentTime >= startSec - 0.1 &&
              currentTime <= endSec + 0.4;

            return (
              <article
                key={beat.id}
                className={`bg-white dark:bg-[#131720] border rounded-xl p-5 sm:p-6 transition-colors ${
                  isCurrentlySpeaking
                    ? 'border-[#1D4ED8] dark:border-[#3B82F6] bg-[#EFF6FF]/25 dark:bg-[#1D4ED8]/10'
                    : 'border-[#E2E6EC] dark:border-[#252D3D]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EEF1F5] dark:border-[#222938]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs tabular-nums text-[#5A6372] dark:text-[#9AA4B5]">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <h3 className="font-serif text-lg font-semibold text-[#111318] dark:text-[#F3F5F8]">
                      {beat.sceneTitle}
                    </h3>
                    <span className="text-xs text-[#5A6372]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                      {beat.emotion}
                    </span>
                    {isCurrentlySpeaking && isPlaying && (
                      <>
                        <span className="text-xs text-[#5A6372]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs font-medium text-[#111318] dark:text-[#F3F5F8]">
                          Now narrating
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    {typeof startSec === 'number' && activePart && (
                      <button
                        type="button"
                        onClick={() => onJumpToTime(startSec)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] bg-[#EFF6FF] dark:bg-[#2563EB]/20 hover:bg-[#DBEAFE] dark:hover:bg-[#2563EB]/30 rounded-md transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>{formatTimecode(startSec)}</span>
                      </button>
                    )}

                    <label className="flex items-center gap-1.5 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                      <span>Pause</span>
                      <input
                        type="number"
                        min={200}
                        max={1500}
                        step={50}
                        value={beat.pauseAfterMs}
                        onChange={(e) =>
                          onUpdateBeat(beat.id, {
                            pauseAfterMs: Math.max(
                              200,
                              Math.min(1500, Number(e.target.value) || 500)
                            ),
                          })
                        }
                        className="w-16 px-2 py-1 font-mono tabular-nums text-xs text-[#111318] dark:text-[#F3F5F8] bg-[#F7F8FA] dark:bg-[#0F131C] border border-[#DCE2EA] dark:border-[#2B3447] rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6]"
                      />
                      <span className="font-mono">ms</span>
                    </label>
                  </div>
                </div>

                {/* Editable Delivery Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mt-4">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-[#5A6372] dark:text-[#9AA4B5] mb-1">
                      Emotion
                    </label>
                    <input
                      type="text"
                      value={beat.emotion}
                      onChange={(e) => onUpdateBeat(beat.id, { emotion: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs text-[#111318] dark:text-[#F3F5F8] bg-[#FAFBFD] dark:bg-[#0F131C] border border-[#E2E6EC] dark:border-[#252D3D] rounded-lg focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#5A6372] dark:text-[#9AA4B5] mb-1">
                      Pace
                    </label>
                    <select
                      value={beat.pacing}
                      onChange={(e) =>
                        onUpdateBeat(beat.id, { pacing: e.target.value as PacePreset })
                      }
                      className="w-full px-2.5 py-1.5 text-xs text-[#111318] dark:text-[#F3F5F8] bg-[#FAFBFD] dark:bg-[#0F131C] border border-[#E2E6EC] dark:border-[#252D3D] rounded-lg focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6]"
                    >
                      <option value="relaxed">Relaxed</option>
                      <option value="natural">Natural</option>
                      <option value="brisk">Brisk</option>
                    </select>
                  </div>
                  <div className="sm:col-span-7">
                    <label className="block text-[11px] font-medium text-[#5A6372] dark:text-[#9AA4B5] mb-1">
                      Voice Acting Direction
                    </label>
                    <input
                      type="text"
                      value={beat.directionStyle}
                      onChange={(e) => onUpdateBeat(beat.id, { directionStyle: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs text-[#111318] dark:text-[#F3F5F8] bg-[#FAFBFD] dark:bg-[#0F131C] border border-[#E2E6EC] dark:border-[#252D3D] rounded-lg focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6]"
                    />
                  </div>
                </div>

                {/* Editable Spoken Script */}
                <div className="mt-3.5">
                  <label className="block text-[11px] font-medium text-[#5A6372] dark:text-[#9AA4B5] mb-1">
                    Spoken Passage
                  </label>
                  <textarea
                    rows={3}
                    value={beat.spokenText}
                    onChange={(e) => onUpdateBeat(beat.id, { spokenText: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-[15px] leading-[1.7] text-[#111318] dark:text-[#F3F5F8] bg-[#FAFBFD] dark:bg-[#0F131C] border border-[#E2E6EC] dark:border-[#252D3D] rounded-lg focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6] resize-y"
                  />
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
