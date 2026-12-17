import type { NativeLanguageCode } from './engine/types';

export const MITHU_VOICE_BY_LANG = {
  en: { pitch: 1.25, rate: 1.05 },
  mr: { pitch: 1.0, rate: 0.9 },
  hi: { pitch: 1.0, rate: 0.9 },
} as const;

export const MITHU_VOICE_DEFAULTS = MITHU_VOICE_BY_LANG.en;

export function getVoiceDefaultsForLang(lang: NativeLanguageCode | string): {
  pitch: number;
  rate: number;
} {
  const lower = lang.trim().toLowerCase();
  if (lower.startsWith('mr')) return MITHU_VOICE_BY_LANG.mr;
  if (lower.startsWith('hi')) return MITHU_VOICE_BY_LANG.hi;
  return MITHU_VOICE_BY_LANG.en;
}

export const APP_CONFIG = {
  appName: 'Bola English',
  tagline: 'Speak English with confidence, one sentence at a time.',
  mascotName: 'Mithu',
  defaultVoicePitch: MITHU_VOICE_DEFAULTS.pitch,
  defaultVoiceRate: MITHU_VOICE_DEFAULTS.rate,
  voiceDefaultsByLang: MITHU_VOICE_BY_LANG,
  palette: {
    body: '#2BB39A',
    belly: '#BFEBD9',
    beak: '#E8574A',
    saffron: '#F5A623',
    outline: '#23304A',
    blush: '#F7A8A0',
    background: '#FFF7E8',
    surface: '#FFFFFF',
    surfaceMuted: '#F5ECD8',
  },
  defaultTargetLanguage: 'en' as const,
  defaultNativeLanguage: 'mr' as const,
  supportedNativeLanguages: [
    { code: 'mr' as const, label: 'मराठी', englishLabel: 'Marathi' },
    { code: 'hi' as const, label: 'हिन्दी', englishLabel: 'Hindi' },
    { code: 'en' as const, label: 'English', englishLabel: 'English' },
  ],
  defaultPassThreshold: 0.8,
  maxAttempts: 3,
  inactivitySleepMs: 60_000,
  storageKeys: {
    profile: 'bola_english_profile_v1',
    progress: 'bola_english_progress_v1',
    settings: 'bola_english_settings_v2',
    customCurriculum: 'bola_english_custom_curriculum_v1',
    customLangPacks: 'bola_english_custom_lang_packs_v1',
  },
} as const;

export type IdlePoseName =
  | 'idle'
  | 'talking'
  | 'listening'
  | 'thinking'
  | 'happy'
  | 'celebrate'
  | 'retry'
  | 'wave'
  | 'point'
  | 'sleepy';

export type IdleBehaviorType =
  | 'breathe'
  | 'bob'
  | 'head_tilt'
  | 'look_around'
  | 'tiny_hop'
  | 'pose_swap'
  | 'fake_blink';

export type IdleBehaviorMood = 'always' | 'lively' | 'calm';

export interface IdleBehaviorConfig {
  name: string;
  label: string;
  type: IdleBehaviorType;
  duration: number; // ms
  pose: IdlePoseName;
  weight: number; // weight during 0-20s lively phase
  calmWeight: number; // weight during 20-45s calm phase
  mood: IdleBehaviorMood;
}

export const IDLE_TIMELINE_CONFIG = {
  intervalMinMs: 3000,
  intervalMaxMs: 7000,
  calmIntervalMinMs: 4200,
  calmIntervalMaxMs: 7000,
  livelyEndMs: 20_000,
  calmEndMs: 45_000,
  nudgeAtMs: 45_000,
  nudgeCooldownMs: 60_000,
  sleepAtMs: 60_000,
  poseCrossfadeMs: 250,
} as const;

export const IDLE_BEHAVIORS: IdleBehaviorConfig[] = [
  {
    name: 'breathe',
    label: 'Breathe (baseline)',
    type: 'breathe',
    duration: 3600,
    pose: 'idle',
    weight: 0, // always running continuously in background
    calmWeight: 0,
    mood: 'always',
  },
  {
    name: 'bob',
    label: 'Gentle bob',
    type: 'bob',
    duration: 2400,
    pose: 'idle',
    weight: 22,
    calmWeight: 22,
    mood: 'calm',
  },
  {
    name: 'head_tilt',
    label: 'Head tilt',
    type: 'head_tilt',
    duration: 2100,
    pose: 'idle',
    weight: 18,
    calmWeight: 10,
    mood: 'lively',
  },
  {
    name: 'look_around',
    label: 'Look around',
    type: 'look_around',
    duration: 2500,
    pose: 'idle',
    weight: 16,
    calmWeight: 30,
    mood: 'calm',
  },
  {
    name: 'tiny_hop',
    label: 'Tiny hop',
    type: 'tiny_hop',
    duration: 950,
    pose: 'idle',
    weight: 16,
    calmWeight: 0,
    mood: 'lively',
  },
  {
    name: 'pose_thinking',
    label: 'Curious look (thinking)',
    type: 'pose_swap',
    duration: 1900,
    pose: 'thinking',
    weight: 10,
    calmWeight: 28,
    mood: 'calm',
  },
  {
    name: 'pose_wave',
    label: 'Friendly hello (wave)',
    type: 'pose_swap',
    duration: 1600,
    pose: 'wave',
    weight: 14,
    calmWeight: 0,
    mood: 'lively',
  },
  {
    name: 'pose_happy',
    label: 'Small smile (happy)',
    type: 'pose_swap',
    duration: 1650,
    pose: 'happy',
    weight: 16,
    calmWeight: 4,
    mood: 'lively',
  },
  {
    name: 'pose_listening',
    label: 'Attentive look (listening)',
    type: 'pose_swap',
    duration: 1750,
    pose: 'listening',
    weight: 10,
    calmWeight: 14,
    mood: 'calm',
  },
  {
    name: 'pose_point',
    label: 'Look toward top (point)',
    type: 'pose_swap',
    duration: 1700,
    pose: 'point',
    weight: 12,
    calmWeight: 4,
    mood: 'lively',
  },
  {
    name: 'fake_blink',
    label: 'Blink (if blink image exists)',
    type: 'fake_blink',
    duration: 160,
    pose: 'idle',
    weight: 12,
    calmWeight: 10,
    mood: 'calm',
  },
];

