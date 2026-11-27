import { useMemo, useState } from 'react';
import {
  Archive,
  Bookmark,
  BookOpen,
  ChevronDown,
  Download,
  Folder,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  Sun,
  Trash2,
} from 'lucide-react';
import { getVoiceDisplayName } from '../data/studioPresets';
import {
  formatFileSize,
  formatShortDate,
  formatTimecode,
  languageDisplayLabel,
} from '../lib/format';
import { getAudiobookParts } from '../lib/libraryDb';
import type {
  AudiobookBookmark,
  AudiobookPart,
  AudiobookRecord,
  LanguageCode,
  LibrarySortOption,
  ThemeMode,
} from '../types/audiobook';
import { CoverArtwork } from './CoverArtwork';

interface LibraryViewProps {
  audiobooks: AudiobookRecord[];
  activeAudiobookId: string | null;
  activePartIndex: number;
  isPlaying: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onPlayOrToggle: (record: AudiobookRecord, partIndex?: number, startTimeSec?: number) => void;
  onResumeBook: (record: AudiobookRecord) => void;
  onJumpToBookBookmark: (record: AudiobookRecord, bookmark: AudiobookBookmark) => void;
  onUpdateBookProject: (bookId: string, nextProject: string) => void;
  onDownloadZipOrMp3: (record: AudiobookRecord) => void;
  onDownloadPart: (part: AudiobookPart) => void;
  onOpenInDirector: (record: AudiobookRecord) => void;
  onDelete: (id: string) => void;
  onCreateNew: () => void;
}

const DEFAULT_PROJECT_LABEL = 'General';

function normalizeProject(name?: string): string {
  return name?.trim() || DEFAULT_PROJECT_LABEL;
}

