import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Captions,
  CheckCircle2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Volume2,
} from 'lucide-react';
import { APP_CONFIG } from '../config';
import { getActivityHandler } from '../engine/activityRegistry';
import { getSentenceMeaning, getUiText } from '../engine/dataLoader';
import type { MatchResult } from '../engine/matcher';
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
  LocalizedText,
  NativeLanguageCode,
} from '../engine/types';
import { MASCOT_STATES, Mascot, type MascotState } from './Mascot';
import { ReviewBadge } from './ReviewBadge';

interface LessonStageProps {
  curriculum: Curriculum;
  level: CurriculumLevel;
  unit: CurriculumUnit;
  langPack: LanguagePack;
  nativeLang: NativeLanguageCode;
  speechSpeed: number;
  captionsEnabled: boolean;
  showReviewBadge: boolean;
  isSleepy: boolean;
  onChangeSpeechSpeed: (speed: number) => void;
  onToggleCaptions: () => void;
  onActivityPassed: (activityId: string) => void;
  onUnitCompleted: (level: CurriculumLevel, unit: CurriculumUnit) => void;
  onNavigateUnit: (level: CurriculumLevel, unit: CurriculumUnit) => void;
  onExitToMenu: () => void;
  onUserActivity: () => void;
}

type TurnOutcome = 'awaiting' | 'passed' | 'retry_needed' | 'revealed';

