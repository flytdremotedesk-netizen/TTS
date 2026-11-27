import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { LanguageCode, PacePreset, VoiceId } from '../src/types/audiobook.ts';

interface EdgeVoiceMapping {
  edgeVoice: string;
  baseRatePct: number;
  basePitchHz: number;
}

/**
 * Maps each Indian-named Katha Studio narrator persona to the highest-quality
 * neural voice available for Hindi and English, with subtle timbre tuning.
 *
 * Personas:
 * - Kore   -> Ananya (Warm Alto)
 * - Charon -> Kabir  (Deep Baritone)
 * - Zephyr -> Meera  (Clear Mezzo)
 * - Fenrir -> Vikram (Commanding Tenor)
 * - Puck   -> Rohan  (Expressive Light)
 */
const EDGE_VOICE_MAP: Record<LanguageCode, Record<VoiceId, EdgeVoiceMapping>> = {
  hi: {
    Kore: { edgeVoice: 'hi-IN-SwaraNeural', baseRatePct: -3, basePitchHz: 0 },
    Charon: { edgeVoice: 'hi-IN-MadhurNeural', baseRatePct: -6, basePitchHz: -4 },
    Zephyr: { edgeVoice: 'en-US-AvaMultilingualNeural', baseRatePct: -2, basePitchHz: 0 },
    Fenrir: { edgeVoice: 'en-US-AndrewMultilingualNeural', baseRatePct: -1, basePitchHz: -2 },
    Puck: { edgeVoice: 'hi-IN-MadhurNeural', baseRatePct: 4, basePitchHz: 4 },
  },
  en: {
    Kore: { edgeVoice: 'en-IN-NeerjaExpressiveNeural', baseRatePct: -2, basePitchHz: 0 },
    Charon: { edgeVoice: 'en-IN-PrabhatNeural', baseRatePct: -5, basePitchHz: -3 },
    Zephyr: { edgeVoice: 'en-US-AvaMultilingualNeural', baseRatePct: -2, basePitchHz: 0 },
    Fenrir: { edgeVoice: 'en-US-AndrewMultilingualNeural', baseRatePct: 0, basePitchHz: -2 },
    Puck: { edgeVoice: 'en-US-BrianMultilingualNeural', baseRatePct: 3, basePitchHz: 2 },
  },
};

function sanitizeForEdgeTts(raw: string): string {
  return raw
    .replace(/[*_`#<>]+/g, '')
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Translates story-aware emotion & voice acting direction into natural, subtle
 * rate and pitch prosody adjustments so the free unlimited neural engine
 * responds dynamically to emotional shifts across scenes.
 */
function computeEmotionalProsody(
  baseRatePct: number,
  basePitchHz: number,
  pace: PacePreset,
  directionStyle: string,
  expressiveMode: boolean
): { rate: string; pitch: string } {
  let rateDelta = pace === 'relaxed' ? -8 : pace === 'brisk' ? 9 : 0;
  let pitchDelta = 0;

  if (expressiveMode && directionStyle) {
    const lower = directionStyle.toLowerCase();

    if (
      /whisper|hush|quiet|soft|tender|nostalg|melanchol|sorrow|sad|grief|intimate|gentle|contemplat|calm|peace|reflect/.test(
        lower
      )
    ) {
      rateDelta -= 5;
      pitchDelta -= 2;
    } else if (
      /suspense|tense|tension|urgent|danger|fear|anxious|thrill|dramatic|sharp|storm|intense|mystery|eerie/.test(
        lower
      )
    ) {
      rateDelta += 4;
      pitchDelta -= 2;
    } else if (
      /joy|warmth|smile|bright|lively|cheer|playful|excited|triumph|wonder|delight|humour|humor|comic/.test(
        lower
      )
    ) {
      rateDelta += 4;
      pitchDelta += 2;
    }
  }

  const finalRate = Math.max(-20, Math.min(22, Math.round(baseRatePct + rateDelta)));
  const finalPitch = Math.max(-7, Math.min(7, Math.round(basePitchHz + pitchDelta)));

  return {
    rate: `${finalRate >= 0 ? '+' : ''}${finalRate}%`,
    pitch: `${finalPitch >= 0 ? '+' : ''}${finalPitch}Hz`,
  };
}

async function synthesizeEdgeMp3Once(
  text: string,
  edgeVoice: string,
  prosody: { rate: string; pitch: string }
): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, prosody);
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const result = Buffer.concat(chunks);
    if (result.length === 0) {
      throw new Error('Neural TTS returned an empty audio stream.');
    }
    return result;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore socket close errors
    }
  }
}

export interface SynthesizeEdgeBeatParams {
  text: string;
  directionStyle: string;
  voiceId: VoiceId;
  language: LanguageCode;
  pace: PacePreset;
  expressiveMode: boolean;
}

export async function synthesizeEdgeBeatMp3(params: SynthesizeEdgeBeatParams): Promise<Buffer> {
  const cleanText = sanitizeForEdgeTts(params.text);
  if (!cleanText) {
    throw new Error('Cannot synthesize an empty passage.');
  }

  const mapping = EDGE_VOICE_MAP[params.language]?.[params.voiceId] ?? EDGE_VOICE_MAP.en.Kore;
  const prosody = computeEmotionalProsody(
    mapping.baseRatePct,
    mapping.basePitchHz,
    params.pace,
    params.directionStyle,
    params.expressiveMode
  );

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await synthesizeEdgeMp3Once(cleanText, mapping.edgeVoice, prosody);
    } catch (err) {
      lastError = err;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
      }
    }
  }

  // Fallback to primary native voice if a multilingual voice ever had a transient issue
  const fallbackVoice = params.language === 'hi' ? 'hi-IN-SwaraNeural' : 'en-IN-NeerjaNeural';
  if (mapping.edgeVoice !== fallbackVoice) {
    return synthesizeEdgeMp3Once(cleanText, fallbackVoice, { rate: '+0%', pitch: '+0Hz' });
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Neural Studio voice synthesis failed. Please try again.');
}

export async function synthesizeEdgeVoicePreviewMp3(
  voiceId: VoiceId,
  language: LanguageCode
): Promise<Buffer> {
  const sampleText =
    language === 'hi'
      ? 'शाम की हल्की बारिश में जब खिड़की पर बूंदें ठहर गईं, तो पुरानी डायरी के पन्ने खुद-ब-खुद बोल उठे।'
      : 'As evening rain settled along the quiet harbor, the old lighthouse keeper turned the final page and smiled.';

  return synthesizeEdgeBeatMp3({
    text: sampleText,
    directionStyle: 'Warm, intimate, lifelike storytelling with gentle emotion',
    voiceId,
    language,
    pace: 'natural',
    expressiveMode: true,
  });
}
