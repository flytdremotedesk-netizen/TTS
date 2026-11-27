export type LanguageCode = 'en' | 'hi';

export type VoiceId = 'Kore' | 'Charon' | 'Fenrir' | 'Zephyr' | 'Puck';

export type PacePreset = 'relaxed' | 'natural' | 'brisk';

export type LanguageMode = 'original' | 'adapt';

export type PartLengthPreset = 'short' | 'standard' | 'extended';

export type TtsModelId =
  | 'edge-neural'
  | 'local-gpu'
  | 'gemini-3.8-flash-lite-tts'
  | 'gemini-3.8-flash-tts';

export interface StoryBeat {
  id: string;
  index: number;
  sceneTitle: string;
  emotion: string;
  pacing: PacePreset;
  directionStyle: string;
  spokenText: string;
  pauseAfterMs: number;
  startTimeSec?: number;
  endTimeSec?: number;
}

export interface StoryAnalysis {
  inferredTitle: string;
  genre: string;
  toneSummary: string;
  emotionalArc: string;
  narratorBrief: string;
  beats: StoryBeat[];
}

export interface ScriptPartPlan {
  partNumber: number;
  totalParts: number;
  suggestedTitle: string;
  scriptText: string;
  wordCount: number;
  charCount: number;
  estDurationSec: number;
}

export interface AudiobookPart {
  id: string;
  partNumber: number;
  title: string;
  filename: string;
  durationSec: number;
  fileSizeBytes: number;
  bitrateKbps: number;
  storyAnalysis: StoryAnalysis;
  beats: StoryBeat[];
  waveform: number[];
  scriptText: string;
  audioBlob?: Blob;
  serverDownloadUrl?: string;
}

export type ThemeMode = 'light' | 'dark';

export type LibrarySortOption = 'project' | 'recent_played' | 'newest' | 'title' | 'duration';

export interface AudiobookBookmark {
  id: string;
  partIndex: number;
  partNumber: number;
  timeSec: number;
  note: string;
  sceneTitle?: string;
  createdAt: number;
}

export interface PlaybackPosition {
  partIndex: number;
  timeSec: number;
  updatedAt: number;
  completed?: boolean;
}

export interface GenerationOptions {
  title: string;
  projectName?: string;
  script: string;
  language: LanguageCode;
  languageMode: LanguageMode;
  voiceId: VoiceId;
  ttsModel: TtsModelId;
  pace: PacePreset;
  expressiveMode: boolean;
  partLength?: PartLengthPreset;
  coverArtId?: string;
  customAnalysis?: StoryAnalysis;
}

export interface AudiobookRecord {
  id: string;
  title: string;
  projectName?: string;
  language: LanguageCode;
  voiceId: VoiceId;
  ttsModel?: TtsModelId;
  coverArtUrl: string;
  createdAt: number;
  durationSec: number;
  fileSizeBytes: number;
  bitrateKbps: number;
  storyAnalysis: StoryAnalysis;
  beats: StoryBeat[];
  waveform: number[];
  scriptText: string;
  audioBlob?: Blob;
  serverDownloadUrl?: string;
  parts?: AudiobookPart[];
  bookmarks?: AudiobookBookmark[];
  lastPosition?: PlaybackPosition;
}
