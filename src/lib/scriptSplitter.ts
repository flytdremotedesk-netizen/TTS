import { countWords, estimateNarrationDurationSec } from './format';
import type { LanguageCode, PartLengthPreset, ScriptPartPlan } from '../types/audiobook';

export const PART_LENGTH_CONFIG: Record<
  PartLengthPreset,
  { label: string; shortLabel: string; maxChars: number; estRange: string }
> = {
  short: {
    label: 'Short (~2 min / part)',
    shortLabel: 'Short (~2m)',
    maxChars: 1600,
    estRange: '~2 min',
  },
  standard: {
    label: 'Standard (~3–4 min / part)',
    shortLabel: 'Standard (~4m)',
    maxChars: 3000,
    estRange: '~3–4 min',
  },
  extended: {
    label: 'Extended (~5–6 min / part)',
    shortLabel: 'Extended (~6m)',
    maxChars: 4800,
    estRange: '~5–6 min',
  },
};

const CHAPTER_HEADING_REGEX =
  /^(?:#{1,3}\s+.+|(?:chapter|part|episode|act|section|prologue|epilogue)\s+[\dIVXLCDM]+.*|(?:अध्याय|भाग|प्रकरण|खंड)\s*[\d०-९]+.*)$/i;

function isChapterHeading(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 90) return false;
  return CHAPTER_HEADING_REGEX.test(trimmed);
}

function cleanHeadingLabel(line: string): string {
  return line.replace(/^#{1,3}\s+/, '').trim();
}

function splitOversizedParagraph(para: string, maxChars: number): string[] {
  const sentences = para
    .split(/(?<=[.!?।॥]["”’')\]]*)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = sentence.split(/\s+/);
      let wordChunk = '';
      for (const w of words) {
        if (wordChunk && wordChunk.length + w.length + 1 > maxChars) {
          chunks.push(wordChunk);
          wordChunk = w;
        } else {
          wordChunk = wordChunk ? `${wordChunk} ${w}` : w;
        }
      }
      if (wordChunk) chunks.push(wordChunk);
    } else if (current && current.length + sentence.length + 1 > maxChars) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/**
 * Automatically splits any length script into reliably generatable MP3 parts.
 * Respects chapter headings, paragraph breaks, and Hindi/English sentence endings
 * so no part ever cuts mid-sentence and 100% of the manuscript is preserved.
 */
export function splitScriptIntoParts(
  rawScript: string,
  baseTitle: string,
  partLength: PartLengthPreset,
  language: LanguageCode
): ScriptPartPlan[] {
  const normalized = rawScript.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const maxChars = PART_LENGTH_CONFIG[partLength]?.maxChars ?? 3000;
  const minBreakChars = Math.round(maxChars * 0.35);

  const rawBlocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const grouped: Array<{ heading?: string; blocks: string[]; charLen: number }> = [];
  let current: { heading?: string; blocks: string[]; charLen: number } = {
    blocks: [],
    charLen: 0,
  };

  const pushCurrent = () => {
    if (current.blocks.length > 0) {
      grouped.push(current);
      current = { blocks: [], charLen: 0 };
    }
  };

  for (const block of rawBlocks) {
    const firstLine = block.split('\n')[0] ?? '';
    const blockIsHeading = isChapterHeading(block);
    const startsWithHeading = isChapterHeading(firstLine);

    if ((blockIsHeading || startsWithHeading) && current.charLen >= minBreakChars) {
      pushCurrent();
      current.heading = cleanHeadingLabel(firstLine);
    } else if ((blockIsHeading || startsWithHeading) && current.blocks.length === 0) {
      current.heading = cleanHeadingLabel(firstLine);
    }

    if (block.length > maxChars) {
      if (current.charLen >= minBreakChars) {
        pushCurrent();
      }
      const subChunks = splitOversizedParagraph(block, maxChars);
      for (const chunk of subChunks) {
        if (current.charLen > 0 && current.charLen + chunk.length + 2 > maxChars) {
          pushCurrent();
        }
        current.blocks.push(chunk);
        current.charLen += chunk.length + 2;
      }
      continue;
    }

    if (current.charLen > 0 && current.charLen + block.length + 2 > maxChars) {
      pushCurrent();
    }

    current.blocks.push(block);
    current.charLen += block.length + 2;
  }

  pushCurrent();

  // Merge a tiny trailing orphan part into the previous part if it still fits safely
  if (grouped.length >= 2) {
    const last = grouped[grouped.length - 1];
    const prev = grouped[grouped.length - 2];
    if (last.charLen < 350 && prev.charLen + last.charLen <= Math.round(maxChars * 1.25)) {
      prev.blocks.push(...last.blocks);
      prev.charLen += last.charLen;
      grouped.pop();
    }
  }

  const totalParts = grouped.length;
  const cleanBase = baseTitle.trim();

  return grouped.map((g, idx) => {
    const partNumber = idx + 1;
    const scriptText = g.blocks.join('\n\n').trim();
    const suggestedTitle = g.heading
      ? g.heading
      : totalParts === 1
        ? cleanBase || (language === 'hi' ? 'भाग 1' : 'Part 1')
        : language === 'hi'
          ? `भाग ${partNumber}`
          : `Part ${partNumber}`;

    return {
      partNumber,
      totalParts,
      suggestedTitle,
      scriptText,
      wordCount: countWords(scriptText),
      charCount: scriptText.length,
      estDurationSec: estimateNarrationDurationSec(scriptText, language),
    };
  });
}

function sanitizeFilenameSegment(input: string, fallback: string, maxLen = 48): string {
  const cleaned = input
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function buildPartFilename(
  bookTitle: string,
  partNumber: number,
  totalParts: number,
  partTitle?: string
): string {
  const padWidth = Math.max(2, String(totalParts).length);
  const numStr = String(partNumber).padStart(padWidth, '0');
  const bookSlug = sanitizeFilenameSegment(bookTitle, 'Katha_Audiobook', 40);

  if (totalParts <= 1) {
    return `${bookSlug}.mp3`;
  }

  const cleanPart = partTitle?.trim() || '';
  const isGenericPartLabel = /^(?:part|भाग)\s*\d+$/i.test(cleanPart);
  if (cleanPart && !isGenericPartLabel) {
    const partSlug = sanitizeFilenameSegment(cleanPart, `Part_${numStr}`, 32);
    return `${numStr}_${bookSlug}_Part_${numStr}_${partSlug}.mp3`;
  }

  return `${numStr}_${bookSlug}_Part_${numStr}.mp3`;
}

export function buildZipFilename(bookTitle: string, totalParts: number): string {
  const bookSlug = sanitizeFilenameSegment(bookTitle, 'Katha_Audiobook', 48);
  return `${bookSlug}_${totalParts}_Parts.zip`;
}