export const LessonStage: React.FC<LessonStageProps> = ({
  curriculum,
  level,
  unit,
  langPack,
  nativeLang,
  speechSpeed,
  captionsEnabled,
  showReviewBadge,
  isSleepy,
  onChangeSpeechSpeed,
  onToggleCaptions,
  onActivityPassed,
  onUnitCompleted,
  onNavigateUnit,
  onExitToMenu,
  onUserActivity,
}) => {
  const [activityIndex, setActivityIndex] = useState(0);
  const [attempt, setAttempt] = useState(1);
  const [outcome, setOutcome] = useState<TurnOutcome>('awaiting');
  const [unitFinished, setUnitFinished] = useState(false);
  const [typedInput, setTypedInput] = useState('');
  const [lastLearnerAnswer, setLastLearnerAnswer] = useState('');
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [mascotState, setMascotState] = useState<MascotState>(MASCOT_STATES.POINT);
  const [mouthOpen, setMouthOpen] = useState(0);
  const [captionEntry, setCaptionEntry] = useState<LocalizedText>(
    langPack.feedback.listeningPrompt
  );

  const recognitionRef = useRef<ActiveRecognitionSession | null>(null);
  const praiseCursorRef = useRef(0);
  const retryCursorRef = useRef(0);
  const speechSupported = useMemo(() => isSpeechRecognitionSupported(), []);

  // Reset local state whenever unit changes
  useEffect(() => {
    setActivityIndex(0);
    setAttempt(1);
    setOutcome('awaiting');
    setUnitFinished(false);
    setTypedInput('');
    setLastLearnerAnswer('');
    setMatchResult(null);
    setMicWarning(null);
  }, [unit.id]);

  const currentActivity = unit.activities[activityIndex] ?? unit.activities[0];
  const meaningEntry = currentActivity
    ? getSentenceMeaning(langPack, currentActivity.sentenceId)
    : { text: '', review_status: 'approved' as const };

  const targetLocale = useMemo(() => {
    return curriculum.target_language === 'en' ? 'en-IN' : curriculum.target_language;
  }, [curriculum.target_language]);

  const speakSentence = async (slow = false) => {
    if (!currentActivity) return;
    const rate = slow ? Math.max(0.55, speechSpeed * 0.72) : speechSpeed;
    await speak(currentActivity.targetText, targetLocale, {
      rate,
      onStart: () => {
        setMascotState(MASCOT_STATES.TALKING);
      },
      onMouthOpen: setMouthOpen,
      onEnd: () => {
        setMouthOpen(0);
        setMascotState(MASCOT_STATES.POINT);
      },
    });
  };

  // Speak the new sentence whenever activityIndex or unit changes
  useEffect(() => {
    if (unitFinished || !currentActivity) return;
    setCaptionEntry(langPack.feedback.listeningPrompt);
    void speakSentence(false);

    return () => {
      stopSpeaking();
      recognitionRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityIndex, unit.id, unitFinished]);

  const pickVariedLine = (list: LocalizedText[], cursorRef: React.MutableRefObject<number>): LocalizedText => {
    if (!list.length) return { text: 'Great job!', review_status: 'approved' };
    const item = list[cursorRef.current % list.length];
    cursorRef.current += 1;
    return item;
  };

  const handleEvaluateAnswer = async (rawAnswer: string) => {
    onUserActivity();
    if (!currentActivity || outcome === 'passed' || outcome === 'revealed') return;
    const trimmed = rawAnswer.trim();
    if (!trimmed) return;

    const handler = getActivityHandler(currentActivity.type);
    if (!handler) return;

    setMascotState(MASCOT_STATES.THINKING);
    setLastLearnerAnswer(trimmed);
    const result = handler.evaluate({
      activity: currentActivity,
      learnerInput: trimmed,
    });
    setMatchResult(result);

    if (result.passed) {
      setOutcome('passed');
      onActivityPassed(currentActivity.id);

      const isLastInUnit = activityIndex >= unit.activities.length - 1;
      const praise = pickVariedLine(langPack.feedback.praiseLines, praiseCursorRef);
      setCaptionEntry(praise);

      await speak(praise.text, mapNativeLangToSpeechLocale(nativeLang), {
        rate: speechSpeed,
        onStart: () => {
          setMascotState(
            isLastInUnit || result.score === 1 ? MASCOT_STATES.CELEBRATE : MASCOT_STATES.HAPPY
          );
        },
        onMouthOpen: setMouthOpen,
        onEnd: () => {
          setMouthOpen(0);
          setMascotState(
            isLastInUnit || result.score === 1 ? MASCOT_STATES.CELEBRATE : MASCOT_STATES.HAPPY
          );
        },
      });
      return;
    }

    // Did not pass
    if (attempt < APP_CONFIG.maxAttempts) {
      setOutcome('retry_needed');
      setAttempt((prev) => prev + 1);
      const retryLine = pickVariedLine(langPack.feedback.retryLines, retryCursorRef);
      setCaptionEntry(retryLine);

      await speak(retryLine.text, mapNativeLangToSpeechLocale(nativeLang), {
        rate: speechSpeed,
        onStart: () => setMascotState(MASCOT_STATES.RETRY),
        onMouthOpen: setMouthOpen,
        onEnd: () => setMouthOpen(0),
      });

      // Repeat the English sentence more slowly so learner can follow
      await speakSentence(true);
      setMascotState(MASCOT_STATES.RETRY);
    } else {
      // Final (3rd) attempt exhausted — gently reveal answer and move on
      setOutcome('revealed');
      const revealLine = pickVariedLine(langPack.feedback.revealAnswerLines, retryCursorRef);
      setCaptionEntry(revealLine);

      await speak(revealLine.text, mapNativeLangToSpeechLocale(nativeLang), {
        rate: speechSpeed,
        onStart: () => setMascotState(MASCOT_STATES.POINT),
        onMouthOpen: setMouthOpen,
        onEnd: () => setMouthOpen(0),
      });

      await speakSentence(true);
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
    setIsListening(true);
    setMascotState(MASCOT_STATES.LISTENING);

    const session = startListening({
      lang: targetLocale,
      onInterim: (interim) => {
        setTypedInput(interim);
      },
      onFinal: (finalText) => {
        setIsListening(false);
        setTypedInput(finalText);
        void handleEvaluateAnswer(finalText);
      },
      onError: (reason) => {
        setIsListening(false);
        setMascotState(MASCOT_STATES.POINT);
        if (reason === 'not-allowed' || reason === 'service-not-allowed') {
          setMicWarning(getUiText(langPack, 'mic_denied').text);
        } else if (reason === 'unsupported') {
          setMicWarning(getUiText(langPack, 'mic_unsupported').text);
        } else if (reason === 'audio-capture') {
          setMicWarning(langPack.feedback.micNotFound.text);
        } else if (reason === 'no-speech') {
          setMicWarning('Did not hear speech. Try speaking closer or type below.');
        } else if (reason !== 'aborted') {
          setMicWarning('Voice recognition had trouble connecting. You can type below anytime.');
        }
      },
      onEnd: () => {
        setIsListening(false);
      },
    });
    recognitionRef.current = session;
  };

  const handleNextSentence = () => {
    onUserActivity();
    stopSpeaking();
    recognitionRef.current?.abort();

    if (activityIndex + 1 < unit.activities.length) {
      setActivityIndex((prev) => prev + 1);
      setAttempt(1);
      setOutcome('awaiting');
      setTypedInput('');
      setLastLearnerAnswer('');
      setMatchResult(null);
      setMicWarning(null);
    } else {
      // Unit finished!
      setUnitFinished(true);
      onUnitCompleted(level, unit);

      const unitIdxInLevel = level.units.findIndex((u) => u.id === unit.id);
      const isLastUnitOfLevel = unitIdxInLevel === level.units.length - 1;
      const line = isLastUnitOfLevel
        ? langPack.feedback.levelCompleteLines[0]
        : langPack.feedback.unitCompletePrompt;
      setCaptionEntry(line);
      void speak(line.text, mapNativeLangToSpeechLocale(nativeLang), {
        rate: speechSpeed,
        onStart: () => setMascotState(MASCOT_STATES.CELEBRATE),
        onMouthOpen: setMouthOpen,
        onEnd: () => {
          setMouthOpen(0);
          setMascotState(MASCOT_STATES.CELEBRATE);
        },
      });
    }
  };

  // Compute next unit or next level for "What next?" screen
  const nextDestination = useMemo(() => {
    const unitIdx = level.units.findIndex((u) => u.id === unit.id);
    if (unitIdx >= 0 && unitIdx + 1 < level.units.length) {
      return {
        kind: 'unit' as const,
        level,
        unit: level.units[unitIdx + 1],
      };
    }
    const lvlIdx = curriculum.levels.findIndex((l) => l.id === level.id);
    if (lvlIdx >= 0 && lvlIdx + 1 < curriculum.levels.length) {
      const nextLvl = curriculum.levels[lvlIdx + 1];
      if (nextLvl.units[0]) {
        return {
          kind: 'level' as const,
          level: nextLvl,
          unit: nextLvl.units[0],
        };
      }
    }
    return null;
  }, [curriculum.levels, level, unit]);

  const effectiveMascotState: MascotState =
    isSleepy && !isListening ? MASCOT_STATES.SLEEPY : mascotState;

  const expectedWords = currentActivity?.targetText.split(/\s+/) ?? [];

  if (unitFinished) {
    return (
      <div className="w-full max-w-3xl mx-auto px-4 py-6 flex flex-col items-center text-center">
        <Mascot state={MASCOT_STATES.CELEBRATE} mouthOpen={mouthOpen} size={200} />

        {captionsEnabled && (
          <div className="mt-4 w-full bg-white border-2 border-[#23304A]/15 rounded-2xl px-6 py-5 shadow-sm">
            <p className="font-devanagari text-xl sm:text-2xl font-bold text-[#23304A]">
              {captionEntry.text}
              <ReviewBadge
                status={captionEntry.review_status}
                enabled={showReviewBadge}
                label={getUiText(langPack, 'unreviewed_badge').text}
              />
            </p>
            <p className="mt-2 text-sm text-[#23304A]/70 font-devanagari">
              {getUiText(langPack, level.titleKey).text} · {getUiText(langPack, unit.titleKey).text}
            </p>
          </div>
        )}

        <div className="mt-6 w-full max-w-md flex flex-col gap-3">
          {nextDestination && (
            <button
              type="button"
              onClick={() => {
                onUserActivity();
                onNavigateUnit(nextDestination.level, nextDestination.unit);
              }}
              className="w-full min-h-[54px] px-6 py-3.5 rounded-2xl bg-[#2BB39A] text-white text-base font-bold flex items-center justify-center gap-2 hover:bg-[#249A84] transition-colors cursor-pointer"
            >
              <span className="font-devanagari">
                {nextDestination.kind === 'level'
                  ? getUiText(langPack, 'next_level_btn').text
                  : getUiText(langPack, 'next_unit_btn').text}
              </span>
              <ArrowRight className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onUserActivity();
              setUnitFinished(false);
              setActivityIndex(0);
              setAttempt(1);
              setOutcome('awaiting');
              setTypedInput('');
              setLastLearnerAnswer('');
              setMatchResult(null);
            }}
            className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-white border-2 border-[#23304A]/15 text-[#23304A] text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#BFEBD9]/30 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span className="font-devanagari">{getUiText(langPack, 'practice_again_btn').text}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onUserActivity();
              onExitToMenu();
            }}
            className="w-full min-h-[48px] px-5 py-2.5 rounded-2xl text-[#23304A]/80 text-sm font-semibold hover:bg-[#23304A]/5 transition-colors cursor-pointer"
          >
            <span className="font-devanagari">{getUiText(langPack, 'choose_track_btn').text}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-4 pb-8 pt-2">
      {/* Compact Breadcrumb & Progress Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <button
          type="button"
          onClick={() => {
            onUserActivity();
            stopSpeaking();
            onExitToMenu();
          }}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-xl text-sm font-semibold text-[#23304A] hover:bg-white/80 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="font-devanagari">{getUiText(langPack, 'back_to_menu').text}</span>
        </button>

        <div className="flex items-center gap-2 text-xs font-semibold text-[#23304A]/75 tabular-nums">
          <span className="font-devanagari truncate max-w-[180px] sm:max-w-none">
            {getUiText(langPack, unit.titleKey).text}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {activityIndex + 1} / {unit.activities.length}
          </span>
        </div>
      </div>

      {/* Progress Track Bar */}
      <div className="w-full h-2 rounded-full bg-[#23304A]/10 overflow-hidden mb-3">
        <div
          className="h-full bg-[#2BB39A] transition-all duration-300"
          style={{
            width: `${((activityIndex + (outcome === 'passed' ? 1 : 0)) / unit.activities.length) * 100}%`,
          }}
        />
      </div>

      {/* TOP HALF: Mithu + Caption Beneath */}
      <section className="flex flex-col items-center text-center">
        <Mascot state={effectiveMascotState} mouthOpen={mouthOpen} size={172} />

        {captionsEnabled && (
          <div className="mt-2 w-full max-w-xl bg-white border border-[#23304A]/15 rounded-2xl px-4 py-2.5 shadow-sm">
            <p className="font-devanagari text-sm sm:text-base font-medium text-[#23304A]">
              {captionEntry.text}
              <ReviewBadge
                status={captionEntry.review_status}
                enabled={showReviewBadge}
                label={getUiText(langPack, 'unreviewed_badge').text}
              />
            </p>
          </div>
        )}
      </section>

      {/* MIDDLE: Large English Sentence + Smaller Native Meaning Below */}
      <section className="mt-4 bg-white border-2 border-[#23304A]/15 rounded-3xl p-5 sm:p-7 text-center shadow-sm">
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#23304A]/65 tabular-nums mb-2">
          <span>
            {getUiText(langPack, 'attempt_label').text} {attempt} {getUiText(langPack, 'of_label').text}{' '}
            {APP_CONFIG.maxAttempts}
          </span>
          {matchResult && (
            <>
              <span aria-hidden="true">·</span>
              <span>{Math.round(matchResult.score * 100)}% match</span>
            </>
          )}
        </div>

        {/* Target English Sentence (word-highlighted on retry/pass/reveal) */}
        <h2 className="text-2xl sm:text-4xl font-extrabold text-[#23304A] tracking-tight leading-snug text-balance">
          {matchResult && (outcome === 'retry_needed' || outcome === 'passed' || outcome === 'revealed') ? (
            <span className="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
              {expectedWords.map((word, idx) => {
                const detail = matchResult.wordDetails[idx];
                const isMatched = detail?.matched ?? false;
                return (
                  <span
                    key={`${word}-${idx}`}
                    className={
                      outcome === 'passed'
                        ? 'text-[#2BB39A]'
                        : isMatched
                          ? 'text-[#2BB39A]'
                          : 'text-[#E8574A] underline decoration-2 underline-offset-4'
                    }
                  >
                    {word}
                  </span>
                );
              })}
            </span>
          ) : (
            currentActivity?.targetText
          )}
        </h2>

        {/* Native Language Meaning Smaller Below */}
        {meaningEntry.text && (
          <p className="mt-3 font-devanagari text-base sm:text-lg font-medium text-[#23304A]/80">
            {meaningEntry.text}
            <ReviewBadge
              status={meaningEntry.review_status}
              enabled={showReviewBadge}
              label={getUiText(langPack, 'unreviewed_badge').text}
            />
          </p>
        )}

        {/* Controls Bar: Replay, Speech Speed Slider, Captions Toggle */}
        <div className="mt-5 pt-4 border-t border-[#23304A]/10 flex flex-wrap items-center justify-center gap-3 sm:gap-5">
          <button
            type="button"
            onClick={() => {
              onUserActivity();
              void speakSentence(false);
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFF7E8] border border-[#23304A]/20 text-xs sm:text-sm font-bold text-[#23304A] inline-flex items-center gap-2 hover:bg-[#BFEBD9]/45 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4 text-[#2BB39A]" />
            <span className="font-devanagari">{getUiText(langPack, 'replay').text}</span>
          </button>

          <label className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FFF7E8] border border-[#23304A]/15 inline-flex items-center gap-2.5 text-xs font-semibold text-[#23304A]">
            <span className="font-devanagari whitespace-nowrap">
              {getUiText(langPack, 'speed_label').text}:{' '}
              <span className="tabular-nums font-bold">{speechSpeed.toFixed(2)}x</span>
            </span>
            <input
              type="range"
              min={0.6}
              max={1.2}
              step={0.05}
              value={speechSpeed}
              onChange={(e) => {
                onUserActivity();
                onChangeSpeechSpeed(parseFloat(e.target.value));
              }}
              aria-label="Speech speed"
              className="w-24 accent-[#2BB39A] cursor-pointer"
            />
          </label>

          <button
            type="button"
            onClick={() => {
              onUserActivity();
              onToggleCaptions();
            }}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              captionsEnabled
                ? 'bg-[#BFEBD9]/50 border-[#2BB39A] text-[#23304A]'
                : 'bg-[#FFF7E8] border-[#23304A]/20 text-[#23304A]/70'
            }`}
          >
            <Captions className="w-4 h-4" />
            <span className="font-devanagari">
              {captionsEnabled
                ? getUiText(langPack, 'captions_on').text
                : getUiText(langPack, 'captions_off').text}
            </span>
          </button>
        </div>
      </section>

      {/* BOTTOM: Big Microphone Button + Always-Visible Type Instead Box OR Next Action */}
      <section className="mt-5 max-w-xl mx-auto flex flex-col items-center gap-3.5">
        {lastLearnerAnswer && (
          <div className="w-full rounded-2xl bg-white/80 border border-[#23304A]/12 px-4 py-2.5 text-sm text-center text-[#23304A]/85 flex items-center justify-center gap-2">
            {outcome === 'passed' && <CheckCircle2 className="w-4 h-4 text-[#2BB39A] shrink-0" />}
            <span>
              <strong className="font-devanagari">{getUiText(langPack, 'you_said').text}:</strong>{' '}
              &ldquo;{lastLearnerAnswer}&rdquo;
            </span>
          </div>
        )}

        {micWarning && (
          <p
            role="status"
            className="w-full text-xs font-medium text-[#9A5B00] bg-[#F5A623]/15 border border-[#F5A623]/40 px-4 py-2.5 rounded-xl text-center font-devanagari"
          >
            {micWarning}
          </p>
        )}

        {outcome === 'passed' || outcome === 'revealed' ? (
          <button
            type="button"
            onClick={handleNextSentence}
            className="w-full sm:w-auto min-w-[240px] min-h-[58px] px-8 py-4 rounded-2xl bg-[#2BB39A] text-white text-lg font-bold flex items-center justify-center gap-2.5 shadow-sm hover:bg-[#249A84] active:scale-[0.99] transition-all cursor-pointer"
          >
            <span className="font-devanagari">{getUiText(langPack, 'next_sentence').text}</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        ) : (
          <>
            {/* One Big Microphone Button */}
            <button
              type="button"
              onClick={handleToggleMic}
              disabled={!speechSupported}
              className={`w-full sm:w-auto min-w-[240px] min-h-[62px] px-8 py-4 rounded-2xl font-bold text-base sm:text-lg flex items-center justify-center gap-3 shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isListening
                  ? 'bg-[#E8574A] text-white'
                  : 'bg-[#2BB39A] text-white hover:bg-[#249A84] active:scale-[0.99]'
              }`}
            >
              {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
              <span className="font-devanagari">
                {isListening
                  ? getUiText(langPack, 'stop_listening').text
                  : getUiText(langPack, 'tap_to_speak').text}
              </span>
            </button>

            {isListening && (
              <p className="font-devanagari text-xs font-semibold text-[#E8574A]">
                {getUiText(langPack, 'listening_now').text}
              </p>
            )}

            {/* Always-Visible "Type Instead" Box */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleEvaluateAnswer(typedInput);
              }}
              className="w-full flex items-center gap-2"
            >
              <input
                type="text"
                value={typedInput}
                onChange={(e) => {
                  onUserActivity();
                  setTypedInput(e.target.value);
                }}
                placeholder={getUiText(langPack, 'type_instead_placeholder').text}
                aria-label="Type English sentence instead"
                className="flex-1 min-h-[50px] px-4 py-2.5 rounded-2xl bg-white border-2 border-[#23304A]/20 text-[#23304A] text-base focus:outline-none focus:border-[#2BB39A]"
              />
              <button
                type="submit"
                disabled={!typedInput.trim()}
                className="min-h-[50px] px-5 rounded-2xl bg-[#23304A] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#23304A]/90 disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="font-devanagari">{getUiText(langPack, 'check_answer').text}</span>
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
};
