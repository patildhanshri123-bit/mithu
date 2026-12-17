import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Compass,
  Layers,
  Lock,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { APP_CONFIG } from '../config';
import { getTrackText, getUiText, interpolateText } from '../engine/dataLoader';
import {
  isSpeechRecognitionSupported,
  mapNativeLangToSpeechLocale,
  speak,
  startListening,
  stopSpeaking,
  type ActiveRecognitionSession,
} from '../engine/speech';
import type {
  Curriculum,
  CurriculumLevel,
  CurriculumUnit,
  LanguagePack,
  LearnerProfile,
  LearningGoal,
  NativeLanguageCode,
  ProgressState,
} from '../engine/types';
import { MASCOT_STATES, Mascot, type MascotState } from './Mascot';
import { ReviewBadge } from './ReviewBadge';

export type OnboardingStep = 'wave' | 'name' | 'age' | 'goal' | 'native_lang' | 'menu';

interface OnboardingFlowProps {
  profile: LearnerProfile | null;
  progress: ProgressState;
  curriculum: Curriculum;
  langPack: LanguagePack;
  nativeLang: NativeLanguageCode;
  captionsEnabled: boolean;
  speechSpeed: number;
  showReviewBadge: boolean;
  startAtMenu?: boolean;
  onSelectNativeLang: (code: NativeLanguageCode) => void;
  onCompleteOnboarding: (profile: LearnerProfile) => void;
  onStartUnit: (level: CurriculumLevel, unit: CurriculumUnit) => void;
  onUserActivity: () => void;
  isSleepy: boolean;
}

