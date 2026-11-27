import { Archive, Download, Plus } from 'lucide-react';
import { getAudiobookParts } from '../lib/libraryDb';
import type { AudiobookRecord } from '../types/audiobook';

export type ActiveTab = 'studio' | 'director' | 'library';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  libraryCount: number;
  hasAnalysis: boolean;
  activeAudiobook: AudiobookRecord | null;
  onDownloadActive: () => void;
  onNewManuscript: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  libraryCount,
  hasAnalysis,
  activeAudiobook,
  onDownloadActive,
  onNewManuscript,
}: TopBarProps) {
  const activePartCount = activeAudiobook ? getAudiobookParts(activeAudiobook).length : 0;

  return (
    <header className="sticky top-0 z-30 bg-[#F7F8FA]/95 dark:bg-[#0B0D12]/95 backdrop-blur-sm border-b border-[#E2E6EC] dark:border-[#222938] transition-colors">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line Brand Wordmark + Monogram */}
        <button
          type="button"
          onClick={() => onSelectTab('studio')}
          className="inline-flex items-center gap-2.5 font-serif text-lg sm:text-xl font-semibold tracking-tight text-[#111318] dark:text-[#F3F5F8] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#3B82F6] rounded"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="32" height="32" rx="7" className="fill-[#1D4ED8] dark:fill-[#2563EB]" />
            <path
              d="M8.5 10.5C8.5 9.67 9.17 9 10 9H14.75V23H10C9.17 23 8.5 22.33 8.5 21.5V10.5Z"
              fill="white"
              fillOpacity="0.95"
            />
            <path
              d="M18.25 11.25V20.75M21.25 13.25V18.75M24.25 14.75V17.25"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <span>Katha Studio</span>
        </button>

        {/* Zone 2: Clean single-line text navigation */}
        <nav aria-label="Primary" className="flex items-center gap-5 sm:gap-8 overflow-x-auto">
          <button
            type="button"
            onClick={() => onSelectTab('studio')}
            className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-[#1D4ED8] dark:focus-visible:text-[#60A5FA] ${
              activeTab === 'studio'
                ? 'text-[#111318] dark:text-[#F3F5F8]'
                : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
            }`}
          >
            Manuscript
            {activeTab === 'studio' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#1D4ED8] dark:bg-[#3B82F6]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('director')}
            className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-[#1D4ED8] dark:focus-visible:text-[#60A5FA] ${
              activeTab === 'director'
                ? 'text-[#111318] dark:text-[#F3F5F8]'
                : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
            }`}
          >
            Story Director{hasAnalysis ? ' · Ready' : ''}
            {activeTab === 'director' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#1D4ED8] dark:bg-[#3B82F6]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('library')}
            className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-[#1D4ED8] dark:focus-visible:text-[#60A5FA] ${
              activeTab === 'library'
                ? 'text-[#111318] dark:text-[#F3F5F8]'
                : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
            }`}
          >
            Library{libraryCount > 0 ? ` (${libraryCount})` : ''}
            {activeTab === 'library' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#1D4ED8] dark:bg-[#3B82F6]" />
            )}
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          {activeAudiobook ? (
            <button
              type="button"
              onClick={onDownloadActive}
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0D12]"
            >
              {activePartCount > 1 ? (
                <>
                  <Archive className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Download ZIP ({activePartCount})</span>
                  <span className="sm:hidden">ZIP ({activePartCount})</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Download MP3</span>
                  <span className="sm:hidden">MP3</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={onNewManuscript}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-[#111318] dark:text-[#F3F5F8] bg-white dark:bg-[#131720] border border-[#D4DAE3] dark:border-[#2B3447] hover:bg-[#F1F3F5] dark:hover:bg-[#1C2230] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0D12]"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Script</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
