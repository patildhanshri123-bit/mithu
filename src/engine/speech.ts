import { APP_CONFIG, getVoiceDefaultsForLang, MITHU_VOICE_BY_LANG } from '../config';
import rawPronunciationMap from '../data/pronunciation.json';
import { loadSettings } from './storage';
import type { NativeLanguageCode } from './types';

export type SpeakSource = 'audio-file' | 'browser-voice' | 'none';

export interface SpeakOptions {
  lineId?: string;
  audio?: string;
  rate?: number;
  rateMultiplier?: number;
  pitch?: number;
  voiceURI?: string;
  replace?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onMouthOpen?: (value: number) => void;
  onNoVoice?: () => void;
}

export interface SpeakResult {
  noVoiceAvailable: boolean;
  cancelled: boolean;
  voiceUsed: string | null;
  source: SpeakSource;
}

export interface SpeakLogEntry {
  id: number;
  timestamp: string;
  text: string;
  language: string;
  source: SpeakSource;
  voiceUsed: string;
  status: 'queued' | 'speaking' | 'finished' | 'no-voice' | 'cancelled' | 'error';
  pitch: number;
  rate: number;
}

export interface RecognitionLogEntry {
  id: number;
  timestamp: string;
  event: string;
  detail?: string;
}

export interface CommandLogEntry {
  id: number;
  timestamp: string;
  rawTranscript: string;
  language: string;
  matchedCommandId: string | null;
  score: number;
  matchedPhrase: string | null;
}

export interface SpeechDiagnosticsSnapshot {
  apiAvailable: 'SpeechRecognition' | 'webkitSpeechRecognition' | 'none';
  inIframe: boolean;
  currentLang: string;
  isListening: boolean;
  isSpeaking: boolean;
  defaultEnglishVoice: string;
  defaultMarathiVoice: string;
  defaultHindiVoice: string;
  logs: RecognitionLogEntry[];
  speakLogs: SpeakLogEntry[];
  commandLogs: CommandLogEntry[];
}

export interface SpeechUIListener {
  onStart?: () => void;
  onMouthOpen?: (value: number) => void;
  onEnd?: () => void;
  onNoVoice?: (text: string) => void;
}

interface SpeechPreferences {
  rateByLang: Record<NativeLanguageCode, number>;
  pitchByLang: Record<NativeLanguageCode, number>;
  selectedVoices: Partial<Record<NativeLanguageCode, string>>;
}

export interface ConfigureSpeechPatch {
  rate?: number;
  pitch?: number;
  rateByLang?: Partial<Record<NativeLanguageCode, number>>;
  pitchByLang?: Partial<Record<NativeLanguageCode, number>>;
  selectedVoices?: Partial<Record<NativeLanguageCode, string>>;
}

const PRONUNCIATION_MAP = rawPronunciationMap as Record<
  NativeLanguageCode,
  Record<string, string>
>;

const initialSettings = typeof window !== 'undefined' ? loadSettings() : null;
let speechPrefs: SpeechPreferences = {
  rateByLang: initialSettings?.speechSpeedByLang
    ? { ...initialSettings.speechSpeedByLang }
    : {
        en: MITHU_VOICE_BY_LANG.en.rate,
        mr: MITHU_VOICE_BY_LANG.mr.rate,
        hi: MITHU_VOICE_BY_LANG.hi.rate,
      },
  pitchByLang: initialSettings?.voicePitchByLang
    ? { ...initialSettings.voicePitchByLang }
    : {
        en: MITHU_VOICE_BY_LANG.en.pitch,
        mr: MITHU_VOICE_BY_LANG.mr.pitch,
        hi: MITHU_VOICE_BY_LANG.hi.pitch,
      },
  selectedVoices: initialSettings?.selectedVoices ?? {},
};

export function configureSpeechPreferences(patch: ConfigureSpeechPatch): void {
  const nextRateByLang = { ...speechPrefs.rateByLang, ...(patch.rateByLang ?? {}) };
  const nextPitchByLang = { ...speechPrefs.pitchByLang, ...(patch.pitchByLang ?? {}) };

  if (typeof patch.rate === 'number' && !patch.rateByLang) {
    nextRateByLang.en = patch.rate;
  }
  if (typeof patch.pitch === 'number' && !patch.pitchByLang) {
    nextPitchByLang.en = patch.pitch;
  }

  speechPrefs = {
    rateByLang: nextRateByLang,
    pitchByLang: nextPitchByLang,
    selectedVoices: patch.selectedVoices
      ? { ...patch.selectedVoices }
      : speechPrefs.selectedVoices,
  };
}

let activeMouthTimer: number | null = null;
let activeAudioStop: (() => void) | null = null;
let speechGeneration = 0;
let speechQueueTail: Promise<void> = Promise.resolve();
let activeSpeakCount = 0;
let uiListener: SpeechUIListener | null = null;

export function registerSpeechUIListener(listener: SpeechUIListener | null): void {
  uiListener = listener;
}

// Enforce strictly ONE active recognition session at a time
let currentActiveSession: ActiveRecognitionSession | null = null;
let logSeq = 0;
let speakLogSeq = 0;
let commandLogSeq = 0;
const MAX_LOGS = 60;
const MAX_SPEAK_LOGS = 40;
const MAX_COMMAND_LOGS = 40;

const diagnosticsState: SpeechDiagnosticsSnapshot = {
  apiAvailable: 'none',
  inIframe: false,
  currentLang: 'en-IN',
  isListening: false,
  isSpeaking: false,
  defaultEnglishVoice: 'checking...',
  defaultMarathiVoice: 'checking...',
  defaultHindiVoice: 'checking...',
  logs: [],
  speakLogs: [],
  commandLogs: [],
};
const diagnosticsListeners = new Set<(snap: SpeechDiagnosticsSnapshot) => void>();
const voicesListeners = new Set<(voices: SpeechSynthesisVoice[]) => void>();
let voicesListenerAttached = false;

export function normalizeSpeechLocale(language: string): string {
  const lower = language.trim().toLowerCase();
  if (lower === 'en' || lower.startsWith('en-in')) return 'en-IN';
  if (lower.startsWith('en')) return language;
  if (lower === 'mr' || lower.startsWith('mr-in')) return 'mr-IN';
  if (lower === 'hi' || lower.startsWith('hi-in')) return 'hi-IN';
  return language || 'en-IN';
}

export function getBaseLangCode(language: string): NativeLanguageCode {
  const lower = language.trim().toLowerCase();
  if (lower.startsWith('mr')) return 'mr';
  if (lower.startsWith('hi')) return 'hi';
  return 'en';
}

