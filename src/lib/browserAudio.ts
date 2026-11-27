import { Mp3Encoder } from '@breezystack/lamejs';

export function float32ToInt16Pcm(floatSamples: Float32Array): Int16Array {
  const out = new Int16Array(floatSamples.length);
  for (let i = 0; i < floatSamples.length; i++) {
    const s = Math.max(-1, Math.min(1, floatSamples[i]));
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

export function concatInt16Arrays(chunks: Int16Array[]): Int16Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function polishBeatPcmBrowser(pcm: Int16Array, sampleRate: number): Int16Array {
  if (pcm.length === 0) return pcm;

  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += pcm[i];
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
  const targetRms = 4200;
  let gain = rms > 200 ? targetRms / rms : 1.0;
  gain = Math.max(0.75, Math.min(1.45, gain));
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

export function computeWaveformBrowser(pcm: Int16Array, bars = 140): number[] {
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

export interface BrowserMasteredResult {
  mp3Blob: Blob;
  timings: Array<{ startTimeSec: number; endTimeSec: number }>;
  durationSec: number;
  waveform: number[];
  bitrateKbps: number;
}

export function encodeInt16ToMp3Blob(
  pcm: Int16Array,
  sampleRate: number,
  bitrateKbps = 128
): Blob {
  const encoder = new Mp3Encoder(1, sampleRate, bitrateKbps);
  const parts: BlobPart[] = [];
  const frameSize = 1152;

  for (let i = 0; i < pcm.length; i += frameSize) {
    const slice = pcm.subarray(i, Math.min(i + frameSize, pcm.length));
    const encoded = encoder.encodeBuffer(slice);
    if (encoded.length > 0) {
      parts.push(new Uint8Array(encoded));
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    parts.push(new Uint8Array(tail));
  }

  return new Blob(parts, { type: 'audio/mpeg' });
}

export function masterBrowserSegmentsToMp3(
  segments: Array<{ pcm: Int16Array; pauseAfterMs: number }>,
  sampleRate: number,
  bitrateKbps = 128,
  waveformBars = 140
): BrowserMasteredResult {
  const leadIn = new Int16Array(Math.round(0.18 * sampleRate));
  const leadOut = new Int16Array(Math.round(0.35 * sampleRate));

  let totalSamples = leadIn.length + leadOut.length;
  const processed: Array<{ pcm: Int16Array; silence: Int16Array }> = [];

  for (let i = 0; i < segments.length; i++) {
    const cleanPcm = polishBeatPcmBrowser(segments[i].pcm, sampleRate);
    const isLast = i === segments.length - 1;
    const pauseMs = isLast ? 0 : Math.max(150, Math.min(1800, segments[i].pauseAfterMs));
    const silence = new Int16Array(Math.round((pauseMs / 1000) * sampleRate));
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
  const waveform = computeWaveformBrowser(fullPcm, waveformBars);
  const mp3Blob = encodeInt16ToMp3Blob(fullPcm, sampleRate, bitrateKbps);

  return {
    mp3Blob,
    timings,
    durationSec,
    waveform,
    bitrateKbps,
  };
}
