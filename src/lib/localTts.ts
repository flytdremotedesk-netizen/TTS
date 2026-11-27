import type { LanguageCode, PacePreset, VoiceId } from '../types/audiobook';
import {
  concatInt16Arrays,
  encodeInt16ToMp3Blob,
  float32ToInt16Pcm,
  polishBeatPcmBrowser,
} from './browserAudio';

export type LocalComputeDevice = 'webgpu' | 'wasm';

export interface LocalModelStatus {
  device: LocalComputeDevice | null;
  enReady: boolean;
  hiReady: boolean;
  loadingLanguage: LanguageCode | null;
  downloadPercent: number;
  statusText: string;
}

type KokoroVoiceKey = 'af_heart' | 'bm_george' | 'af_bella' | 'am_fenrir' | 'am_puck';

const KOKORO_VOICE_MAP: Record<VoiceId, KokoroVoiceKey> = {
  Kore: 'af_heart', // Ananya — warm lyrical alto
  Charon: 'bm_george', // Kabir — resonant deep baritone
  Zephyr: 'af_bella', // Meera — clear warm mezzo
  Fenrir: 'am_fenrir', // Vikram — commanding dramatic tenor
  Puck: 'am_puck', // Rohan — agile expressive narrator
};

interface KokoroInstanceLike {
  generate: (
    text: string,
    options?: { voice?: KokoroVoiceKey; speed?: number }
  ) => Promise<{ audio: Float32Array; sampling_rate: number }>;
}

type MmsPipelineLike = (
  text: string
) => Promise<{ audio: Float32Array; sampling_rate: number }>;

let cachedDevice: LocalComputeDevice | null = null;
let kokoroInstance: KokoroInstanceLike | null = null;
let kokoroLoadPromise: Promise<KokoroInstanceLike> | null = null;

let mmsHindiPipeline: MmsPipelineLike | null = null;
let mmsHindiLoadPromise: Promise<MmsPipelineLike> | null = null;

export async function detectLocalComputeDevice(): Promise<LocalComputeDevice> {
  if (cachedDevice) return cachedDevice;
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (nav.gpu && typeof nav.gpu.requestAdapter === 'function') {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        cachedDevice = 'webgpu';
        return 'webgpu';
      }
    }
  } catch {
    // WebGPU unavailable or disabled; fall back to WASM CPU
  }
  cachedDevice = 'wasm';
  return 'wasm';
}

export function isLocalModelLoaded(language: LanguageCode): boolean {
  return language === 'hi' ? Boolean(mmsHindiPipeline) : Boolean(kokoroInstance);
}

function createAbortError(): DOMException {
  return new DOMException('Generation cancelled by user.', 'AbortError');
}

