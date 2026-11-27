import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  BookOpen,
  Check,
  Cpu,
  Download,
  FileUp,
  Folder,
  Headphones,
  Info,
  Loader2,
  Moon,
  Pause,
  Play,
  RotateCw,
  SlidersHorizontal,
  Square,
  Sun,
  Volume2,
} from 'lucide-react';
import {
  COVER_ART_OPTIONS,
  getTtsModelOption,
  getVoiceDisplayName,
  SAMPLE_MANUSCRIPTS,
  TTS_MODEL_OPTIONS,
  VOICE_PROFILES,
  type SampleManuscript,
} from '../data/studioPresets';
import {
  countWords,
  estimateNarrationDurationSec,
  formatFileSize,
  formatTimecode,
  languageDisplayLabel,
} from '../lib/format';
import { getAudiobookParts } from '../lib/libraryDb';
import type { LocalModelStatus } from '../lib/localTts';
import {
  buildPartFilename,
  PART_LENGTH_CONFIG,
  splitScriptIntoParts,
} from '../lib/scriptSplitter';
import type {
  AudiobookPart,
  AudiobookRecord,
  LanguageCode,
  LanguageMode,
  PacePreset,
  PartLengthPreset,
  ThemeMode,
  TtsModelId,
  VoiceId,
} from '../types/audiobook';
import { CoverArtwork } from './CoverArtwork';

export interface GenerationProgressState {
  active: boolean;
  stage: 'analyzing' | 'narrating' | 'mastering';
  message: string;
  percent: number;
  currentPart: number;
  totalParts: number;
  completedParts: AudiobookPart[];
}

interface StudioViewProps {
  title: string;
  isTitleManual: boolean;
  projectName: string;
  existingProjects: string[];
  script: string;
  language: LanguageCode;
  languageMode: LanguageMode;
  voiceId: VoiceId;
  ttsModel: TtsModelId;
  localModelStatus: LocalModelStatus;
  pace: PacePreset;
  expressiveMode: boolean;
  partLength: PartLengthPreset;
  coverArtId: string;
  theme: ThemeMode;
  progress: GenerationProgressState | null;
  isAnalyzingOnly: boolean;
  isImportingFile: boolean;
  isZipping: boolean;
  errorMessage: string | null;
  infoMessage: string | null;
  previewingVoiceId: VoiceId | null;
  previewLoadingVoiceId: VoiceId | null;
  latestAudiobook: AudiobookRecord | null;
  resumeCandidate: AudiobookRecord | null;
  activeAudiobookId: string | null;
  activePartIndex: number;
  isPlaying: boolean;
  onChangeTitle: (val: string) => void;
  onAutoRefreshTitle: () => void;
  onChangeProjectName: (val: string) => void;
  onChangeScript: (val: string) => void;
  onImportDocument: (file: File) => void;
  onClearManuscript: () => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onChangeLanguageMode: (mode: LanguageMode) => void;
  onChangeVoice: (voice: VoiceId) => void;
  onChangeTtsModel: (model: TtsModelId) => void;
  onPreloadLocalModel: (lang: LanguageCode) => void;
  onChangePace: (pace: PacePreset) => void;
  onChangeExpressiveMode: (val: boolean) => void;
  onChangePartLength: (preset: PartLengthPreset) => void;
  onChangeCoverArtId: (id: string) => void;
  onToggleTheme: () => void;
  onLoadSample: (sample: SampleManuscript) => void;
  onAuditionVoice: (voiceId: VoiceId) => void;
  onAnalyzeOnly: () => void;
  onGenerateAudiobook: () => void;
  onCancelGeneration: () => void;
  onPlayAudiobook: (record: AudiobookRecord, partIndex?: number, startTimeSec?: number) => void;
  onResumeAudiobook: (record: AudiobookRecord) => void;
  onDownloadAudiobookZip: (record: AudiobookRecord) => void;
  onDownloadPart: (part: AudiobookPart) => void;
  onOpenDirector: () => void;
  onDismissError: () => void;
  onDismissInfo: () => void;
}