export function mapNativeLangToSpeechLocale(code: NativeLanguageCode): string {
  if (code === 'mr') return 'mr-IN';
  if (code === 'hi') return 'hi-IN';
  return 'en-IN';
}

// ---------------------------------------------------------------------------
// Audio-first loading, Web Audio AnalyserNode mouth sync, and preloading
// ---------------------------------------------------------------------------

let sharedAudioContext: AudioContext | null = null;
const rawAudioBytesCache = new Map<string, ArrayBuffer>();
const decodedAudioCache = new Map<string, AudioBuffer>();
const missingAudioCache = new Map<string, number>();
const MISSING_CACHE_TTL_MS = 15_000;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioContext = new Ctor();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function normalizeAudioUrl(
  rawAudio?: string,
  lineId?: string,
  language?: string
): string | null {
  const candidate = rawAudio?.trim();
  if (candidate) {
    if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
      return candidate;
    }
    let cleaned = candidate.startsWith('/') ? candidate : `/${candidate}`;
    if (cleaned.startsWith('/public/')) {
      cleaned = cleaned.slice('/public'.length);
    }
    return cleaned;
  }
  if (lineId && language) {
    const base = getBaseLangCode(language);
    return `/audio/${base}/${lineId}.mp3`;
  }
  return null;
}

function looksLikeHtmlOrTextFallback(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 64) return true;
  const view = new Uint8Array(buf, 0, Math.min(32, buf.byteLength));
  let i = 0;
  while (i < view.length && (view[i] === 0x20 || view[i] === 0x09 || view[i] === 0x0a || view[i] === 0x0d)) {
    i += 1;
  }
  // HTML/XML SPA fallback starts with '<'
  if (i < view.length && view[i] === 0x3c) {
    return true;
  }
  return false;
}

async function fetchValidAudioBytes(
  url: string,
  forceRefresh = false
): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;

  if (!forceRefresh) {
    const cachedBytes = rawAudioBytesCache.get(url);
    if (cachedBytes) return cachedBytes;

    const missingTs = missingAudioCache.get(url);
    if (missingTs && Date.now() - missingTs < MISSING_CACHE_TTL_MS) {
      return null;
    }
  } else {
    rawAudioBytesCache.delete(url);
    decodedAudioCache.delete(url);
    missingAudioCache.delete(url);
  }

  try {
    const res = await fetch(url, {
      cache: forceRefresh ? 'no-cache' : 'default',
    });
    if (!res.ok) {
      missingAudioCache.set(url, Date.now());
      return null;
    }
    // Critical guard against Vite SPA fallback returning 200 OK with index.html
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.includes('text/html') ||
      contentType.includes('application/javascript') ||
      contentType.includes('text/javascript') ||
      contentType.includes('application/json')
    ) {
      missingAudioCache.set(url, Date.now());
      return null;
    }

    const buf = await res.arrayBuffer();
    if (looksLikeHtmlOrTextFallback(buf)) {
      missingAudioCache.set(url, Date.now());
      return null;
    }

    rawAudioBytesCache.set(url, buf);
    missingAudioCache.delete(url);
    return buf;
  } catch {
    missingAudioCache.set(url, Date.now());
    return null;
  }
}

async function loadDecodedAudioBuffer(url: string): Promise<AudioBuffer | null> {
  const existing = decodedAudioCache.get(url);
  if (existing) return existing;

  const bytes = await fetchValidAudioBytes(url);
  if (!bytes) return null;

  const ctx = getSharedAudioContext();
  if (!ctx) return null;

  try {
    // Pass a copy because decodeAudioData detaches the ArrayBuffer in some browsers
    const decoded = await ctx.decodeAudioData(bytes.slice(0));
    decodedAudioCache.set(url, decoded);
    return decoded;
  } catch {
    rawAudioBytesCache.delete(url);
    missingAudioCache.set(url, Date.now());
    return null;
  }
}

export async function checkAudioFileExists(
  rawAudioOrUrl: string,
  forceRefresh = false
): Promise<boolean> {
  const url = normalizeAudioUrl(rawAudioOrUrl);
  if (!url) return false;
  if (!forceRefresh && decodedAudioCache.has(url)) return true;
  const bytes = await fetchValidAudioBytes(url, forceRefresh);
  return bytes !== null;
}

export function preloadAudioLines(
  items: Array<{ lineId?: string; audio?: string; language: string }>
): void {
  if (typeof window === 'undefined') return;
  const seen = new Set<string>();
  let queued = 0;

  for (const item of items) {
    if (queued >= 2) break;
    const url = normalizeAudioUrl(item.audio, item.lineId, item.language);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    queued += 1;

    if (decodedAudioCache.has(url)) continue;
    void fetchValidAudioBytes(url).then((bytes) => {
      if (!bytes) return;
      const ctx = getSharedAudioContext();
      if (ctx && ctx.state === 'running' && !decodedAudioCache.has(url)) {
        void ctx
          .decodeAudioData(bytes.slice(0))
          .then((decoded) => {
            decodedAudioCache.set(url, decoded);
          })
          .catch(() => {});
      }
    });
  }
}

function playDecodedAudioBuffer(
  buffer: AudioBuffer,
  playbackRate: number,
  generation: number,
  emitMouth: (val: number) => void
): Promise<'finished' | 'cancelled' | 'error'> {
  return new Promise((resolve) => {
    if (generation !== speechGeneration) {
      resolve('cancelled');
      return;
    }

    const ctx = getSharedAudioContext();
    if (!ctx) {
      resolve('error');
      return;
    }

    let settled = false;
    let rafId = 0;
    let safetyTimer: number | null = null;
    let source: AudioBufferSourceNode | null = null;

    const cleanup = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      activeAudioStop = null;
      try {
        source?.disconnect();
      } catch {
        // ignore
      }
      emitMouth(0);
    };

    const finish = (status: 'finished' | 'cancelled' | 'error') => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(status);
    };

    const startPlayback = async () => {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        if (generation !== speechGeneration) {
          finish('cancelled');
          return;
        }

        source = ctx.createBufferSource();
        source.buffer = buffer;
        const safeRate = Math.min(1.5, Math.max(0.6, playbackRate));
        source.playbackRate.value = safeRate;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;

        source.connect(analyser);
        analyser.connect(ctx.destination);

        const timeData = new Uint8Array(analyser.frequencyBinCount);
        let smoothedMouth = 0;

        const sampleLoudness = () => {
          if (settled || generation !== speechGeneration) {
            return;
          }
          analyser.getByteTimeDomainData(timeData);
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const norm = (timeData[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / timeData.length);
          const rawMouth = rms < 0.015 ? 0 : Math.min(100, Math.round(rms * 420));
          smoothedMouth = Math.round(smoothedMouth * 0.35 + rawMouth * 0.65);
          emitMouth(smoothedMouth);
          rafId = window.requestAnimationFrame(sampleLoudness);
        };

        activeAudioStop = () => {
          try {
            source?.stop();
          } catch {
            // ignore
          }
          finish('cancelled');
        };

        source.onended = () => {
          finish(generation === speechGeneration ? 'finished' : 'cancelled');
        };

        const expectedMs = Math.ceil((buffer.duration / safeRate) * 1000);
        safetyTimer = window.setTimeout(() => {
          try {
            source?.stop();
          } catch {
            // ignore
          }
          finish(generation === speechGeneration ? 'finished' : 'cancelled');
        }, expectedMs + 1800);

        source.start(0);
        rafId = window.requestAnimationFrame(sampleLoudness);
      } catch {
        finish('error');
      }
    };

    void startPlayback();
  });
}