const GOAL_KEYS: LearningGoal[] = ['job', 'school', 'travel', 'confidence', 'other'];

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  profile,
  progress,
  curriculum,
  langPack,
  nativeLang,
  captionsEnabled,
  speechSpeed,
  showReviewBadge,
  startAtMenu = false,
  onSelectNativeLang,
  onCompleteOnboarding,
  onStartUnit,
  onUserActivity,
  isSleepy,
}) => {
  const [step, setStep] = useState<OnboardingStep>(() =>
    profile?.onboardingCompleted || startAtMenu ? 'menu' : 'wave'
  );
  const [draftName, setDraftName] = useState(profile?.name ?? '');
  const [draftAge, setDraftAge] = useState<number | null>(profile?.age ?? null);
  const [draftGoal, setDraftGoal] = useState<LearningGoal>(profile?.goal ?? 'confidence');
  const [typedInput, setTypedInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [mascotState, setMascotState] = useState<MascotState>(MASCOT_STATES.WAVE);
  const [mouthOpen, setMouthOpen] = useState(0);
  const [selectedLevelId, setSelectedLevelId] = useState<string>(() => {
    const unlocked = curriculum.levels.filter((l) => l.order <= progress.unlockedLevelOrder);
    return unlocked[unlocked.length - 1]?.id ?? curriculum.levels[0]?.id ?? 'level_1';
  });

  const recognitionRef = useRef<ActiveRecognitionSession | null>(null);
  const speechSupported = useMemo(() => isSpeechRecognitionSupported(), []);

  // Compute current Mithu prompt entry
  const promptData = useMemo(() => {
    const ob = langPack.onboarding;
    if (step === 'wave') {
      return ob.waveGreeting;
    }
    if (step === 'name') {
      return ob.askName;
    }
    if (step === 'age') {
      return {
        text: interpolateText(ob.askAge.text, { name: draftName || 'friend' }),
        review_status: ob.askAge.review_status,
      };
    }
    if (step === 'goal') {
      return ob.askGoal;
    }
    if (step === 'native_lang') {
      return ob.askNativeLang;
    }
    // menu
    if (profile?.onboardingCompleted && startAtMenu) {
      return {
        text: interpolateText(ob.returningGreeting.text, { name: profile.name }),
        review_status: ob.returningGreeting.review_status,
      };
    }
    return {
      text: interpolateText(ob.menuPrompt.text, { name: draftName || profile?.name || 'friend' }),
      review_status: ob.menuPrompt.review_status,
    };
  }, [step, langPack, draftName, profile, startAtMenu]);

  const effectiveMascotState: MascotState = isSleepy && !isListening ? MASCOT_STATES.SLEEPY : mascotState;

  const speakPrompt = async (textToSpeak: string, targetLocale?: string) => {
    await speak(textToSpeak, targetLocale ?? mapNativeLangToSpeechLocale(nativeLang), {
      rate: speechSpeed,
      onStart: () => {
        setMascotState(step === 'wave' || step === 'menu' ? MASCOT_STATES.WAVE : MASCOT_STATES.TALKING);
      },
      onMouthOpen: setMouthOpen,
      onEnd: () => {
        setMouthOpen(0);
        setMascotState(step === 'wave' ? MASCOT_STATES.WAVE : MASCOT_STATES.IDLE);
      },
    });
  };

  // Speak Mithu's line when onboarding step changes
  useEffect(() => {
    void speakPrompt(promptData.text);
    return () => {
      stopSpeaking();
      recognitionRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, nativeLang]);

  const handleNameSubmit = (raw: string) => {
    onUserActivity();
    const cleaned = raw.trim();
    if (!cleaned) return;
    setErrorMessage(null);
    setDraftName(cleaned);
    setTypedInput('');
    setMascotState(MASCOT_STATES.HAPPY);
    setStep('age');
  };

  const handleAgeSubmit = (raw: string) => {
    onUserActivity();
    const match = raw.match(/\d+/);
    const num = match ? parseInt(match[0], 10) : NaN;
    if (Number.isNaN(num) || num < 4 || num > 110) {
      setMascotState(MASCOT_STATES.RETRY);
      setErrorMessage(langPack.onboarding.invalidAge.text);
      void speakPrompt(langPack.onboarding.invalidAge.text);
      return;
    }
    setErrorMessage(null);
    setDraftAge(num);
    setTypedInput('');
    setMascotState(MASCOT_STATES.HAPPY);
    setStep('goal');
  };

  const handleGoalSelect = (goal: LearningGoal) => {
    onUserActivity();
    setErrorMessage(null);
    setDraftGoal(goal);
    setTypedInput('');
    setMascotState(MASCOT_STATES.HAPPY);
    setStep('native_lang');
  };

  const handleNativeLangSelect = (code: NativeLanguageCode) => {
    onUserActivity();
    onSelectNativeLang(code);
    const newProfile: LearnerProfile = {
      name: draftName || profile?.name || 'Friend',
      age: draftAge ?? profile?.age ?? 22,
      goal: draftGoal,
      native_language: code,
      target_language: curriculum.target_language,
      onboardingCompleted: true,
      createdAt: profile?.createdAt ?? new Date().toISOString(),
    };
    onCompleteOnboarding(newProfile);
    setMascotState(MASCOT_STATES.CELEBRATE);
    setStep('menu');
  };

  const processVoiceOrTypedAnswer = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const lower = text.toLowerCase();

    if (step === 'wave') {
      setStep('name');
      return;
    }
    if (step === 'name') {
      handleNameSubmit(text);
      return;
    }
    if (step === 'age') {
      handleAgeSubmit(text);
      return;
    }
    if (step === 'goal') {
      if (lower.includes('job') || lower.includes('work') || lower.includes('नोकरी') || lower.includes('काम')) {
        handleGoalSelect('job');
      } else if (lower.includes('school') || lower.includes('study') || lower.includes('college') || lower.includes('शाळा') || lower.includes('पढ़')) {
        handleGoalSelect('school');
      } else if (lower.includes('travel') || lower.includes('trip') || lower.includes('प्रवास') || lower.includes('यात्रा')) {
        handleGoalSelect('travel');
      } else if (lower.includes('confid') || lower.includes('speak') || lower.includes('आत्मविश्वास')) {
        handleGoalSelect('confidence');
      } else {
        handleGoalSelect('other');
      }
      return;
    }
    if (step === 'native_lang') {
      if (lower.includes('marathi') || lower.includes('मराठी')) {
        handleNativeLangSelect('mr');
      } else if (lower.includes('hindi') || lower.includes('हिन्दी') || lower.includes('हिंदी')) {
        handleNativeLangSelect('hi');
      } else if (lower.includes('english') || lower.includes('इंग्रजी') || lower.includes('अंग्रेजी')) {
        handleNativeLangSelect('en');
      } else {
        setErrorMessage('Please choose Marathi, Hindi, or English below.');
      }
    }
  };

  const handleToggleMic = () => {
    onUserActivity();
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      setMascotState(MASCOT_STATES.IDLE);
      return;
    }

    stopSpeaking();
    setMicWarning(null);
    setErrorMessage(null);
    setIsListening(true);
    setMascotState(MASCOT_STATES.LISTENING);

    const session = startListening({
      lang: step === 'name' || step === 'age' ? 'en-IN' : mapNativeLangToSpeechLocale(nativeLang),
      onInterim: (interim) => {
        setTypedInput(interim);
      },
      onFinal: (finalText) => {
        setIsListening(false);
        setTypedInput(finalText);
        processVoiceOrTypedAnswer(finalText);
      },
      onError: (reason) => {
        setIsListening(false);
        setMascotState(MASCOT_STATES.IDLE);
        if (reason === 'not-allowed' || reason === 'service-not-allowed') {
          setMicWarning(getUiText(langPack, 'mic_denied').text);
        } else if (reason === 'unsupported') {
          setMicWarning(getUiText(langPack, 'mic_unsupported').text);
        } else if (reason === 'audio-capture') {
          setMicWarning(langPack.feedback.micNotFound.text);
        } else if (reason === 'no-speech') {
          setMicWarning('Did not catch any voice. Try speaking closer or type below.');
        } else if (reason !== 'aborted') {
          setMicWarning('Voice recognition had trouble connecting. Typing always works!');
        }
      },
      onEnd: () => {
        setIsListening(false);
      },
    });
    recognitionRef.current = session;
  };

  const handleReplayOnboarding = () => {
    onUserActivity();
    stopSpeaking();
    setErrorMessage(null);
    setMicWarning(null);
    setStep('wave');
  };

  const trackIcon = (id: string) => {
    switch (id) {
      case 'vocabulary':
        return <BookOpen className="w-5 h-5 text-[#2BB39A]" />;
      case 'grammar':
        return <Layers className="w-5 h-5 text-[#F5A623]" />;
      case 'situations':
        return <Compass className="w-5 h-5 text-[#E8574A]" />;
      default:
        return <Sparkles className="w-5 h-5 text-[#23304A]" />;
    }
  };

  const isMenu = step === 'menu';

  return (
    <div className="w-full max-w-5xl mx-auto px-4 pb-10 pt-2">
      {/* Top Hero Stage: Mithu + Caption */}
      <section className="flex flex-col items-center text-center py-3">
        <div className="relative flex flex-col items-center">
          <Mascot state={effectiveMascotState} mouthOpen={mouthOpen} size={isMenu ? 156 : 184} />
          <button
            type="button"
            onClick={() => {
              onUserActivity();
              void speakPrompt(promptData.text);
            }}
            aria-label={getUiText(langPack, 'replay').text}
            className="mt-1 inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-[#23304A] bg-white border border-[#23304A]/15 hover:bg-[#BFEBD9]/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4 text-[#2BB39A]" />
            <span>{getUiText(langPack, 'replay').text}</span>
          </button>
        </div>

        {/* Mithu's Caption Box */}
        {captionsEnabled && (
          <div className="mt-3 w-full max-w-xl bg-white border-2 border-[#23304A]/15 rounded-2xl px-5 py-4 shadow-sm">
            <p className="font-devanagari text-lg sm:text-xl font-semibold text-[#23304A] leading-snug text-balance">
              {promptData.text}
              <ReviewBadge
                status={promptData.review_status}
                enabled={showReviewBadge}
                label={getUiText(langPack, 'unreviewed_badge').text}
              />
            </p>
          </div>
        )}
      </section>

      {/* Onboarding Interactive Questions */}
      {!isMenu && (
        <section className="mt-4 max-w-xl mx-auto">
          {step === 'wave' && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  onUserActivity();
                  setStep('name');
                }}
                className="w-full sm:w-auto min-w-[220px] min-h-[54px] px-8 py-3.5 rounded-2xl bg-[#2BB39A] text-white text-lg font-bold shadow-sm hover:bg-[#249A84] active:scale-[0.99] transition-all cursor-pointer"
              >
                {getUiText(langPack, 'continue_btn').text}
              </button>
            </div>
          )}

          {step === 'goal' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
              {GOAL_KEYS.map((goalKey) => {
                const entry = langPack.onboarding.goals[goalKey];
                const isSelected = draftGoal === goalKey;
                return (
                  <button
                    key={goalKey}
                    type="button"
                    onClick={() => handleGoalSelect(goalKey)}
                    className={`min-h-[52px] px-4 py-3 rounded-2xl border-2 text-left font-devanagari font-semibold transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#BFEBD9]/60 border-[#2BB39A] text-[#23304A]'
                        : 'bg-white border-[#23304A]/15 text-[#23304A] hover:border-[#2BB39A]'
                    }`}
                  >
                    <span>
                      {entry.text}
                      <ReviewBadge
                        status={entry.review_status}
                        enabled={showReviewBadge}
                        label={getUiText(langPack, 'unreviewed_badge').text}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 'native_lang' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
              {APP_CONFIG.supportedNativeLanguages.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handleNativeLangSelect(lang.code)}
                  className={`min-h-[64px] px-4 py-3 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                    nativeLang === lang.code
                      ? 'bg-[#2BB39A] border-[#23304A] text-white'
                      : 'bg-white border-[#23304A]/15 text-[#23304A] hover:border-[#2BB39A]'
                  }`}
                >
                  <span className="font-devanagari text-lg font-bold">{lang.label}</span>
                  <span className="text-xs opacity-80">{lang.englishLabel}</span>
                </button>
              ))}
            </div>
          )}

          {/* Voice + Always-visible Type Input for Onboarding Steps */}
          {step !== 'wave' && (
            <div className="flex flex-col items-center gap-4 mt-2">
              {errorMessage && (
                <p role="alert" className="text-sm font-medium text-[#E8574A] text-center">
                  {errorMessage}
                </p>
              )}
              {micWarning && (
                <p role="status" className="text-xs font-medium text-[#9A5B00] bg-[#F5A623]/15 px-3 py-2 rounded-xl text-center">
                  {micWarning}
                </p>
              )}

              <button
                type="button"
                onClick={handleToggleMic}
                disabled={!speechSupported}
                className={`min-h-[60px] min-w-[210px] px-6 py-3.5 rounded-2xl font-bold text-base flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  isListening
                    ? 'bg-[#E8574A] text-white'
                    : 'bg-[#2BB39A] text-white hover:bg-[#249A84]'
                }`}
              >
                {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                <span>
                  {isListening
                    ? getUiText(langPack, 'stop_listening').text
                    : getUiText(langPack, 'tap_to_speak').text}
                </span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  processVoiceOrTypedAnswer(typedInput);
                }}
                className="w-full flex items-center gap-2"
              >
                <input
                  type={step === 'age' ? 'number' : 'text'}
                  inputMode={step === 'age' ? 'numeric' : 'text'}
                  value={typedInput}
                  onChange={(e) => {
                    onUserActivity();
                    setTypedInput(e.target.value);
                  }}
                  placeholder={
                    step === 'name'
                      ? 'Type your name...'
                      : step === 'age'
                        ? 'Type your age (e.g. 24)...'
                        : 'Type your answer...'
                  }
                  className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-white border-2 border-[#23304A]/20 text-[#23304A] text-base focus:outline-none focus:border-[#2BB39A]"
                />
                <button
                  type="submit"
                  className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-[#23304A] text-white font-semibold flex items-center justify-center gap-1.5 hover:bg-[#23304A]/90 transition-colors cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">{getUiText(langPack, 'continue_btn').text}</span>
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      {/* Main Learning Menu: Active Sentences Track + Levels + Coming Soon Tracks */}
      {isMenu && (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left / Main Column: Active Sentences Track & Levels */}
          <div className="lg:col-span-7 bg-white border-2 border-[#23304A]/15 rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#23304A]/10">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#2BB39A]">
                  <span>{getUiText(langPack, 'active_track').text}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {progress.completedActivityIds.length} /{' '}
                    {curriculum.levels.reduce(
                      (acc, lvl) => acc + lvl.units.reduce((uAcc, u) => uAcc + u.activities.length, 0),
                      0
                    )}
                  </span>
                </div>
                <h2 className="font-devanagari text-xl sm:text-2xl font-bold text-[#23304A] mt-0.5">
                  {getTrackText(langPack, 'track_sentences_title').text}
                  <ReviewBadge
                    status={getTrackText(langPack, 'track_sentences_title').review_status}
                    enabled={showReviewBadge}
                    label={getUiText(langPack, 'unreviewed_badge').text}
                  />
                </h2>
              </div>

              {profile?.onboardingCompleted && (
                <button
                  type="button"
                  onClick={handleReplayOnboarding}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-[#23304A]/15 text-xs font-semibold text-[#23304A] hover:bg-[#FFF7E8] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{getUiText(langPack, 'replay_onboarding').text}</span>
                </button>
              )}
            </div>

            {/* Level Selector Tabs */}
            <div className="mt-4 flex flex-wrap gap-2">
              {curriculum.levels.map((lvl) => {
                const isUnlocked = lvl.order <= progress.unlockedLevelOrder;
                const isSelected = selectedLevelId === lvl.id;
                const titleEntry = getUiText(langPack, lvl.titleKey, `Level ${lvl.order}`);
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => {
                      onUserActivity();
                      setSelectedLevelId(lvl.id);
                    }}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-[#23304A] text-white border-[#23304A]'
                        : isUnlocked
                          ? 'bg-[#FFF7E8] text-[#23304A] border-[#23304A]/15 hover:border-[#2BB39A]'
                          : 'bg-[#F5ECD8]/60 text-[#23304A]/60 border-[#23304A]/10'
                    }`}
                  >
                    {!isUnlocked && <Lock className="w-3.5 h-3.5 shrink-0" />}
                    <span className="font-devanagari">{titleEntry.text}</span>
                  </button>
                );
              })}
            </div>

            {/* Selected Level Units */}
            {curriculum.levels
              .filter((lvl) => lvl.id === selectedLevelId)
              .map((lvl) => {
                const isUnlocked = lvl.order <= progress.unlockedLevelOrder;
                const descEntry = getUiText(langPack, lvl.descriptionKey);
                return (
                  <div key={lvl.id} className="mt-4 space-y-3">
                    <p className="font-devanagari text-sm text-[#23304A]/75">
                      {descEntry.text}
                      <ReviewBadge
                        status={descEntry.review_status}
                        enabled={showReviewBadge}
                        label={getUiText(langPack, 'unreviewed_badge').text}
                      />
                    </p>

                    {!isUnlocked && (
                      <div className="rounded-xl bg-[#F5A623]/15 border border-[#F5A623]/40 px-4 py-3 text-sm font-medium text-[#23304A] flex items-center gap-2">
                        <Lock className="w-4 h-4 text-[#9A5B00] shrink-0" />
                        <span className="font-devanagari">{getUiText(langPack, 'locked_level').text}</span>
                      </div>
                    )}

                    <div className="space-y-3">
                      {lvl.units.map((unit) => {
                        const unitTitle = getUiText(langPack, unit.titleKey, unit.id);
                        const doneCount = unit.activities.filter((a) =>
                          progress.completedActivityIds.includes(a.id)
                        ).length;
                        const totalCount = unit.activities.length;
                        const isUnitDone = doneCount >= totalCount && totalCount > 0;

                        return (
                          <div
                            key={unit.id}
                            className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isUnlocked
                                ? 'bg-[#FFF7E8]/70 border-[#23304A]/15'
                                : 'bg-[#F5ECD8]/40 border-[#23304A]/10 opacity-75'
                            }`}
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                {isUnitDone && (
                                  <CheckCircle2 className="w-4 h-4 text-[#2BB39A] shrink-0" />
                                )}
                                <h3 className="font-devanagari text-base font-bold text-[#23304A]">
                                  {unitTitle.text}
                                </h3>
                              </div>
                              <p className="text-xs text-[#23304A]/70 mt-1 tabular-nums">
                                {doneCount} / {totalCount} sentences
                              </p>
                            </div>

                            <button
                              type="button"
                              disabled={!isUnlocked}
                              onClick={() => {
                                onUserActivity();
                                onStartUnit(lvl, unit);
                              }}
                              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#2BB39A] text-white text-sm font-bold hover:bg-[#249A84] disabled:bg-[#23304A]/20 disabled:text-[#23304A]/50 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                            >
                              {getUiText(langPack, 'start_learning').text}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Right Column: Upcoming Tracks Built From Curriculum Data */}
          <div className="lg:col-span-5 space-y-3">
            {curriculum.tracks
              .filter((t) => !t.active)
              .map((track) => {
                const titleEntry = getTrackText(langPack, track.titleKey);
                const descEntry = getTrackText(langPack, track.descriptionKey);
                const comingSoonLabel = getUiText(langPack, 'coming_soon').text;
                return (
                  <div
                    key={track.id}
                    className="bg-white/90 border border-[#23304A]/12 rounded-2xl p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#FFF7E8] border border-[#23304A]/10 flex items-center justify-center shrink-0">
                          {trackIcon(track.id)}
                        </div>
                        <div>
                          <div className="text-xs font-medium text-[#9A5B00]">
                            {comingSoonLabel}
                          </div>
                          <h3 className="font-devanagari text-base font-bold text-[#23304A] mt-0.5">
                            {titleEntry.text}
                            <ReviewBadge
                              status={titleEntry.review_status}
                              enabled={showReviewBadge}
                              label={getUiText(langPack, 'unreviewed_badge').text}
                            />
                          </h3>
                          <p className="font-devanagari text-xs text-[#23304A]/75 mt-1 leading-relaxed">
                            {descEntry.text}
                          </p>
                        </div>
                      </div>
                    </div>

                    {track.subTopics && track.subTopics.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#23304A]/10 flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-[#23304A]/80">
                        {track.subTopics.map((sub, idx) => (
                          <span key={sub} className="font-devanagari">
                            {idx > 0 && <span className="mr-3 text-[#23304A]/30">·</span>}
                            {getUiText(langPack, `subtopic_${sub}`, sub).text}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
};
