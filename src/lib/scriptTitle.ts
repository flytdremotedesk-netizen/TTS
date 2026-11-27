import type { LanguageCode } from '../types/audiobook';

/**
 * Detects whether a manuscript is predominantly Hindi (Devanagari) or English (Latin).
 * Returns null if there aren't enough alphabetic characters yet to judge confidently.
 */
export function detectScriptLanguage(rawScript: string): LanguageCode | null {
  const sample = rawScript.slice(0, 2500);
  const devanagariMatches = sample.match(/[\u0900-\u097F]/g);
  const latinMatches = sample.match(/[A-Za-z]/g);
  const hiCount = devanagariMatches?.length ?? 0;
  const enCount = latinMatches?.length ?? 0;
  const total = hiCount + enCount;
  if (total < 12) return null;
  if (hiCount / total >= 0.25) return 'hi';
  if (enCount / total >= 0.6) return 'en';
  return null;
}

function cleanTitleCandidate(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:title|शीर्षक|story|कहानी)\s*[:—–-]\s*/i, '')
    .replace(/[*_`~"'“”‘’]+/g, '')
    .replace(/[\s]+/g, ' ')
    .replace(/[.,;:!?।॥—–-]+$/g, '')
    .trim();
}

/**
 * Automatically derives a crisp, human-readable title from any provided Hindi or English script.
 * Prioritizes explicit headings, short title-like opening lines, or distills the opening clause.
 */
export function deriveTitleFromScript(rawScript: string, fallbackFilename?: string): string {
  const normalized = rawScript.replace(/\r\n/g, '\n').trim();

  if (!normalized) {
    if (fallbackFilename) {
      return cleanTitleCandidate(
        fallbackFilename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
      ).slice(0, 72);
    }
    return '';
  }

  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const firstLine = lines[0] ?? '';

  // 1. Explicit Markdown heading or Title: prefix
  if (/^(?:#{1,3}\s+|(?:title|शीर्षक)\s*[:—–-])/i.test(firstLine)) {
    const cleaned = cleanTitleCandidate(firstLine);
    if (cleaned.length >= 2) return cleaned.slice(0, 76);
  }

  // 2. Short standalone first line followed by another paragraph/line (classic title line)
  if (
    lines.length >= 2 &&
    firstLine.length >= 3 &&
    firstLine.length <= 68 &&
    !/[.!?।॥]$/.test(firstLine)
  ) {
    const cleaned = cleanTitleCandidate(firstLine);
    if (cleaned.length >= 2) return cleaned;
  }

  // 3. Explicit chapter / story heading on first line
  if (
    firstLine.length <= 76 &&
    /^(?:chapter|part|episode|prologue|epilogue|अध्याय|भाग|प्रकरण)\s+[\dIVXLCDM०-९]+/i.test(
      firstLine
    )
  ) {
    const cleaned = cleanTitleCandidate(firstLine);
    if (cleaned.length >= 2) return cleaned;
  }

  // 4. Fallback filename if provided and cleaner than raw prose
  if (fallbackFilename) {
    const cleanFile = cleanTitleCandidate(
      fallbackFilename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
    );
    if (cleanFile.length >= 3 && !/^(?:document|untitled|new_doc|file|scan)\d*$/i.test(cleanFile)) {
      return cleanFile.slice(0, 72);
    }
  }

  // 5. Distill a natural 4-7 word title phrase from the first sentence
  const firstSentence = normalized
    .split(/[.!?।॥\n]/)[0]
    ?.replace(/\s+/g, ' ')
    .trim();

  if (firstSentence) {
    // Prefer the opening clause before a comma/dash if it's a reasonable title length
    const firstClause = firstSentence.split(/[,;—–-]/)[0]?.trim() || firstSentence;
    const source = firstClause.length >= 12 && firstClause.length <= 56 ? firstClause : firstSentence;
    const words = cleanTitleCandidate(source).split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      const picked = words.slice(0, Math.min(7, words.length)).join(' ');
      return picked.length > 64 ? `${picked.slice(0, 61).trim()}…` : picked;
    }
  }

  return '';
}
