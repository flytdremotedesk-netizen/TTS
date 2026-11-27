import type { LanguageCode, PacePreset, TtsModelId, VoiceId } from '../types/audiobook';

export interface TtsModelOption {
  id: TtsModelId;
  label: string;
  shortLabel: string;
  tierNote: string;
  description: string;
}

export const TTS_MODEL_OPTIONS: TtsModelOption[] = [
  {
    id: 'edge-neural',
    label: 'Neural Studio (Free · Unlimited · Cloud)',
    shortLabel: 'Neural Studio',
    tierNote: 'Free · Unlimited · Instant Hindi & Indian English',
    description:
      'Natural Hindi & Indian English neural voices with dynamic story-aware pacing and pitch shading. Zero download, no daily cap.',
  },
  {
    id: 'local-gpu',
    label: 'Local PC GPU / On-Device (Kokoro-82M + MMS Hindi)',
    shortLabel: 'Local GPU',
    tierNote: 'Downloads to PC · Runs on your GPU/CPU · Unlimited',
    description:
      'Downloads open-weight neural models (~86 MB EN / ~36 MB HI) to browser cache and synthesizes 100% locally using your PC GPU (WebGPU) or CPU.',
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    label: 'Gemini 3.8 Flash Lite TTS',
    shortLabel: 'Gemini Flash Lite',
    tierNote: 'Expressive AI · Fast',
    description:
      'Expressive Gemini voice acting with natural scene direction and fast throughput.',
  },
  {
    id: 'gemini-3.8-flash-tts',
    label: 'Gemini 3.8 Flash TTS (Pro Expressive)',
    shortLabel: 'Gemini Flash Pro',
    tierNote: 'Cinematic acting · API quota applies',
    description:
      'Deepest cinematic emotion and dialogue nuance from Gemini (recommended with a billing-enabled API key).',
  },
];

export function getTtsModelOption(modelId?: TtsModelId): TtsModelOption {
  return TTS_MODEL_OPTIONS.find((m) => m.id === modelId) ?? TTS_MODEL_OPTIONS[0];
}

export interface VoiceProfile {
  id: VoiceId;
  name: string;
  register: string;
  character: string;
  bestFor: string;
}

export const VOICE_PROFILES: VoiceProfile[] = [
  {
    id: 'Kore',
    name: 'Ananya',
    register: 'Warm Alto',
    character: 'Lyrical, empathetic, and intimate with tender emotional shading.',
    bestFor: 'Literary fiction, Hindi stories, memoirs',
  },
  {
    id: 'Charon',
    name: 'Kabir',
    register: 'Deep Baritone',
    character: 'Measured, resonant, and grounded with quiet authority.',
    bestFor: 'Mysteries, historical epics, essays',
  },
  {
    id: 'Zephyr',
    name: 'Meera',
    register: 'Clear Mezzo',
    character: 'Natural, conversational, and crisp with subtle warmth.',
    bestFor: 'Contemporary prose, biographies, journals',
  },
  {
    id: 'Fenrir',
    name: 'Vikram',
    register: 'Commanding Tenor',
    character: 'Bold, dramatic, and textured with strong narrative momentum.',
    bestFor: 'Thrillers, mythology, high-stakes drama',
  },
  {
    id: 'Puck',
    name: 'Rohan',
    register: 'Expressive Light',
    character: 'Agile, bright, and animated with lively dialogue timing.',
    bestFor: 'Folklore, character comedy, short fables',
  },
];

export function getVoiceDisplayName(voiceId: VoiceId): string {
  return VOICE_PROFILES.find((v) => v.id === voiceId)?.name ?? voiceId;
}

export interface CoverArtOption {
  id: string;
  label: string;
  url: string;
  accentBg: string;
}

export const COVER_ART_OPTIONS: CoverArtOption[] = [
  {
    id: 'monsoon',
    label: 'Monsoon Veranda',
    url: '/src/assets/images/cover_monsoon_story_1795707917913.jpg',
    accentBg: 'from-slate-800 to-amber-950',
  },
  {
    id: 'lighthouse',
    label: 'Coastal Fog',
    url: '/src/assets/images/cover_midnight_chronicle_1795707917679.jpg',
    accentBg: 'from-slate-900 to-slate-700',
  },
  {
    id: 'courtyard',
    label: 'Quiet Courtyard',
    url: '/src/assets/images/cover_quiet_horizon_1795707918301.jpg',
    accentBg: 'from-stone-700 to-stone-500',
  },
];

export interface SampleManuscript {
  id: string;
  title: string;
  language: LanguageCode;
  suggestedVoice: VoiceId;
  suggestedPace: PacePreset;
  coverArtId: string;
  blurb: string;
  script: string;
}