// ---------------------------------------------------------------------------
// Pronunciation normalization (TTS only — never shown on screen)
// ---------------------------------------------------------------------------

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyPronunciationMap(text: string, language: string): string {
  const base = getBaseLangCode(language);
  const map = PRONUNCIATION_MAP[base];
  if (!map) return text;

  const entries = Object.entries(map).sort((a, b) => b[0].length - a[0].length);
  let output = text;

  for (const [word, replacement] of entries) {
    if (!word) continue;
    const escaped = escapeRegExp(word);
    const flags = base === 'en' ? 'giu' : 'gu';
    const regex = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, flags);
    output = output.replace(regex, replacement);
  }

  return output;
}

// ---------------------------------------------------------------------------
// Female voice selection (prioritizing Aarohi / Swara / Google Marathi & Hindi)
// ---------------------------------------------------------------------------

const MALE_NAME_MARKERS = [
  'male',
  'man',
  'boy',
  'ravi',
  'hemant',
  'prabhat',
  'madhur',
  'aarav',
  'kabir',
  'david',
  'mark',
  'george',
  'daniel',
  'alex',
  'fred',
  'thomas',
  'oliver',
  'ryan',
  'guy',
  'james',
  'john',
  'paul',
  'richard',
  'rishi',
  'kunal',
  'mohan',
];

const FEMALE_NAME_MARKERS = [
  'heera',
  'neerja',
  'veena',
  'lekha',
  'aditi',
  'raveena',
  'kalpana',
  'swara',
  'aarohi',
  'sapna',
  'ananya',
  'priya',
  'kanya',
  'female',
  'woman',
  'girl',
  'samantha',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'aria',
  'jenny',
  'zira',
  'sonia',
  'libby',
  'natasha',
];

function containsWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(text);
}

export function isClearlyMaleVoice(voice: SpeechSynthesisVoice): boolean {
  const lower = voice.name.toLowerCase();
  const withoutFemale = lower.replace(/\bfemale\b/g, '');
  return MALE_NAME_MARKERS.some((marker) => containsWord(withoutFemale, marker));
}

export function isPreferredFemaleVoice(voice: SpeechSynthesisVoice): boolean {
  if (isClearlyMaleVoice(voice)) return false;
  const lower = voice.name.toLowerCase();
  if (FEMALE_NAME_MARKERS.some((marker) => containsWord(lower, marker) || lower.includes(marker))) {
    return true;
  }
  if (
    lower.includes('google') &&
    (lower.includes('india') ||
      lower.includes('हिन्दी') ||
      lower.includes('मराठी') ||
      lower.includes('hindi') ||
      lower.includes('marathi'))
  ) {
    return true;
  }
  return false;
}

function isGoogleMarathiVoice(voice: SpeechSynthesisVoice): boolean {
  const nameLower = voice.name.toLowerCase();
  const langLower = voice.lang.toLowerCase();
  return (
    nameLower.includes('google') &&
    (nameLower.includes('marathi') ||
      nameLower.includes('मराठी') ||
      langLower.startsWith('mr'))
  );
}

function isGoogleHindiVoice(voice: SpeechSynthesisVoice): boolean {
  const nameLower = voice.name.toLowerCase();
  const langLower = voice.lang.toLowerCase();
  return (
    nameLower.includes('google') &&
    (nameLower.includes('hindi') ||
      nameLower.includes('हिन्दी') ||
      langLower.startsWith('hi'))
  );
}

function rankVoiceCandidate(voice: SpeechSynthesisVoice, desiredLang: string): number {
  const vLang = voice.lang.toLowerCase();
  const desired = desiredLang.toLowerCase();
  const desiredBase = desired.split('-')[0];
  const female = isPreferredFemaleVoice(voice);
  const male = isClearlyMaleVoice(voice);
  const nameLower = voice.name.toLowerCase();

  let score = 0;
  if (vLang === desired) score += 100;
  else if (vLang.startsWith(desiredBase)) score += 50;

  if (desiredBase === 'mr') {
    if (nameLower.includes('aarohi')) score += 120;
    else if (isGoogleMarathiVoice(voice)) score += 90;
  } else if (desiredBase === 'hi') {
    if (nameLower.includes('swara')) score += 120;
    else if (isGoogleHindiVoice(voice)) score += 90;
  }

  if (female) score += 40;
  else if (!male) score += 20;
  else score -= 50;

  if (nameLower.includes('google') && nameLower.includes('india')) score += 10;
  else if (nameLower.includes('google')) score += 6;
  else if (nameLower.includes('natural')) score += 5;

  return score;
}

function pickBestMarathiVoice(mrVoices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!mrVoices.length) return null;
  // 1. "Aarohi" (Microsoft neural)
  const aarohi = mrVoices.find((v) => v.name.toLowerCase().includes('aarohi'));
  if (aarohi) return aarohi;
  // 2. "Google" Marathi
  const googleMr = mrVoices.find(isGoogleMarathiVoice);
  if (googleMr) return googleMr;
  // 3. Any other female mr voice
  const femaleMr = mrVoices.filter(isPreferredFemaleVoice);
  if (femaleMr.length) return femaleMr[0];
  // 4. Non-male mr voice
  const nonMaleMr = mrVoices.filter((v) => !isClearlyMaleVoice(v));
  if (nonMaleMr.length) return nonMaleMr[0];
  // 5. Any mr voice
  return mrVoices[0];
}

