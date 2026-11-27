import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  decodeMp3ToPcm,
  encodePcmToMp3,
  ensureMonoPcm,
  extractPcmFromWav,
  masterSegments,
} from './server/audio.ts';
import { extractDocumentText } from './server/documentParser.ts';
import {
  synthesizeEdgeBeatMp3,
  synthesizeEdgeVoicePreviewMp3,
} from './server/edgeTts.ts';
import {
  analyzeStoryScript,
  synthesizeBeatWav,
  synthesizeVoicePreviewWav,
} from './server/gemini.ts';
import type {
  GenerationOptions,
  LanguageCode,
  LanguageMode,
  PacePreset,
  StoryAnalysis,
  StoryBeat,
  TtsModelId,
  VoiceId,
} from './src/types/audiobook.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ServerTtsModelId = 'edge-neural' | 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';

const VALID_VOICES = new Set<VoiceId>(['Kore', 'Charon', 'Fenrir', 'Zephyr', 'Puck']);
const VALID_LANGS = new Set<LanguageCode>(['en', 'hi']);
const VALID_PACES = new Set<PacePreset>(['relaxed', 'natural', 'brisk']);
const VALID_LANG_MODES = new Set<LanguageMode>(['original', 'adapt']);
const VALID_SERVER_TTS_MODELS = new Set<ServerTtsModelId>([
  'edge-neural',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
]);

interface CachedAudioEntry {
  mp3Buffer: Buffer;
  filename: string;
  createdAt: number;
}

interface PendingSession {
  createdAt: number;
  sampleRate: number;
  segments: Map<number, { pcm: Int16Array; pauseAfterMs: number }>;
}

// Bounded in-memory caches for instant MP3 downloads, active beat sessions, and voice demos
const renderedAudiobooks = new Map<string, CachedAudioEntry>();
const pendingSessions = new Map<string, PendingSession>();
const voicePreviewCache = new Map<string, Buffer>();
const MAX_CACHED_AUDIOBOOKS = 60;
const SESSION_TTL_MS = 20 * 60 * 1000;

function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [id, session] of pendingSessions.entries()) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      pendingSessions.delete(id);
    }
  }
}

function storeRenderedAudio(id: string, mp3Buffer: Buffer, title: string, customFilename?: string) {
  if (renderedAudiobooks.size >= MAX_CACHED_AUDIOBOOKS) {
    const oldestKey = renderedAudiobooks.keys().next().value;
    if (oldestKey) renderedAudiobooks.delete(oldestKey);
  }
  const safeBase =
    (customFilename ? customFilename.replace(/\.mp3$/i, '') : title)
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'katha_audiobook';
  renderedAudiobooks.set(id, {
    mp3Buffer,
    filename: `${safeBase}.mp3`,
    createdAt: Date.now(),
  });
}

