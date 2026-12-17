import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Captions,
  Gauge,
  Globe,
  Send,
  Settings,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { CustomizeDrawer } from './components/CustomizeDrawer';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { MASCOT_STATES, Mascot, hasBlinkAssetForState, type ActiveIdleBehavior, type MascotState } from './components/Mascot';
import { ProgressModal } from './components/ProgressModal';
import { SettingsModal } from './components/SettingsModal';
import {
  APP_CONFIG,
  IDLE_TIMELINE_CONFIG,
  type IdleBehaviorConfig,
} from './config';
import { evaluateActivityAlternatives } from './engine/activityRegistry';
import {
  matchVoiceCommand,
  parseYesNoConfirmation,
  type CommandMatchResult,
} from './engine/commandMatcher';
import {
  getCommandHandler,
  type CommandRuntimeHandlers,
} from './engine/commandRegistry';
import {
  DEFAULT_CURRICULUM,
  DEFAULT_LANGUAGE_PACKS,
  getCommandLine,
  getSentenceMeaning,
  interpolateText,
} from './engine/dataLoader';
import {
  computeBehaviorDurationMs,
  getNextIdleDelayMs,
  pickNextIdleBehavior,
} from './engine/idleBehavior';
import {
  appendCommandLog,
  configureSpeechPreferences,
  ensureSpeechSynthesisIdle,
  getDiagnosticsSnapshot,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  mapNativeLangToSpeechLocale,
  preloadAudioLines,
  registerSpeechUIListener,
  speak,
  startListening,
  stopActiveRecognition,
  stopSpeaking,
  warmupMicrophonePermission,
  type ActiveRecognitionSession,
} from './engine/speech';
import {
  clearCustomCurriculum,
  clearCustomLanguagePacks,
  clearProfile,
  loadCustomCurriculum,
  loadCustomLanguagePacks,
  loadProfile,
  loadProgress,
  loadSettings,
  saveCustomCurriculum,
  saveCustomLanguagePacks,
  saveProfile,
  saveProgress,
  saveSettings,
  updateStreakOnPractice,
} from './engine/storage';
import type {
  AppSettings,
  CommandLineKey,
  Curriculum,
  CurriculumActivity,
  CurriculumLevel,
  CurriculumUnit,
  LanguagePack,
  LearnerProfile,
  LearningGoal,
  LocalizedText,
  NativeLanguageCode,
  ProgressState,
} from './engine/types';

type AppPhase =
  | 'awaiting_start'
  | 'ob_name'
  | 'ob_age'
  | 'ob_goal'
  | 'ob_native_lang'
  | 'lesson';

interface FlatActivityItem {
  level: CurriculumLevel;
  unit: CurriculumUnit;
  activity: CurriculumActivity;
  flatIndex: number;
  isLastInLevel: boolean;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

function parseAgeFromInput(raw: string): number | null {
  const ascii = raw.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
  const digitMatch = ascii.match(/\d+/);
  if (digitMatch) {
    const n = parseInt(digitMatch[0], 10);
    return n >= 4 && n <= 110 ? n : null;
  }
  const wordMap: Record<string, number> = {
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
    thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80,
  };
  const lower = ascii.toLowerCase();
  for (const [w, val] of Object.entries(wordMap)) {
    if (lower.includes(w)) return val;
  }
  return null;
}

function parseGoalFromInput(raw: string): LearningGoal {
  const lower = raw.toLowerCase();
  if (
    lower.includes('job') ||
    lower.includes('work') ||
    lower.includes('नोकरी') ||
    lower.includes('काम') ||
    lower.includes('नौकरी')
  ) {
    return 'job';
  }
  if (
    lower.includes('school') ||
    lower.includes('study') ||
    lower.includes('college') ||
    lower.includes('शाळा') ||
    lower.includes('अभ्यास') ||
    lower.includes('स्कूल') ||
    lower.includes('पढ़')
  ) {
    return 'school';
  }
  if (
    lower.includes('travel') ||
    lower.includes('trip') ||
    lower.includes('प्रवास') ||
    lower.includes('यात्रा')
  ) {
    return 'travel';
  }
  if (
    lower.includes('confiden') ||
    lower.includes('speak') ||
    lower.includes('आत्मविश्वास')
  ) {
    return 'confidence';
  }
  return 'other';
}

function parseNativeLangFromInput(raw: string): NativeLanguageCode | null {
  const lower = raw.toLowerCase();
  if (lower.includes('marathi') || lower.includes('मराठी')) return 'mr';
  if (lower.includes('hindi') || lower.includes('हिन्दी') || lower.includes('हिंदी')) return 'hi';
  if (lower.includes('english') || lower.includes('इंग्रजी') || lower.includes('अंग्रेजी')) return 'en';
  return null;
}

type PausedMode = 'none' | 'paused' | 'quiet';

type LearnerResponse =
  | {
      type: 'answer';
      transcript: string;
      alternatives: string[];
      preEvaluatedResult?: { passed: boolean; score: number };
    }
  | { type: 'command'; command: CommandMatchResult; rawTranscript: string }
  | '__SILENCE__'
  | null;

const ASCII_TO_DEVANAGARI_DIGITS: Record<string, string> = {
  '0': '०',
  '1': '१',
  '2': '२',
  '3': '३',
  '4': '४',
  '5': '५',
  '6': '६',
  '7': '७',
  '8': '८',
  '9': '९',
};

function formatNumberForSpeech(value: number, lang: NativeLanguageCode): string {
  const str = String(value);
  if (lang === 'mr' || lang === 'hi') {
    return str.replace(/[0-9]/g, (d) => ASCII_TO_DEVANAGARI_DIGITS[d] ?? d);
  }
  return str;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function App() {
  const [profile, setProfile] = useState<LearnerProfile | null>(() => loadProfile());
  const [progress, setProgress] = useState<ProgressState>(() => loadProgress());
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadSettings();
    const existingProfile = loadProfile();
    if (existingProfile?.native_language) {
      return { ...loaded, nativeLanguage: existingProfile.native_language };
    }
    return loaded;
  });

  const [curriculum, setCurriculum] = useState<Curriculum>(
    () => loadCustomCurriculum() ?? DEFAULT_CURRICULUM
  );
  const [customPacks, setCustomPacks] = useState<
    Partial<Record<NativeLanguageCode, LanguagePack>>
  >(() => loadCustomLanguagePacks());

  const [phase, setPhase] = useState<AppPhase>('awaiting_start');
  const [mascotState, setMascotState] = useState<MascotState>(MASCOT_STATES.WAVE);
  const [mouthOpen, setMouthOpen] = useState(0);
  const [isSleepy, setIsSleepy] = useState(false);

  // Caption state (off by default, or temporary when TTS voice is missing for a language)
  const [currentCaption, setCurrentCaption] = useState<string>('');
  const [tempCaption, setTempCaption] = useState<string>('');

  // Typing fallback (shown only for the current question when mic is unavailable or fails 2x)
  const [showTypingFallback, setShowTypingFallback] = useState(false);
  const [typedInput, setTypedInput] = useState('');

  // Voice-command pause state & brief 6-second fading progress overlay
  const [pausedMode, setPausedMode] = useState<PausedMode>('none');
  const [progressOverlay, setProgressOverlay] = useState<{
    level: number;
    done: number;
    total: number;
    streak: number;
  } | null>(null);