function pickBestHindiVoice(hiVoices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!hiVoices.length) return null;
  // 1. "Swara" (Microsoft neural)
  const swara = hiVoices.find((v) => v.name.toLowerCase().includes('swara'));
  if (swara) return swara;
  // 2. "Google" Hindi
  const googleHi = hiVoices.find(isGoogleHindiVoice);
  if (googleHi) return googleHi;
  // 3. Any other female hi voice
  const femaleHi = hiVoices.filter(isPreferredFemaleVoice);
  if (femaleHi.length) return femaleHi[0];
  // 4. Non-male hi voice
  const nonMaleHi = hiVoices.filter((v) => !isClearlyMaleVoice(v));
  if (nonMaleHi.length) return nonMaleHi[0];
  // 5. Any hi voice
  return hiVoices[0];
}

export function selectBestFemaleVoice(
  language: string,
  voicesInput?: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  if (!voicesInput && !isSpeechSynthesisSupported()) return null;
  const voices = voicesInput ?? window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const normalized = normalizeSpeechLocale(language).toLowerCase();
  const base = normalized.split('-')[0];

  if (base === 'en') {
    const enInVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en-in'));
    const otherEnVoices = voices.filter(
      (v) => v.lang.toLowerCase().startsWith('en') && !v.lang.toLowerCase().startsWith('en-in')
    );

    const femaleEnIn = enInVoices.filter(isPreferredFemaleVoice);
    if (femaleEnIn.length) {
      return [...femaleEnIn].sort(
        (a, b) => rankVoiceCandidate(b, 'en-IN') - rankVoiceCandidate(a, 'en-IN')
      )[0];
    }
    const nonMaleEnIn = enInVoices.filter((v) => !isClearlyMaleVoice(v));
    if (nonMaleEnIn.length) return nonMaleEnIn[0];

    const femaleOtherEn = otherEnVoices.filter(isPreferredFemaleVoice);
    if (femaleOtherEn.length) {
      return [...femaleOtherEn].sort(
        (a, b) => rankVoiceCandidate(b, 'en') - rankVoiceCandidate(a, 'en')
      )[0];
    }
    const nonMaleOtherEn = otherEnVoices.filter((v) => !isClearlyMaleVoice(v));
    if (nonMaleOtherEn.length) return nonMaleOtherEn[0];

    return enInVoices[0] ?? otherEnVoices[0] ?? null;
  }

  if (base === 'mr') {
    const mrVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('mr'));
    const bestMr = pickBestMarathiVoice(mrVoices);
    if (bestMr) return bestMr;

    // Fallback to Hindi voice when zero Marathi voices exist
    const hiVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
    return pickBestHindiVoice(hiVoices);
  }

  if (base === 'hi') {
    const hiVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
    return pickBestHindiVoice(hiVoices);
  }

  const exact = voices.filter((v) => v.lang.toLowerCase() === normalized);
  const prefix = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const pool = exact.length ? exact : prefix;
  const nonMale = pool.filter((v) => !isClearlyMaleVoice(v));
  return nonMale[0] ?? pool[0] ?? null;
}

export function getVoicesForLanguage(code: NativeLanguageCode): {
  voices: SpeechSynthesisVoice[];
  isFallbackToHindi: boolean;
} {
  if (!isSpeechSynthesisSupported()) return { voices: [], isFallbackToHindi: false };
  const all = window.speechSynthesis.getVoices();
  if (code === 'en') {
    const en = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
    en.sort((a, b) => rankVoiceCandidate(b, 'en-IN') - rankVoiceCandidate(a, 'en-IN'));
    return { voices: en, isFallbackToHindi: false };
  }
  if (code === 'hi') {
    const hi = all.filter((v) => v.lang.toLowerCase().startsWith('hi'));
    hi.sort((a, b) => rankVoiceCandidate(b, 'hi-IN') - rankVoiceCandidate(a, 'hi-IN'));
    return { voices: hi, isFallbackToHindi: false };
  }
  const mr = all.filter((v) => v.lang.toLowerCase().startsWith('mr'));
  if (mr.length > 0) {
    mr.sort((a, b) => rankVoiceCandidate(b, 'mr-IN') - rankVoiceCandidate(a, 'mr-IN'));
    return { voices: mr, isFallbackToHindi: false };
  }
  const hi = all.filter((v) => v.lang.toLowerCase().startsWith('hi'));
  hi.sort((a, b) => rankVoiceCandidate(b, 'hi-IN') - rankVoiceCandidate(a, 'hi-IN'));
  return { voices: hi, isFallbackToHindi: hi.length > 0 };
}

export function resolveVoiceForSpeech(
  language: string,
  overrideVoiceURI?: string
): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const base = getBaseLangCode(language);
  const chosenURI = overrideVoiceURI || speechPrefs.selectedVoices[base];
  if (chosenURI) {
    const exact = voices.find((v) => v.voiceURI === chosenURI);
    if (exact) return exact;
  }

  return selectBestFemaleVoice(language, voices);
}

export function getDefaultVoiceForLang(language: string): SpeechSynthesisVoice | null {
  return selectBestFemaleVoice(language);
}

function attachVoicesChangedListener(): void {
  if (voicesListenerAttached || !isSpeechSynthesisSupported()) return;
  voicesListenerAttached = true;
  const handleVoicesChanged = () => {
    const voices = window.speechSynthesis.getVoices();
    emitDiagnostics();
    voicesListeners.forEach((cb) => cb(voices));
  };
  try {
    window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged);
  } catch {
    window.speechSynthesis.onvoiceschanged = handleVoicesChanged;
  }
}

export function subscribeVoices(listener: (voices: SpeechSynthesisVoice[]) => void): () => void {
  attachVoicesChangedListener();
  voicesListeners.add(listener);
  if (isSpeechSynthesisSupported()) {
    listener(window.speechSynthesis.getVoices());
  }
  return () => {
    voicesListeners.delete(listener);
  };
}

export async function ensureVoicesLoaded(timeoutMs = 900): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return [];
  attachVoicesChangedListener();
  const current = window.speechSynthesis.getVoices();
  if (current.length > 0) return current;

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      unsub();
      resolve(window.speechSynthesis.getVoices());
    };
    const unsub = subscribeVoices((list) => {
      if (list.length > 0) {
        finish();
      }
    });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

