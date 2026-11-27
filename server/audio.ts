import { Mp3Encoder } from '@breezystack/lamejs';
import { spawn } from 'node:child_process';

export interface ParsedWav {
  pcm: Int16Array;
  sampleRate: number;
  channels: number;
}

/**
 * Decodes an MP3 buffer into 16-bit signed little-endian mono PCM at the target sample rate
 * using system ffmpeg so Edge Neural TTS clips pass through the exact same loudness mastering,
 * fade polishing, beat timestamping, and waveform analysis pipeline as WAV sources.
 */
export function decodeMp3ToPcm(mp3Buffer: Buffer, targetSampleRate = 24000): Promise<ParsedWav> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'mp3',
        '-i',
        'pipe:0',
        '-f',
        's16le',
        '-ac',
        '1',
        '-ar',
        String(targetSampleRate),
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    );

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    ffmpeg.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    ffmpeg.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    ffmpeg.on('error', (err) => reject(err));
    ffmpeg.on('close', (code) => {
      if (code !== 0) {
        const errMsg = Buffer.concat(errChunks).toString('utf8').trim();
        return reject(new Error(`Audio decode failed (ffmpeg code ${code}): ${errMsg}`));
      }
      const raw = Buffer.concat(outChunks);
      const usableBytes = raw.length - (raw.length % 2);
      const sampleCount = Math.floor(usableBytes / 2);
      const pcm = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        pcm[i] = raw.readInt16LE(i * 2);
      }
      resolve({ pcm, sampleRate: targetSampleRate, channels: 1 });
    });

    ffmpeg.stdin.on('error', () => {
      // Ignore EPIPE if ffmpeg exits early
    });
    ffmpeg.stdin.end(mp3Buffer);
  });
}

/**
 * Extracts 16-bit signed little-endian PCM samples and sample rate from a RIFF/WAV buffer.
 * Properly scans RIFF subchunks so non-standard metadata chunks never cause clicks or pops.
 */
export function extractPcmFromWav(wavBuffer: Buffer): ParsedWav {
  if (
    wavBuffer.length >= 12 &&
    wavBuffer.toString('ascii', 0, 4) === 'RIFF' &&
    wavBuffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    let offset = 12;
    let sampleRate = 24000;
    let channels = 1;
    let dataOffset = -1;
    let dataSize = 0;

    while (offset + 8 <= wavBuffer.length) {
      const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
      const chunkSize = wavBuffer.readUInt32LE(offset + 4);
      const chunkDataStart = offset + 8;

      if (chunkId === 'fmt ' && chunkDataStart + 16 <= wavBuffer.length) {
        channels = wavBuffer.readUInt16LE(chunkDataStart + 2);
        sampleRate = wavBuffer.readUInt32LE(chunkDataStart + 4);
      } else if (chunkId === 'data') {
        dataOffset = chunkDataStart;
        dataSize = Math.min(chunkSize, wavBuffer.length - chunkDataStart);
        break;
      }

      // Chunks are word-aligned (padded to even byte boundary)
      offset = chunkDataStart + chunkSize + (chunkSize % 2);
    }

    if (dataOffset >= 0 && dataSize > 0) {
      const alignedSize = dataSize - (dataSize % 2);
      const sampleCount = alignedSize / 2;
      const pcm = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        pcm[i] = wavBuffer.readInt16LE(dataOffset + i * 2);
      }
      return { pcm, sampleRate, channels };
    }
  }

  // Safe fallback if buffer is raw 24kHz 16-bit mono PCM or minimal 44-byte header
  const start = wavBuffer.length > 44 && wavBuffer.toString('ascii', 0, 4) === 'RIFF' ? 44 : 0;
  const usableBytes = wavBuffer.length - start - ((wavBuffer.length - start) % 2);
  const sampleCount = Math.max(0, usableBytes / 2);
  const pcm = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    pcm[i] = wavBuffer.readInt16LE(start + i * 2);
  }
  return { pcm, sampleRate: 24000, channels: 1 };
}

/**
 * Downmixes multi-channel PCM to mono if needed (Gemini TTS is mono 24kHz by default).
 */
export function ensureMonoPcm(pcm: Int16Array, channels: number): Int16Array {
  if (channels <= 1) return pcm;
  const monoLength = Math.floor(pcm.length / channels);
  const mono = new Int16Array(monoLength);
  for (let i = 0; i < monoLength; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      sum += pcm[i * channels + ch];
    }
    mono[i] = Math.round(sum / channels);
  }
  return mono;
}

/**
 * Applies gentle audiobook mastering: subtle DC offset removal, short fade-in/out
 * to prevent splice clicks between beats, and soft RMS leveling with peak protection.
 */
