import JSZip from 'jszip';
import type { AudiobookPart, AudiobookRecord } from '../types/audiobook';
import { buildPartFilename, buildZipFilename } from './scriptSplitter';

const DB_NAME = 'katha_studio_library_v1';
const STORE_NAME = 'audiobooks';
const DB_VERSION = 1;

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open local library'));
  });
}

export async function saveAudiobookToLibrary(record: AudiobookRecord): Promise<void> {
  const db = await openLibraryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save audiobook'));
    };
  });
}

export async function getAllLibraryAudiobooks(): Promise<AudiobookRecord[]> {
  const db = await openLibraryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result as AudiobookRecord[]) ?? [];
      items.sort((a, b) => b.createdAt - a.createdAt);
      db.close();
      resolve(items);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to read local library'));
    };
  });
}

export async function deleteAudiobookFromLibrary(id: string): Promise<void> {
  const db = await openLibraryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete audiobook'));
    };
  });
}

/**
 * Normalizes both multi-part and legacy single-part AudiobookRecords into an ordered parts list.
 */
export function getAudiobookParts(record: AudiobookRecord): AudiobookPart[] {
  if (Array.isArray(record.parts) && record.parts.length > 0) {
    return record.parts;
  }
  return [
    {
      id: record.id,
      partNumber: 1,
      title: record.title,
      filename: buildPartFilename(record.title, 1, 1),
      durationSec: record.durationSec,
      fileSizeBytes: record.fileSizeBytes,
      bitrateKbps: record.bitrateKbps,
      storyAnalysis: record.storyAnalysis,
      beats: record.beats,
      waveform: record.waveform,
      scriptText: record.scriptText,
      audioBlob: record.audioBlob,
      serverDownloadUrl: record.serverDownloadUrl,
    },
  ];
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function triggerPartMp3Download(part: AudiobookPart) {
  const filename = part.filename.endsWith('.mp3') ? part.filename : `${part.filename}.mp3`;
  if (part.audioBlob) {
    triggerBlobDownload(part.audioBlob, filename);
    return;
  }
  if (part.serverDownloadUrl) {
    const a = document.createElement('a');
    a.href = part.serverDownloadUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}

export async function triggerAudiobookZipDownload(record: AudiobookRecord): Promise<void> {
  const parts = getAudiobookParts(record);
  if (parts.length === 0) return;

  const zip = new JSZip();

  for (const part of parts) {
    let blob = part.audioBlob;
    if (!blob && part.serverDownloadUrl) {
      const res = await fetch(part.serverDownloadUrl);
      if (res.ok) {
        blob = await res.blob();
      }
    }
    if (blob) {
      const cleanName = part.filename.endsWith('.mp3') ? part.filename : `${part.filename}.mp3`;
      zip.file(cleanName, blob, { compression: 'STORE' });
    }
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
    mimeType: 'application/zip',
  });

  const zipName = buildZipFilename(record.title, parts.length);
  triggerBlobDownload(zipBlob, zipName);
}

/**
 * Downloads a .zip archive when an audiobook has multiple parts, or a direct .mp3 when single-part.
 */
export async function triggerSmartAudiobookDownload(record: AudiobookRecord): Promise<void> {
  const parts = getAudiobookParts(record);
  if (parts.length > 1) {
    await triggerAudiobookZipDownload(record);
    return;
  }
  if (parts.length === 1) {
    triggerPartMp3Download(parts[0]);
  }
}