function refreshStaticDiagnostics(): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  diagnosticsState.apiAvailable = win.SpeechRecognition
    ? 'SpeechRecognition'
    : win.webkitSpeechRecognition
      ? 'webkitSpeechRecognition'
      : 'none';
  try {
    diagnosticsState.inIframe = window.self !== window.top;
  } catch {
    diagnosticsState.inIframe = true;
  }

  const enV = resolveVoiceForSpeech('en-IN');
  const mrV = resolveVoiceForSpeech('mr-IN');
  const hiV = resolveVoiceForSpeech('hi-IN');
  diagnosticsState.defaultEnglishVoice = enV ? `${enV.name} (${enV.lang})` : 'none available';
  diagnosticsState.defaultMarathiVoice = mrV ? `${mrV.name} (${mrV.lang})` : 'none available';
  diagnosticsState.defaultHindiVoice = hiV ? `${hiV.name} (${hiV.lang})` : 'none available';
}

function emitDiagnostics(): void {
  refreshStaticDiagnostics();
  const snap: SpeechDiagnosticsSnapshot = {
    ...diagnosticsState,
    logs: [...diagnosticsState.logs],
    speakLogs: [...diagnosticsState.speakLogs],
    commandLogs: [...diagnosticsState.commandLogs],
  };
  diagnosticsListeners.forEach((cb) => cb(snap));
}

export function appendDiagnosticLog(event: string, detail?: string): void {
  logSeq += 1;
  const now = new Date();
  const timestamp = now.toTimeString().slice(0, 8);
  diagnosticsState.logs = [
    { id: logSeq, timestamp, event, detail },
    ...diagnosticsState.logs,
  ].slice(0, MAX_LOGS);
  emitDiagnostics();
}

export function appendCommandLog(
  entry: Omit<CommandLogEntry, 'id' | 'timestamp'>
): void {
  commandLogSeq += 1;
  const timestamp = new Date().toTimeString().slice(0, 8);
  diagnosticsState.commandLogs = [
    { id: commandLogSeq, timestamp, ...entry },
    ...diagnosticsState.commandLogs,
  ].slice(0, MAX_COMMAND_LOGS);
  emitDiagnostics();
}

function createSpeakLog(params: Omit<SpeakLogEntry, 'id' | 'timestamp'>): number {
  speakLogSeq += 1;
  const id = speakLogSeq;
  const timestamp = new Date().toTimeString().slice(0, 8);
  diagnosticsState.speakLogs = [
    { id, timestamp, ...params },
    ...diagnosticsState.speakLogs,
  ].slice(0, MAX_SPEAK_LOGS);
  emitDiagnostics();
  return id;
}

function updateSpeakLog(id: number, patch: Partial<SpeakLogEntry>): void {
  diagnosticsState.speakLogs = diagnosticsState.speakLogs.map((entry) =>
    entry.id === id ? { ...entry, ...patch } : entry
  );
  emitDiagnostics();
}

export function clearDiagnosticLogs(): void {
  diagnosticsState.logs = [];
  diagnosticsState.speakLogs = [];
  diagnosticsState.commandLogs = [];
  emitDiagnostics();
}

export function getDiagnosticsSnapshot(): SpeechDiagnosticsSnapshot {
  refreshStaticDiagnostics();
  return {
    ...diagnosticsState,
    logs: [...diagnosticsState.logs],
    speakLogs: [...diagnosticsState.speakLogs],
    commandLogs: [...diagnosticsState.commandLogs],
  };
}

export function subscribeDiagnostics(
  listener: (snap: SpeechDiagnosticsSnapshot) => void
): () => void {
  attachVoicesChangedListener();
  diagnosticsListeners.add(listener);
  listener(getDiagnosticsSnapshot());
  return () => {
    diagnosticsListeners.delete(listener);
  };
}

function clearMouthTimer(): void {
  if (activeMouthTimer !== null) {
    window.clearInterval(activeMouthTimer);
    activeMouthTimer = null;
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  speechGeneration += 1;
  activeSpeakCount = 0;
  clearMouthTimer();
  activeAudioStop?.();
  activeAudioStop = null;
  diagnosticsState.isSpeaking = false;
  diagnosticsState.speakLogs = diagnosticsState.speakLogs.map((entry) =>
    entry.status === 'speaking' || entry.status === 'queued'
      ? { ...entry, status: 'cancelled' }
      : entry
  );
  uiListener?.onMouthOpen?.(0);
  uiListener?.onEnd?.();
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
  emitDiagnostics();
}

export async function ensureSpeechSynthesisIdle(): Promise<void> {
  try {
    await speechQueueTail;
  } catch {
    // ignore
  }
  if (!isSpeechSynthesisSupported()) return;
  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      await new Promise((r) => window.setTimeout(r, 150));
    }
  } catch {
    // ignore
  }
}

export function hasVoiceForLang(langCode: string): boolean {
  return selectBestFemaleVoice(langCode) !== null;
}

export interface SpeechPhraseChunk {
  text: string;
  pauseAfterMs: number;
}