export function LibraryView({
  audiobooks,
  activeAudiobookId,
  activePartIndex,
  isPlaying,
  theme,
  onToggleTheme,
  onPlayOrToggle,
  onResumeBook,
  onJumpToBookBookmark,
  onUpdateBookProject,
  onDownloadZipOrMp3,
  onDownloadPart,
  onOpenInDirector,
  onDelete,
  onCreateNew,
}: LibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState<'all' | LanguageCode>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<LibrarySortOption>('project');
  const [expandedPartsBookId, setExpandedPartsBookId] = useState<string | null>(null);
  const [expandedBookmarksBookId, setExpandedBookmarksBookId] = useState<string | null>(null);
  const [editingProjectBookId, setEditingProjectBookId] = useState<string | null>(null);
  const [projectDraft, setProjectDraft] = useState<string>('');

  const projectSummaries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const book of audiobooks) {
      const p = normalizeProject(book.projectName);
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => {
        if (a === DEFAULT_PROJECT_LABEL) return 1;
        if (b === DEFAULT_PROJECT_LABEL) return -1;
        return a.localeCompare(b);
      })
      .map(([name, count]) => ({ name, count }));
  }, [audiobooks]);

  const resumeCandidate = useMemo(() => {
    const withPos = audiobooks
      .filter((b) => b.lastPosition && !b.lastPosition.completed && b.lastPosition.timeSec >= 2)
      .sort((a, b) => (b.lastPosition?.updatedAt ?? 0) - (a.lastPosition?.updatedAt ?? 0));
    return withPos[0] ?? null;
  }, [audiobooks]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = audiobooks.filter((book) => {
      if (languageFilter !== 'all' && book.language !== languageFilter) return false;
      const proj = normalizeProject(book.projectName);
      if (projectFilter !== 'all' && proj !== projectFilter) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        proj.toLowerCase().includes(q) ||
        book.voiceId.toLowerCase().includes(q) ||
        getVoiceDisplayName(book.voiceId).toLowerCase().includes(q) ||
        book.storyAnalysis?.genre?.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'project') {
        const pa = normalizeProject(a.projectName);
        const pb = normalizeProject(b.projectName);
        if (pa !== pb) {
          if (pa === DEFAULT_PROJECT_LABEL) return 1;
          if (pb === DEFAULT_PROJECT_LABEL) return -1;
          return pa.localeCompare(pb);
        }
        return b.createdAt - a.createdAt;
      }
      if (sortBy === 'recent_played') {
        const ta = a.lastPosition?.updatedAt ?? a.createdAt;
        const tb = b.lastPosition?.updatedAt ?? b.createdAt;
        return tb - ta;
      }
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === 'duration') {
        return b.durationSec - a.durationSec;
      }
      return b.createdAt - a.createdAt;
    });

    return list;
  }, [audiobooks, searchQuery, languageFilter, projectFilter, sortBy]);

  const groupedByProject = useMemo(() => {
    if (sortBy !== 'project' || projectFilter !== 'all') {
      return null;
    }
    const groups = new Map<string, AudiobookRecord[]>();
    for (const book of filteredAndSorted) {
      const proj = normalizeProject(book.projectName);
      const arr = groups.get(proj) ?? [];
      arr.push(book);
      groups.set(proj, arr);
    }
    return Array.from(groups.entries()).map(([project, items]) => ({
      project,
      items,
      totalDurationSec: items.reduce((sum, i) => sum + i.durationSec, 0),
    }));
  }, [filteredAndSorted, sortBy, projectFilter]);

  const renderBookCard = (book: AudiobookRecord) => {
    const parts = getAudiobookParts(book);
    const isMultiPart = parts.length > 1;
    const isCurrent = activeAudiobookId === book.id;
    const playingThis = isCurrent && isPlaying;
    const partsOpen = expandedPartsBookId === book.id;
    const bookmarks = book.bookmarks ?? [];
    const bookmarksOpen = expandedBookmarksBookId === book.id;
    const pos = book.lastPosition;
    const hasResume = Boolean(pos && !pos.completed && pos.timeSec >= 2);
    const resumePart = hasResume
      ? parts[Math.min(parts.length - 1, Math.max(0, pos!.partIndex))]
      : null;
    const resumePct =
      hasResume && resumePart
        ? Math.min(100, Math.round((pos!.timeSec / (resumePart.durationSec || 1)) * 100))
        : 0;
    const projectLabel = normalizeProject(book.projectName);
    const isEditingProject = editingProjectBookId === book.id;

    return (
      <article
        key={book.id}
        className={`bg-white dark:bg-[#131720] border rounded-xl p-5 flex flex-col justify-between transition-colors ${
          isCurrent
            ? 'border-[#1D4ED8] dark:border-[#3B82F6]'
            : 'border-[#E2E6EC] dark:border-[#252D3D]'
        }`}
      >
        <div>
          <div className="flex gap-4">
            <CoverArtwork
              src={book.coverArtUrl}
              alt={`${book.title} cover`}
              title={book.title}
              className="w-20 h-28 rounded-lg object-cover border border-[#E2E6EC] dark:border-[#252D3D] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                <span>{languageDisplayLabel(book.language)}</span>
                <span aria-hidden="true">·</span>
                <span>{getVoiceDisplayName(book.voiceId)}</span>
                {isMultiPart && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                      {parts.length} parts
                    </span>
                  </>
                )}
              </div>
              <h2 className="font-serif text-lg font-semibold text-[#111318] dark:text-[#F3F5F8] leading-snug line-clamp-2 mt-1">
                {book.title}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5] mt-2">
                <span>{formatTimecode(book.durationSec)}</span>
                <span aria-hidden="true">·</span>
                <span>{formatFileSize(book.fileSizeBytes)}</span>
                {bookmarks.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#B45309] dark:text-[#FBBF24]">
                      {bookmarks.length} {bookmarks.length === 1 ? 'bookmark' : 'bookmarks'}
                    </span>
                  </>
                )}
              </div>

              {/* Project Assignment Inline Row */}
              <div className="mt-2 flex items-center gap-1.5 text-xs">
                <Folder
                  className="w-3 h-3 text-[#6B7280] dark:text-[#8894A8] shrink-0"
                  aria-hidden="true"
                />
                {isEditingProject ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onUpdateBookProject(book.id, projectDraft.trim());
                      setEditingProjectBookId(null);
                    }}
                    className="flex items-center gap-1.5 flex-1 min-w-0"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={projectDraft}
                      onChange={(e) => setProjectDraft(e.target.value)}
                      onBlur={() => {
                        onUpdateBookProject(book.id, projectDraft.trim());
                        setEditingProjectBookId(null);
                      }}
                      placeholder="Project name..."
                      maxLength={48}
                      className="w-full px-2 py-0.5 text-xs bg-[#F7F8FA] dark:bg-[#0F131C] border border-[#1D4ED8] dark:border-[#3B82F6] rounded text-[#111318] dark:text-[#F3F5F8] focus:outline-none"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProjectBookId(book.id);
                      setProjectDraft(book.projectName || '');
                    }}
                    title="Click to assign or rename project"
                    className="text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] truncate transition-colors cursor-pointer"
                  >
                    {projectLabel}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Saved Playback Progress Indicator */}
          {hasResume && resumePart && (
            <div className="mt-3.5 pt-3 border-t border-[#EEF1F5] dark:border-[#222938]">
              <div className="flex items-center justify-between text-[11px] text-[#5A6372] dark:text-[#9AA4B5] mb-1.5">
                <span>
                  Resume {isMultiPart ? `Part ${resumePart.partNumber} · ` : ''}
                  {formatTimecode(pos!.timeSec)}
                </span>
                <span className="font-mono tabular-nums">{resumePct}%</span>
              </div>
              <div className="w-full h-1 bg-[#E6ECF4] dark:bg-[#252D3D] rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.max(4, resumePct)}%` }}
                  className="h-full bg-[#1D4ED8] dark:bg-[#3B82F6]"
                />
              </div>
            </div>
          )}

          {/* Expandable Bookmarks List */}
          {bookmarks.length > 0 && (
            <div className="mt-3 pt-3 border-t border-[#EEF1F5] dark:border-[#222938]">
              <button
                type="button"
                onClick={() => setExpandedBookmarksBookId(bookmarksOpen ? null : book.id)}
                className="w-full flex items-center justify-between text-xs font-medium text-[#B45309] dark:text-[#FBBF24] hover:opacity-80 transition-opacity cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Bookmark className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>
                    {bookmarksOpen ? 'Hide' : 'Show'} {bookmarks.length}{' '}
                    {bookmarks.length === 1 ? 'bookmark' : 'bookmarks'}
                  </span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    bookmarksOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {bookmarksOpen && (
                <ul className="mt-2 divide-y divide-[#F1F3F5] dark:divide-[#1F2636] max-h-40 overflow-y-auto">
                  {bookmarks.map((bm) => (
                    <li key={bm.id} className="py-1.5">
                      <button
                        type="button"
                        onClick={() => onJumpToBookBookmark(book, bm)}
                        className="w-full text-left flex items-center justify-between gap-2 text-xs hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] cursor-pointer"
                      >
                        <span className="truncate text-[#111318] dark:text-[#E5E9F0]">
                          {bm.note || bm.sceneTitle || 'Saved moment'}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-[#5A6372] dark:text-[#9AA4B5] shrink-0">
                          {isMultiPart ? `Pt ${bm.partNumber} · ` : ''}
                          {formatTimecode(bm.timeSec)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Expandable Parts List for Multi-Part Books */}
          {isMultiPart && (
            <div className="mt-3 pt-3 border-t border-[#EEF1F5] dark:border-[#222938]">
              <button
                type="button"
                onClick={() => setExpandedPartsBookId(partsOpen ? null : book.id)}
                className="w-full flex items-center justify-between text-xs font-medium text-[#374151] dark:text-[#CBD5E1] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
              >
                <span>
                  {partsOpen ? 'Hide' : 'Show'} {parts.length} MP3 parts
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${partsOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {partsOpen && (
                <ul className="mt-2.5 divide-y divide-[#F1F3F5] dark:divide-[#1F2636] max-h-48 overflow-y-auto">
                  {parts.map((part, idx) => {
                    const isPlayingPart = isCurrent && activePartIndex === idx && isPlaying;
                    return (
                      <li
                        key={part.id}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => onPlayOrToggle(book, idx)}
                          className="flex-1 min-w-0 text-left flex items-center gap-2 hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] cursor-pointer"
                        >
                          <span className="font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5] shrink-0">
                            {String(part.partNumber).padStart(2, '0')}
                          </span>
                          <span
                            className={`truncate ${
                              isPlayingPart
                                ? 'font-semibold text-[#1D4ED8] dark:text-[#60A5FA]'
                                : 'text-[#111318] dark:text-[#F3F5F8]'
                            }`}
                          >
                            {part.title}
                          </span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums text-[11px] text-[#5A6372] dark:text-[#9AA4B5]">
                            {formatTimecode(part.durationSec)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDownloadPart(part)}
                            title={`Download ${part.filename}`}
                            aria-label={`Download ${part.filename}`}
                            className="text-[#4B5563] dark:text-[#9AA4B5] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="mt-5 pt-3.5 border-t border-[#EEF1F5] dark:border-[#222938] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#6B7280] dark:text-[#8894A8] truncate">
            {formatShortDate(book.createdAt)}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => (hasResume && !isCurrent ? onResumeBook(book) : onPlayOrToggle(book))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#111318] dark:bg-[#2563EB] hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              {playingThis ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>{hasResume && !isCurrent ? 'Resume' : 'Play'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onDownloadZipOrMp3(book)}
              title={isMultiPart ? 'Download all parts as ZIP' : 'Download MP3'}
              aria-label={
                isMultiPart ? `Download ${book.title} ZIP` : `Download ${book.title} MP3`
              }
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-[#DCE2EA] dark:border-[#2B3447] text-xs font-medium text-[#111318] dark:text-[#F3F5F8] hover:border-[#1D4ED8] dark:hover:border-[#3B82F6] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap cursor-pointer"
            >
              {isMultiPart ? (
                <>
                  <Archive className="w-3.5 h-3.5" />
                  <span>ZIP</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>MP3</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenInDirector(book)}
              title="Inspect story notes"
              aria-label={`Inspect ${book.title} story notes`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[#DCE2EA] dark:border-[#2B3447] text-[#374151] dark:text-[#CBD5E1] hover:border-[#1D4ED8] dark:hover:border-[#3B82F6] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDelete(book.id)}
              title="Remove from library"
              aria-label={`Delete ${book.title}`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[#6B7280] dark:text-[#8894A8] hover:text-[#DC2626] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#2B1419] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-32">
      {/* Header & Filter/Sort Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#E2E6EC] dark:border-[#252D3D]">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#111318] dark:text-[#F3F5F8]">
            Audiobook Library
          </h1>
          <p className="mt-1.5 text-sm text-[#5A6372] dark:text-[#9AA4B5]">
            Organized by project with saved bookmarks, automatic resume playback, and offline MP3 /
            ZIP exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {audiobooks.length > 0 && (
            <>
              <div className="relative">
                <Search
                  className="w-4 h-4 text-[#8C95A4] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search titles, projects, voices..."
                  className="pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#131720] border border-[#DCE2EA] dark:border-[#2B3447] rounded-lg text-[#111318] dark:text-[#F3F5F8] placeholder:text-[#9CA3AF] dark:placeholder:text-[#5B6578] focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6] w-56"
                />
              </div>

              <label className="sr-only" htmlFor="library-sort">
                Sort audiobooks
              </label>
              <select
                id="library-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as LibrarySortOption)}
                className="px-3 py-2 text-xs font-medium bg-white dark:bg-[#131720] border border-[#DCE2EA] dark:border-[#2B3447] rounded-lg text-[#111318] dark:text-[#F3F5F8] focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#3B82F6] cursor-pointer"
              >
                <option value="project">Sort: By Project</option>
                <option value="recent_played">Sort: Recently Played</option>
                <option value="newest">Sort: Newest First</option>
                <option value="title">Sort: Title (A–Z)</option>
                <option value="duration">Sort: Longest Duration</option>
              </select>

              <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] dark:bg-[#131720] border border-transparent dark:border-[#252D3D] rounded-lg">
                {(['all', 'en', 'hi'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguageFilter(lang)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      languageFilter === lang
                        ? 'bg-white dark:bg-[#1C2230] text-[#111318] dark:text-[#F3F5F8] shadow-sm'
                        : 'text-[#5A6372] dark:text-[#9AA4B5] hover:text-[#111318] dark:hover:text-[#F3F5F8]'
                    }`}
                  >
                    {lang === 'all' ? 'All' : lang === 'hi' ? 'Hindi' : 'English'}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-9 h-9 text-[#111318] dark:text-[#F3F5F8] bg-white dark:bg-[#131720] border border-[#DCE2EA] dark:border-[#2B3447] hover:bg-[#EFF2F6] dark:hover:bg-[#1C2230] rounded-lg transition-colors cursor-pointer shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-[#4B5563]" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Project Filter Tabs */}
      {projectSummaries.length > 1 && (
        <div className="mt-5 flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setProjectFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              projectFilter === 'all'
                ? 'bg-[#1D4ED8] dark:bg-[#2563EB] text-white border-[#1D4ED8] dark:border-[#2563EB]'
                : 'bg-white dark:bg-[#131720] text-[#374151] dark:text-[#CBD5E1] border-[#E2E6EC] dark:border-[#252D3D] hover:border-[#B8C4D4] dark:hover:border-[#3E4B64]'
            }`}
          >
            All Projects ({audiobooks.length})
          </button>
          {projectSummaries.map((proj) => (
            <button
              key={proj.name}
              type="button"
              onClick={() => setProjectFilter(proj.name)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                projectFilter === proj.name
                  ? 'bg-[#1D4ED8] dark:bg-[#2563EB] text-white border-[#1D4ED8] dark:border-[#2563EB]'
                  : 'bg-white dark:bg-[#131720] text-[#374151] dark:text-[#CBD5E1] border-[#E2E6EC] dark:border-[#252D3D] hover:border-[#B8C4D4] dark:hover:border-[#3E4B64]'
              }`}
            >
              <Folder className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {proj.name} ({proj.count})
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Continue Listening Strip inside Library */}
      {resumeCandidate && resumeCandidate.lastPosition && (
        <div className="mt-6 bg-white dark:bg-[#131720] border border-[#E2E6EC] dark:border-[#252D3D] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <CoverArtwork
              src={resumeCandidate.coverArtUrl}
              alt={`${resumeCandidate.title} cover`}
              title={resumeCandidate.title}
              className="w-11 h-14 rounded object-cover border border-[#E2E6EC] dark:border-[#252D3D] shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5A6372] dark:text-[#9AA4B5]">
                <span className="font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                  Resume from last session
                </span>
                <span aria-hidden="true">·</span>
                <span>{normalizeProject(resumeCandidate.projectName)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatTimecode(resumeCandidate.lastPosition.timeSec)}
                </span>
              </div>
              <p className="font-serif text-lg font-semibold text-[#111318] dark:text-[#F3F5F8] truncate mt-0.5">
                {resumeCandidate.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onResumeBook(resumeCandidate)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] dark:bg-[#2563EB] hover:bg-[#1E40AF] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>Resume Listening</span>
          </button>
        </div>
      )}

      {/* Empty State */}
      {audiobooks.length === 0 ? (
        <div className="py-20 text-center">
          <h2 className="font-serif text-2xl font-medium text-[#111318] dark:text-[#F3F5F8]">
            Your listening shelf is empty
          </h2>
          <p className="mt-2 text-sm text-[#5A6372] dark:text-[#9AA4B5] max-w-md mx-auto leading-relaxed">
            Every Hindi or English audiobook you master is stored right here with project folders,
            bookmarks, resume progress, and MP3 / ZIP downloads.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] dark:bg-[#2563EB] hover:bg-[#1E40AF] dark:hover:bg-[#1D4ED8] rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create Your First Audiobook</span>
          </button>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#5A6372] dark:text-[#9AA4B5]">
          No audiobooks match your filter.{' '}
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setLanguageFilter('all');
              setProjectFilter('all');
            }}
            className="text-[#1D4ED8] dark:text-[#60A5FA] font-medium underline underline-offset-4 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : groupedByProject ? (
        <div className="mt-8 space-y-10">
          {groupedByProject.map((group) => (
            <section key={group.project} className="space-y-4">
              <div className="flex items-baseline justify-between gap-4 pb-2.5 border-b border-[#E8ECF1] dark:border-[#222938]">
                <div className="flex items-center gap-2 min-w-0">
                  <Folder
                    className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0"
                    aria-hidden="true"
                  />
                  <h2 className="font-serif text-xl font-semibold text-[#111318] dark:text-[#F3F5F8] truncate">
                    {group.project}
                  </h2>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#5A6372] dark:text-[#9AA4B5] shrink-0">
                  <span>
                    {group.items.length} {group.items.length === 1 ? 'book' : 'books'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimecode(group.totalDurationSec)} total</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {group.items.map(renderBookCard)}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredAndSorted.map(renderBookCard)}
        </div>
      )}
    </div>
  );
}