function splitIntoSafeSentences(text: string, maxChars = 240): string[] {
  const cleaned = text.replace(/[*_`#<>]+/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?।॥]["”’')\]]*)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (s.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = s.split(/\s+/);
      let piece = '';
      for (const w of words) {
        if (piece && piece.length + w.length + 1 > maxChars) {
          chunks.push(piece);
          piece = w;
        } else {
          piece = piece ? `${piece} ${w}` : w;
        }
      }
      if (piece) chunks.push(piece);
    } else if (current && current.length + s.length + 1 > maxChars) {
      chunks.push(current);
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function computeLocalSpeed(
  pace: PacePreset,
  directionStyle: string,
  expressiveMode: boolean
): number {
  let speed = pace === 'relaxed' ? 0.91 : pace === 'brisk' ? 1.1 : 0.99;

  if (expressiveMode && directionStyle) {
    const lower = directionStyle.toLowerCase();
    if (
      /whisper|hush|quiet|soft|tender|nostalg|melanchol|sorrow|sad|intimate|gentle|contemplat|calm/.test(
        lower
      )
    ) {
      speed -= 0.06;
    } else if (/suspense|tense|urgent|dramatic|thrill|lively|bright|excited|playful/.test(lower)) {
      speed += 0.05;
    }
  }

  return Number(Math.max(0.78, Math.min(1.25, speed)).toFixed(2));
}

interface HfProgressEvent {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

export async function ensureLocalModelLoaded(
  language: LanguageCode,
  onProgress?: (percent: number, message: string) => void
): Promise<{ device: LocalComputeDevice }> {
  const device = await detectLocalComputeDevice();

  if (language === 'en') {
    if (kokoroInstance) {
      onProgress?.(100, `Kokoro-82M ready on ${device === 'webgpu' ? 'Local GPU (WebGPU)' : 'Local CPU (WASM)'}`);
      return { device };
    }

    if (!kokoroLoadPromise) {
      kokoroLoadPromise = (async () => {
        const { KokoroTTS } = await import('kokoro-js');
        const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';

        const handleProgress = (info: HfProgressEvent) => {
          if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
            const pct = Math.max(1, Math.min(99, Math.round(info.progress)));
            const fileLabel = info.file ? info.file.split('/').pop() : 'model weights';
            onProgress?.(pct, `Downloading Kokoro-82M to PC cache (${fileLabel})... ${pct}%`);
          } else if (info.status === 'ready') {
            onProgress?.(100, 'Kokoro-82M loaded on PC');
          }
        };

        try {
          if (device === 'webgpu') {
            onProgress?.(4, 'Loading Kokoro-82M onto Local GPU (WebGPU)...');
            const tts = await KokoroTTS.from_pretrained(modelId, {
              dtype: 'fp32',
              device: 'webgpu',
              progress_callback: handleProgress,
            });
            return tts as unknown as KokoroInstanceLike;
          }
        } catch (gpuErr) {
          console.warn('[localTts] WebGPU load fell back to WASM CPU:', gpuErr);
          cachedDevice = 'wasm';
        }

        onProgress?.(4, 'Loading Kokoro-82M (q8) onto Local CPU (WASM)...');
        const tts = await KokoroTTS.from_pretrained(modelId, {
          dtype: 'q8',
          device: 'wasm',
          progress_callback: handleProgress,
        });
        return tts as unknown as KokoroInstanceLike;
      })();
    }

    try {
      kokoroInstance = await kokoroLoadPromise;
      onProgress?.(
        100,
        `Kokoro-82M ready on ${cachedDevice === 'webgpu' ? 'Local GPU (WebGPU)' : 'Local CPU (WASM)'}`
      );
      return { device: cachedDevice ?? 'wasm' };
    } catch (err) {
      kokoroLoadPromise = null;
      throw err;
    }
  }

  // Hindi local ONNX neural model: Meta MMS-TTS Hindi (Xenova/mms-tts-hin)
  if (mmsHindiPipeline) {
    onProgress?.(100, 'MMS Hindi Neural model ready on PC');
    return { device };
  }

  if (!mmsHindiLoadPromise) {
    mmsHindiLoadPromise = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      onProgress?.(4, 'Downloading Meta MMS Hindi ONNX model to PC cache (~36 MB)...');
      const synth = await pipeline('text-to-speech', 'Xenova/mms-tts-hin', {
        dtype: 'q8',
        progress_callback: (info: HfProgressEvent) => {
          if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
            const pct = Math.max(1, Math.min(99, Math.round(info.progress)));
            const fileLabel = info.file ? info.file.split('/').pop() : 'Hindi weights';
            onProgress?.(pct, `Downloading MMS Hindi to PC cache (${fileLabel})... ${pct}%`);
          }
        },
      });
      return synth as unknown as MmsPipelineLike;
    })();
  }

  try {
    mmsHindiPipeline = await mmsHindiLoadPromise;
    onProgress?.(100, 'MMS Hindi Neural model ready on PC');
    return { device };
  } catch (err) {
    mmsHindiLoadPromise = null;
    throw err;
  }
}

export interface LocalSynthesizeBeatParams {
  text: string;
  directionStyle: string;
  voiceId: VoiceId;
  language: LanguageCode;
  pace: PacePreset;
  expressiveMode: boolean;
  signal?: AbortSignal;
  onModelProgress?: (percent: number, message: string) => void;
}

/**
 * Synthesizes a full story beat 100% locally on the user's PC (WebGPU / WASM)
 * with sentence-level abort checks so Stop/Cancel responds cleanly right away.
 */
export async function synthesizeBeatLocally(
  params: LocalSynthesizeBeatParams
): Promise<{ pcm: Int16Array; sampleRate: number }> {
  const { text, directionStyle, voiceId, language, pace, expressiveMode, signal, onModelProgress } =
    params;

  if (signal?.aborted) throw createAbortError();

  await ensureLocalModelLoaded(language, onModelProgress);
  if (signal?.aborted) throw createAbortError();

  const sentences = splitIntoSafeSentences(text, language === 'hi' ? 180 : 240);
  if (sentences.length === 0) {
    throw new Error('Cannot synthesize an empty passage.');
  }

  const pcmChunks: Int16Array[] = [];
  let sampleRate = language === 'hi' ? 16000 : 24000;
  const speed = computeLocalSpeed(pace, directionStyle, expressiveMode);
  const kokoroVoice = KOKORO_VOICE_MAP[voiceId] ?? 'af_heart';

  for (let i = 0; i < sentences.length; i++) {
    if (signal?.aborted) throw createAbortError();
    const sentence = sentences[i];

    if (language === 'en') {
      if (!kokoroInstance) throw new Error('Kokoro-82M local model is not initialized.');
      const out = await kokoroInstance.generate(sentence, {
        voice: kokoroVoice,
        speed,
      });
      sampleRate = out.sampling_rate || 24000;
      pcmChunks.push(float32ToInt16Pcm(out.audio));
    } else {
      if (!mmsHindiPipeline) throw new Error('MMS Hindi local model is not initialized.');
      const out = await mmsHindiPipeline(sentence);
      sampleRate = out.sampling_rate || 16000;
      pcmChunks.push(float32ToInt16Pcm(out.audio));
    }

    // Subtle natural breath between sentences inside a beat
    if (i < sentences.length - 1) {
      pcmChunks.push(new Int16Array(Math.round(sampleRate * 0.14)));
    }
  }

  return {
    pcm: concatInt16Arrays(pcmChunks),
    sampleRate,
  };
}

export async function synthesizeVoicePreviewLocally(
  voiceId: VoiceId,
  language: LanguageCode,
  onModelProgress?: (percent: number, message: string) => void
): Promise<Blob> {
  const sampleText =
    language === 'hi'
      ? 'शाम की हल्की बारिश में पुरानी डायरी के पन्ने खुद-ब-खुद बोल उठे।'
      : 'As evening rain settled along the quiet harbor, the old lighthouse keeper turned the final page and smiled.';

  const { pcm, sampleRate } = await synthesizeBeatLocally({
    text: sampleText,
    directionStyle: 'Warm, intimate, lifelike storytelling',
    voiceId,
    language,
    pace: 'natural',
    expressiveMode: true,
    onModelProgress,
  });

  const polished = polishBeatPcmBrowser(pcm, sampleRate);
  return encodeInt16ToMp3Blob(polished, sampleRate, 128);
}