  // Hidden 5-second controls row + sub-panels + diagnostics (?debug=1 or 2s background hold)
  const [controlsVisible, setControlsVisible] = useState(false);
  const [showSpeedPopover, setShowSpeedPopover] = useState(false);
  const [showLangPopover, setShowLangPopover] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  });

  // Draft onboarding state
  const onboardingDraftRef = useRef<{
    name: string;
    age: number;
    goal: LearningGoal;
  }>({
    name: profile?.name ?? '',
    age: profile?.age ?? 22,
    goal: profile?.goal ?? 'confidence',
  });

  const [currentFlatIndex, setCurrentFlatIndex] = useState<number>(0);

  // Engine refs for cancellation & audio/mic coordination
  const runIdRef = useRef(0);
  const recognitionRef = useRef<ActiveRecognitionSession | null>(null);
  const warmupPromiseRef = useRef<Promise<{
    ok: boolean;
    errorCode?: string;
    errorMessage?: string;
  }> | null>(null);
  const micUnavailableRef = useRef(!isSpeechRecognitionSupported());
  const micErrorAnnouncedRef = useRef(false);
  const consecutiveMicFailuresRef = useRef(0);
  const lessonAttemptRef = useRef(1);
  const praiseCursorRef = useRef(0);
  const retryCursorRef = useRef(0);
  const activePromptResolveRef = useRef<
    ((value: { transcript: string; alternatives: string[] } | '__SILENCE__' | null) => void) | null
  >(null);

  const pausedModeRef = useRef<PausedMode>('none');
  pausedModeRef.current = pausedMode;
  const pausedCheckpointRef = useRef<{ phase: AppPhase; flatIndex: number }>({
    phase: 'lesson',
    flatIndex: 0,
  });
  const lastSpokenContextRef = useRef<{
    text: string;
    locale: string;
    lineId?: string;
    audio?: string;
  } | null>(null);
  const progressOverlayTimerRef = useRef<number | null>(null);

  const sleepTimerRef = useRef<number | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastNudgeAtRef = useRef<number>(0);
  const nudgeCursorRef = useRef<number>(0);

  const idleTimerRef = useRef<number | null>(null);
  const idleEndTimerRef = useRef<number | null>(null);
  const idleRunKeyRef = useRef(0);
  const lastIdleBehaviorNameRef = useRef<string | null>(null);

  const [activeIdleBehavior, setActiveIdleBehavior] = useState<ActiveIdleBehavior | null>(null);
  const [nextScheduledBehavior, setNextScheduledBehavior] = useState<{
    behavior: IdleBehaviorConfig;
    scheduledAt: number;
  } | null>(null);
  const [isPageHidden, setIsPageHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const controlsFadeTimerRef = useRef<number | null>(null);
  const tempCaptionTimerRef = useRef<number | null>(null);
  const bgHoldTimerRef = useRef<number | null>(null);
  const bgHoldOriginRef = useRef<{ x: number; y: number } | null>(null);
  const bgHoldTriggeredRef = useRef(false);

  // Responsive large Mithu size
  const [mascotSize, setMascotSize] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 640 ? 300 : 240
  );

  useEffect(() => {
    const onResize = () => {
      setMascotSize(window.innerWidth >= 640 ? 300 : 240);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Flatten curriculum into ordered lesson steps (3 levels x 10 sentences = 30)
  const flatActivities = useMemo<FlatActivityItem[]>(() => {
    const items: FlatActivityItem[] = [];
    let flatIndex = 0;
    for (const level of curriculum.levels) {
      const levelTotal = level.units.reduce((acc, u) => acc + u.activities.length, 0);
      let seenInLevel = 0;
      for (const unit of level.units) {
        for (const activity of unit.activities) {
          seenInLevel += 1;
          items.push({
            level,
            unit,
            activity,
            flatIndex,
            isLastInLevel: seenInLevel === levelTotal,
          });
          flatIndex += 1;
        }
      }
    }
    return items;
  }, [curriculum]);

  const allLangPacks: Record<NativeLanguageCode, LanguagePack> = useMemo(
    () => ({
      en: customPacks.en ?? DEFAULT_LANGUAGE_PACKS.en,
      mr: customPacks.mr ?? DEFAULT_LANGUAGE_PACKS.mr,
      hi: customPacks.hi ?? DEFAULT_LANGUAGE_PACKS.hi,
    }),
    [customPacks]
  );

  const activeLangPack: LanguagePack =
    allLangPacks[settings.nativeLanguage] ?? DEFAULT_LANGUAGE_PACKS.mr;

  // Keep latest values in refs so async voice loops read fresh settings/packs
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const langPackRef = useRef(activeLangPack);
  langPackRef.current = activeLangPack;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const flatActivitiesRef = useRef(flatActivities);
  flatActivitiesRef.current = flatActivities;
  const currentFlatIndexRef = useRef(currentFlatIndex);
  currentFlatIndexRef.current = currentFlatIndex;

  const isSleepyRef = useRef(isSleepy);
  isSleepyRef.current = isSleepy;

  // Sync Mithu's per-language voice rate, pitch, and chosen voices to the central speech engine
  useEffect(() => {
    configureSpeechPreferences({
      rateByLang: settings.speechSpeedByLang,
      pitchByLang: settings.voicePitchByLang,
      selectedVoices: settings.selectedVoices,
    });
  }, [settings.speechSpeedByLang, settings.voicePitchByLang, settings.selectedVoices]);

  // Prime browser voices list & wire central mouthOpen / talking listener on mount
  useEffect(() => {
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.getVoices();
    }
    registerSpeechUIListener({
      onStart: () => {
        if (phaseRef.current !== 'awaiting_start' && !isSleepyRef.current) {
          setMascotState(MASCOT_STATES.TALKING);
        }
      },
      onMouthOpen: (val) => {
        setMouthOpen(val);
      },
      onEnd: () => {
        setMouthOpen(0);
        if (phaseRef.current !== 'awaiting_start' && !isSleepyRef.current) {
          setMascotState((prev) =>
            prev === MASCOT_STATES.TALKING ? MASCOT_STATES.IDLE : prev
          );
        }
      },
      onNoVoice: (spoken) => {
        setTempCaption(spoken);
      },
    });
    return () => {
      registerSpeechUIListener(null);
      if (progressOverlayTimerRef.current !== null) {
        window.clearTimeout(progressOverlayTimerRef.current);
        progressOverlayTimerRef.current = null;
      }
    };
  }, []);

  const clearTempCaption = useCallback(() => {
    if (tempCaptionTimerRef.current !== null) {
      window.clearTimeout(tempCaptionTimerRef.current);
      tempCaptionTimerRef.current = null;
    }
    setTempCaption('');
  }, []);

  const cancelOngoingSpeechAndMic = useCallback(() => {
    runIdRef.current += 1;
    stopSpeaking();
    stopActiveRecognition();
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    if (activePromptResolveRef.current) {
      const res = activePromptResolveRef.current;
      activePromptResolveRef.current = null;
      res(null);
    }
    setMouthOpen(0);
    setShowTypingFallback(false);
    setTypedInput('');
  }, []);

  // Visibility (battery saver on Android) & prefers-reduced-motion listeners
  useEffect(() => {
    const onVisibility = () => {
      setIsPageHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);

    let mql: MediaQueryList | null = null;
    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
    };
    if (typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      setPrefersReducedMotion(mql.matches);
      mql.addEventListener?.('change', onReducedMotionChange);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      mql?.removeEventListener?.('change', onReducedMotionChange);
    };
  }, []);

  // 45s spoken nudge + 60s inactivity sleepy timer (ONLY active after user has started!)
  const resetInactivityTimer = useCallback(() => {
    lastActivityAtRef.current = Date.now();
    setIsSleepy(false);
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    if (nudgeTimerRef.current !== null) {
      window.clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
    if (phaseRef.current === 'awaiting_start') {
      return;
    }

    nudgeTimerRef.current = window.setTimeout(() => {
      nudgeTimerRef.current = null;
      if (phaseRef.current === 'awaiting_start' || isSleepyRef.current) return;
      if (pausedModeRef.current !== 'none' || document.hidden) return;
      const snap = getDiagnosticsSnapshot();
      if (snap.isListening || snap.isSpeaking) return;
      const now = Date.now();
      if (now - lastNudgeAtRef.current < IDLE_TIMELINE_CONFIG.nudgeCooldownMs) return;

      const pack = langPackRef.current;
      const nudges = pack.feedback.idleNudgeLines ?? [];
      if (nudges.length === 0) return;

      lastNudgeAtRef.current = now;
      const nudgeIdx = nudgeCursorRef.current % nudges.length;
      nudgeCursorRef.current += 1;
      const nudgeEntry = nudges[nudgeIdx];
      const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);

      // Speak the light nudge without resetting lastActivityAtRef so 60s sleepy still triggers naturally
      const nudgeRunId = runIdRef.current;
      void speak(nudgeEntry.text, nativeLoc, {
        lineId: nudgeEntry.id ?? `idle_nudge_0${nudgeIdx + 1}`,
        audio: nudgeEntry.audio,
        onStart: () => {
          if (nudgeRunId === runIdRef.current && !isSleepyRef.current) {
            setMascotState(MASCOT_STATES.TALKING);
          }
        },
        onMouthOpen: (val) => {
          if (nudgeRunId === runIdRef.current) {
            setMouthOpen(val);
          }
        },
        onEnd: () => {
          if (nudgeRunId === runIdRef.current) {
            setMouthOpen(0);
            if (!isSleepyRef.current && pausedModeRef.current === 'none') {
              setMascotState(MASCOT_STATES.IDLE);
            }
          }
        },
      });
    }, IDLE_TIMELINE_CONFIG.nudgeAtMs);

    sleepTimerRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'awaiting_start') return;
      cancelOngoingSpeechAndMic();
      setActiveIdleBehavior(null);
      setIsSleepy(true);
      setMascotState(MASCOT_STATES.SLEEPY);
    }, APP_CONFIG.inactivitySleepMs);
  }, [cancelOngoingSpeechAndMic]);

  useEffect(() => {
    if (phase === 'awaiting_start') {
      setIsSleepy(false);
      return;
    }
    resetInactivityTimer();
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    const onEvent = () => {
      if (!isSleepy) {
        resetInactivityTimer();
      }
    };
    events.forEach((ev) => window.addEventListener(ev, onEvent, { passive: true }));
    return () => {
      if (sleepTimerRef.current !== null) {
        window.clearTimeout(sleepTimerRef.current);
      }
      if (nudgeTimerRef.current !== null) {
        window.clearTimeout(nudgeTimerRef.current);
      }
      events.forEach((ev) => window.removeEventListener(ev, onEvent));
    };
  }, [phase, isSleepy, resetInactivityTimer]);

  const showControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    if (controlsFadeTimerRef.current !== null) {
      window.clearTimeout(controlsFadeTimerRef.current);
    }
    controlsFadeTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
      setShowSpeedPopover(false);
      setShowLangPopover(false);
    }, 5000);
  }, []);

  const speakLine = useCallback(
    async (
      runId: number,
      text: string,
      locale: string,
      opts?: {
        lineId?: string;
        audio?: string;
        rateMultiplier?: number;
        endState?: MascotState;
        skipRecordLastSpoken?: boolean;
      }
    ): Promise<boolean> => {
      if (runId !== runIdRef.current) return false;
      if (!opts?.skipRecordLastSpoken) {
        lastSpokenContextRef.current = {
          text,
          locale,
          lineId: opts?.lineId,
          audio: opts?.audio,
        };
      }
      setCurrentCaption(text);
      clearTempCaption();

      const res = await speak(text, locale, {
        lineId: opts?.lineId,
        audio: opts?.audio,
        rateMultiplier: opts?.rateMultiplier ?? 1,
        onStart: () => {
          if (runId === runIdRef.current) {
            setMascotState(MASCOT_STATES.TALKING);
          }
        },
        onMouthOpen: (val) => {
          if (runId === runIdRef.current) {
            setMouthOpen(val);
          }
        },
        onNoVoice: () => {
          if (runId === runIdRef.current) {
            setTempCaption(text);
          }
        },
        onEnd: () => {
          if (runId === runIdRef.current) {
            setMouthOpen(0);
            if (opts?.endState) {
              setMascotState(opts.endState);
            }
          }
        },
      });

      if (res.noVoiceAvailable && runId === runIdRef.current) {
        tempCaptionTimerRef.current = window.setTimeout(() => {
          setTempCaption('');
        }, 1200);
      }

      return runId === runIdRef.current && !res.cancelled;
    },
    [clearTempCaption]
  );

  const speakEntry = useCallback(
    (
      runId: number,
      entry: LocalizedText,
      locale: string,
      opts?: {
        fallbackId?: string;
        textOverride?: string;
        rateMultiplier?: number;
        endState?: MascotState;
        skipRecordLastSpoken?: boolean;
      }
    ) => {
      return speakLine(runId, opts?.textOverride ?? entry.text, locale, {
        lineId: entry.id ?? opts?.fallbackId,
        audio: entry.audio,
        rateMultiplier: opts?.rateMultiplier,
        endState: opts?.endState,
        skipRecordLastSpoken: opts?.skipRecordLastSpoken,
      });
    },
    [speakLine]
  );

  const speakCommandLineKey = useCallback(
    (
      runId: number,
      key: CommandLineKey,
      vars?: Record<string, string | number>,
      opts?: {
        packOverride?: LanguagePack;
        langOverride?: NativeLanguageCode;
        endState?: MascotState;
        skipRecordLastSpoken?: boolean;
      }
    ) => {
      const targetLang = opts?.langOverride ?? settingsRef.current.nativeLanguage;
      const targetPack = opts?.packOverride ?? langPackRef.current;
      const entry = getCommandLine(targetPack, key);
      const locale = mapNativeLangToSpeechLocale(targetLang);
      let textOverride: string | undefined;
      if (vars) {
        const formattedVars: Record<string, string | number> = {};
        for (const [k, v] of Object.entries(vars)) {
          formattedVars[k] =
            typeof v === 'number' ? formatNumberForSpeech(v, targetLang) : v;
        }
        textOverride = interpolateText(entry.text, formattedVars);
      }
      return speakEntry(runId, entry, locale, {
        fallbackId: key,
        textOverride,
        endState: opts?.endState ?? MASCOT_STATES.IDLE,
        skipRecordLastSpoken: opts?.skipRecordLastSpoken ?? true,
      });
    },
    [speakEntry]
  );

  // Single-shot recognition helper for command windows & fallback confirmations
  const listenOnceForSpeech = useCallback(
    async (
      runId: number,
      lang: string,
      timeoutMs: number,
      opts?: { passive?: boolean }
    ): Promise<
      | { status: 'speech'; transcript: string; alternatives: string[] }
      | { status: 'no-speech' }
      | { status: 'error'; reason: string }
      | { status: 'cancelled' }
    > => {
      if (runId !== runIdRef.current) return { status: 'cancelled' };

      await ensureSpeechSynthesisIdle();
      await sleep(180);
      if (runId !== runIdRef.current) return { status: 'cancelled' };

      if (!isSpeechRecognitionSupported() || micUnavailableRef.current) {
        return { status: 'error', reason: 'unsupported' };
      }

      return new Promise((resolve) => {
        let settled = false;
        const finish = (
          outcome:
            | { status: 'speech'; transcript: string; alternatives: string[] }
            | { status: 'no-speech' }
            | { status: 'error'; reason: string }
            | { status: 'cancelled' }
        ) => {
          if (settled) return;
          settled = true;
          resolve(outcome);
        };

        if (!opts?.passive) {
          setMascotState(MASCOT_STATES.LISTENING);
        }

        const session = startListening({
          lang,
          initialSilenceTimeoutMs: timeoutMs,
          onInterim: (interim) => {
            if (runId === runIdRef.current && !opts?.passive) {
              setTypedInput(interim);
            }
          },
          onFinal: (finalText, alternatives) => {
            if (runId !== runIdRef.current) {
              finish({ status: 'cancelled' });
              return;
            }
            resetInactivityTimer();
            finish({
              status: 'speech',
              transcript: finalText,
              alternatives: alternatives.length ? alternatives : [finalText],
            });
          },
          onError: (reason) => {
            if (runId !== runIdRef.current || reason === 'aborted') {
              finish({ status: 'cancelled' });
              return;
            }
            if (reason === 'no-speech') {
              finish({ status: 'no-speech' });
              return;
            }
            finish({ status: 'error', reason });
          },
        });

        recognitionRef.current = session;
      });
    },
    [resetInactivityTimer]
  );

  // Command listening window: primary in learner's native language, then one en-IN fallback attempt
  const runCommandListeningWindow = useCallback(
    async (
      runId: number,
      opts?: { passive?: boolean; timeoutMs?: number }
    ): Promise<
      | { status: 'matched'; command: CommandMatchResult; rawTranscript: string }
      | { status: 'unrecognized' }
      | { status: 'silence' }
      | { status: 'cancelled' }
    > => {
      if (runId !== runIdRef.current) return { status: 'cancelled' };
      const nativeLang = settingsRef.current.nativeLanguage;
      const primaryLoc = mapNativeLangToSpeechLocale(nativeLang);

      // Typing fallback when mic is unavailable during explicit tap-on-Mithu
      if (!isSpeechRecognitionSupported() || micUnavailableRef.current) {
        if (opts?.passive) {
          return { status: 'silence' };
        }
        await ensureSpeechSynthesisIdle();
        if (runId !== runIdRef.current) return { status: 'cancelled' };
        setMascotState(MASCOT_STATES.LISTENING);
        setShowTypingFallback(true);
        const typed = await new Promise<{ transcript: string; alternatives: string[] } | '__SILENCE__' | null>(
          (resolve) => {
            activePromptResolveRef.current = resolve;
          }
        );
        setShowTypingFallback(false);
        setTypedInput('');
        if (runId !== runIdRef.current || typed === null) return { status: 'cancelled' };
        if (typed === '__SILENCE__') return { status: 'silence' };
        const match = matchVoiceCommand(typed.alternatives, nativeLang);
        appendCommandLog({
          rawTranscript: typed.transcript,
          language: primaryLoc,
          matchedCommandId: match.matched ? match.commandId : null,
          score: match.score,
          matchedPhrase: match.matchedPhrase,
        });
        if (match.matched) {
          return { status: 'matched', command: match, rawTranscript: typed.transcript };
        }
        return { status: 'unrecognized' };
      }

      let heardSpeech = false;
      const attempt1 = await listenOnceForSpeech(
        runId,
        primaryLoc,
        opts?.timeoutMs ?? 8000,
        { passive: opts?.passive }
      );
      if (attempt1.status === 'cancelled' || runId !== runIdRef.current) {
        return { status: 'cancelled' };
      }
      if (attempt1.status === 'speech') {
        heardSpeech = true;
        const match1 = matchVoiceCommand(attempt1.alternatives, nativeLang);
        appendCommandLog({
          rawTranscript: attempt1.transcript,
          language: primaryLoc,
          matchedCommandId: match1.matched ? match1.commandId : null,
          score: match1.score,
          matchedPhrase: match1.matchedPhrase,
        });
        if (match1.matched) {
          return { status: 'matched', command: match1, rawTranscript: attempt1.transcript };
        }
      }

      // If primary wasn't en-IN and no command matched yet, try one en-IN attempt before giving up
      if (primaryLoc !== 'en-IN') {
        const attempt2 = await listenOnceForSpeech(
          runId,
          'en-IN',
          opts?.passive ? 3200 : 6000,
          { passive: opts?.passive }
        );
        if (attempt2.status === 'cancelled' || runId !== runIdRef.current) {
          return { status: 'cancelled' };
        }
        if (attempt2.status === 'speech') {
          heardSpeech = true;
          const match2 = matchVoiceCommand(attempt2.alternatives, nativeLang);
          appendCommandLog({
            rawTranscript: attempt2.transcript,
            language: 'en-IN',
            matchedCommandId: match2.matched ? match2.commandId : null,
            score: match2.score,
            matchedPhrase: match2.matchedPhrase,
          });
          if (match2.matched) {
            return { status: 'matched', command: match2, rawTranscript: attempt2.transcript };
          }
        }
      }

      return heardSpeech ? { status: 'unrecognized' } : { status: 'silence' };
    },
    [listenOnceForSpeech]
  );

  // Wait for either voice recognition or typing fallback submission (checks COMMANDS FIRST!)
  const waitForLearnerResponse = useCallback(
    async (
      runId: number,
      listenLang: string,
      opts?: {
        skipCommandCheck?: boolean;
        initialSilenceTimeoutMs?: number;
        repeatAnswerFirstActivity?: CurriculumActivity;
      }
    ): Promise<LearnerResponse> => {
      if (runId !== runIdRef.current) return null;

      const pack = langPackRef.current;
      const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);

      // Await first-tap getUserMedia warmup if it's still settling
      if (warmupPromiseRef.current) {
        const warmupRes = await warmupPromiseRef.current;
        warmupPromiseRef.current = null;
        if (runId !== runIdRef.current) return null;

        if (!warmupRes.ok) {
          const code = warmupRes.errorCode ?? '';
          if (
            code === 'NotAllowedError' ||
            code === 'PermissionDeniedError' ||
            code === 'SecurityError'
          ) {
            micUnavailableRef.current = true;
            if (!micErrorAnnouncedRef.current) {
              micErrorAnnouncedRef.current = true;
              await speakEntry(runId, pack.feedback.micBlocked, nativeLoc, {
                fallbackId: 'mic_blocked',
                endState: MASCOT_STATES.LISTENING,
                skipRecordLastSpoken: true,
              });
              if (runId !== runIdRef.current) return null;
            }
          } else if (
            code === 'NotFoundError' ||
            code === 'DevicesNotFoundError' ||
            code === 'NotReadableError'
          ) {
            micUnavailableRef.current = true;
            if (!micErrorAnnouncedRef.current) {
              micErrorAnnouncedRef.current = true;
              await speakEntry(runId, pack.feedback.micNotFound, nativeLoc, {
                fallbackId: 'mic_not_found',
                endState: MASCOT_STATES.LISTENING,
                skipRecordLastSpoken: true,
              });
              if (runId !== runIdRef.current) return null;
            }
          }
        }
      }

      if (!isSpeechRecognitionSupported() && !micErrorAnnouncedRef.current) {
        micUnavailableRef.current = true;
        micErrorAnnouncedRef.current = true;
        await speakEntry(runId, pack.feedback.typingFallbackPrompt, nativeLoc, {
          fallbackId: 'typing_fallback_prompt',
          endState: MASCOT_STATES.LISTENING,
          skipRecordLastSpoken: true,
        });
        if (runId !== runIdRef.current) return null;
      }

      // Wait for all queued speak() utterances to finish + short settle before opening mic
      await ensureSpeechSynthesisIdle();
      await sleep(260);
      if (runId !== runIdRef.current) return null;

      if (micUnavailableRef.current) {
        setShowTypingFallback(true);
      }

      const rawOutcome = await new Promise<
        { transcript: string; alternatives: string[] } | '__SILENCE__' | null
      >((resolve) => {
        activePromptResolveRef.current = resolve;

        const finish = (
          value: { transcript: string; alternatives: string[] } | '__SILENCE__' | null
        ) => {
          if (activePromptResolveRef.current !== resolve) return;
          activePromptResolveRef.current = null;
          recognitionRef.current?.abort();
          recognitionRef.current = null;
          setShowTypingFallback(false);
          setTypedInput('');
          resolve(value);
        };

        if (micUnavailableRef.current) {
          setMascotState(MASCOT_STATES.LISTENING);
          return;
        }

        const handleRecognitionFailure = async (
          entry: LocalizedText,
          fallbackId: string,
          permanentDisable: boolean
        ) => {
          if (permanentDisable) {
            micUnavailableRef.current = true;
            micErrorAnnouncedRef.current = true;
          }
          setMascotState(MASCOT_STATES.RETRY);
          const ok = await speakEntry(runId, entry, nativeLoc, {
            fallbackId,
            endState: MASCOT_STATES.LISTENING,
            skipRecordLastSpoken: true,
          });
          if (!ok || runId !== runIdRef.current || activePromptResolveRef.current !== resolve) return;
          setShowTypingFallback(true);
          setMascotState(MASCOT_STATES.LISTENING);
        };

        setMascotState(MASCOT_STATES.LISTENING);
        const session = startListening({
          lang: listenLang,
          initialSilenceTimeoutMs: opts?.initialSilenceTimeoutMs ?? 8000,
          onInterim: (interim) => {
            if (runId === runIdRef.current) {
              setTypedInput(interim);
            }
          },
          onFinal: (finalText, alternatives) => {
            if (runId !== runIdRef.current) return;
            consecutiveMicFailuresRef.current = 0;
            resetInactivityTimer();
            finish({
              transcript: finalText,
              alternatives: alternatives.length ? alternatives : [finalText],
            });
          },
          onError: (reason) => {
            if (runId !== runIdRef.current) return;
            if (reason === 'aborted') return;

            const currentPack = langPackRef.current;

            if (reason === 'not-allowed' || reason === 'service-not-allowed') {
              void handleRecognitionFailure(
                currentPack.feedback.micBlocked,
                'mic_blocked',
                true
              );
              return;
            }

            if (reason === 'audio-capture') {
              void handleRecognitionFailure(
                currentPack.feedback.micNotFound,
                'mic_not_found',
                true
              );
              return;
            }

            if (reason === 'network') {
              void handleRecognitionFailure(
                currentPack.feedback.micNetworkError,
                'mic_network_error',
                false
              );
              return;
            }

            if (reason === 'unsupported') {
              void handleRecognitionFailure(
                currentPack.feedback.typingFallbackPrompt,
                'typing_fallback_prompt',
                true
              );
              return;
            }

            // Silence ('no-speech') or 'unknown': gently repeat up to 2 times, then speak + open typing fallback
            consecutiveMicFailuresRef.current += 1;
            if (consecutiveMicFailuresRef.current <= 2) {
              finish('__SILENCE__');
            } else {
              void handleRecognitionFailure(
                currentPack.feedback.typingFallbackPrompt,
                'typing_fallback_prompt',
                false
              );
            }
          },
        });
        recognitionRef.current = session;
      });

      if (runId !== runIdRef.current || rawOutcome === null) return null;
      if (rawOutcome === '__SILENCE__') return '__SILENCE__';

      let preEvaluatedResult: { passed: boolean; score: number } | undefined;

      // During a repeat_sentence turn ("Repeat after me" / "Now you say it"), check the expected
      // English sentence & accepted variants FIRST. Only check commands if it does not pass.
      if (opts?.repeatAnswerFirstActivity) {
        const alts = rawOutcome.alternatives.length
          ? rawOutcome.alternatives
          : [rawOutcome.transcript];
        preEvaluatedResult = evaluateActivityAlternatives(opts.repeatAnswerFirstActivity, alts);
        if (preEvaluatedResult.passed) {
          return {
            type: 'answer',
            transcript: rawOutcome.transcript,
            alternatives: rawOutcome.alternatives,
            preEvaluatedResult,
          };
        }
      }

      // Check for a voice COMMAND (command-first for call windows/conversation/onboarding,
      // or fallback when repeat_sentence answer did not pass)
      if (!opts?.skipCommandCheck) {
        const cmdMatch = matchVoiceCommand(
          rawOutcome.alternatives,
          settingsRef.current.nativeLanguage
        );
        appendCommandLog({
          rawTranscript: rawOutcome.transcript,
          language: listenLang,
          matchedCommandId: cmdMatch.matched ? cmdMatch.commandId : null,
          score: cmdMatch.score,
          matchedPhrase: cmdMatch.matchedPhrase,
        });
        if (cmdMatch.matched) {
          return {
            type: 'command',
            command: cmdMatch,
            rawTranscript: rawOutcome.transcript,
          };
        }
      }

      return {
        type: 'answer',
        transcript: rawOutcome.transcript,
        alternatives: rawOutcome.alternatives,
        preEvaluatedResult,
      };
    },
    [resetInactivityTimer, speakEntry]
  );

  // Spoken yes/no confirmation gate (used by start_over_onboarding and reset_progress)
  const confirmSpokenAction = useCallback(
    async (runId: number, promptKey: CommandLineKey): Promise<boolean> => {
      const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);
      const okPrompt = await speakCommandLineKey(runId, promptKey, undefined, {
        endState: MASCOT_STATES.LISTENING,
      });
      if (!okPrompt || runId !== runIdRef.current) return false;

      const res1 = await waitForLearnerResponse(runId, nativeLoc, {
        skipCommandCheck: true,
        initialSilenceTimeoutMs: 7000,
      });
      if (runId !== runIdRef.current || res1 === null) return false;

      if (res1 !== '__SILENCE__' && res1.type === 'answer') {
        const verdict1 = parseYesNoConfirmation(res1.alternatives);
        if (verdict1 === 'yes') return true;
        if (verdict1 === 'no') return false;
      }

      if (nativeLoc !== 'en-IN') {
        const res2 = await waitForLearnerResponse(runId, 'en-IN', {
          skipCommandCheck: true,
          initialSilenceTimeoutMs: 6000,
        });
        if (runId !== runIdRef.current || res2 === null || res2 === '__SILENCE__') {
          return false;
        }
        if (res2.type === 'answer') {
          return parseYesNoConfirmation(res2.alternatives) === 'yes';
        }
      }

      return false;
    },
    [speakCommandLineKey, waitForLearnerResponse]
  );

  // Forward-declared refs to avoid circular useCallback deps between lessons, onboarding, pause loop & commands
  const runLessonFromIndexRef = useRef<
    (startIndex: number, customRunId?: number) => Promise<void>
  >(async () => {});
  const runOnboardingSequenceRef = useRef<
    (
      startStep?: 'ob_name' | 'ob_age' | 'ob_goal' | 'ob_native_lang',
      customRunId?: number
    ) => Promise<void>
  >(async () => {});
  const executeMatchedCommandRef = useRef<
    (cmd: CommandMatchResult, rawTranscript: string, runId: number) => Promise<void>
  >(async () => {});

  const resumeFromCheckpoint = useCallback(
    async (runId: number) => {
      if (runId !== runIdRef.current) return;
      const cp = pausedCheckpointRef.current;
      if (
        cp.phase === 'ob_name' ||
        cp.phase === 'ob_age' ||
        cp.phase === 'ob_goal' ||
        cp.phase === 'ob_native_lang'
      ) {
        await runOnboardingSequenceRef.current(cp.phase, runId);
      } else {
        await runLessonFromIndexRef.current(cp.flatIndex, runId);
      }
    },
    []
  );

  // Periodic passive command listening loop while paused
  const runPausedCommandLoop = useCallback(
    async (runId: number) => {
      while (runId === runIdRef.current && pausedModeRef.current === 'paused') {
        setMascotState(MASCOT_STATES.IDLE);
        await sleep(2400);
        if (runId !== runIdRef.current || pausedModeRef.current !== 'paused') return;

        const outcome = await runCommandListeningWindow(runId, {
          passive: true,
          timeoutMs: 4000,
        });
        if (runId !== runIdRef.current || outcome.status === 'cancelled') return;

        if (outcome.status === 'matched') {
          await executeMatchedCommandRef.current(
            outcome.command,
            outcome.rawTranscript,
            runId
          );
          return;
        }
        if (outcome.status === 'unrecognized') {
          await speakCommandLineKey(runId, 'cmd_not_understood', undefined, {
            endState: MASCOT_STATES.IDLE,
          });
        }
      }
    },
    [runCommandListeningWindow, speakCommandLineKey]
  );

  const resumeAfterCommand = useCallback(
    async (runId: number) => {
      if (runId !== runIdRef.current) return;
      if (pausedModeRef.current === 'paused') {
        setMascotState(MASCOT_STATES.IDLE);
        await runPausedCommandLoop(runId);
      } else if (pausedModeRef.current === 'quiet') {
        setMascotState(MASCOT_STATES.IDLE);
      } else {
        await resumeFromCheckpoint(runId);
      }
    },
    [resumeFromCheckpoint, runPausedCommandLoop]
  );

  // Central execution of matched voice commands via commandRegistry.ts
  const executeMatchedCommand = useCallback(
    async (cmd: CommandMatchResult, rawTranscript: string, runId: number) => {
      if (!cmd.matched || !cmd.commandId || !cmd.action) return;
      if (runId !== runIdRef.current) return;

      const handler = getCommandHandler(cmd.commandId, cmd.action);
      if (!handler) {
        await speakCommandLineKey(runId, 'cmd_not_understood');
        await resumeAfterCommand(runId);
        return;
      }

      const handlers: CommandRuntimeHandlers = {
        changeLanguage: async (language) => {
          const nextPack =
            customPacks[language] ??
            DEFAULT_LANGUAGE_PACKS[language] ??
            DEFAULT_LANGUAGE_PACKS.mr;
          langPackRef.current = nextPack;

          const nextSettings: AppSettings = {
            ...settingsRef.current,
            nativeLanguage: language,
          };
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          saveSettings(nextSettings);

          if (profileRef.current) {
            const nextProfile: LearnerProfile = {
              ...profileRef.current,
              native_language: language,
            };
            profileRef.current = nextProfile;
            setProfile(nextProfile);
            saveProfile(nextProfile);
          }

          const key: CommandLineKey =
            language === 'mr'
              ? 'cmd_lang_switched_mr'
              : language === 'hi'
                ? 'cmd_lang_switched_hi'
                : 'cmd_lang_switched_en';

          await speakCommandLineKey(runId, key, undefined, {
            packOverride: nextPack,
            langOverride: language,
            endState: MASCOT_STATES.HAPPY,
          });
          await resumeAfterCommand(runId);
        },

        showProgress: async () => {
          const total = flatActivitiesRef.current.length;
          const done = progressRef.current.completedActivityIds.length;
          const cpIdx = pausedCheckpointRef.current.flatIndex;
          const curLevel =
            flatActivitiesRef.current[cpIdx]?.level.order ??
            progressRef.current.unlockedLevelOrder ??
            1;
          const streak = progressRef.current.streakCount;

          if (progressOverlayTimerRef.current !== null) {
            window.clearTimeout(progressOverlayTimerRef.current);
          }
          setProgressOverlay({ level: curLevel, done, total, streak });
          progressOverlayTimerRef.current = window.setTimeout(() => {
            setProgressOverlay(null);
            progressOverlayTimerRef.current = null;
          }, 6000);

          await speakCommandLineKey(
            runId,
            'cmd_show_progress',
            { done, total, level: curLevel },
            { endState: MASCOT_STATES.HAPPY }
          );
          await resumeAfterCommand(runId);
        },

        pause: async () => {
          pausedModeRef.current = 'paused';
          setPausedMode('paused');
          await speakCommandLineKey(runId, 'cmd_paused', undefined, {
            endState: MASCOT_STATES.IDLE,
          });
          await runPausedCommandLoop(runId);
        },

        resume: async () => {
          pausedModeRef.current = 'none';
          setPausedMode('none');
          await speakCommandLineKey(runId, 'cmd_resumed', undefined, {
            endState: MASCOT_STATES.HAPPY,
          });
          await resumeFromCheckpoint(runId);
        },

        stopTalking: async () => {
          pausedModeRef.current = 'quiet';
          setPausedMode('quiet');
          stopSpeaking();
          stopActiveRecognition();
          recognitionRef.current?.abort();
          recognitionRef.current = null;
          setMouthOpen(0);
          setMascotState(MASCOT_STATES.IDLE);
        },

        repeat: async () => {
          const last = lastSpokenContextRef.current;
          if (last && last.text) {
            await speakLine(runId, last.text, last.locale, {
              lineId: last.lineId,
              audio: last.audio,
              rateMultiplier: 0.72,
              endState: MASCOT_STATES.POINT,
              skipRecordLastSpoken: true,
            });
          } else {
            await speakCommandLineKey(runId, 'cmd_nothing_to_repeat');
          }
          await resumeAfterCommand(runId);
        },

        adjustSpeed: async (delta) => {
          const nativeLang = settingsRef.current.nativeLanguage;
          const curNativeRate =
            settingsRef.current.speechSpeedByLang?.[nativeLang] ??
            settingsRef.current.speechSpeed;
          const nextNativeRate = Number(
            Math.min(1.35, Math.max(0.6, curNativeRate + delta)).toFixed(2)
          );
          const curEnRate =
            settingsRef.current.speechSpeedByLang?.en ??
            settingsRef.current.speechSpeed;
          const nextEnRate = Number(
            Math.min(1.35, Math.max(0.6, curEnRate + delta)).toFixed(2)
          );

          const nextSettings: AppSettings = {
            ...settingsRef.current,
            speechSpeed: nextNativeRate,
            speechSpeedByLang: {
              ...settingsRef.current.speechSpeedByLang,
              [nativeLang]: nextNativeRate,
              en: nativeLang === 'en' ? nextNativeRate : nextEnRate,
            },
          };
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          saveSettings(nextSettings);
          configureSpeechPreferences({ rateByLang: nextSettings.speechSpeedByLang });

          await speakCommandLineKey(
            runId,
            delta < 0 ? 'cmd_slower' : 'cmd_faster',
            undefined,
            { endState: MASCOT_STATES.HAPPY }
          );
          await resumeAfterCommand(runId);
        },

        nextSentence: async () => {
          const list = flatActivitiesRef.current;
          const total = Math.max(1, list.length);
          const nextIdx = (pausedCheckpointRef.current.flatIndex + 1) % total;
          pausedModeRef.current = 'none';
          setPausedMode('none');
          pausedCheckpointRef.current = { phase: 'lesson', flatIndex: nextIdx };
          await speakCommandLineKey(runId, 'cmd_next_sentence', undefined, {
            endState: MASCOT_STATES.POINT,
          });
          await runLessonFromIndexRef.current(nextIdx, runId);
        },

        previousSentence: async () => {
          const list = flatActivitiesRef.current;
          const total = Math.max(1, list.length);
          const prevIdx =
            (pausedCheckpointRef.current.flatIndex - 1 + total) % total;
          pausedModeRef.current = 'none';
          setPausedMode('none');
          pausedCheckpointRef.current = { phase: 'lesson', flatIndex: prevIdx };
          await speakCommandLineKey(runId, 'cmd_previous_sentence', undefined, {
            endState: MASCOT_STATES.POINT,
          });
          await runLessonFromIndexRef.current(prevIdx, runId);
        },

        setCaptions: async (enabled) => {
          const nextSettings: AppSettings = {
            ...settingsRef.current,
            captionsEnabled: enabled,
          };
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          saveSettings(nextSettings);

          await speakCommandLineKey(
            runId,
            enabled ? 'cmd_captions_on' : 'cmd_captions_off',
            undefined,
            { endState: MASCOT_STATES.HAPPY }
          );
          await resumeAfterCommand(runId);
        },

        whatCanISay: async () => {
          await speakCommandLineKey(runId, 'cmd_help_list', undefined, {
            endState: MASCOT_STATES.HAPPY,
          });
          await resumeAfterCommand(runId);
        },

        whatIsMyName: async () => {
          const name = profileRef.current?.name?.trim() || onboardingDraftRef.current.name?.trim();
          if (name) {
            await speakCommandLineKey(
              runId,
              'cmd_what_is_my_name',
              { name },
              { endState: MASCOT_STATES.HAPPY }
            );
          } else {
            await speakCommandLineKey(runId, 'cmd_what_is_my_name_unknown', undefined, {
              endState: MASCOT_STATES.THINKING,
            });
          }
          await resumeAfterCommand(runId);
        },

        whatLevel: async () => {
          const cpIdx = pausedCheckpointRef.current.flatIndex;
          const item = flatActivitiesRef.current[cpIdx] ?? flatActivitiesRef.current[0];
          const levelNum = item?.level.order ?? 1;
          const unitIdx =
            item?.level.units.findIndex((u) => u.id === item.unit.id) ?? 0;
          const unitNum = Math.max(1, unitIdx + 1);
          await speakCommandLineKey(
            runId,
            'cmd_what_level',
            { level: levelNum, unit: unitNum },
            { endState: MASCOT_STATES.HAPPY }
          );
          await resumeAfterCommand(runId);
        },

        startOverOnboarding: async () => {
          const confirmed = await confirmSpokenAction(runId, 'cmd_confirm_start_over');
          if (runId !== runIdRef.current) return;
          if (!confirmed) {
            await speakCommandLineKey(runId, 'cmd_cancelled', undefined, {
              endState: MASCOT_STATES.IDLE,
            });
            await resumeAfterCommand(runId);
            return;
          }
          pausedModeRef.current = 'none';
          setPausedMode('none');
          await runOnboardingSequenceRef.current('ob_name', runId);
        },

        resetProgress: async () => {
          const confirmed = await confirmSpokenAction(runId, 'cmd_confirm_reset_progress');
          if (runId !== runIdRef.current) return;
          if (!confirmed) {
            await speakCommandLineKey(runId, 'cmd_cancelled', undefined, {
              endState: MASCOT_STATES.IDLE,
            });
            await resumeAfterCommand(runId);
            return;
          }
          pausedModeRef.current = 'none';
          setPausedMode('none');
          clearProfile();
          const blankProgress: ProgressState = {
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
          saveProgress(blankProgress);
          progressRef.current = blankProgress;
          profileRef.current = null;
          setProfile(null);
          setProgress(blankProgress);
          setCurrentFlatIndex(0);
          currentFlatIndexRef.current = 0;

          await speakCommandLineKey(runId, 'cmd_reset_done', undefined, {
            endState: MASCOT_STATES.WAVE,
          });
          if (runId === runIdRef.current) {
            setCurrentCaption('');
            setTempCaption('');
            setMascotState(MASCOT_STATES.WAVE);
            setPhase('awaiting_start');
          }
        },
      };

      await handler({
        commandId: cmd.commandId,
        action: cmd.action,
        params: cmd.params,
        rawTranscript,
        handlers,
      });
    },
    [
      confirmSpokenAction,
      customPacks,
      resumeAfterCommand,
      resumeFromCheckpoint,
      runPausedCommandLoop,
      speakCommandLineKey,
      speakLine,
    ]
  );

  executeMatchedCommandRef.current = executeMatchedCommand;

  // Core voice-first lesson loop starting at flatIndex
  const runLessonFromIndex = useCallback(
    async (startIndex: number, customRunId?: number) => {
      const runId = customRunId ?? ++runIdRef.current;
      pausedModeRef.current = 'none';
      setPausedMode('none');
      setPhase('lesson');
      phaseRef.current = 'lesson';

      let idx = startIndex;
      while (runId === runIdRef.current) {
        const list = flatActivitiesRef.current;
        if (!list.length) return;
        if (idx >= list.length) {
          idx = 0;
        }
        setCurrentFlatIndex(idx);
        currentFlatIndexRef.current = idx;
        pausedCheckpointRef.current = { phase: 'lesson', flatIndex: idx };
        lessonAttemptRef.current = 1;
        consecutiveMicFailuresRef.current = 0;

        const item = list[idx];
        const act = item.activity;

        // Persist exact sentence position for returning users
        setProgress((prev) => {
          const next = { ...prev, currentActivityId: act.id };
          saveProgress(next);
          return next;
        });

        let sentenceCompleted = false;
        while (!sentenceCompleted && runId === runIdRef.current) {
          const pack = langPackRef.current;
          const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);
          const targetLoc =
            curriculum.target_language === 'en' ? 'en-IN' : curriculum.target_language;
          const isRetry = lessonAttemptRef.current > 1;
          const isConversation = act.type === 'conversation_turn';
          const meaning = getSentenceMeaning(pack, act.sentenceId);
          const promptEntry = isConversation
            ? pack.feedback.answerInEnglish
            : pack.feedback.nowYouSayIt;

          // Preload the next 2 upcoming lines in background so there is zero gap
          preloadAudioLines([
            { lineId: meaning.id ?? act.sentenceId, audio: meaning.audio, language: nativeLoc },
            { lineId: promptEntry.id, audio: promptEntry.audio, language: nativeLoc },
          ]);

          // 1. For repeat_sentence, clearly announce "Repeat after me" before speaking the sentence
          setMascotState(MASCOT_STATES.POINT);
          if (!isConversation && !isRetry) {
            const okIntro = await speakEntry(runId, pack.feedback.repeatAfterMe, nativeLoc, {
              fallbackId: 'repeat_after_me',
              endState: MASCOT_STATES.POINT,
            });
            if (!okIntro) return;
          }

          // 2. Mithu speaks the English sentence or asks the conversation question (slower on retry)
          const ok1 = await speakLine(runId, act.targetText, targetLoc, {
            lineId: `target_${act.sentenceId}`,
            rateMultiplier: isRetry ? 0.72 : 1,
            endState: MASCOT_STATES.POINT,
          });
          if (!ok1) return;

          // 3. On first attempt, explain the meaning aloud in learner's language
          if (!isRetry && meaning.text) {
            const ok2 = await speakEntry(runId, meaning, nativeLoc, {
              fallbackId: act.sentenceId,
              endState: MASCOT_STATES.POINT,
            });
            if (!ok2) return;
          }

          // Preload praise + next sentence meaning while waiting for learner response
          const nextAct = list[idx + 1 < list.length ? idx + 1 : 0]?.activity;
          const nextMeaning = nextAct ? getSentenceMeaning(pack, nextAct.sentenceId) : null;
          const upcomingPraise = pack.feedback.praiseLines[praiseCursorRef.current % pack.feedback.praiseLines.length];
          preloadAudioLines([
            { lineId: upcomingPraise.id, audio: upcomingPraise.audio, language: nativeLoc },
            ...(nextMeaning
              ? [{ lineId: nextMeaning.id ?? nextAct.sentenceId, audio: nextMeaning.audio, language: nativeLoc }]
              : []),
          ]);

          // 4. Prompt learner: answer in English (conversation) OR repeat (sentence)
          const ok3 = await speakEntry(runId, promptEntry, nativeLoc, {
            fallbackId: isConversation ? 'answer_in_english' : 'now_you_say_it',
            endState: MASCOT_STATES.LISTENING,
          });
          if (!ok3) return;

          // 5. Auto-listen in en-IN (answer-first for repeat_sentence; command-first for conversation_turn)
          const response = await waitForLearnerResponse(runId, targetLoc, {
            repeatAnswerFirstActivity: act.type === 'repeat_sentence' ? act : undefined,
          });
          if (runId !== runIdRef.current || response === null) return;

          if (response === '__SILENCE__') {
            await speakEntry(runId, pack.feedback.silencePrompt, nativeLoc, {
              fallbackId: 'silence_prompt',
              endState: MASCOT_STATES.RETRY,
              skipRecordLastSpoken: true,
            });
            continue;
          }

          if (response.type === 'command') {
            await executeMatchedCommandRef.current(
              response.command,
              response.rawTranscript,
              runId
            );
            return;
          }

          // 6. Think while evaluating across all recognition alternatives
          setMascotState(MASCOT_STATES.THINKING);
          await sleep(320);
          if (runId !== runIdRef.current) return;

          const candidates = response.alternatives.length
            ? response.alternatives
            : [response.transcript];

          const result =
            response.preEvaluatedResult ?? evaluateActivityAlternatives(act, candidates);

          if (result.passed) {
            sentenceCompleted = true;

            // Update progress & streak
            setProgress((prev) => {
              const withStreak = updateStreakOnPractice(prev);
              const completedActivityIds = prev.completedActivityIds.includes(act.id)
                ? prev.completedActivityIds
                : [...prev.completedActivityIds, act.id];

              const unitDone = item.unit.activities.every((a) =>
                completedActivityIds.includes(a.id)
              );
              const completedUnitIds =
                unitDone && !prev.completedUnitIds.includes(item.unit.id)
                  ? [...prev.completedUnitIds, item.unit.id]
                  : prev.completedUnitIds;

              const nextUnlocked = item.isLastInLevel
                ? Math.max(prev.unlockedLevelOrder, item.level.order + 1)
                : prev.unlockedLevelOrder;

              const nextIdx = idx + 1 < list.length ? idx + 1 : 0;
              const next: ProgressState = {
                ...withStreak,
                completedActivityIds,
                completedUnitIds,
                unlockedLevelOrder: nextUnlocked,
                currentActivityId: list[nextIdx]?.activity.id ?? null,
              };
              saveProgress(next);
              return next;
            });

            const isEndOfUnit =
              item.unit.activities[item.unit.activities.length - 1]?.id === act.id;

            if (item.isLastInLevel) {
              setMascotState(MASCOT_STATES.CELEBRATE);
              const lvlLine = pack.feedback.levelCompleteLines[0];
              await speakEntry(runId, lvlLine, nativeLoc, {
                fallbackId: 'level_complete_01',
                endState: MASCOT_STATES.CELEBRATE,
              });
              await sleep(500);
            } else {
              const praises = pack.feedback.praiseLines;
              const praiseIdx = praiseCursorRef.current % praises.length;
              const praise = praises[praiseIdx];
              praiseCursorRef.current += 1;
              setMascotState(
                result.score === 1 ? MASCOT_STATES.CELEBRATE : MASCOT_STATES.HAPPY
              );
              await speakEntry(runId, praise, nativeLoc, {
                fallbackId: `praise_0${praiseIdx + 1}`,
                endState: MASCOT_STATES.HAPPY,
              });
              if (isEndOfUnit) {
                await speakEntry(runId, pack.feedback.unitCompletePrompt, nativeLoc, {
                  fallbackId: 'unit_complete',
                  endState: MASCOT_STATES.CELEBRATE,
                });
              }
              await sleep(250);
            }

            // Mithu teaches voice commands once more after the learner's first lesson sentence
            if (!progressRef.current.firstSentenceCommandHintDone && runId === runIdRef.current) {
              setProgress((prev) => {
                const next: ProgressState = { ...prev, firstSentenceCommandHintDone: true };
                progressRef.current = next;
                saveProgress(next);
                return next;
              });
              const okHint = await speakCommandLineKey(runId, 'cmd_hint_teach', undefined, {
                endState: MASCOT_STATES.HAPPY,
              });
              if (!okHint) return;
            }
          } else if (lessonAttemptRef.current < APP_CONFIG.maxAttempts) {
            lessonAttemptRef.current += 1;
            const retries = pack.feedback.retryLines;
            const retryIdx = retryCursorRef.current % retries.length;
            const retryLine = retries[retryIdx];
            retryCursorRef.current += 1;
            setMascotState(MASCOT_STATES.RETRY);
            await speakEntry(runId, retryLine, nativeLoc, {
              fallbackId: `retry_0${retryIdx + 1}`,
              endState: MASCOT_STATES.RETRY,
            });
          } else {
            // 3rd attempt used: show/speak answer gently and move on
            sentenceCompleted = true;
            const reveals = pack.feedback.revealAnswerLines;
            const revealIdx = retryCursorRef.current % reveals.length;
            const reveal = reveals[revealIdx];
            retryCursorRef.current += 1;
            setMascotState(MASCOT_STATES.POINT);
            await speakEntry(runId, reveal, nativeLoc, {
              fallbackId: `reveal_0${revealIdx + 1}`,
              endState: MASCOT_STATES.POINT,
            });
            const sampleAnswer = isConversation
              ? (act.answerVariants?.[0] ?? act.targetText)
              : act.targetText;
            await speakLine(runId, sampleAnswer, targetLoc, {
              lineId: `target_${act.sentenceId}`,
              rateMultiplier: 0.72,
              endState: MASCOT_STATES.POINT,
            });
            await sleep(400);
          }
        }

        idx += 1;
      }
    },
    [curriculum.target_language, speakCommandLineKey, speakEntry, speakLine, waitForLearnerResponse]
  );

  runLessonFromIndexRef.current = runLessonFromIndex;

  // Voice-first Onboarding sequence
  const runOnboardingSequence = useCallback(
    async (
      startStep: 'ob_name' | 'ob_age' | 'ob_goal' | 'ob_native_lang' = 'ob_name',
      customRunId?: number
    ) => {
      const runId = customRunId ?? ++runIdRef.current;
      pausedModeRef.current = 'none';
      setPausedMode('none');
      let step: AppPhase = startStep;
      setPhase(step);
      phaseRef.current = step;
      pausedCheckpointRef.current = { phase: step, flatIndex: currentFlatIndexRef.current };

      // Wave greeting on initial start
      if (step === 'ob_name') {
        const pack = langPackRef.current;
        const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);
        preloadAudioLines([
          { lineId: pack.onboarding.askName.id, audio: pack.onboarding.askName.audio, language: nativeLoc },
          { lineId: pack.onboarding.confirmName.id, audio: pack.onboarding.confirmName.audio, language: nativeLoc },
        ]);
        setMascotState(MASCOT_STATES.WAVE);
        const ok = await speakEntry(runId, pack.onboarding.waveGreeting, nativeLoc, {
          fallbackId: 'greeting_01',
          endState: MASCOT_STATES.WAVE,
        });
        if (!ok) return;
      }

      while (runId === runIdRef.current) {
        const pack = langPackRef.current;
        const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);

        if (step === 'ob_name') {
          setPhase('ob_name');
          phaseRef.current = 'ob_name';
          pausedCheckpointRef.current = { phase: 'ob_name', flatIndex: currentFlatIndexRef.current };
          consecutiveMicFailuresRef.current = 0;
          const ok = await speakEntry(runId, pack.onboarding.askName, nativeLoc, {
            fallbackId: 'onboarding_ask_name',
          });
          if (!ok) return;

          const ans = await waitForLearnerResponse(runId, 'en-IN');
          if (runId !== runIdRef.current || ans === null) return;
          if (ans === '__SILENCE__') {
            await speakEntry(runId, pack.feedback.silencePrompt, nativeLoc, {
              fallbackId: 'silence_prompt',
              endState: MASCOT_STATES.RETRY,
              skipRecordLastSpoken: true,
            });
            continue;
          }
          if (ans.type === 'command') {
            await executeMatchedCommandRef.current(ans.command, ans.rawTranscript, runId);
            return;
          }
          const cleanedName = ans.transcript.trim();
          onboardingDraftRef.current.name = cleanedName;
          preloadAudioLines([
            { lineId: pack.onboarding.askAge.id, audio: pack.onboarding.askAge.audio, language: nativeLoc },
            { lineId: pack.onboarding.askGoal.id, audio: pack.onboarding.askGoal.audio, language: nativeLoc },
          ]);
          setMascotState(MASCOT_STATES.HAPPY);
          await speakEntry(runId, pack.onboarding.confirmName, nativeLoc, {
            fallbackId: 'onboarding_confirm_name',
            textOverride: interpolateText(pack.onboarding.confirmName.text, { name: cleanedName }),
            endState: MASCOT_STATES.HAPPY,
          });
          step = 'ob_age';
          continue;
        }

        if (step === 'ob_age') {
          setPhase('ob_age');
          phaseRef.current = 'ob_age';
          pausedCheckpointRef.current = { phase: 'ob_age', flatIndex: currentFlatIndexRef.current };
          consecutiveMicFailuresRef.current = 0;
          const ok = await speakEntry(runId, pack.onboarding.askAge, nativeLoc, {
            fallbackId: 'onboarding_ask_age',
            textOverride: interpolateText(pack.onboarding.askAge.text, {
              name: onboardingDraftRef.current.name,
            }),
          });
          if (!ok) return;

          const ans = await waitForLearnerResponse(runId, 'en-IN');
          if (runId !== runIdRef.current || ans === null) return;
          if (ans === '__SILENCE__') {
            await speakEntry(runId, pack.feedback.silencePrompt, nativeLoc, {
              fallbackId: 'silence_prompt',
              endState: MASCOT_STATES.RETRY,
              skipRecordLastSpoken: true,
            });
            continue;
          }
          if (ans.type === 'command') {
            await executeMatchedCommandRef.current(ans.command, ans.rawTranscript, runId);
            return;
          }
          let parsedAge: number | null = null;
          for (const alt of ans.alternatives) {
            parsedAge = parseAgeFromInput(alt);
            if (parsedAge !== null) break;
          }
          if (parsedAge === null) {
            setMascotState(MASCOT_STATES.RETRY);
            await speakEntry(runId, pack.onboarding.invalidAge, nativeLoc, {
              fallbackId: 'onboarding_invalid_age',
              endState: MASCOT_STATES.RETRY,
            });
            continue;
          }
          onboardingDraftRef.current.age = parsedAge;
          preloadAudioLines([
            { lineId: pack.onboarding.askGoal.id, audio: pack.onboarding.askGoal.audio, language: nativeLoc },
            { lineId: pack.onboarding.askNativeLang.id, audio: pack.onboarding.askNativeLang.audio, language: nativeLoc },
          ]);
          setMascotState(MASCOT_STATES.HAPPY);
          await speakEntry(runId, pack.onboarding.confirmAge, nativeLoc, {
            fallbackId: 'onboarding_confirm_age',
            endState: MASCOT_STATES.HAPPY,
          });
          step = 'ob_goal';
          continue;
        }

        if (step === 'ob_goal') {
          setPhase('ob_goal');
          phaseRef.current = 'ob_goal';
          pausedCheckpointRef.current = { phase: 'ob_goal', flatIndex: currentFlatIndexRef.current };
          consecutiveMicFailuresRef.current = 0;
          const ok = await speakEntry(runId, pack.onboarding.askGoal, nativeLoc, {
            fallbackId: 'onboarding_ask_goal',
          });
          if (!ok) return;

          const ans = await waitForLearnerResponse(runId, nativeLoc);
          if (runId !== runIdRef.current || ans === null) return;
          if (ans === '__SILENCE__') {
            await speakEntry(runId, pack.feedback.silencePrompt, nativeLoc, {
              fallbackId: 'silence_prompt',
              endState: MASCOT_STATES.RETRY,
              skipRecordLastSpoken: true,
            });
            continue;
          }
          if (ans.type === 'command') {
            await executeMatchedCommandRef.current(ans.command, ans.rawTranscript, runId);
            return;
          }
          let chosenGoal: LearningGoal = 'other';
          for (const alt of ans.alternatives) {
            const g = parseGoalFromInput(alt);
            if (g !== 'other') {
              chosenGoal = g;
              break;
            }
          }
          onboardingDraftRef.current.goal = chosenGoal;
          setMascotState(MASCOT_STATES.HAPPY);
          step = 'ob_native_lang';
          continue;
        }

        if (step === 'ob_native_lang') {
          setPhase('ob_native_lang');
          phaseRef.current = 'ob_native_lang';
          pausedCheckpointRef.current = {
            phase: 'ob_native_lang',
            flatIndex: currentFlatIndexRef.current,
          };
          consecutiveMicFailuresRef.current = 0;
          const ok = await speakEntry(runId, pack.onboarding.askNativeLang, nativeLoc, {
            fallbackId: 'onboarding_ask_lang',
          });
          if (!ok) return;

          const ans = await waitForLearnerResponse(runId, nativeLoc);
          if (runId !== runIdRef.current || ans === null) return;
          if (ans === '__SILENCE__') {
            await speakEntry(runId, pack.feedback.silencePrompt, nativeLoc, {
              fallbackId: 'silence_prompt',
              endState: MASCOT_STATES.RETRY,
              skipRecordLastSpoken: true,
            });
            continue;
          }
          if (ans.type === 'command') {
            await executeMatchedCommandRef.current(ans.command, ans.rawTranscript, runId);
            return;
          }
          let parsedLang: NativeLanguageCode | null = null;
          for (const alt of ans.alternatives) {
            parsedLang = parseNativeLangFromInput(alt);
            if (parsedLang !== null) break;
          }
          const chosenLang = parsedLang ?? settingsRef.current.nativeLanguage;
          const nextPack =
            customPacks[chosenLang] ?? DEFAULT_LANGUAGE_PACKS[chosenLang] ?? DEFAULT_LANGUAGE_PACKS.mr;
          langPackRef.current = nextPack;

          const nextSettings: AppSettings = {
            ...settingsRef.current,
            nativeLanguage: chosenLang,
          };
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          saveSettings(nextSettings);

          const newProfile: LearnerProfile = {
            name: onboardingDraftRef.current.name || 'Friend',
            age: onboardingDraftRef.current.age || 22,
            goal: onboardingDraftRef.current.goal,
            native_language: chosenLang,
            target_language: curriculum.target_language,
            onboardingCompleted: true,
            createdAt: new Date().toISOString(),
          };
          setProfile(newProfile);
          profileRef.current = newProfile;
          saveProfile(newProfile);

          const chosenLocale = mapNativeLangToSpeechLocale(chosenLang);
          preloadAudioLines([
            {
              lineId: nextPack.feedback.repeatAfterMe.id,
              audio: nextPack.feedback.repeatAfterMe.audio,
              language: chosenLocale,
            },
            {
              lineId: nextPack.sentences['l1_u1_s1']?.id ?? 'l1_u1_s1',
              audio: nextPack.sentences['l1_u1_s1']?.audio,
              language: chosenLocale,
            },
          ]);

          setMascotState(MASCOT_STATES.CELEBRATE);
          const okStart = await speakEntry(runId, nextPack.onboarding.startLessonsLine, chosenLocale, {
            fallbackId: 'onboarding_start_lessons',
            endState: MASCOT_STATES.CELEBRATE,
          });
          if (!okStart) return;

          // Teach voice commands once at the end of onboarding
          if (!progressRef.current.onboardingCommandHintDone && runId === runIdRef.current) {
            setProgress((prev) => {
              const next: ProgressState = { ...prev, onboardingCommandHintDone: true };
              progressRef.current = next;
              saveProgress(next);
              return next;
            });
            const okHint = await speakCommandLineKey(runId, 'cmd_hint_teach', undefined, {
              packOverride: nextPack,
              langOverride: chosenLang,
              endState: MASCOT_STATES.HAPPY,
            });
            if (!okHint) return;
          }

          await runLessonFromIndex(0, runId);
          return;
        }
      }
    },
    [
      curriculum.target_language,
      customPacks,
      runLessonFromIndex,
      speakCommandLineKey,
      speakEntry,
      waitForLearnerResponse,
    ]
  );

  runOnboardingSequenceRef.current = runOnboardingSequence;

  // Returning user welcome + resume exact sentence
  const runReturningWelcomeAndResume = useCallback(async () => {
    const runId = ++runIdRef.current;
    pausedModeRef.current = 'none';
    setPausedMode('none');
    const prof = profileRef.current;
    const pack = langPackRef.current;
    const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);

    const list = flatActivitiesRef.current;
    const savedId = progressRef.current.currentActivityId;
    let resumeIdx = savedId ? list.findIndex((item) => item.activity.id === savedId) : -1;
    if (resumeIdx < 0) {
      const nextUnfinished = list.findIndex(
        (item) => !progressRef.current.completedActivityIds.includes(item.activity.id)
      );
      resumeIdx = nextUnfinished >= 0 ? nextUnfinished : 0;
    }
    pausedCheckpointRef.current = { phase: 'lesson', flatIndex: resumeIdx };

    const resumeAct = list[resumeIdx]?.activity;
    const resumeMeaning = resumeAct ? getSentenceMeaning(pack, resumeAct.sentenceId) : null;
    preloadAudioLines([
      { lineId: pack.feedback.repeatAfterMe.id, audio: pack.feedback.repeatAfterMe.audio, language: nativeLoc },
      ...(resumeMeaning
        ? [{ lineId: resumeMeaning.id ?? resumeAct.sentenceId, audio: resumeMeaning.audio, language: nativeLoc }]
        : []),
    ]);

    setMascotState(MASCOT_STATES.WAVE);
    const greeting = interpolateText(pack.onboarding.returningGreeting.text, {
      name: prof?.name ?? '',
    });
    const ok = await speakEntry(runId, pack.onboarding.returningGreeting, nativeLoc, {
      fallbackId: 'welcome_back',
      textOverride: greeting,
      endState: MASCOT_STATES.WAVE,
    });
    if (!ok) return;

    await runLessonFromIndex(resumeIdx, runId);
  }, [runLessonFromIndex, speakEntry]);

  // Wake Mithu from 60s inactivity sleepy state with a quick wave, a small hop, and a greeting
  const handleWakeFromSleepy = useCallback(async () => {
    setIsSleepy(false);
    pausedModeRef.current = 'none';
    setPausedMode('none');
    resetInactivityTimer();
    const runId = ++runIdRef.current;
    const pack = langPackRef.current;
    const nativeLoc = mapNativeLangToSpeechLocale(settingsRef.current.nativeLanguage);

    if (idleEndTimerRef.current !== null) {
      window.clearTimeout(idleEndTimerRef.current);
      idleEndTimerRef.current = null;
    }
    setMascotState(MASCOT_STATES.WAVE);
    if (!prefersReducedMotion) {
      setActiveIdleBehavior({
        name: 'wake_hop',
        label: 'Wake wave & hop',
        type: 'tiny_hop',
        pose: MASCOT_STATES.WAVE,
        duration: 850,
        direction: 'right',
        runKey: ++idleRunKeyRef.current,
      });
      idleEndTimerRef.current = window.setTimeout(() => {
        setActiveIdleBehavior((prev) => (prev?.name === 'wake_hop' ? null : prev));
        idleEndTimerRef.current = null;
      }, 850);
    }

    const ok = await speakEntry(runId, pack.onboarding.wakeGreeting, nativeLoc, {
      fallbackId: 'wake_greeting',
      endState: MASCOT_STATES.IDLE,
    });
    if (!ok) return;

    await resumeFromCheckpoint(runId);
  }, [prefersReducedMotion, resetInactivityTimer, resumeFromCheckpoint, speakEntry]);

  const clearBgHoldTimer = useCallback(() => {
    if (bgHoldTimerRef.current !== null) {
      window.clearTimeout(bgHoldTimerRef.current);
      bgHoldTimerRef.current = null;
    }
    bgHoldOriginRef.current = null;
  }, []);

  const handleBgPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (diagnosticsOpen || progressOpen || settingsOpen || customizeOpen) return;
    clearBgHoldTimer();
    bgHoldTriggeredRef.current = false;
    bgHoldOriginRef.current = { x: e.clientX, y: e.clientY };
    bgHoldTimerRef.current = window.setTimeout(() => {
      bgHoldTimerRef.current = null;
      bgHoldTriggeredRef.current = true;
      setDiagnosticsOpen(true);
    }, 2000);
  };

  const handleBgPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = bgHoldOriginRef.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 12) {
      clearBgHoldTimer();
    }
  };

  // First tap anywhere starts the experience + requests mic permission explicitly via getUserMedia
  const handleScreenTap = () => {
    if (bgHoldTriggeredRef.current) {
      bgHoldTriggeredRef.current = false;
      return;
    }

    if (diagnosticsOpen || progressOpen || settingsOpen || customizeOpen) {
      return;
    }

    if (phase === 'awaiting_start') {
      resetInactivityTimer();
      // Request getUserMedia synchronously inside the first user tap, releasing tracks immediately
      warmupPromiseRef.current = warmupMicrophonePermission();
      if (profile?.onboardingCompleted) {
        void runReturningWelcomeAndResume();
      } else {
        void runOnboardingSequence('ob_name');
      }
      return;
    }

    if (isSleepy) {
      void handleWakeFromSleepy();
      return;
    }

    // Tapping empty background (not Mithu) reveals the 5-second control row
    resetInactivityTimer();
    showControlsTemporarily();
  };

  // "Call Mithu" gesture: tap Mithu anytime to interrupt speech, show listening pose, & open up to 8s command window
  const handleMascotTap = async (e: React.MouseEvent) => {
    if (phase === 'awaiting_start') {
      // Let screen tap start on initial load
      return;
    }
    e.stopPropagation();
    if (diagnosticsOpen || progressOpen || settingsOpen || customizeOpen) {
      return;
    }
    if (isSleepy) {
      void handleWakeFromSleepy();
      return;
    }

    resetInactivityTimer();

    if (pausedModeRef.current === 'none') {
      pausedCheckpointRef.current = {
        phase: phaseRef.current,
        flatIndex: currentFlatIndexRef.current,
      };
    }

    cancelOngoingSpeechAndMic();
    const cmdRunId = runIdRef.current;
    setMascotState(MASCOT_STATES.LISTENING);

    const outcome = await runCommandListeningWindow(cmdRunId, {
      passive: false,
      timeoutMs: 8000,
    });
    if (cmdRunId !== runIdRef.current || outcome.status === 'cancelled') {
      return;
    }

    if (outcome.status === 'matched') {
      await executeMatchedCommandRef.current(
        outcome.command,
        outcome.rawTranscript,
        cmdRunId
      );
      return;
    }

    if (outcome.status === 'unrecognized') {
      await speakCommandLineKey(cmdRunId, 'cmd_not_understood', undefined, {
        endState: MASCOT_STATES.IDLE,
      });
    }

    await resumeAfterCommand(cmdRunId);
  };

  const handleReplay = () => {
    resetInactivityTimer();
    showControlsTemporarily();
    pausedModeRef.current = 'none';
    setPausedMode('none');
    cancelOngoingSpeechAndMic();
    if (phase === 'lesson') {
      void runLessonFromIndex(currentFlatIndexRef.current);
    } else if (
      phase === 'ob_name' ||
      phase === 'ob_age' ||
      phase === 'ob_goal' ||
      phase === 'ob_native_lang'
    ) {
      void runOnboardingSequence(phase);
    }
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleSelectNativeLang = (code: NativeLanguageCode) => {
    handleUpdateSettings({ nativeLanguage: code });
    if (profile) {
      const updated = { ...profile, native_language: code };
      setProfile(updated);
      saveProfile(updated);
    }
  };

  const handleTypingFallbackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    resetInactivityTimer();
    const val = typedInput.trim();
    if (!val) return;
    if (activePromptResolveRef.current) {
      const res = activePromptResolveRef.current;
      activePromptResolveRef.current = null;
      consecutiveMicFailuresRef.current = 0;
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setShowTypingFallback(false);
      setTypedInput('');
      res({ transcript: val, alternatives: [val] });
    }
  };

  const handleSaveSentence = (params: {
    levelId: string;
    unitId: string;
    activityId?: string;
    sentenceId: string;
    targetText: string;
    meaningText: string;
    passThreshold: number;
    answerVariants: string[];
  }) => {
    const nextCurriculum: Curriculum = {
      ...curriculum,
      levels: curriculum.levels.map((lvl) => {
        if (lvl.id !== params.levelId) return lvl;
        return {
          ...lvl,
          units: lvl.units.map((u) => {
            if (u.id !== params.unitId) return u;
            if (params.activityId) {
              return {
                ...u,
                activities: u.activities.map((a) =>
                  a.id === params.activityId
                    ? {
                        ...a,
                        targetText: params.targetText,
                        passThreshold: params.passThreshold,
                        answerVariants: params.answerVariants,
                      }
                    : a
                ),
              };
            }
            const newId = `act_custom_${Date.now()}`;
            return {
              ...u,
              activities: [
                ...u.activities,
                {
                  id: newId,
                  type: 'repeat_sentence',
                  sentenceId: params.sentenceId,
                  targetText: params.targetText,
                  passThreshold: params.passThreshold,
                  answerVariants: params.answerVariants,
                },
              ],
            };
          }),
        };
      }),
    };
    setCurriculum(nextCurriculum);
    saveCustomCurriculum(nextCurriculum);

    const updatedPack: LanguagePack = {
      ...activeLangPack,
      sentences: {
        ...activeLangPack.sentences,
        [params.sentenceId]: {
          id: params.sentenceId,
          text: params.meaningText,
          review_status: settings.nativeLanguage === 'en' ? 'approved' : 'needs_owner_review',
          audio: `/audio/${settings.nativeLanguage}/${params.sentenceId}.mp3`,
          audio_status: 'none',
        },
      },
    };
    const nextPacks = {
      ...customPacks,
      [settings.nativeLanguage]: updatedPack,
    };
    setCustomPacks(nextPacks);
    saveCustomLanguagePacks(nextPacks);
  };

  const handleUpdateLanguagePack = (code: NativeLanguageCode, nextPack: LanguagePack) => {
    const nextPacks = {
      ...customPacks,
      [code]: nextPack,
    };
    setCustomPacks(nextPacks);
    saveCustomLanguagePacks(nextPacks);
  };

  const handleResetDefaults = () => {
    clearCustomCurriculum();
    clearCustomLanguagePacks();
    setCurriculum(DEFAULT_CURRICULUM);
    setCustomPacks({});
  };

  const handleResetAllProgress = () => {
    pausedModeRef.current = 'none';
    setPausedMode('none');
    if (progressOverlayTimerRef.current !== null) {
      window.clearTimeout(progressOverlayTimerRef.current);
      progressOverlayTimerRef.current = null;
    }
    setProgressOverlay(null);
    cancelOngoingSpeechAndMic();
    clearProfile();
    const blankProgress: ProgressState = {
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
    saveProgress(blankProgress);
    setProfile(null);
    setProgress(blankProgress);
    setCurrentFlatIndex(0);
    setCurrentCaption('');
    setTempCaption('');
    setMascotState(MASCOT_STATES.WAVE);
    setPhase('awaiting_start');
  };

  const visibleCaption =
    phase !== 'awaiting_start' && !isSleepy
      ? tempCaption || (settings.captionsEnabled ? currentCaption : '')
      : '';

  const effectiveMascotState: MascotState =
    phase === 'awaiting_start'
      ? MASCOT_STATES.WAVE
      : isSleepy
        ? MASCOT_STATES.SLEEPY
        : mascotState;

  // Idle Life Loop: runs ONLY when Mithu is idle (not speaking, listening, thinking, reacting, paused, quiet, hidden, or reduced-motion)
  useEffect(() => {
    const clearIdleTimers = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (idleEndTimerRef.current !== null) {
        window.clearTimeout(idleEndTimerRef.current);
        idleEndTimerRef.current = null;
      }
    };

    const shouldRunIdleLoop =
      !isPageHidden &&
      !prefersReducedMotion &&
      pausedMode === 'none' &&
      effectiveMascotState === MASCOT_STATES.IDLE;

    if (!shouldRunIdleLoop) {
      clearIdleTimers();
      setNextScheduledBehavior(null);
      // Clear any active idle behavior immediately on interruption (unless wake_hop is playing during WAVE)
      setActiveIdleBehavior((prev) =>
        effectiveMascotState === MASCOT_STATES.WAVE && prev?.name === 'wake_hop' ? prev : null
      );
      return;
    }

    let cancelled = false;
    const blinkAvailable = hasBlinkAssetForState(MASCOT_STATES.IDLE);

    const scheduleNext = () => {
      if (cancelled) return;
      const silenceMs = Date.now() - lastActivityAtRef.current;
      const delay = getNextIdleDelayMs(silenceMs);
      const upcoming = pickNextIdleBehavior(silenceMs, lastIdleBehaviorNameRef.current, {
        blinkAvailable,
      });

      if (!upcoming) {
        setNextScheduledBehavior(null);
        return;
      }

      setNextScheduledBehavior({
        behavior: upcoming,
        scheduledAt: Date.now() + delay,
      });

      idleTimerRef.current = window.setTimeout(() => {
        if (cancelled) return;
        const elapsed = Date.now() - lastActivityAtRef.current;
        const duration = computeBehaviorDurationMs(upcoming, elapsed);
        lastIdleBehaviorNameRef.current = upcoming.name;

        setNextScheduledBehavior(null);
        setActiveIdleBehavior({
          name: upcoming.name,
          label: upcoming.label,
          type: upcoming.type,
          pose: upcoming.pose,
          duration,
          direction: Math.random() < 0.5 ? 'left' : 'right',
          runKey: ++idleRunKeyRef.current,
        });

        idleEndTimerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          setActiveIdleBehavior(null);
          scheduleNext();
        }, duration);
      }, delay);
    };

    scheduleNext();

    return () => {
      cancelled = true;
      clearIdleTimers();
    };
  }, [effectiveMascotState, pausedMode, isPageHidden, prefersReducedMotion]);

  // Manual preview trigger from DiagnosticsPanel ("Play behavior")
  const handlePreviewIdleBehavior = useCallback(
    (behavior: IdleBehaviorConfig) => {
      if (idleEndTimerRef.current !== null) {
        window.clearTimeout(idleEndTimerRef.current);
        idleEndTimerRef.current = null;
      }
      lastIdleBehaviorNameRef.current = behavior.name;
      const duration = behavior.type === 'breathe' ? 3600 : behavior.duration;
      setActiveIdleBehavior({
        name: behavior.name,
        label: behavior.label,
        type: behavior.type,
        pose: behavior.pose,
        duration,
        direction: Math.random() < 0.5 ? 'left' : 'right',
        runKey: ++idleRunKeyRef.current,
      });
      if (behavior.type !== 'breathe') {
        idleEndTimerRef.current = window.setTimeout(() => {
          setActiveIdleBehavior((prev) =>
            prev?.name === behavior.name ? null : prev
          );
          idleEndTimerRef.current = null;
        }, duration);
      }
    },
    []
  );

  return (
    <div
      onClick={handleScreenTap}
      onPointerDown={handleBgPointerDown}
      onPointerMove={handleBgPointerMove}
      onPointerUp={clearBgHoldTimer}
      onPointerCancel={clearBgHoldTimer}
      onPointerLeave={clearBgHoldTimer}
      className="min-h-screen w-full bg-[#FFF7E8] text-[#23304A] flex flex-col items-center justify-center relative overflow-hidden select-none cursor-pointer"
    >
      {/* Hidden 5-second semi-transparent controls row (appears only on background tap) */}
      {controlsVisible && phase !== 'awaiting_start' && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            showControlsTemporarily();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1.5 rounded-2xl bg-white/75 backdrop-blur-md border border-[#23304A]/15 shadow-sm transition-opacity duration-300"
        >
          <button
            type="button"
            onClick={handleReplay}
            aria-label="Replay"
            title="Replay"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#23304A]/10 text-[#23304A] cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowSpeedPopover((p) => !p);
                setShowLangPopover(false);
              }}
              aria-label="Speech speed"
              title="Speech speed"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#23304A]/10 text-[#23304A] cursor-pointer"
            >
              <Gauge className="w-4 h-4" />
            </button>
            {showSpeedPopover && (
              <div className="absolute top-12 left-1/2 -translate-x-1/2 bg-white border border-[#23304A]/20 rounded-xl p-3 shadow-lg flex items-center gap-2 whitespace-nowrap">
                <span className="text-xs font-bold tabular-nums">
                  {(
                    settings.speechSpeedByLang?.[settings.nativeLanguage] ?? settings.speechSpeed
                  ).toFixed(2)}
                  x
                </span>
                <input
                  type="range"
                  min={0.6}
                  max={1.4}
                  step={0.05}
                  value={
                    settings.speechSpeedByLang?.[settings.nativeLanguage] ?? settings.speechSpeed
                  }
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    handleUpdateSettings({
                      speechSpeed: val,
                      speechSpeedByLang: {
                        ...settings.speechSpeedByLang,
                        [settings.nativeLanguage]: val,
                      },
                    });
                  }}
                  className="w-24 accent-[#2BB39A] cursor-pointer"
                />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              handleUpdateSettings({ captionsEnabled: !settings.captionsEnabled })
            }
            aria-label="Toggle captions"
            title="Captions"
            className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
              settings.captionsEnabled
                ? 'bg-[#2BB39A]/25 text-[#23304A]'
                : 'hover:bg-[#23304A]/10 text-[#23304A]/70'
            }`}
          >
            <Captions className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setProgressOpen(true)}
            aria-label="Progress"
            title="Progress"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#23304A]/10 text-[#23304A] cursor-pointer"
          >
            <BarChart3 className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowLangPopover((p) => !p);
                setShowSpeedPopover(false);
              }}
              aria-label="Language"
              title="Language"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#23304A]/10 text-[#23304A] cursor-pointer"
            >
              <Globe className="w-4 h-4" />
            </button>
            {showLangPopover && (
              <div className="absolute top-12 left-1/2 -translate-x-1/2 bg-white border border-[#23304A]/20 rounded-xl p-1.5 shadow-lg flex flex-col gap-1 min-w-[110px]">
                {APP_CONFIG.supportedNativeLanguages.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      handleSelectNativeLang(lang.code);
                      setShowLangPopover(false);
                    }}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold font-devanagari text-left cursor-pointer ${
                      settings.nativeLanguage === lang.code
                        ? 'bg-[#2BB39A] text-white'
                        : 'hover:bg-[#FFF7E8] text-[#23304A]'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            title="Settings"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#23304A]/10 text-[#23304A] cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            aria-label="Customize"
            title="Customize"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#23304A]/10 text-[#23304A] cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Centered Mithu Only */}
      <main className="flex flex-col items-center justify-center px-6">
        <div
          onClick={handleMascotTap}
          onPointerDown={(e) => {
            if (phase !== 'awaiting_start') {
              e.stopPropagation();
            }
          }}
        >
          <Mascot
            state={effectiveMascotState}
            mouthOpen={mouthOpen}
            size={mascotSize}
            activeIdleBehavior={activeIdleBehavior}
            idleQuietMode={pausedMode !== 'none'}
            animationsPaused={isPageHidden}
            reducedMotion={prefersReducedMotion}
          />
        </div>

        {/* Small Caption Bubble (only when captions are switched ON, or temporary when no TTS voice exists) */}
        {visibleCaption && (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="mt-4 max-w-sm bg-white/90 border border-[#23304A]/15 rounded-2xl px-4 py-2.5 shadow-sm text-center"
          >
            <p className="font-devanagari text-sm sm:text-base font-medium text-[#23304A] leading-snug">
              {visibleCaption}
            </p>
          </div>
        )}

        {/* Brief 6-second fading progress overlay shown only on "show_progress" voice command */}
        {progressOverlay && phase !== 'awaiting_start' && !isSleepy && (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="mt-4 bg-white/95 border border-[#23304A]/15 rounded-2xl px-5 py-3 shadow-md flex items-center gap-4 text-center transition-opacity duration-500"
          >
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#23304A]/55">
                {settings.nativeLanguage === 'mr'
                  ? 'पातळी'
                  : settings.nativeLanguage === 'hi'
                    ? 'स्तर'
                    : 'Level'}
              </div>
              <div className="text-lg font-extrabold text-[#2BB39A] tabular-nums">
                {progressOverlay.level}
              </div>
            </div>
            <div className="h-7 w-px bg-[#23304A]/15" />
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#23304A]/55">
                {settings.nativeLanguage === 'mr'
                  ? 'वाक्ये'
                  : settings.nativeLanguage === 'hi'
                    ? 'वाक्य'
                    : 'Sentences'}
              </div>
              <div className="text-lg font-extrabold text-[#23304A] tabular-nums">
                {progressOverlay.done} / {progressOverlay.total}
              </div>
            </div>
            <div className="h-7 w-px bg-[#23304A]/15" />
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#23304A]/55">
                {activeLangPack.ui.streak_label?.text ?? 'Streak'}
              </div>
              <div className="text-lg font-extrabold text-[#F5A623] tabular-nums">
                {progressOverlay.streak}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Typing Fallback (appears ONLY for the current question when mic fails 2x / denied / unsupported) */}
      {showTypingFallback && phase !== 'awaiting_start' && !isSleepy && (
        <form
          onSubmit={handleTypingFallbackSubmit}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-md flex items-center gap-2 bg-white/95 border border-[#23304A]/20 rounded-2xl p-1.5 shadow-md"
        >
          <input
            type="text"
            autoFocus
            value={typedInput}
            onChange={(e) => {
              resetInactivityTimer();
              setTypedInput(e.target.value);
            }}
            placeholder={
              phase === 'ob_name'
                ? 'Type your name...'
                : phase === 'ob_age'
                  ? 'Type your age...'
                  : 'Type your answer...'
            }
            className="flex-1 min-h-[44px] px-3 bg-transparent text-sm text-[#23304A] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!typedInput.trim()}
            aria-label="Send"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#2BB39A] text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Hidden Modals & Customize Drawer */}
      <ProgressModal
        open={progressOpen}
        onClose={() => setProgressOpen(false)}
        profile={profile}
        progress={progress}
        curriculum={curriculum}
        langPack={activeLangPack}
        showReviewBadge={settings.showReviewBadge}
        onJumpToActivity={(activityId) => {
          const targetIdx = flatActivities.findIndex(
            (item) => item.activity.id === activityId
          );
          if (targetIdx >= 0) {
            pausedModeRef.current = 'none';
            setPausedMode('none');
            cancelOngoingSpeechAndMic();
            void runLessonFromIndex(targetIdx);
          }
        }}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        langPack={activeLangPack}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onReplayOnboarding={() => {
          pausedModeRef.current = 'none';
          setPausedMode('none');
          cancelOngoingSpeechAndMic();
          void runOnboardingSequence('ob_name');
        }}
        onResetProgress={handleResetAllProgress}
      />

      <CustomizeDrawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        curriculum={curriculum}
        langPack={activeLangPack}
        allLangPacks={allLangPacks}
        nativeLang={settings.nativeLanguage}
        showReviewBadge={settings.showReviewBadge}
        onToggleReviewBadge={(enabled) =>
          handleUpdateSettings({ showReviewBadge: enabled })
        }
        onChangeNativeLang={handleSelectNativeLang}
        onUpdateLanguagePack={handleUpdateLanguagePack}
        onSaveSentence={handleSaveSentence}
        onImportCurriculum={(next) => {
          setCurriculum(next);
          saveCustomCurriculum(next);
        }}
        onResetDefaults={handleResetDefaults}
      />

      <DiagnosticsPanel
        open={diagnosticsOpen}
        onClose={() => {
          bgHoldTriggeredRef.current = false;
          setDiagnosticsOpen(false);
        }}
        onPauseLesson={cancelOngoingSpeechAndMic}
        idleDiagnostics={{
          mascotState: effectiveMascotState,
          activeBehavior: activeIdleBehavior,
          nextBehaviorName: nextScheduledBehavior?.behavior.name ?? null,
          nextBehaviorLabel: nextScheduledBehavior?.behavior.label ?? null,
          nextScheduledAt: nextScheduledBehavior?.scheduledAt ?? null,
          lastActivityAt: lastActivityAtRef.current,
          idleQuietMode: pausedMode !== 'none',
          reducedMotion: prefersReducedMotion,
          animationsPaused: isPageHidden,
          blinkImageAvailable: hasBlinkAssetForState(MASCOT_STATES.IDLE),
        }}
        onPreviewIdleBehavior={handlePreviewIdleBehavior}
      />
    </div>
  );
}
