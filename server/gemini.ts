import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  LanguageCode,
  LanguageMode,
  PacePreset,
  StoryAnalysis,
  StoryBeat,
  VoiceId,
} from '../src/types/audiobook.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Never retry daily quota exhaustion — fail fast so we don't stall or waste calls
      const isDailyQuota =
        msg.includes('PerDay') ||
        msg.includes('GenerateRequestsPerDay') ||
        msg.includes('FreeTier');
      const isTransient =
        !isDailyQuota &&
        (msg.includes('429') ||
          msg.includes('503') ||
          msg.includes('500') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('ECONNRESET') ||
          msg.includes('fetch failed') ||
          msg.includes('ETIMEDOUT'));
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 700 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

/**
 * Deterministically splits any Hindi or English manuscript into natural narratable
 * passages along paragraph and sentence boundaries so 100% of the author's words
 * are preserved without ever exceeding per-beat TTS limits.
 */
export function splitScriptIntoPassages(rawScript: string, maxChars = 1050): string[] {
  const normalized = rawScript.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const passages: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      // Combine short adjacent paragraphs to keep TTS calls efficient and cadence natural
      if (
        passages.length > 0 &&
        passages[passages.length - 1].length + para.length + 2 <= Math.min(680, maxChars)
      ) {
        passages[passages.length - 1] = `${passages[passages.length - 1]}\n\n${para}`;
      } else {
        passages.push(para);
      }
      continue;
    }

    // Split long paragraphs by English (. ! ?) or Hindi Devanagari (। ॥) sentence endings
    const sentences = para
      .split(/(?<=[.!?।॥]["”’')\]]*)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let current = '';
    for (const sentence of sentences) {
      if (sentence.length > maxChars) {
        if (current) {
          passages.push(current);
          current = '';
        }
        // Hard-split extremely long run-on sentences at word boundaries
        const words = sentence.split(/\s+/);
        let chunk = '';
        for (const word of words) {
          if (chunk && chunk.length + word.length + 1 > maxChars) {
            passages.push(chunk);
            chunk = word;
          } else {
            chunk = chunk ? `${chunk} ${word}` : word;
          }
        }
        if (chunk) passages.push(chunk);
      } else if (current && current.length + sentence.length + 1 > maxChars) {
        passages.push(current);
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) {
      passages.push(current);
    }
  }

  return passages;
}

export interface AnalyzeStoryParams {
  script: string;
  title?: string;
  language: LanguageCode;
  languageMode: LanguageMode;
  pace: PacePreset;
  expressiveMode: boolean;
}

export async function analyzeStoryScript(params: AnalyzeStoryParams): Promise<StoryAnalysis> {
  const ai = getAiClient();
  const { script, title, language, languageMode, pace, expressiveMode } = params;

  const passages = splitScriptIntoPassages(script, 1050);
  if (passages.length === 0) {
    throw new Error('Please provide text in your script before generating.');
  }

  const targetLanguageName = language === 'hi' ? 'Hindi (Devanagari script)' : 'English';
  const defaultStyle =
    language === 'hi'
      ? 'Warm, deeply expressive native Hindi audiobook narrator with lifelike storytelling cadence'
      : 'Warm, deeply expressive English audiobook narrator with lifelike storytelling cadence';

  // If languageMode === 'adapt', translate/adapt passages in safe batches so nothing is ever lost
  let finalSpokenPassages = [...passages];
  if (languageMode === 'adapt') {
    const batchSize = 6;
    const adapted: string[] = [];
    for (let start = 0; start < passages.length; start += batchSize) {
      const batch = passages.slice(start, start + batchSize);
      const numberedBatch = batch.map((p, idx) => `[${idx + 1}] ${p}`).join('\n\n');
      const runTranslate = async (model: string) =>
        withRetry(
          () =>
            ai.models.generateContent({
              model,
              contents: `Translate and literary-adapt each numbered passage into natural, evocative spoken ${targetLanguageName}. Preserve 100% of the story details, dialogue, and emotion. Return exactly ${batch.length} items in order.\n\n${numberedBatch}`,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    passages: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['passages'],
                },
              },
            }),
          2
        );

      try {
        let transRes;
        try {
          transRes = await runTranslate('gemini-4-hydrogen');
        } catch {
          transRes = await runTranslate('gemini-3.1-flash-lite');
        }
        const parsedTrans = JSON.parse((transRes.text ?? '{}').trim()) as {
          passages?: string[];
        };
        const outList = Array.isArray(parsedTrans.passages) ? parsedTrans.passages : [];
        for (let j = 0; j < batch.length; j++) {
          const translatedText =
            typeof outList[j] === 'string' && outList[j].trim().length > 0
              ? outList[j].trim()
              : batch[j];
          adapted.push(translatedText);
        }
      } catch (err) {
        console.warn('[analyzeStoryScript] batch adaptation fallback:', err);
        adapted.push(...batch);
      }
    }
    finalSpokenPassages = adapted;
  }

  // Ask Gemini Story Director for narrative comprehension + per-passage acting directions
  // (without asking it to echo back the entire script text, preventing truncation on long chapters)
  const numberedPassages = finalSpokenPassages
    .map((p, idx) => `[${idx + 1}] ${p}`)
    .join('\n\n');

  const paceDescription =
    pace === 'relaxed'
      ? 'unhurried, contemplative, lingering on evocative imagery'
      : pace === 'brisk'
        ? 'crisp, forward-moving, engaging momentum'
        : 'natural, well-paced human audiobook rhythm';

  const expressiveInstruction = expressiveMode
    ? 'Craft vivid, specific voice-acting directions in directionStyle for each passage (vocal warmth, hushed suspense, rising tension, tender smile, dialogue shading, dramatic weight) so the narrator truly performs the story with emotion.'
    : 'Keep directionStyle calm, steady, clear, and consistent for relaxed everyday listening.';

  const systemInstruction = `You are an award-winning audiobook director fluent in English and Hindi storytelling.
Read all ${finalSpokenPassages.length} numbered passages of the manuscript to understand its narrative arc, subtext, character emotions, and pacing.
Target narration language: ${targetLanguageName}.
Baseline pace: ${paceDescription}.
${expressiveInstruction}
Return exactly ${finalSpokenPassages.length} entries in beatDirections matching passages [1] through [${finalSpokenPassages.length}] in order.`;

  const userPrompt = `${title?.trim() ? `Working Title: ${title.trim()}\n\n` : ''}Numbered manuscript passages:\n---\n${numberedPassages}\n---`;

  let parsed: {
    inferredTitle?: string;
    genre?: string;
    toneSummary?: string;
    emotionalArc?: string;
    narratorBrief?: string;
    beatDirections?: Array<{
      sceneTitle?: string;
      emotion?: string;
      pacing?: string;
      directionStyle?: string;
      pauseAfterMs?: number;
    }>;
  } = {};

  const runDirection = async (model: string) =>
    withRetry(
      () =>
        ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                inferredTitle: {
                  type: Type.STRING,
                  description: 'Clean literary title for this audiobook (preserve working title if provided).',
                },
                genre: {
                  type: Type.STRING,
                  description: 'Short genre label, e.g. Literary Fiction, Hindi Story, Mystery, Essay.',
                },
                toneSummary: {
                  type: Type.STRING,
                  description: 'One concise sentence capturing the overall vocal mood.',
                },
                emotionalArc: {
                  type: Type.STRING,
                  description: '2 concise sentences describing how the emotion evolves from opening to close.',
                },
                narratorBrief: {
                  type: Type.STRING,
                  description: 'Core storytelling persona across the recording.',
                },
                beatDirections: {
                  type: Type.ARRAY,
                  description: `Ordered acting directions for passages 1 to ${finalSpokenPassages.length}.`,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneTitle: {
                        type: Type.STRING,
                        description: 'Short 2-5 word evocative beat label.',
                      },
                      emotion: {
                        type: Type.STRING,
                        description: 'Primary emotion, e.g. Quiet Wonder, Rising Tension, Tender Nostalgia.',
                      },
                      pacing: {
                        type: Type.STRING,
                        description: 'One of: relaxed, natural, brisk',
                      },
                      directionStyle: {
                        type: Type.STRING,
                        description: 'Concrete English voice acting direction for the TTS narrator.',
                      },
                      pauseAfterMs: {
                        type: Type.INTEGER,
                        description: 'Natural silence pause in milliseconds after this passage (300 to 1200).',
                      },
                    },
                    required: ['sceneTitle', 'emotion', 'pacing', 'directionStyle', 'pauseAfterMs'],
                  },
                },
              },
              required: [
                'inferredTitle',
                'genre',
                'toneSummary',
                'emotionalArc',
                'narratorBrief',
                'beatDirections',
              ],
            },
          },
        }),
      2
    );

  try {
    let response;
    try {
      response = await runDirection('gemini-4-hydrogen');
    } catch {
      response = await runDirection('gemini-3.1-flash-lite');
    }

    const rawText = (response.text ?? '').trim();
    if (rawText) {
      parsed = JSON.parse(rawText);
    }
  } catch (err) {
    // Graceful fallback: never block narration if story analysis JSON hits an unexpected error
    console.warn('[analyzeStoryScript] direction fallback used:', err);
  }

  const dirs = Array.isArray(parsed.beatDirections) ? parsed.beatDirections : [];

  const beats: StoryBeat[] = finalSpokenPassages.map((spokenText, idx) => {
    const d = dirs[idx] ?? {};
    const pacingNorm: PacePreset =
      d.pacing === 'relaxed' || d.pacing === 'brisk' ? d.pacing : pace;
    return {
      id: `beat-${idx + 1}`,
      index: idx,
      sceneTitle: (d.sceneTitle || `Part ${idx + 1}`).trim(),
      emotion: (d.emotion || (expressiveMode ? 'Expressive & Story-Aware' : 'Warm & Steady')).trim(),
      pacing: pacingNorm,
      directionStyle: (d.directionStyle || defaultStyle).trim(),
      spokenText,
      pauseAfterMs: Math.max(250, Math.min(1300, Number(d.pauseAfterMs) || 550)),
    };
  });

  return {
    inferredTitle: (title?.trim() || parsed.inferredTitle || 'Untitled Audiobook').trim(),
    genre: (parsed.genre || (language === 'hi' ? 'Hindi Narration' : 'Literary Narration')).trim(),
    toneSummary: (parsed.toneSummary || 'Natural, story-aware human narration.').trim(),
    emotionalArc: (
      parsed.emotionalArc || 'Follows the natural emotional progression of your manuscript.'
    ).trim(),
    narratorBrief: (parsed.narratorBrief || defaultStyle).trim(),
    beats,
  };
}

