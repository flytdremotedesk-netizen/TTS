import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export interface ExtractedDocumentResult {
  text: string;
  fileType: 'pdf' | 'docx' | 'txt' | 'md';
  pageCount?: number;
  charCount: number;
  wordCount: number;
}

const MAX_EXTRACTED_CHARS = 200000;

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
}

function countWordsSimple(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export async function extractDocumentText(
  buffer: Buffer,
  filename: string
): Promise<ExtractedDocumentResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  const ext = filename.toLowerCase().split('.').pop() || '';

  if (ext === 'txt' || ext === 'md') {
    const raw = buffer.toString('utf8');
    const text = normalizeExtractedText(raw);
    if (!text) {
      throw new Error('No readable text was found in this file.');
    }
    return {
      text,
      fileType: ext === 'md' ? 'md' : 'txt',
      charCount: text.length,
      wordCount: countWordsSimple(text),
    };
  }

  if (ext === 'docx') {
    // Verify ZIP/DOCX magic bytes (PK..)
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new Error('This file does not appear to be a valid .docx Word document.');
    }
    const result = await mammoth.extractRawText({ buffer });
    const text = normalizeExtractedText(result.value || '');
    if (!text) {
      throw new Error(
        'No readable text was found inside this Word document. Make sure it contains text rather than scanned images.'
      );
    }
    return {
      text,
      fileType: 'docx',
      charCount: text.length,
      wordCount: countWordsSimple(text),
    };
  }

  if (ext === 'pdf') {
    // Verify PDF header
    const header = buffer.subarray(0, 8).toString('ascii');
    if (!header.includes('%PDF')) {
      throw new Error('This file does not appear to be a valid PDF document.');
    }
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    try {
      const { totalPages, text: pageTexts } = await extractText(pdf, { mergePages: false });
      const joined = Array.isArray(pageTexts)
        ? pageTexts
            .map((p) => String(p || '').trim())
            .filter(Boolean)
            .join('\n\n')
        : String(pageTexts || '');
      const text = normalizeExtractedText(joined);
      if (!text) {
        throw new Error(
          'No selectable text was found in this PDF. Scanned image-only PDFs require OCR before importing.'
        );
      }
      return {
        text,
        fileType: 'pdf',
        pageCount: totalPages,
        charCount: text.length,
        wordCount: countWordsSimple(text),
      };
    } finally {
      const destroyFn = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
      if (typeof destroyFn === 'function') {
        await destroyFn.call(pdf).catch(() => {});
      }
    }
  }

  throw new Error('Unsupported file format. Please import a .pdf, .docx, .txt, or .md file.');
}