export function polishBeatPcm(pcm: Int16Array, sampleRate: number): Int16Array {
  if (pcm.length === 0) return pcm;

  // Compute mean (DC offset) and RMS/peak
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    sum += pcm[i];
  }
  const mean = sum / pcm.length;

  let sumSq = 0;
  let peak = 1;
  for (let i = 0; i < pcm.length; i++) {
    const centered = pcm[i] - mean;
    sumSq += centered * centered;
    const abs = Math.abs(centered);
    if (abs > peak) peak = abs;
  }

  const rms = Math.sqrt(sumSq / pcm.length);
  // Target warm, consistent spoken-word loudness (~ -18 dBFS RMS) with headroom
  const targetRms = 4200;
  let gain = rms > 200 ? targetRms / rms : 1.0;
  // Clamp gain range to preserve natural whispered vs dramatic dynamics
  gain = Math.max(0.75, Math.min(1.45, gain));
  // Hard peak ceiling at 0.92 full scale to prevent clipping
  const maxAllowedGain = 30146 / peak;
  gain = Math.min(gain, maxAllowedGain);

  const out = new Int16Array(pcm.length);
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.012), Math.floor(pcm.length / 4));

  for (let i = 0; i < pcm.length; i++) {
    let env = 1.0;
    if (i < fadeSamples) {
      env = i / fadeSamples;
    } else if (i > pcm.length - fadeSamples) {
      env = (pcm.length - i) / fadeSamples;
    }
    const sample = Math.round((pcm[i] - mean) * gain * env);
    out[i] = Math.max(-32768, Math.min(32767, sample));
  }

  return out;
}

export function createSilencePcm(durationMs: number, sampleRate: number): Int16Array {
  const count = Math.max(0, Math.round((durationMs / 1000) * sampleRate));
  return new Int16Array(count);
}

export interface MasteredAudioResult {
  fullPcm: Int16Array;
  timings: Array<{ startTimeSec: number; endTimeSec: number }>;
  durationSec: number;
  waveform: number[];
}

export function masterSegments(
  segments: Array<{ pcm: Int16Array; pauseAfterMs: number }>,
  sampleRate: number,
  waveformBars = 140
): MasteredAudioResult {
  const leadIn = createSilencePcm(180, sampleRate);
  const leadOut = createSilencePcm(350, sampleRate);

  let totalSamples = leadIn.length + leadOut.length;
  const processed: Array<{ pcm: Int16Array; silence: Int16Array }> = [];

  for (let i = 0; i < segments.length; i++) {
    const cleanPcm = polishBeatPcm(segments[i].pcm, sampleRate);
    const isLast = i === segments.length - 1;
    const pauseMs = isLast ? 0 : Math.max(150, Math.min(1800, segments[i].pauseAfterMs));
    const silence = createSilencePcm(pauseMs, sampleRate);
    processed.push({ pcm: cleanPcm, silence });
    totalSamples += cleanPcm.length + silence.length;
  }

  const fullPcm = new Int16Array(totalSamples);
  const timings: Array<{ startTimeSec: number; endTimeSec: number }> = [];

  let cursor = 0;
  fullPcm.set(leadIn, cursor);
  cursor += leadIn.length;

  for (const item of processed) {
    const startSec = cursor / sampleRate;
    fullPcm.set(item.pcm, cursor);
    cursor += item.pcm.length;
    const endSec = cursor / sampleRate;
    timings.push({
      startTimeSec: Number(startSec.toFixed(2)),
      endTimeSec: Number(endSec.toFixed(2)),
    });
    if (item.silence.length > 0) {
      fullPcm.set(item.silence, cursor);
      cursor += item.silence.length;
    }
  }

  fullPcm.set(leadOut, cursor);

  const durationSec = Number((totalSamples / sampleRate).toFixed(2));
  const waveform = computeWaveform(fullPcm, waveformBars);

  return { fullPcm, timings, durationSec, waveform };
}

export function computeWaveform(pcm: Int16Array, bars: number): number[] {
  if (pcm.length === 0) return Array(bars).fill(0.12);
  const blockSize = Math.max(1, Math.floor(pcm.length / bars));
  const peaks: number[] = [];
  let maxPeak = 1;

  for (let b = 0; b < bars; b++) {
    const start = b * blockSize;
    const end = Math.min(pcm.length, start + blockSize);
    let sumSq = 0;
    const step = Math.max(1, Math.floor((end - start) / 200));
    let count = 0;
    for (let i = start; i < end; i += step) {
      const val = pcm[i];
      sumSq += val * val;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    peaks.push(rms);
    if (rms > maxPeak) maxPeak = rms;
  }

  return peaks.map((p) => {
    const normalized = Math.pow(p / maxPeak, 0.72);
    return Number(Math.max(0.08, Math.min(1, normalized)).toFixed(3));
  });
}

/**
 * Encodes mono 16-bit PCM into a genuine downloadable MP3 buffer via @breezystack/lamejs.
 */
export function encodePcmToMp3(pcm: Int16Array, sampleRate: number, kbps = 128): Buffer {
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const mp3Chunks: Buffer[] = [];
  const frameSize = 1152;

  for (let i = 0; i < pcm.length; i += frameSize) {
    const slice = pcm.subarray(i, Math.min(i + frameSize, pcm.length));
    const encoded = encoder.encodeBuffer(slice);
    if (encoded.length > 0) {
      mp3Chunks.push(Buffer.from(encoded));
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    mp3Chunks.push(Buffer.from(tail));
  }

  return Buffer.concat(mp3Chunks);
}