export function splitSpeechChunks(
  text: string,
  baseLang: NativeLanguageCode
): SpeechPhraseChunk[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // For Marathi & Hindi, split into short natural phrases at sentence AND clause punctuation
  if (baseLang === 'mr' || baseLang === 'hi') {
    const rawParts = trimmed
      .split(/(?<=[.!?।॥,;:—–])\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    if (rawParts.length <= 1) {
      return [{ text: trimmed, pauseAfterMs: 0 }];
    }

    return rawParts.map((part) => {
      const endsWithSentence = /[.!?।॥]$/.test(part);
      return {
        text: part,
        pauseAfterMs: endsWithSentence ? 190 : 115,
      };
    });
  }

  const sentenceParts = trimmed
    .split(/(?<=[.!?।॥])\s+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const parts = sentenceParts.length > 0 ? sentenceParts : [trimmed];
  return parts.map((part) => ({ text: part, pauseAfterMs: 180 }));
}

function speakSingleUtterance(
  chunk: string,
  lang: string,
  voice: SpeechSynthesisVoice,
  rate: number,
  pitch: number,
  generation: number
): Promise<'finished' | 'cancelled' | 'error'> {
  return new Promise((resolve) => {
    if (generation !== speechGeneration) {
      resolve('cancelled');
      return;
    }

    let settled = false;
    let safetyTimer: number | null = null;

    const done = (status: 'finished' | 'cancelled' | 'error') => {
      if (settled) return;
      settled = true;
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      resolve(status);
    };

    try {
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.voice = voice;
      utterance.lang = voice.lang || lang;
      utterance.rate = rate;
      utterance.pitch = pitch;

      utterance.onboundary = () => {
        if (generation !== speechGeneration) return;
        uiListener?.onMouthOpen?.(90);
      };

      utterance.onend = () => {
        done(generation === speechGeneration ? 'finished' : 'cancelled');
      };

      utterance.onerror = (event) => {
        if (generation !== speechGeneration) {
          done('cancelled');
          return;
        }
        const errCode = (event as unknown as { error?: string })?.error;
        if (errCode === 'canceled' || errCode === 'interrupted') {
          done('cancelled');
        } else {
          done('error');
        }
      };

      const maxDurationMs = Math.max(
        3800,
        Math.ceil((chunk.length * 145) / Math.max(0.6, rate)) + 2200
      );
      safetyTimer = window.setTimeout(() => {
        if (generation !== speechGeneration) {
          done('cancelled');
          return;
        }
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        done('finished');
      }, maxDurationMs);

      window.speechSynthesis.speak(utterance);
    } catch {
      done('error');
    }
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Central audio-first speech function for everything Mithu says.
 * 1. Tries pre-recorded audio file (explicit `audio` or `/audio/{lang}/{lineId}.mp3`)
 *    and drives Mithu's mouthOpen via Web Audio AnalyserNode loudness.
 * 2. Falls back transparently to browser TTS with per-language voice selection,
 *    per-language pitch/rate defaults (no 1.25 boost on mr/hi), phrase splitting,
 *    and hidden TTS pronunciation normalization.
 */
export function speak(
  text: string,
  language: string,
  options: SpeakOptions = {}
): Promise<SpeakResult> {
  const {
    lineId,
    audio,
    rate: overrideRate,
    rateMultiplier = 1,
    pitch: overridePitch,
    voiceURI,
    replace = false,
    onStart,
    onEnd,
    onMouthOpen,
    onNoVoice,
  } = options;

  if (replace) {
    stopSpeaking();
  }

  const myGeneration = speechGeneration;
  const normalizedLang = normalizeSpeechLocale(language);
  const baseLang = getBaseLangCode(normalizedLang);
  const langDefaults = getVoiceDefaultsForLang(baseLang);

  const basePitch = overridePitch ?? speechPrefs.pitchByLang[baseLang] ?? langDefaults.pitch;
  const baseRate = overrideRate ?? speechPrefs.rateByLang[baseLang] ?? langDefaults.rate;

  const effectivePitch = Math.min(1.6, Math.max(0.7, basePitch));
  const effectiveRate = Math.min(1.6, Math.max(0.5, baseRate * rateMultiplier));

  const trimmed = text.trim();
  if (!trimmed) {
    return Promise.resolve({
      noVoiceAvailable: false,
      cancelled: false,
      voiceUsed: null,
      source: 'none',
    });
  }

  const audioUrl = normalizeAudioUrl(audio, lineId, baseLang);

  const logId = createSpeakLog({
    text: trimmed,
    language: normalizedLang,
    source: 'browser-voice',
    voiceUsed: 'resolving...',
    status: 'queued',
    pitch: effectivePitch,
    rate: effectiveRate,
  });

  const runTask = async (): Promise<SpeakResult> => {
    if (myGeneration !== speechGeneration) {
      updateSpeakLog(logId, { status: 'cancelled', voiceUsed: 'cancelled' });
      return { noVoiceAvailable: false, cancelled: true, voiceUsed: null, source: 'none' };
    }

    const emitMouth = (val: number) => {
      onMouthOpen?.(val);
      uiListener?.onMouthOpen?.(val);
    };

    // 1. Audio-first attempt
    if (audioUrl) {
      const decodedBuffer = await loadDecodedAudioBuffer(audioUrl);
      if (myGeneration !== speechGeneration) {
        updateSpeakLog(logId, { status: 'cancelled', voiceUsed: 'cancelled' });
        return { noVoiceAvailable: false, cancelled: true, voiceUsed: null, source: 'none' };
      }
      if (decodedBuffer) {
        const audioRate = effectiveRate / Math.max(0.5, langDefaults.rate);
        activeSpeakCount += 1;
        diagnosticsState.isSpeaking = true;
        updateSpeakLog(logId, {
          source: 'audio-file',
          voiceUsed: audioUrl,
          status: 'speaking',
          pitch: 1.0,
          rate: audioRate,
        });

        onStart?.();
        uiListener?.onStart?.();

        const playStatus = await playDecodedAudioBuffer(
          decodedBuffer,
          audioRate,
          myGeneration,
          emitMouth
        );

        activeSpeakCount = Math.max(0, activeSpeakCount - 1);
        diagnosticsState.isSpeaking = activeSpeakCount > 0;

        if (playStatus === 'cancelled' || myGeneration !== speechGeneration) {
          updateSpeakLog(logId, { status: 'cancelled' });
          onEnd?.();
          uiListener?.onEnd?.();
          emitDiagnostics();
          return {
            noVoiceAvailable: false,
            cancelled: true,
            voiceUsed: audioUrl,
            source: 'audio-file',
          };
        }

        if (playStatus === 'finished') {
          updateSpeakLog(logId, { status: 'finished' });
          onEnd?.();
          uiListener?.onEnd?.();
          emitDiagnostics();
          await waitMs(120);
          return {
            noVoiceAvailable: false,
            cancelled: myGeneration !== speechGeneration,
            voiceUsed: audioUrl,
            source: 'audio-file',
          };
        }
        // If audio-file errored during playback, fall through cleanly to TTS fallback
      }
    }

    // 2. Browser TTS fallback
    await ensureVoicesLoaded();
    if (myGeneration !== speechGeneration) {
      updateSpeakLog(logId, { status: 'cancelled', voiceUsed: 'cancelled' });
      return { noVoiceAvailable: false, cancelled: true, voiceUsed: null, source: 'none' };
    }

    const voice = resolveVoiceForSpeech(normalizedLang, voiceURI);
    const voiceLabel = voice ? `${voice.name} (${voice.lang})` : 'none (temp caption)';

    activeSpeakCount += 1;
    diagnosticsState.isSpeaking = true;

    const startMouthAnimation = () => {
      let phase = 0;
      clearMouthTimer();
      activeMouthTimer = window.setInterval(() => {
        if (myGeneration !== speechGeneration) {
          clearMouthTimer();
          return;
        }
        phase += 1;
        const wave = [24, 82, 50, 92, 32, 72][phase % 6];
        emitMouth(wave);
      }, 125);
    };

    const stopMouthAnimation = () => {
      clearMouthTimer();
      emitMouth(0);
    };

    onStart?.();
    uiListener?.onStart?.();
    startMouthAnimation();

    if (!voice || !isSpeechSynthesisSupported()) {
      updateSpeakLog(logId, {
        source: 'none',
        voiceUsed: voiceLabel,
        status: 'no-voice',
      });
      onNoVoice?.();
      uiListener?.onNoVoice?.(trimmed);

      const estimatedMs = Math.min(4000, Math.max(1400, trimmed.length * 65));
      const stepMs = 130;
      const steps = Math.ceil(estimatedMs / stepMs);
      for (let i = 0; i < steps; i++) {
        if (myGeneration !== speechGeneration) {
          stopMouthAnimation();
          activeSpeakCount = Math.max(0, activeSpeakCount - 1);
          diagnosticsState.isSpeaking = activeSpeakCount > 0;
          updateSpeakLog(logId, { status: 'cancelled' });
          onEnd?.();
          uiListener?.onEnd?.();
          return {
            noVoiceAvailable: true,
            cancelled: true,
            voiceUsed: null,
            source: 'none',
          };
        }
        await waitMs(stepMs);
      }

      stopMouthAnimation();
      activeSpeakCount = Math.max(0, activeSpeakCount - 1);
      diagnosticsState.isSpeaking = activeSpeakCount > 0;
      onEnd?.();
      uiListener?.onEnd?.();
      emitDiagnostics();
      return {
        noVoiceAvailable: true,
        cancelled: false,
        voiceUsed: null,
        source: 'none',
      };
    }

    updateSpeakLog(logId, {
      source: 'browser-voice',
      voiceUsed: voiceLabel,
      status: 'speaking',
      pitch: effectivePitch,
      rate: effectiveRate,
    });

    // Split into phrases and apply hidden pronunciation fixes strictly for TTS
    const chunks = splitSpeechChunks(trimmed, baseLang);
    let finalStatus: 'finished' | 'cancelled' | 'error' = 'finished';

    for (let i = 0; i < chunks.length; i++) {
      if (myGeneration !== speechGeneration) {
        finalStatus = 'cancelled';
        break;
      }
      const ttsPhrase = applyPronunciationMap(chunks[i].text, baseLang);
      const chunkStatus = await speakSingleUtterance(
        ttsPhrase,
        normalizedLang,
        voice,
        effectiveRate,
        effectivePitch,
        myGeneration
      );
      if (chunkStatus === 'cancelled') {
        finalStatus = 'cancelled';
        break;
      }
      if (chunkStatus === 'error') {
        finalStatus = 'error';
        onNoVoice?.();
        uiListener?.onNoVoice?.(trimmed);
        await waitMs(Math.min(2500, Math.max(900, chunks[i].text.length * 55)));
        break;
      }
      if (i < chunks.length - 1 && myGeneration === speechGeneration) {
        emitMouth(0);
        await waitMs(chunks[i].pauseAfterMs);
      }
    }

    stopMouthAnimation();
    activeSpeakCount = Math.max(0, activeSpeakCount - 1);
    diagnosticsState.isSpeaking = activeSpeakCount > 0;

    if (finalStatus === 'cancelled' || myGeneration !== speechGeneration) {
      updateSpeakLog(logId, { status: 'cancelled' });
      onEnd?.();
      uiListener?.onEnd?.();
      emitDiagnostics();
      return {
        noVoiceAvailable: false,
        cancelled: true,
        voiceUsed: voiceLabel,
        source: 'browser-voice',
      };
    }

    updateSpeakLog(logId, { status: finalStatus === 'error' ? 'error' : 'finished' });
    onEnd?.();
    uiListener?.onEnd?.();
    emitDiagnostics();

    await waitMs(140);

    return {
      noVoiceAvailable: finalStatus === 'error',
      cancelled: myGeneration !== speechGeneration,
      voiceUsed: voiceLabel,
      source: 'browser-voice',
    };
  };

  const queuedPromise = speechQueueTail.then(runTask, runTask);
  speechQueueTail = queuedPromise.then(
    () => undefined,
    () => undefined
  );
  return queuedPromise;
}

// Explicit microphone permission warmup on first tap, releasing stream immediately
export async function warmupMicrophonePermission(): Promise<{
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    appendDiagnosticLog('getUserMedia', 'unsupported');
    return {
      ok: false,
      errorCode: 'unsupported',
      errorMessage: 'navigator.mediaDevices.getUserMedia unavailable',
    };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    appendDiagnosticLog('getUserMedia', 'granted (stream released)');
    return { ok: true };
  } catch (err) {
    const e = err as { name?: string; message?: string };
    const code = e?.name ?? 'error';
    const msg = e?.message ?? String(err);
    appendDiagnosticLog('getUserMedia_error', `${code}: ${msg}`);
    return { ok: false, errorCode: code, errorMessage: msg };
  }
}

export async function queryMicrophonePermissionState(): Promise<string> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return 'unknown';
    }
    const status = await navigator.permissions.query({
      name: 'microphone' as PermissionName,
    });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export async function startMicrophoneVolumeTest(
  onLevel: (level: number) => void
): Promise<{ ok: boolean; error?: string; stop: () => void }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      error: 'navigator.mediaDevices.getUserMedia is not supported in this browser.',
      stop: () => {},
    };
  }

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId = 0;

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioCtx = new AudioCtx();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const level = Math.min(100, Math.round(rms * 360));
      onLevel(level);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return {
      ok: true,
      stop: () => {
        if (rafId) window.cancelAnimationFrame(rafId);
        stream?.getTracks().forEach((t) => t.stop());
        if (audioCtx && audioCtx.state !== 'closed') {
          void audioCtx.close().catch(() => {});
        }
        onLevel(0);
      },
    };
  } catch (err) {
    const e = err as { name?: string; message?: string };
    stream?.getTracks().forEach((t) => t.stop());
    return {
      ok: false,
      error: `${e?.name ?? 'Error'}: ${e?.message ?? String(err)}`,
      stop: () => {},
    };
  }
}