export const SAMPLE_MANUSCRIPTS: SampleManuscript[] = [
  {
    id: 'hindi-monsoon',
    title: 'बारिश की वो आखिरी चिट्ठी',
    language: 'hi',
    suggestedVoice: 'Kore',
    suggestedPace: 'natural',
    coverArtId: 'monsoon',
    blurb: 'Hindi literary fiction · nostalgia to quiet revelation',
    script: `जुलाई की उस शाम शहर पर बादल ऐसे झुके थे, मानो किसी पुरानी बात का बोझ लिए हों। बरामदे की लकड़ी की खिड़की पर बारिश की बूंदें धीमी लय में दस्तक दे रही थीं, और नीचे गली के पीले लैंप भीगे पत्थरों पर पिघले सोने की तरह चमक रहे थे।

दादी के संदूक को खोलते हुए अमन के हाथ अचानक थम गए। नीले कपड़े में लिपटी एक पुरानी डायरी के भीतर, पीले पड़ चुके कागज़ का एक मुड़ा हुआ लिफ़ाफ़ा था। उस पर तारीख़ थी—सोलह अगस्त, उन्नीस सौ बानवे।

अमन ने धीरे से लिफ़ाफ़ा खोला। पहली ही पंक्ति पढ़ते ही कमरे का सन्नाटा जैसे गहरा गया। "अगर तुम यह चिट्ठी कभी पढ़ो," कागज़ पर काँपती स्याही में लिखा था, "तो समझ लेना कि मैं नाराज़ होकर नहीं गया था—बस तुम्हारी आँखों में आँसू देखने की हिम्मत मुझमें नहीं थी।"

बाहर बिजली हल्की सी कौंधी। अमन खिड़की के पास आकर खड़ा हो गया। बरसों से जो सवाल उसके सीने में भारी पत्थर की तरह रखा था, आज बारिश की उस ठंडी हवा के साथ चुपचाप पिघलने लगा था। उसने गहरी साँस ली, मुस्कुराया, और डायरी को सीने से लगा लिया।`,
  },
  {
    id: 'english-lighthouse',
    title: 'The Lantern Keeper of Cape Grey',
    language: 'en',
    suggestedVoice: 'Charon',
    suggestedPace: 'natural',
    coverArtId: 'lighthouse',
    blurb: 'English coastal mystery · calm dusk to rising suspense',
    script: `For thirty-two winters, Thomas had climbed the ninety-six iron steps of Cape Grey before the sea turned violet. Every evening followed the same quiet ritual: polish the brass lens, trim the wick, and listen to the Atlantic press its cold shoulder against the cliff.

Tonight, however, the fog arrived early—thick, silver, and strangely silent. Halfway up the spiral stairwell, Thomas stopped. Someone was already standing on the lantern gallery above him. He could hear the steady click of a pocket watch echoing down the stone shaft.

"Who's up there?" Thomas called out, his voice sharper than he intended. No answer came back—only the sudden sweep of the great beam igniting five minutes ahead of schedule, slicing through the mist toward a dark wooden schooner drifting dangerously close to the reef.

By the time he reached the top, the gallery was empty. On the iron rail rested a wet brass compass, still warm to the touch, its needle pointing steadily toward the open harbor.`,
  },
  {
    id: 'english-essay',
    title: 'Notes on Slowing Down',
    language: 'en',
    suggestedVoice: 'Zephyr',
    suggestedPace: 'relaxed',
    coverArtId: 'courtyard',
    blurb: 'Reflective prose · contemplative, unhurried cadence',
    script: `We rarely notice the exact afternoon when a season turns. We only step into the courtyard one morning, cup of tea warming our palms, and realize the sunlight has shifted two inches across the limestone steps.

Most of our days are spent hurrying between deadlines as though urgency were a measure of meaning. Yet every memory we actually keep was forged in an unhurried moment—a long train ride through quiet fields, a conversation that outlasted the candles on the table, or a chapter read aloud while the house slept.

To listen well is to reclaim that unhurried space. Close your eyes for a breath, let the noise of the afternoon recede, and allow the story to arrive at its own human pace.`,
  },
];

export const SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

export interface SleepTimerOption {
  label: string;
  minutes: number | 'end' | null;
}

export const SLEEP_TIMER_OPTIONS: SleepTimerOption[] = [
  { label: 'Off', minutes: null },
  { label: '5 min', minutes: 5 },
  { label: '15 min', minutes: 15 },
  { label: '30 min', minutes: 30 },
  { label: 'End of track', minutes: 'end' },
];

export function getCoverUrlById(id?: string): string {
  return COVER_ART_OPTIONS.find((c) => c.id === id)?.url ?? COVER_ART_OPTIONS[0].url;
}