function sanitizeForTts(raw: string): string {
  return raw
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type GeminiTtsModelId = 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';

export interface SynthesizeBeatParams {
  text: string;
  directionStyle: string;
  voiceId: VoiceId;
  language: LanguageCode;
  pace: PacePreset;
  expressiveMode: boolean;
  geminiModel?: GeminiTtsModelId;
}

export async function synthesizeBeatWav(params: SynthesizeBeatParams): Promise<Buffer> {
  const ai = getAiClient();
  const { text, directionStyle, voiceId, language, pace, expressiveMode, geminiModel } = params;

  const cleanText = sanitizeForTts(text);
  if (!cleanText) {
    throw new Error('Cannot synthesize an empty passage.');
  }

  const langHint =
    language === 'hi'
      ? 'Speak in authentic, natural Indian Hindi pronunciation with lifelike literary warmth and clear Devanagari diction.'
      : 'Speak in natural, lifelike English audiobook narration with crisp articulation and emotional resonance.';

  const paceHint =
    pace === 'relaxed'
      ? 'Unrushed, measured storytelling pace.'
      : pace === 'brisk'
        ? 'Crisp, lively, engaging pace.'
        : 'Balanced, natural human audiobook pace.';

  const fullStyle = expressiveMode
    ? `${directionStyle}. ${langHint} ${paceHint}`
    : `Clear, warm, steady audiobook narrator. ${langHint} ${paceHint}`;

  const ttsModel: GeminiTtsModelId =
    geminiModel === 'gemini-3.8-flash-tts'
      ? 'gemini-3.8-flash-tts'
      : 'gemini-3.8-flash-lite-tts';

  const runTts = async (spoken: string, style: string): Promise<string | undefined> => {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: ttsModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: spoken,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voiceId,
              },
            },
          },
        },
      })
    );
    return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  };

  const primaryAudio = await runTts(cleanText, fullStyle);
  if (primaryAudio) {
    return Buffer.from(primaryAudio, 'base64');
  }

  // If no audio part returned on expressive prompt, retry once with simplified clean text/style
  const strippedText = cleanText.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || cleanText;
  const fallbackStyle = `${langHint} ${paceHint}`;
  const retryAudio = await runTts(strippedText, fallbackStyle);
  if (!retryAudio) {
    throw new Error('The voice engine did not return audio for this passage. Please try again.');
  }

  return Buffer.from(retryAudio, 'base64');
}

export async function synthesizeVoicePreviewWav(
  voiceId: VoiceId,
  language: LanguageCode,
  geminiModel?: GeminiTtsModelId
): Promise<Buffer> {
  const sampleText =
    language === 'hi'
      ? 'शाम की हल्की बारिश में जब खिड़की पर बूंदें ठहर गईं, तो पुरानी डायरी के पन्ने खुद-ब-खुद बोल उठे।'
      : 'As evening rain settled along the quiet harbor, the old lighthouse keeper turned the final page and smiled.';

  const style =
    language === 'hi'
      ? 'Warm, intimate, lifelike Hindi audiobook narrator with gentle emotion and poetic clarity'
      : 'Warm, intimate, lifelike English audiobook narrator with subtle emotional depth and velvet resonance';

  return synthesizeBeatWav({
    text: sampleText,
    directionStyle: style,
    voiceId,
    language,
    pace: 'natural',
    expressiveMode: true,
    geminiModel,
  });
}
