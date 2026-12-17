import { APP_CONFIG } from '../config';
import type {
  AppSettings,
  Curriculum,
  LanguagePack,
  LearnerProfile,
  NativeLanguageCode,
  ProgressState,
} from './types';

function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveItem(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function loadProfile(): LearnerProfile | null {
  const raw = safeGetItem(APP_CONFIG.storageKeys.profile);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LearnerProfile;
    if (parsed && typeof parsed.name === 'string' && typeof parsed.age === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveProfile(profile: LearnerProfile): boolean {
  try {
    return safeSetItem(APP_CONFIG.storageKeys.profile, JSON.stringify(profile));
  } catch {
    return false;
  }
}

export function clearProfile(): void {
  safeRemoveItem(APP_CONFIG.storageKeys.profile);
}

const DEFAULT_PROGRESS: ProgressState = {
  completedActivityIds: [],
  completedUnitIds: [],
  unlockedLevelOrder: 1,
  streakCount: 0,
  lastPracticedDate: null,
  totalPracticedCount: 0,
  currentActivityId: null,
  onboardingCommandHintDone: false,
  firstSentenceCommandHintDone: false,
};

export function loadProgress(): ProgressState {
  const raw = safeGetItem(APP_CONFIG.storageKeys.progress);
  if (!raw) return { ...DEFAULT_PROGRESS };
  try {
    const parsed = JSON.parse(raw) as Partial<ProgressState>;
    return {
      completedActivityIds: Array.isArray(parsed.completedActivityIds)
        ? parsed.completedActivityIds
        : [],
      completedUnitIds: Array.isArray(parsed.completedUnitIds) ? parsed.completedUnitIds : [],
      unlockedLevelOrder:
        typeof parsed.unlockedLevelOrder === 'number' && parsed.unlockedLevelOrder >= 1
          ? parsed.unlockedLevelOrder
          : 1,
      streakCount: typeof parsed.streakCount === 'number' ? parsed.streakCount : 0,
      lastPracticedDate:
        typeof parsed.lastPracticedDate === 'string' ? parsed.lastPracticedDate : null,
      totalPracticedCount:
        typeof parsed.totalPracticedCount === 'number' ? parsed.totalPracticedCount : 0,
      currentActivityId:
        typeof parsed.currentActivityId === 'string' ? parsed.currentActivityId : null,
      onboardingCommandHintDone: parsed.onboardingCommandHintDone === true,
      firstSentenceCommandHintDone: parsed.firstSentenceCommandHintDone === true,
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export function saveProgress(progress: ProgressState): boolean {
  try {
    return safeSetItem(APP_CONFIG.storageKeys.progress, JSON.stringify(progress));
  } catch {
    return false;
  }
}

function getTodayDateString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getYesterdayDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function updateStreakOnPractice(prev: ProgressState): ProgressState {
  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();
  let nextStreak = prev.streakCount;

  if (prev.lastPracticedDate === today) {
    nextStreak = Math.max(1, prev.streakCount);
  } else if (prev.lastPracticedDate === yesterday) {
    nextStreak = prev.streakCount + 1;
  } else {
    nextStreak = 1;
  }

  return {
    ...prev,
    streakCount: nextStreak,
    lastPracticedDate: today,
    totalPracticedCount: prev.totalPracticedCount + 1,
  };
}

const DEFAULT_SETTINGS: AppSettings = {
  speechSpeed: APP_CONFIG.defaultVoiceRate,
  voicePitch: APP_CONFIG.defaultVoicePitch,
  voicePitchByLang: {
    en: APP_CONFIG.voiceDefaultsByLang.en.pitch,
    mr: APP_CONFIG.voiceDefaultsByLang.mr.pitch,
    hi: APP_CONFIG.voiceDefaultsByLang.hi.pitch,
  },
  speechSpeedByLang: {
    en: APP_CONFIG.voiceDefaultsByLang.en.rate,
    mr: APP_CONFIG.voiceDefaultsByLang.mr.rate,
    hi: APP_CONFIG.voiceDefaultsByLang.hi.rate,
  },
  selectedVoices: {},
  captionsEnabled: false,
  showReviewBadge: true,
  nativeLanguage: APP_CONFIG.defaultNativeLanguage,
};

export function loadSettings(): AppSettings {
  const raw = safeGetItem(APP_CONFIG.storageKeys.settings);
  if (!raw) {
    return {
      ...DEFAULT_SETTINGS,
      voicePitchByLang: { ...DEFAULT_SETTINGS.voicePitchByLang },
      speechSpeedByLang: { ...DEFAULT_SETTINGS.speechSpeedByLang },
      selectedVoices: {},
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const rawVoices = parsed.selectedVoices;
    const selectedVoices: Partial<Record<NativeLanguageCode, string>> = {};
    if (rawVoices && typeof rawVoices === 'object') {
      if (typeof rawVoices.mr === 'string') selectedVoices.mr = rawVoices.mr;
      if (typeof rawVoices.hi === 'string') selectedVoices.hi = rawVoices.hi;
      if (typeof rawVoices.en === 'string') selectedVoices.en = rawVoices.en;
    }

    const clampSpeed = (v: unknown, fallback: number) =>
      typeof v === 'number' ? Math.min(1.4, Math.max(0.5, v)) : fallback;
    const clampPitch = (v: unknown, fallback: number) =>
      typeof v === 'number' ? Math.min(1.6, Math.max(0.7, v)) : fallback;

    const voicePitchByLang: Record<NativeLanguageCode, number> = {
      en: clampPitch(parsed.voicePitchByLang?.en, DEFAULT_SETTINGS.voicePitchByLang.en),
      mr: clampPitch(parsed.voicePitchByLang?.mr, DEFAULT_SETTINGS.voicePitchByLang.mr),
      hi: clampPitch(parsed.voicePitchByLang?.hi, DEFAULT_SETTINGS.voicePitchByLang.hi),
    };
    const speechSpeedByLang: Record<NativeLanguageCode, number> = {
      en: clampSpeed(parsed.speechSpeedByLang?.en, DEFAULT_SETTINGS.speechSpeedByLang.en),
      mr: clampSpeed(parsed.speechSpeedByLang?.mr, DEFAULT_SETTINGS.speechSpeedByLang.mr),
      hi: clampSpeed(parsed.speechSpeedByLang?.hi, DEFAULT_SETTINGS.speechSpeedByLang.hi),
    };

    return {
      speechSpeed: clampSpeed(parsed.speechSpeed, DEFAULT_SETTINGS.speechSpeed),
      voicePitch: clampPitch(parsed.voicePitch, DEFAULT_SETTINGS.voicePitch),
      voicePitchByLang,
      speechSpeedByLang,
      selectedVoices,
      captionsEnabled:
        typeof parsed.captionsEnabled === 'boolean'
          ? parsed.captionsEnabled
          : DEFAULT_SETTINGS.captionsEnabled,
      showReviewBadge:
        typeof parsed.showReviewBadge === 'boolean'
          ? parsed.showReviewBadge
          : DEFAULT_SETTINGS.showReviewBadge,
      nativeLanguage:
        parsed.nativeLanguage === 'mr' ||
        parsed.nativeLanguage === 'hi' ||
        parsed.nativeLanguage === 'en'
          ? parsed.nativeLanguage
          : DEFAULT_SETTINGS.nativeLanguage,
    };
  } catch {
    return {
      ...DEFAULT_SETTINGS,
      voicePitchByLang: { ...DEFAULT_SETTINGS.voicePitchByLang },
      speechSpeedByLang: { ...DEFAULT_SETTINGS.speechSpeedByLang },
      selectedVoices: {},
    };
  }
}

export function saveSettings(settings: AppSettings): boolean {
  try {
    return safeSetItem(APP_CONFIG.storageKeys.settings, JSON.stringify(settings));
  } catch {
    return false;
  }
}

export function loadCustomCurriculum(): Curriculum | null {
  const raw = safeGetItem(APP_CONFIG.storageKeys.customCurriculum);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Curriculum;
  } catch {
    return null;
  }
}

export function saveCustomCurriculum(curriculum: Curriculum): boolean {
  try {
    return safeSetItem(APP_CONFIG.storageKeys.customCurriculum, JSON.stringify(curriculum));
  } catch {
    return false;
  }
}

export function clearCustomCurriculum(): void {
  safeRemoveItem(APP_CONFIG.storageKeys.customCurriculum);
}

export function loadCustomLanguagePacks(): Partial<Record<NativeLanguageCode, LanguagePack>> {
  const raw = safeGetItem(APP_CONFIG.storageKeys.customLangPacks);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Partial<Record<NativeLanguageCode, LanguagePack>>;
  } catch {
    return {};
  }
}

export function saveCustomLanguagePacks(
  packs: Partial<Record<NativeLanguageCode, LanguagePack>>
): boolean {
  try {
    return safeSetItem(APP_CONFIG.storageKeys.customLangPacks, JSON.stringify(packs));
  } catch {
    return false;
  }
}

export function clearCustomLanguagePacks(): void {
  safeRemoveItem(APP_CONFIG.storageKeys.customLangPacks);
}