export function StudioView({
  title,
  isTitleManual,
  projectName,
  existingProjects,
  script,
  language,
  languageMode,
  voiceId,
  ttsModel,
  localModelStatus,
  pace,
  expressiveMode,
  partLength,
  coverArtId,
  theme,
  progress,
  isAnalyzingOnly,
  isImportingFile,
  isZipping,
  errorMessage,
  infoMessage,
  previewingVoiceId,
  previewLoadingVoiceId,
  latestAudiobook,
  resumeCandidate,
  activeAudiobookId,
  activePartIndex,
  isPlaying,
  onChangeTitle,
  onAutoRefreshTitle,
  onChangeProjectName,
  onChangeScript,
  onImportDocument,
  onClearManuscript,
  onChangeLanguage,
  onChangeLanguageMode,
  onChangeVoice,
  onChangeTtsModel,
  onPreloadLocalModel,
  onChangePace,
  onChangeExpressiveMode,
  onChangePartLength,
  onChangeCoverArtId,
  onToggleTheme,
  onLoadSample,
  onAuditionVoice,
  onAnalyzeOnly,
  onGenerateAudiobook,
  onCancelGeneration,
  onPlayAudiobook,
  onResumeAudiobook,
  onDownloadAudiobookZip,
  onDownloadPart,
  onOpenDirector,
  onDismissError,
  onDismissInfo,
}: StudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const selectedModel = getTtsModelOption(ttsModel);
  const isCurrentLocalModelReady =
    language === 'hi' ? localModelStatus.hiReady : localModelStatus.enReady;
  const isDownloadingLocalModel = localModelStatus.loadingLanguage === language;

  const wordCount = countWords(script);
  const charCount = script.trim().length;
  const estDurationSec = estimateNarrationDurationSec(script, language);
  const isBusy = Boolean(progress?.active) || isAnalyzingOnly || isImportingFile;
  const canGenerate = charCount >= 3 && !isBusy;

  const plannedParts = useMemo(
    () => splitScriptIntoParts(script, title || 'Audiobook', partLength, language),
    [script, title, partLength, language]
  );

  const latestParts = useMemo(
    () => (latestAudiobook ? getAudiobookParts(latestAudiobook) : []),
    [latestAudiobook]
  );

  const resumeInfo = useMemo(() => {
    if (!resumeCandidate?.lastPosition) return null;
    const parts = getAudiobookParts(resumeCandidate);
    const pos = resumeCandidate.lastPosition;
    const part = parts[Math.min(parts.length - 1, Math.max(0, pos.partIndex))];
    if (!part) return null;
    const partDur = part.durationSec || 1;
    const pct = Math.min(100, Math.round((pos.timeSec / partDur) * 100));
    return {
      partNumber: part.partNumber,
      totalParts: parts.length,
      timeSec: pos.timeSec,
      durationSec: partDur,
      percent: pct,
    };
  }, [resumeCandidate]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportDocument(file);
    }
    e.target.value = '';
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onImportDocument(file);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-8 pb-28">
      {/* Editorial Intro Header + Samples & Theme Utility */}
      <div className="mb-7 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] dark:text-[#F3F5F8] leading-tight">
            Turn manuscripts into lifelike Hindi &amp; English audiobooks
          </h1>
          <p className="mt-2.5 text-[15px] text-[#5A6372] dark:text-[#9AA4B5] leading-relaxed">
            Paste a script or import PDF, DOCX, or TXT files. Katha auto-titles your manuscript,
            splits long books into cleanly named MP3 parts, and packages them in a downloadable ZIP.
          </p>
        </div>

        {/* Sample Manuscript Quick Loaders + Dark/Light Appearance Switch */}
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-x-5 gap-y-2.5 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
            <span className="font-medium text-[#111318] dark:text-[#E5E9F0]">Try a sample:</span>
            {SAMPLE_MANUSCRIPTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                disabled={isBusy}
                onClick={() => onLoadSample(sample)}
                className="text-left underline decoration-[#C8D0DC] dark:decoration-[#3A455B] underline-offset-4 hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] hover:decoration-[#1D4ED8] dark:hover:decoration-[#60A5FA] transition-colors cursor-pointer disabled:opacity-50"
              >
                {sample.language === 'hi' ? 'हिन्दी कहानी' : sample.title}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-white dark:bg-[#131720] border border-[#DCE2EA] dark:border-[#252D3D] hover:bg-[#EFF2F6] dark:hover:bg-[#1C2230] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#FBBF24]" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Continue Listening Resume Banner (shown when user has saved playback progress) */}
      {resumeCandidate && resumeInfo && activeAudiobookId !== resumeCandidate.id && !progress?.active && (
        <div className="mb-6 bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <CoverArtwork
              src={resumeCandidate.coverArtUrl}
              alt={`${resumeCandidate.title} cover`}
              title={resumeCandidate.title}
              className="w-10 h-13 rounded object-cover border border-[#E2E6EC] dark:border-[#252D3D] shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                <span className="font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                  Continue listening
                </span>
                <span aria-hidden="true">·</span>
                {resumeCandidate.projectName && (
                  <>
                    <span>{resumeCandidate.projectName}</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="font-mono tabular-nums">
                  {resumeInfo.totalParts > 1
                    ? `Part ${resumeInfo.partNumber}/${resumeInfo.totalParts} · `
                    : ''}
                  {formatTimecode(resumeInfo.timeSec)} / {formatTimecode(resumeInfo.durationSec)}
                </span>
              </div>
              <p className="font-serif text-base font-semibold text-[#111318] dark:text-[#F3F5F8] truncate mt-0.5">
                {resumeCandidate.title}
              </p>
              <div className="mt-1.5 w-48 max-w-full h-1 bg-[#E6ECF4] dark:bg-[#252D3D] rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.max(4, resumeInfo.percent)}%` }}
                  className="h-full bg-[#1D4ED8] dark:bg-[#3B82F6]"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onResumeAudiobook(resumeCandidate)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#111318] dark:bg-[#2563EB] hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>Resume at {formatTimecode(resumeInfo.timeSec)}</span>
          </button>
        </div>
      )}

      {/* Error Alert */}
      {errorMessage && (
        <div
          role="alert"
          className="mb-6 flex items-start justify-between gap-4 px-4 py-3.5 bg-[#FEF2F2] dark:bg-[#2B1419] border border-[#FECACA] dark:border-[#5C232D] rounded-xl text-sm text-[#991B1B] dark:text-[#FCA5A5]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="text-xs font-medium underline underline-offset-2 hover:text-[#7F1D1D] dark:hover:text-white shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Calm Informational Notice */}
      {infoMessage && (
        <div
          role="status"
          className="mb-6 flex items-start justify-between gap-4 px-4 py-3.5 bg-[#EFF6FF] dark:bg-[#13213A] border border-[#BFDBFE] dark:border-[#1E3A6E] rounded-xl text-sm text-[#1E3A8A] dark:text-[#BFDBFE]"
        >
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{infoMessage}</span>
          </div>
          <button
            type="button"
            onClick={onDismissInfo}
            className="text-xs font-medium underline underline-offset-2 hover:text-[#1D4ED8] dark:hover:text-white shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left Column: Manuscript Desk + Auto-Breakdown + Mastered Parts */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isBusy) setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={handleDropFile}
            className={`bg-white dark:bg-[#131720] border rounded-xl overflow-hidden transition-colors ${
              isDraggingFile
                ? 'border-[#1D4ED8] dark:border-[#3B82F6] ring-2 ring-[#1D4ED8]/20'
                : 'border-[#E2E6EC] dark:border-[#252D3D]'
            }`}
          >
            {/* Manuscript Header Bar: Auto-Editable Title + Project + PDF/DOCX/TXT Import */}
            <div className="px-5 sm:px-6 py-4 border-b border-[#EEF1F5] dark:border-[#222938] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <label htmlFor="manuscript-title" className="sr-only">
                    Audiobook Title
                  </label>
                  <input
                    id="manuscript-title"
                    type="text"
                    value={title}
                    onChange={(e) => onChangeTitle(e.target.value)}
                    placeholder={
                      language === 'hi'
                        ? 'शीर्षक अपने आप बनेगा या यहाँ संपादित करें...'
                        : 'Title auto-updates from your script (click to edit)'
                    }
                    disabled={isBusy}
                    className="w-full font-serif text-xl font-medium text-[#111318] dark:text-[#F3F5F8] placeholder:text-[#9CA3AF] dark:placeholder:text-[#5B6578] bg-transparent focus:outline-none"
                  />
                  {isTitleManual && script.trim().length > 10 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={onAutoRefreshTitle}
                      title="Re-derive title automatically from script"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" aria-hidden="true" />
                      <span>Auto</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] dark:text-[#E5E9F0] bg-[#F7F8FA] dark:bg-[#1C2230] border border-[#DCE2EA] dark:border-[#2B3447] hover:bg-[#EFF2F6] dark:hover:bg-[#242C3E] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {isImportingFile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isImportingFile ? 'Importing...' : 'Import PDF / DOCX / TXT'}
                    </span>
                  </button>
                  {script.length > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={onClearManuscript}
                      className="text-xs font-medium text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Project Assignment Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Folder
                    className="w-3.5 h-3.5 text-[#6B7280] dark:text-[#8894A8] shrink-0"
                    aria-hidden="true"
                  />
                  <label htmlFor="manuscript-project" className="text-[#5A6372] dark:text-[#9AA4B5] shrink-0">
                    Project
                  </label>
                  <input
                    id="manuscript-project"
                    list="katha-projects-list"
                    type="text"
                    value={projectName}
                    onChange={(e) => onChangeProjectName(e.target.value)}
                    disabled={isBusy}
                    placeholder="General (e.g. My Novel, Stories)"
                    maxLength={48}
                    className="w-48 sm:w-60 px-2.5 py-1 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F7F8FA] dark:bg-[#0F131C] border border-[#E2E6EC] dark:border-[#252D3D] rounded-md placeholder:text-[#9CA3AF] dark:placeholder:text-[#5B6578] focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6]"
                  />
                  <datalist id="katha-projects-list">
                    {existingProjects.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>

                <span className="text-[11px] text-[#6B7280] dark:text-[#8894A8]">
                  {isTitleManual ? 'Custom title' : 'Title syncs with script'} · Drop .pdf / .docx here
                </span>
              </div>
            </div>

            {/* Manuscript Editor Surface */}
            <div className="px-5 sm:px-6 py-5">
              <label htmlFor="manuscript-script" className="sr-only">
                Book chapter or narration script
              </label>
              <textarea
                id="manuscript-script"
                value={script}
                onChange={(e) => onChangeScript(e.target.value)}
                disabled={isBusy}
                rows={15}
                maxLength={200000}
                placeholder={
                  language === 'hi'
                    ? 'यहाँ अपनी पूरी कहानी, अध्याय या लंबी स्क्रिप्ट पेस्ट करें (या PDF / DOCX फ़ाइल ड्रॉप करें)...'
                    : 'Paste your full story, book chapters, or long script here—or drag & drop a .pdf, .docx, .txt, or .md file...\n\nThe title updates automatically from your script and remains editable anytime.'
                }
                className="w-full min-h-[340px] resize-y text-[15.5px] leading-[1.78] text-[#111318] dark:text-[#F3F5F8] placeholder:text-[#9CA3AF] dark:placeholder:text-[#5B6578] bg-transparent focus:outline-none"
              />
            </div>

            {/* Unboxed Metadata Footer */}
            <div className="px-5 sm:px-6 py-3 bg-[#FAFBFD] dark:bg-[#0F131C] border-t border-[#EEF1F5] dark:border-[#222938] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span>{wordCount.toLocaleString()} words</span>
                <span aria-hidden="true">·</span>
                <span>~{formatTimecode(estDurationSec)} est. listen</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#1D4ED8] dark:text-[#60A5FA] font-medium">
                  {plannedParts.length <= 1
                    ? '1 MP3 file'
                    : `Auto-split into ${plannedParts.length} MP3 parts (ZIP)`}
                </span>
              </div>
              <span className="font-mono tabular-nums">
                {charCount.toLocaleString()} / 200,000 chars
              </span>
            </div>
          </div>

          {/* Automatic Part Breakdown Preview */}
          {plannedParts.length > 1 && !progress?.active && (
            <div className="bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#EEF1F5] dark:border-[#222938]">
                <div>
                  <h2 className="font-serif text-lg font-semibold text-[#111318] dark:text-[#F3F5F8]">
                    Automatic MP3 Part Plan
                  </h2>
                  <p className="text-xs text-[#5A6372] dark:text-[#9AA4B5] mt-0.5">
                    Split cleanly at chapter and paragraph breaks so every part masters reliably
                    and exports together as a ZIP.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] font-medium">
                  {plannedParts.length} MP3 files
                </span>
              </div>

              <ul className="divide-y divide-[#F1F3F5] dark:divide-[#1F2636] mt-2 max-h-60 overflow-y-auto">
                {plannedParts.map((part) => {
                  const plannedFile = buildPartFilename(
                    title || 'Audiobook',
                    part.partNumber,
                    part.totalParts,
                    part.suggestedTitle
                  );
                  return (
                    <li
                      key={part.partNumber}
                      className="py-2.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5] shrink-0">
                            {String(part.partNumber).padStart(2, '0')}.
                          </span>
                          <span className="font-medium text-[#111318] dark:text-[#F3F5F8] truncate">
                            {part.suggestedTitle}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-[#6B7280] dark:text-[#8894A8] truncate mt-0.5 pl-6">
                          {plannedFile}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5] shrink-0">
                        <span>{part.wordCount} words</span>
                        <span aria-hidden="true">·</span>
                        <span>~{formatTimecode(part.estDurationSec)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Live Generation Parts Progress Panel */}
          {progress?.active && progress.totalParts > 1 && (
            <div className="bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl p-5">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EEF1F5] dark:border-[#222938]">
                <div className="min-w-0">
                  <h2 className="font-serif text-lg font-semibold text-[#111318] dark:text-[#F3F5F8]">
                    Generating {progress.totalParts} MP3 Parts
                  </h2>
                  <p className="text-xs text-[#5A6372] dark:text-[#9AA4B5] mt-0.5 truncate">
                    {progress.message}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-sm font-medium tabular-nums text-[#1D4ED8] dark:text-[#60A5FA]">
                    Part {progress.currentPart} / {progress.totalParts}
                  </span>
                  <button
                    type="button"
                    onClick={onCancelGeneration}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2B1419] hover:bg-[#FEE2E2] dark:hover:bg-[#3F1C24] border border-[#FECACA] dark:border-[#5C232D] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-[#F1F3F5] dark:divide-[#1F2636] mt-2">
                {plannedParts.map((plan) => {
                  const donePart = progress.completedParts.find(
                    (p) => p.partNumber === plan.partNumber
                  );
                  const isCurrent = plan.partNumber === progress.currentPart && !donePart;
                  return (
                    <li
                      key={plan.partNumber}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {donePart ? (
                          <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#4ADE80] shrink-0" />
                        ) : isCurrent ? (
                          <Loader2 className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA] animate-spin shrink-0" />
                        ) : (
                          <span className="w-3.5 text-center font-mono text-[#9CA3AF] shrink-0">
                            ·
                          </span>
                        )}
                        <span
                          className={`truncate ${
                            donePart
                              ? 'font-medium text-[#111318] dark:text-[#F3F5F8]'
                              : isCurrent
                                ? 'font-medium text-[#1D4ED8] dark:text-[#60A5FA]'
                                : 'text-[#6B7280] dark:text-[#8894A8]'
                          }`}
                        >
                          {donePart ? donePart.filename : plan.suggestedTitle}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {donePart ? (
                          <>
                            <span className="font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5]">
                              {formatTimecode(donePart.durationSec)} ·{' '}
                              {formatFileSize(donePart.fileSizeBytes)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDownloadPart(donePart)}
                              className="text-[#1D4ED8] dark:text-[#60A5FA] hover:underline font-medium cursor-pointer"
                            >
                              MP3
                            </button>
                          </>
                        ) : (
                          <span className="text-[#6B7280] dark:text-[#8894A8]">
                            {isCurrent ? 'Recording...' : 'Queued'}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Latest Mastered Audiobook Card */}
          {latestAudiobook && !progress?.active && (
            <div className="bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <CoverArtwork
                    src={latestAudiobook.coverArtUrl}
                    alt={`${latestAudiobook.title} cover`}
                    title={latestAudiobook.title}
                    className="w-12 h-16 rounded object-cover border border-[#E2E6EC] dark:border-[#252D3D] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                        Latest mastered recording
                      </span>
                      {latestAudiobook.projectName && (
                        <>
                          <span className="text-[#9CA3AF]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[#5A6372] dark:text-[#9AA4B5]">
                            {latestAudiobook.projectName}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-serif text-lg font-semibold text-[#111318] dark:text-[#F3F5F8] truncate mt-0.5">
                      {latestAudiobook.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5A6372] dark:text-[#9AA4B5] mt-1">
                      <span>{languageDisplayLabel(latestAudiobook.language)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getVoiceDisplayName(latestAudiobook.voiceId)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatTimecode(latestAudiobook.durationSec)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatFileSize(latestAudiobook.fileSizeBytes)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {latestParts.length === 1
                          ? '1 MP3 file'
                          : `${latestParts.length} MP3 parts`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlayAudiobook(latestAudiobook, 0)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#111318] dark:bg-[#2563EB] hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>
                      {activeAudiobookId === latestAudiobook.id && isPlaying
                        ? 'Playing'
                        : 'Listen'}
                    </span>
                  </button>

                  {latestParts.length > 1 ? (
                    <button
                      type="button"
                      disabled={isZipping}
                      onClick={() => onDownloadAudiobookZip(latestAudiobook)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] dark:bg-[#2563EB] hover:bg-[#1E40AF] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {isZipping ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Download All ({latestParts.length} MP3s .zip)</span>
                    </button>
                  ) : (
                    latestParts[0] && (
                      <button
                        type="button"
                        onClick={() => onDownloadPart(latestParts[0])}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F7F8FA] dark:bg-[#1C2230] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#EFF2F6] dark:hover:bg-[#242C3E] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Download MP3</span>
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={onOpenDirector}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Story Notes</span>
                  </button>
                </div>
              </div>

              {/* Part-by-Part Playable & Downloadable Tracklist */}
              {latestParts.length > 1 && (
                <div className="pt-3 border-t border-[#EEF1F5] dark:border-[#222938]">
                  <div className="flex items-center justify-between text-xs text-[#5A6372] dark:text-[#9AA4B5] mb-2">
                    <span className="font-medium text-[#111318] dark:text-[#F3F5F8]">
                      Part-wise MP3 files
                    </span>
                    <span>Included in ZIP in exact listening order</span>
                  </div>
                  <ul className="divide-y divide-[#F1F3F5] dark:divide-[#1F2636] max-h-64 overflow-y-auto">
                    {latestParts.map((part, idx) => {
                      const isPlayingPart =
                        activeAudiobookId === latestAudiobook.id &&
                        activePartIndex === idx &&
                        isPlaying;
                      return (
                        <li
                          key={part.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => onPlayAudiobook(latestAudiobook, idx)}
                              aria-label={`Play ${part.title}`}
                              className={`inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0 transition-colors cursor-pointer ${
                                isPlayingPart
                                  ? 'bg-[#1D4ED8] dark:bg-[#2563EB] text-white'
                                  : 'bg-[#F1F3F5] dark:bg-[#1C2230] text-[#111318] dark:text-[#F3F5F8] hover:bg-[#1D4ED8] hover:text-white'
                              }`}
                            >
                              {isPlayingPart ? (
                                <Pause className="w-3 h-3 fill-current" />
                              ) : (
                                <Play className="w-3 h-3 fill-current ml-0.5" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <p
                                className={`truncate ${
                                  isPlayingPart
                                    ? 'font-semibold text-[#1D4ED8] dark:text-[#60A5FA]'
                                    : 'font-medium text-[#111318] dark:text-[#F3F5F8]'
                                }`}
                              >
                                {part.title}
                              </p>
                              <p className="font-mono text-[11px] text-[#6B7280] dark:text-[#8894A8] truncate">
                                {part.filename}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5]">
                              {formatTimecode(part.durationSec)} ·{' '}
                              {formatFileSize(part.fileSizeBytes)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDownloadPart(part)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#F7F8FA] dark:bg-[#1C2230] border border-[#DCE2EA] dark:border-[#2B3447] hover:border-[#1D4ED8] dark:hover:border-[#3B82F6] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              <span>MP3</span>
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Narration Console */}
        <aside className="lg:col-span-5 xl:col-span-4 bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl p-5 sm:p-6 space-y-6">
          {/* 0. TTS Voice Engine / Model Selection Menu */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label
                htmlFor="tts-model-select"
                className="font-sans text-sm font-semibold text-[#111318] dark:text-[#F3F5F8]"
              >
                Voice Engine (TTS Model)
              </label>
              <span className="text-xs text-[#1D4ED8] dark:text-[#60A5FA] font-medium whitespace-nowrap">
                {selectedModel.shortLabel}
              </span>
            </div>

            <select
              id="tts-model-select"
              value={ttsModel}
              disabled={isBusy}
              onChange={(e) => onChangeTtsModel(e.target.value as TtsModelId)}
              className="w-full px-3 py-2.5 text-sm font-medium text-[#111318] dark:text-[#F3F5F8] bg-[#FAFBFD] dark:bg-[#0F131C] border border-[#D4DAE3] dark:border-[#2B3447] rounded-lg focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6] cursor-pointer disabled:opacity-60"
            >
              {TTS_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <p className="text-xs text-[#5A6372] dark:text-[#9AA4B5] mt-2 leading-relaxed">
              <span className="font-medium text-[#111318] dark:text-[#E5E9F0]">
                {selectedModel.tierNote}
              </span>{' '}
              — {selectedModel.description}
            </p>

            {/* Local PC GPU / On-Device Model Download & Hardware Status */}
            {ttsModel === 'local-gpu' && (
              <div className="mt-3 p-3 bg-[#FAFBFD] dark:bg-[#0F131C] border border-[#E2E6EC] dark:border-[#252D3D] rounded-lg space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#111318] dark:text-[#F3F5F8]">
                    <Cpu
                      className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA]"
                      aria-hidden="true"
                    />
                    <span>
                      {localModelStatus.device === 'webgpu'
                        ? 'Local PC GPU (WebGPU)'
                        : 'Local PC CPU (WASM)'}
                    </span>
                  </span>

                  {isCurrentLocalModelReady ? (
                    <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-[#4ADE80] font-medium">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cached on PC</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isDownloadingLocalModel || isBusy}
                      onClick={() => onPreloadLocalModel(language)}
                      className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-[#60A5FA] hover:underline font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {isDownloadingLocalModel ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          <span>Downloading {localModelStatus.downloadPercent}%</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3 h-3" aria-hidden="true" />
                          <span>
                            Download{' '}
                            {language === 'hi' ? 'MMS Hindi (~36 MB)' : 'Kokoro-82M (~86 MB)'}
                          </span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {isDownloadingLocalModel && (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 bg-[#E6ECF4] dark:bg-[#252D3D] rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.max(4, localModelStatus.downloadPercent)}%` }}
                        className="h-full bg-[#1D4ED8] dark:bg-[#3B82F6] transition-all duration-200"
                      />
                    </div>
                    <p className="text-[11px] text-[#5A6372] dark:text-[#9AA4B5] truncate">
                      {localModelStatus.statusText}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <hr className="border-[#EEF1F5] dark:border-[#222938]" />

          {/* 1. Language Selection */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="font-sans text-sm font-semibold text-[#111318] dark:text-[#F3F5F8]">
                Narration Language
              </h2>
              <span className="text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                Native accent &amp; cadence
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F3F5] dark:bg-[#0F131C] rounded-lg">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onChangeLanguage('en')}
                className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  language === 'en'
                    ? 'bg-white dark:bg-[#1C2230] text-[#111318] dark:text-[#F3F5F8] shadow-sm'
                    : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onChangeLanguage('hi')}
                className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  language === 'hi'
                    ? 'bg-white dark:bg-[#1C2230] text-[#111318] dark:text-[#F3F5F8] shadow-sm'
                    : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                }`}
              >
                हिन्दी (Hindi)
              </button>
            </div>

            {/* Script Language Handling */}
            <div className="mt-3 flex items-center justify-between gap-3 text-xs">
              <span className="text-[#5A6372] dark:text-[#9AA4B5]">Script language handling</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeLanguageMode('original')}
                  className={`font-medium transition-colors cursor-pointer ${
                    languageMode === 'original'
                      ? 'text-[#1D4ED8] dark:text-[#60A5FA] underline underline-offset-4'
                      : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                  }`}
                >
                  Original text
                </button>
                <span className="text-[#D0D7E2] dark:text-[#3A455B]" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeLanguageMode('adapt')}
                  className={`font-medium transition-colors cursor-pointer ${
                    languageMode === 'adapt'
                      ? 'text-[#1D4ED8] dark:text-[#60A5FA] underline underline-offset-4'
                      : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                  }`}
                >
                  Translate to {language === 'hi' ? 'Hindi' : 'English'}
                </button>
              </div>
            </div>
          </div>

          <hr className="border-[#EEF1F5] dark:border-[#222938]" />

          {/* 2. Narrator Voice Picker with Live Audition */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-sans text-sm font-semibold text-[#111318] dark:text-[#F3F5F8]">
                Narrator Voice
              </h2>
              <span className="text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                Audition in {language === 'hi' ? 'Hindi' : 'English'}
              </span>
            </div>

            <div className="divide-y divide-[#EEF1F5] dark:divide-[#222938] border border-[#E2E6EC] dark:border-[#252D3D] rounded-lg overflow-hidden">
              {VOICE_PROFILES.map((v) => {
                const selected = voiceId === v.id;
                const isAuditioning = previewingVoiceId === v.id;
                const isLoadingAudition = previewLoadingVoiceId === v.id;
                return (
                  <div
                    key={v.id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors ${
                      selected
                        ? 'bg-[#EFF6FF]/65 dark:bg-[#1D4ED8]/15'
                        : 'bg-white dark:bg-[#131720] hover:bg-[#FAFBFD] dark:hover:bg-[#181D29]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onChangeVoice(v.id)}
                      className="flex-1 text-left min-w-0 cursor-pointer focus-visible:outline-none"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm font-semibold ${
                            selected
                              ? 'text-[#1D4ED8] dark:text-[#60A5FA]'
                              : 'text-[#111318] dark:text-[#F3F5F8]'
                          }`}
                        >
                          {v.name}
                        </span>
                        <span className="text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                          · {v.register}
                        </span>
                      </div>
                      <p className="text-xs text-[#5A6372] dark:text-[#9AA4B5] truncate mt-0.5">
                        {v.character}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isLoadingAudition}
                      onClick={() => onAuditionVoice(v.id)}
                      title={`Preview ${v.name} voice demo in ${language === 'hi' ? 'Hindi' : 'English'}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isAuditioning
                          ? 'bg-[#1D4ED8] dark:bg-[#2563EB] text-white border-[#1D4ED8] dark:border-[#2563EB]'
                          : 'bg-white dark:bg-[#181D29] text-[#374151] dark:text-[#E5E9F0] border-[#DCE2EA] dark:border-[#2B3447] hover:border-[#1D4ED8] dark:hover:border-[#3B82F6] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]'
                      }`}
                    >
                      {isLoadingAudition ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : isAuditioning ? (
                        <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{isAuditioning ? 'Stop' : 'Demo'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <hr className="border-[#EEF1F5] dark:border-[#222938]" />

          {/* 3. Auto-Split MP3 Length, Emotional Direction, Pacing & Cover */}
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#111318] dark:text-[#F3F5F8]">
                  MP3 Part Length (Auto-Split)
                </span>
                <span className="text-xs font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA]">
                  {plannedParts.length} {plannedParts.length === 1 ? 'part' : 'parts'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F3F5] dark:bg-[#0F131C] rounded-lg">
                {(['short', 'standard', 'extended'] as PartLengthPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={isBusy}
                    onClick={() => onChangePartLength(preset)}
                    className={`py-1.5 px-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      partLength === preset
                        ? 'bg-white dark:bg-[#1C2230] text-[#111318] dark:text-[#F3F5F8] shadow-sm'
                        : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                    }`}
                  >
                    {PART_LENGTH_CONFIG[preset].shortLabel}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#5A6372] dark:text-[#9AA4B5] mt-1.5 leading-relaxed">
                Long scripts split automatically into named MP3 files packaged in a single ZIP
                download.
              </p>
            </div>

            <div className="flex items-start justify-between gap-4 pt-1">
              <div>
                <h2 className="font-sans text-sm font-semibold text-[#111318] dark:text-[#F3F5F8]">
                  Story-Aware Emotional Direction
                </h2>
                <p className="text-xs text-[#5A6372] dark:text-[#9AA4B5] mt-0.5 leading-relaxed">
                  Understands scene shifts, dialogue warmth, suspense, and natural pauses.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={expressiveMode}
                disabled={isBusy}
                onClick={() => onChangeExpressiveMode(!expressiveMode)}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#131720] ${
                  expressiveMode
                    ? 'bg-[#1D4ED8] dark:bg-[#2563EB]'
                    : 'bg-[#D0D7E2] dark:bg-[#2B3447]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                    expressiveMode ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-[#111318] dark:text-[#F3F5F8]">
                  Narration Pace
                </span>
                <span className="text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                  Customizable in player
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F3F5] dark:bg-[#0F131C] rounded-lg">
                {(['relaxed', 'natural', 'brisk'] as PacePreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={isBusy}
                    onClick={() => onChangePace(p)}
                    className={`py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                      pace === p
                        ? 'bg-white dark:bg-[#1C2230] text-[#111318] dark:text-[#F3F5F8] shadow-sm'
                        : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#111318] dark:text-[#F3F5F8] mb-2">
                Library Cover Art
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                {COVER_ART_OPTIONS.map((art) => {
                  const selected = coverArtId === art.id;
                  return (
                    <button
                      key={art.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onChangeCoverArtId(art.id)}
                      className={`group text-left rounded-lg p-1 border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1D4ED8] dark:border-[#3B82F6] bg-[#EFF6FF]/40 dark:bg-[#1D4ED8]/15'
                          : 'border-[#E2E6EC] dark:border-[#252D3D] hover:border-[#B8C4D4] dark:hover:border-[#3E4B64]'
                      }`}
                    >
                      <CoverArtwork
                        src={art.url}
                        alt={art.label}
                        className="w-full aspect-[3/4] rounded-[5px] object-cover"
                      />
                      <span
                        className={`block text-[11px] truncate mt-1.5 px-0.5 ${
                          selected
                            ? 'font-semibold text-[#1D4ED8] dark:text-[#60A5FA]'
                            : 'text-[#5A6372] dark:text-[#9AA4B5]'
                        }`}
                      >
                        {art.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Real-time Generation Progress */}
          {progress?.active && (
            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#111318] dark:text-[#F3F5F8] truncate pr-2">
                  {progress.message}
                </span>
                <span className="font-mono tabular-nums text-[#1D4ED8] dark:text-[#60A5FA] shrink-0">
                  {progress.percent}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#E6ECF4] dark:bg-[#252D3D] rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                  className="h-full bg-[#1D4ED8] dark:bg-[#3B82F6] transition-all duration-300"
                />
              </div>
            </div>
          )}

          {/* Primary & Secondary Actions */}
          <div className="pt-1 space-y-2.5">
            {progress?.active ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-[#1D4ED8]/80 dark:bg-[#2563EB]/80 cursor-wait rounded-lg whitespace-nowrap"
                >
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {progress.totalParts > 1
                      ? `Part ${progress.currentPart} of ${progress.totalParts}...`
                      : 'Producing MP3...'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onCancelGeneration}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-3 text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2B1419] hover:bg-[#FEE2E2] dark:hover:bg-[#3F1C24] border border-[#FECACA] dark:border-[#5C232D] rounded-lg transition-colors whitespace-nowrap cursor-pointer shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Stop / Cancel</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canGenerate}
                onClick={onGenerateAudiobook}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] disabled:bg-[#94A3B8] dark:disabled:bg-[#2B3447] dark:disabled:text-[#6B768B] disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#131720]"
              >
                <Headphones className="w-4 h-4" aria-hidden="true" />
                <span>
                  {plannedParts.length > 1
                    ? `Generate ${plannedParts.length} MP3 Parts (.zip)`
                    : 'Generate Audiobook MP3'}
                </span>
              </button>
            )}

            {isAnalyzingOnly ? (
              <button
                type="button"
                onClick={onCancelGeneration}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2B1419] hover:bg-[#FEE2E2] dark:hover:bg-[#3F1C24] border border-[#FECACA] dark:border-[#5C232D] rounded-lg transition-colors cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Cancel Story Analysis</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!canGenerate}
                onClick={onAnalyzeOnly}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[#374151] dark:text-[#CBD5E1] bg-[#F7F8FA] dark:bg-[#181D29] hover:bg-[#EFF2F6] dark:hover:bg-[#1F2636] border border-[#E2E6EC] dark:border-[#252D3D] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {plannedParts.length > 1
                    ? 'Inspect Part 1 Emotional Beats First'
                    : 'Inspect & Fine-Tune Emotional Beats First'}
                </span>
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