function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return 'API key validation failed. Please check your Gemini API key in Settings > Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Gemini API daily quota reached on the Free Tier. Switch Voice Engine to "Neural Studio (Free · Unlimited)" for unlimited narration, or use a billing-enabled API key.';
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'The voice engine is experiencing a brief demand spike. Please click Generate again in a few seconds.';
  }
  if (raw.includes('GEMINI_API_KEY')) {
    return raw;
  }
  return raw || 'An unexpected error occurred during narration.';
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Document text extraction for .pdf, .docx, .txt, and .md script imports (up to 20 MB)
  app.post(
    '/api/document/extract',
    express.raw({ type: '*/*', limit: '21mb' }),
    async (req, res) => {
      try {
        const rawHeader = req.headers['x-filename'];
        const encodedName = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader || 'manuscript.txt';
        let filename = 'manuscript.txt';
        try {
          filename = decodeURIComponent(encodedName);
        } catch {
          filename = encodedName;
        }
        const safeFilename = path.basename(filename).slice(0, 180) || 'manuscript.txt';
        const fileBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

        if (fileBuffer.length === 0) {
          return res.status(400).json({ error: 'No file data received. Please select a file.' });
        }
        if (fileBuffer.length > 20 * 1024 * 1024) {
          return res
            .status(413)
            .json({ error: 'File exceeds the 20 MB import limit. Please split or compress it.' });
        }

        const extracted = await extractDocumentText(fileBuffer, safeFilename);
        return res.json({
          filename: safeFilename,
          ...extracted,
        });
      } catch (err) {
        console.error('[api/document/extract] error:', err);
        const msg =
          err instanceof Error ? err.message : 'Could not extract text from the uploaded file.';
        return res.status(400).json({ error: msg });
      }
    }
  );

  // Step 1: Analyze manuscript into emotional beats (guarantees 100% of user's script is included)
  app.post('/api/story/analyze', async (req, res) => {
    try {
      const body = req.body as Partial<GenerationOptions>;
      const script = typeof body.script === 'string' ? body.script.trim() : '';
      if (script.length < 3) {
        return res
          .status(400)
          .json({ error: 'Please paste or type your script before generating.' });
      }
      if (script.length > 25000) {
        return res.status(400).json({
          error: 'Scripts up to 25,000 characters are supported per chapter.',
        });
      }

      const language: LanguageCode = VALID_LANGS.has(body.language as LanguageCode)
        ? (body.language as LanguageCode)
        : 'en';
      const languageMode: LanguageMode = VALID_LANG_MODES.has(body.languageMode as LanguageMode)
        ? (body.languageMode as LanguageMode)
        : 'original';
      const pace: PacePreset = VALID_PACES.has(body.pace as PacePreset)
        ? (body.pace as PacePreset)
        : 'natural';
      const expressiveMode = body.expressiveMode !== false;

      const analysis = await analyzeStoryScript({
        script,
        title: typeof body.title === 'string' ? body.title : undefined,
        language,
        languageMode,
        pace,
        expressiveMode,
      });

      return res.json({ analysis });
    } catch (err) {
      console.error('[api/story/analyze] error:', err);
      return res.status(500).json({ error: formatFriendlyError(err) });
    }
  });

  // Step 2: Synthesize a single scene beat (short ~2-5s request, immune to proxy timeouts)
  app.post('/api/audiobook/beat', async (req, res) => {
    try {
      cleanupExpiredSessions();
      const {
        sessionId,
        beatIndex,
        text,
        directionStyle,
        voiceId,
        ttsModel,
        language,
        pace,
        expressiveMode,
        pauseAfterMs,
      } = req.body as {
        sessionId?: string;
        beatIndex?: number;
        text?: string;
        directionStyle?: string;
        voiceId?: VoiceId;
        ttsModel?: TtsModelId;
        language?: LanguageCode;
        pace?: PacePreset;
        expressiveMode?: boolean;
        pauseAfterMs?: number;
      };

      if (!sessionId || typeof beatIndex !== 'number' || beatIndex < 0) {
        return res.status(400).json({ error: 'Invalid recording session parameters.' });
      }
      const spoken = typeof text === 'string' ? text.trim() : '';
      if (!spoken) {
        return res.status(400).json({ error: 'Beat passage text is empty.' });
      }

      const safeVoice: VoiceId = VALID_VOICES.has(voiceId as VoiceId)
        ? (voiceId as VoiceId)
        : 'Kore';
      const safeModel: ServerTtsModelId = VALID_SERVER_TTS_MODELS.has(
        ttsModel as ServerTtsModelId
      )
        ? (ttsModel as ServerTtsModelId)
        : 'edge-neural';
      const safeLang: LanguageCode = VALID_LANGS.has(language as LanguageCode)
        ? (language as LanguageCode)
        : 'en';
      const safePace: PacePreset = VALID_PACES.has(pace as PacePreset)
        ? (pace as PacePreset)
        : 'natural';
      const safeDirection =
        typeof directionStyle === 'string' && directionStyle.trim()
          ? directionStyle.trim()
          : 'Warm, lifelike audiobook narrator';

      let parsed;
      if (safeModel === 'edge-neural') {
        const edgeMp3 = await synthesizeEdgeBeatMp3({
          text: spoken,
          directionStyle: safeDirection,
          voiceId: safeVoice,
          language: safeLang,
          pace: safePace,
          expressiveMode: expressiveMode !== false,
        });
        parsed = await decodeMp3ToPcm(edgeMp3, 24000);
      } else {
        const wavBuffer = await synthesizeBeatWav({
          text: spoken,
          directionStyle: safeDirection,
          voiceId: safeVoice,
          language: safeLang,
          pace: safePace,
          expressiveMode: expressiveMode !== false,
          geminiModel: safeModel,
        });
        parsed = extractPcmFromWav(wavBuffer);
      }

      const sampleRate = parsed.sampleRate || 24000;
      const monoPcm = ensureMonoPcm(parsed.pcm, parsed.channels);

      let session = pendingSessions.get(sessionId);
      if (!session) {
        session = {
          createdAt: Date.now(),
          sampleRate,
          segments: new Map(),
        };
        pendingSessions.set(sessionId, session);
      }
      session.sampleRate = sampleRate;
      session.segments.set(beatIndex, {
        pcm: monoPcm,
        pauseAfterMs: Math.max(200, Math.min(1500, Number(pauseAfterMs) || 550)),
      });

      const durationSec = Number((monoPcm.length / sampleRate).toFixed(2));
      return res.json({ ok: true, beatIndex, durationSec });
    } catch (err) {
      console.error('[api/audiobook/beat] error:', err);
      return res.status(500).json({ error: formatFriendlyError(err) });
    }
  });

  // Cancel / cleanup an in-progress recording session immediately
  app.post('/api/audiobook/cancel', (req, res) => {
    const { sessionId } = req.body as { sessionId?: string };
    if (sessionId && pendingSessions.has(sessionId)) {
      pendingSessions.delete(sessionId);
    }
    return res.json({ ok: true });
  });

  // Step 3: Master all synthesized beats into a single 128 kbps MP3 and return metadata + download URL
  app.post('/api/audiobook/master', async (req, res) => {
    try {
      const { sessionId, title, filename, language, voiceId, storyAnalysis } = req.body as {
        sessionId?: string;
        title?: string;
        filename?: string;
        language?: LanguageCode;
        voiceId?: VoiceId;
        storyAnalysis?: StoryAnalysis;
      };

      if (!sessionId || !storyAnalysis || !Array.isArray(storyAnalysis.beats)) {
        return res.status(400).json({ error: 'Missing recording session or story analysis.' });
      }

      const session = pendingSessions.get(sessionId);
      if (!session || session.segments.size === 0) {
        return res.status(404).json({
          error: 'Recording session expired or has no audio segments. Please generate again.',
        });
      }

      const orderedIndices = Array.from(session.segments.keys()).sort((a, b) => a - b);
      const pcmSegments = orderedIndices.map((idx) => session.segments.get(idx)!);

      const mastered = masterSegments(pcmSegments, session.sampleRate, 140);
      const bitrateKbps = 128;
      const mp3Buffer = encodePcmToMp3(mastered.fullPcm, session.sampleRate, bitrateKbps);

      pendingSessions.delete(sessionId);

      const finalTitle =
        title?.trim() || storyAnalysis.inferredTitle || 'Untitled Audiobook';
      const safeLang: LanguageCode = VALID_LANGS.has(language as LanguageCode)
        ? (language as LanguageCode)
        : 'en';
      const safeVoice: VoiceId = VALID_VOICES.has(voiceId as VoiceId)
        ? (voiceId as VoiceId)
        : 'Kore';

      const audiobookId = crypto.randomUUID();
      storeRenderedAudio(audiobookId, mp3Buffer, finalTitle, filename);

      const timedBeats: StoryBeat[] = storyAnalysis.beats.map((beat, idx) => ({
        ...beat,
        startTimeSec: mastered.timings[idx]?.startTimeSec ?? 0,
        endTimeSec: mastered.timings[idx]?.endTimeSec ?? mastered.durationSec,
      }));

      const finalAnalysis: StoryAnalysis = {
        ...storyAnalysis,
        inferredTitle: finalTitle,
        beats: timedBeats,
      };

      return res.json({
        audiobookId,
        title: finalTitle,
        language: safeLang,
        voiceId: safeVoice,
        durationSec: mastered.durationSec,
        fileSizeBytes: mp3Buffer.length,
        bitrateKbps,
        waveform: mastered.waveform,
        beats: timedBeats,
        storyAnalysis: finalAnalysis,
        downloadUrl: `/api/audio/${audiobookId}`,
      });
    } catch (err) {
      console.error('[api/audiobook/master] error:', err);
      return res.status(500).json({ error: formatFriendlyError(err) });
    }
  });

  // Audition a voice demo in English or Hindi for the selected TTS model (returns MP3 bytes)
  app.post('/api/tts/preview', async (req, res) => {
    try {
      const { voiceId, language, ttsModel } = req.body as {
        voiceId?: VoiceId;
        language?: LanguageCode;
        ttsModel?: TtsModelId;
      };
      const safeVoice: VoiceId = VALID_VOICES.has(voiceId as VoiceId)
        ? (voiceId as VoiceId)
        : 'Kore';
      const safeLang: LanguageCode = VALID_LANGS.has(language as LanguageCode)
        ? (language as LanguageCode)
        : 'en';
      const safeModel: ServerTtsModelId = VALID_SERVER_TTS_MODELS.has(
        ttsModel as ServerTtsModelId
      )
        ? (ttsModel as ServerTtsModelId)
        : 'edge-neural';

      const cacheKey = `${safeModel}:${safeVoice}:${safeLang}`;
      let mp3Buffer = voicePreviewCache.get(cacheKey);

      if (!mp3Buffer) {
        if (safeModel === 'edge-neural') {
          mp3Buffer = await synthesizeEdgeVoicePreviewMp3(safeVoice, safeLang);
        } else {
          const wavBuffer = await synthesizeVoicePreviewWav(safeVoice, safeLang, safeModel);
          const parsed = extractPcmFromWav(wavBuffer);
          const mono = ensureMonoPcm(parsed.pcm, parsed.channels);
          mp3Buffer = encodePcmToMp3(mono, parsed.sampleRate, 128);
        }
        voicePreviewCache.set(cacheKey, mp3Buffer);
      }

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', mp3Buffer.length.toString());
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.send(mp3Buffer);
    } catch (err) {
      console.error('[api/tts/preview] error:', err);
      return res.status(500).json({ error: formatFriendlyError(err) });
    }
  });

  // Direct MP3 streaming / download route
  app.get('/api/audio/:id', (req, res) => {
    const entry = renderedAudiobooks.get(req.params.id);
    if (!entry) {
      return res.status(404).json({
        error: 'Audio file expired from server cache. Download from your local Library instead.',
      });
    }
    const encodedFilename = encodeURIComponent(entry.filename);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', entry.mp3Buffer.length.toString());
    if (req.query.download === '1') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="audiobook.mp3"; filename*=UTF-8''${encodedFilename}`
      );
    }
    return res.send(entry.mp3Buffer);
  });

  // Dev Vite middleware vs Production static dist
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build artifacts not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Katha Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