// Speech Recognition (Web Speech API)
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export type RecognitionErrorReason =
  | 'unsupported'
  | 'not-allowed'
  | 'service-not-allowed'
  | 'audio-capture'
  | 'network'
  | 'no-speech'
  | 'aborted'
  | 'unknown';

export interface ListenCallbacks {
  lang?: string;
  initialSilenceTimeoutMs?: number;
  onInterim?: (transcript: string) => void;
  onFinal: (transcript: string, alternatives: string[], confidence: number) => void;
  onError: (reason: RecognitionErrorReason, rawError?: string) => void;
  onEnd?: () => void;
}

export interface ActiveRecognitionSession {
  stop: () => void;
  abort: () => void;
}

export function stopActiveRecognition(): void {
  if (currentActiveSession) {
    const sess = currentActiveSession;
    currentActiveSession = null;
    sess.abort();
  }
}

export function startListening(callbacks: ListenCallbacks): ActiveRecognitionSession | null {
  stopActiveRecognition();

  if (isSpeechSynthesisSupported()) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }

  const Ctor = getSpeechRecognitionConstructor();
  if (!Ctor) {
    appendDiagnosticLog('error', 'unsupported (no SpeechRecognition constructor)');
    callbacks.onError('unsupported', 'No SpeechRecognition API');
    return null;
  }

  const targetLang = callbacks.lang ?? 'en-IN';
  diagnosticsState.currentLang = targetLang;

  try {
    const recognition = new Ctor();
    recognition.lang = targetLang;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;

    const initialSilenceMs = callbacks.initialSilenceTimeoutMs ?? 8000;
    let deliveredFinal = false;
    let reportedError = false;
    let speechStarted = false;
    let latestInterim = '';
    let latestAlternatives: string[] = [];
    let latestConfidence = 0;
    let initialSilenceTimer: number | null = null;
    let pauseTimer: number | null = null;

    const clearTimers = () => {
      if (initialSilenceTimer !== null) {
        window.clearTimeout(initialSilenceTimer);
        initialSilenceTimer = null;
      }
      if (pauseTimer !== null) {
        window.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
    };

    initialSilenceTimer = window.setTimeout(() => {
      if (deliveredFinal || reportedError || speechStarted) return;
      reportedError = true;
      appendDiagnosticLog('error', `no-speech (8s initial silence timeout in ${targetLang})`);
      try {
        recognition.abort();
      } catch {
        // ignore
      }
      diagnosticsState.isListening = false;
      emitDiagnostics();
      callbacks.onError('no-speech', '8s initial silence');
    }, initialSilenceMs);

    const armPostSpeechPauseTimer = () => {
      if (pauseTimer !== null) {
        window.clearTimeout(pauseTimer);
      }
      pauseTimer = window.setTimeout(() => {
        if (deliveredFinal || reportedError) return;
        if (latestInterim.trim()) {
          deliveredFinal = true;
          clearTimers();
          try {
            recognition.stop();
          } catch {
            // ignore
          }
          diagnosticsState.isListening = false;
          emitDiagnostics();
          callbacks.onFinal(
            latestInterim.trim(),
            latestAlternatives.length ? latestAlternatives : [latestInterim.trim()],
            latestConfidence
          );
        }
      }, 4500);
    };

    recognition.onstart = () => {
      diagnosticsState.isListening = true;
      appendDiagnosticLog('start', `lang=${targetLang}`);
    };

    recognition.onaudiostart = () => {
      appendDiagnosticLog('audiostart');
    };

    recognition.onsoundstart = () => {
      appendDiagnosticLog('soundstart');
    };

    recognition.onspeechstart = () => {
      speechStarted = true;
      if (initialSilenceTimer !== null) {
        window.clearTimeout(initialSilenceTimer);
        initialSilenceTimer = null;
      }
      appendDiagnosticLog('speechstart');
    };

    recognition.onresult = (event) => {
      const len = event.results.length;
      if (len === 0) return;

      let fullTranscript = '';
      let isFinal = false;
      const altsSet = new Set<string>();
      let bestConf = 0;

      for (let i = 0; i < len; i++) {
        const res = event.results[i];
        const primary = res[0]?.transcript ?? '';
        fullTranscript += primary;
        if (typeof res[0]?.confidence === 'number') {
          bestConf = Math.max(bestConf, res[0].confidence);
        }
        if (res.isFinal) {
          isFinal = true;
        }
      }

      const lastRes = event.results[len - 1];
      if (lastRes) {
        for (let j = 0; j < lastRes.length; j++) {
          const altText = lastRes[j]?.transcript?.trim();
          if (altText) altsSet.add(altText);
        }
      }

      const trimmed = fullTranscript.trim();
      if (!trimmed) return;
      const alts = Array.from(altsSet);
      if (!alts.includes(trimmed)) alts.unshift(trimmed);

      appendDiagnosticLog(
        'result',
        `${isFinal ? 'final' : 'interim'}: "${trimmed}" (conf=${bestConf.toFixed(2)})`
      );

      if (isFinal) {
        clearTimers();
        deliveredFinal = true;
        diagnosticsState.isListening = false;
        emitDiagnostics();
        callbacks.onFinal(trimmed, alts, bestConf);
      } else {
        speechStarted = true;
        if (initialSilenceTimer !== null) {
          window.clearTimeout(initialSilenceTimer);
          initialSilenceTimer = null;
        }
        latestInterim = trimmed;
        latestAlternatives = alts;
        latestConfidence = bestConf;
        armPostSpeechPauseTimer();
        callbacks.onInterim?.(trimmed);
      }
    };

    recognition.onerror = (event) => {
      clearTimers();
      diagnosticsState.isListening = false;
      const raw = event.error || 'unknown';
      appendDiagnosticLog('error', event.message ? `${raw} (${event.message})` : raw);

      if (deliveredFinal || reportedError) return;
      reportedError = true;

      const normalized: RecognitionErrorReason =
        raw === 'not-allowed' ||
        raw === 'service-not-allowed' ||
        raw === 'audio-capture' ||
        raw === 'network' ||
        raw === 'no-speech' ||
        raw === 'aborted'
          ? raw
          : 'unknown';
      callbacks.onError(normalized, raw);
    };

    recognition.onend = () => {
      clearTimers();
      diagnosticsState.isListening = false;
      appendDiagnosticLog('end');

      if (!deliveredFinal && !reportedError) {
        if (latestInterim.trim()) {
          deliveredFinal = true;
          callbacks.onFinal(
            latestInterim.trim(),
            latestAlternatives.length ? latestAlternatives : [latestInterim.trim()],
            latestConfidence
          );
        } else {
          reportedError = true;
          callbacks.onError('no-speech', 'ended without result');
        }
      }
      if (currentActiveSession === session) {
        currentActiveSession = null;
      }
      callbacks.onEnd?.();
    };

    const session: ActiveRecognitionSession = {
      stop: () => {
        clearTimers();
        try {
          recognition.stop();
        } catch {
          // ignore
        }
      },
      abort: () => {
        clearTimers();
        reportedError = true;
        diagnosticsState.isListening = false;
        try {
          recognition.abort();
        } catch {
          // ignore
        }
        emitDiagnostics();
      },
    };

    currentActiveSession = session;
    emitDiagnostics();
    recognition.start();

    return session;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendDiagnosticLog('error', `start_exception: ${msg}`);
    diagnosticsState.isListening = false;
    emitDiagnostics();
    callbacks.onError('unknown', msg);
    return null;
  }
}
