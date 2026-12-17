import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Command,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  IDLE_BEHAVIORS,
  IDLE_TIMELINE_CONFIG,
  type IdleBehaviorConfig,
} from '../config';
import {
  matchVoiceCommand,
  runAllCommandExampleTests,
  type CommandExampleTestRow,
} from '../engine/commandMatcher';
import {
  clearDiagnosticLogs,
  getDiagnosticsSnapshot,
  queryMicrophonePermissionState,
  speak,
  startListening,
  startMicrophoneVolumeTest,
  stopActiveRecognition,
  subscribeDiagnostics,
  type ActiveRecognitionSession,
  type SpeechDiagnosticsSnapshot,
} from '../engine/speech';
import type { NativeLanguageCode } from '../engine/types';
import {
  Mascot,
  MASCOT_STATES,
  type ActiveIdleBehavior,
  type MascotState,
} from './Mascot';

export interface IdleDiagnosticsInfo {
  mascotState: MascotState;
  activeBehavior: ActiveIdleBehavior | null;
  nextBehaviorName: string | null;
  nextBehaviorLabel: string | null;
  nextScheduledAt: number | null;
  lastActivityAt: number;
  idleQuietMode: boolean;
  reducedMotion: boolean;
  animationsPaused: boolean;
  blinkImageAvailable: boolean;
}

interface DiagnosticsPanelProps {
  open: boolean;
  onClose: () => void;
  onPauseLesson: () => void;
  idleDiagnostics?: IdleDiagnosticsInfo;
  onPreviewIdleBehavior?: (behavior: IdleBehaviorConfig) => void;
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  open,
  onClose,
  onPauseLesson,
  idleDiagnostics,
  onPreviewIdleBehavior,
}) => {
  const [snap, setSnap] = useState<SpeechDiagnosticsSnapshot>(() => getDiagnosticsSnapshot());
  const [permissionState, setPermissionState] = useState<string>('checking...');
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [localPreview, setLocalPreview] = useState<ActiveIdleBehavior | null>(null);
  const localPreviewTimerRef = useRef<number | null>(null);
  const localPreviewKeyRef = useRef(0);

  // Microphone getUserMedia + volume test state
  const [micTestRunning, setMicTestRunning] = useState(false);
  const [micTestStatus, setMicTestStatus] = useState<string>('Not tested');
  const [micTestOk, setMicTestOk] = useState<boolean | null>(null);
  const [micVolume, setMicVolume] = useState(0);
  const micStopRef = useRef<(() => void) | null>(null);

  // Recognition test state
  const [recTestRunning, setRecTestRunning] = useState(false);
  const [recInterim, setRecInterim] = useState('');
  const [recResult, setRecResult] = useState<string>('');
  const [recConfidence, setRecConfidence] = useState<number | null>(null);
  const [recAlternatives, setRecAlternatives] = useState<string[]>([]);
  const [recError, setRecError] = useState<string | null>(null);
  const recSessionRef = useRef<ActiveRecognitionSession | null>(null);

  // Speak test line state
  const [speakTestStatus, setSpeakTestStatus] = useState<string>('Not tested');
  const [speakTesting, setSpeakTesting] = useState(false);

  // Command tester state
  const [testCmdInput, setTestCmdInput] = useState('');
  const [testCmdLang, setTestCmdLang] = useState<NativeLanguageCode>('mr');
  const [exampleTestRun, setExampleTestRun] = useState<{
    rows: CommandExampleTestRow[];
    passedCount: number;
    failedCount: number;
  } | null>(null);
  const [showFailuresOnly, setShowFailuresOnly] = useState(false);

  const testCmdResult = useMemo(() => {
    const trimmed = testCmdInput.trim();
    if (!trimmed) return null;
    return matchVoiceCommand(trimmed, testCmdLang);
  }, [testCmdInput, testCmdLang]);

  const handleRunAllExamples = () => {
    const res = runAllCommandExampleTests();
    setExampleTestRun(res);
  };

  const refreshPermission = async () => {
    const state = await queryMicrophonePermissionState();
    setPermissionState(state);
  };

  useEffect(() => {
    const unsub = subscribeDiagnostics(setSnap);
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    if (open) {
      void refreshPermission();
    } else {
      micStopRef.current?.();
      micStopRef.current = null;
      setMicTestRunning(false);
      setMicVolume(0);

      recSessionRef.current?.abort();
      recSessionRef.current = null;
      setRecTestRunning(false);

      if (localPreviewTimerRef.current !== null) {
        window.clearTimeout(localPreviewTimerRef.current);
        localPreviewTimerRef.current = null;
      }
      setLocalPreview(null);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      micStopRef.current?.();
      recSessionRef.current?.abort();
      if (localPreviewTimerRef.current !== null) {
        window.clearTimeout(localPreviewTimerRef.current);
      }
    };
  }, []);

  const handlePlayBehavior = (behavior: IdleBehaviorConfig) => {
    if (localPreviewTimerRef.current !== null) {
      window.clearTimeout(localPreviewTimerRef.current);
      localPreviewTimerRef.current = null;
    }

    const duration = behavior.type === 'breathe' ? 3600 : behavior.duration;
    const preview: ActiveIdleBehavior = {
      name: behavior.name,
      label: behavior.label,
      type: behavior.type,
      pose: behavior.pose,
      duration,
      direction: Math.random() < 0.5 ? 'left' : 'right',
      runKey: ++localPreviewKeyRef.current,
    };
    setLocalPreview(preview);
    onPreviewIdleBehavior?.(behavior);

    if (behavior.type !== 'breathe') {
      localPreviewTimerRef.current = window.setTimeout(() => {
        setLocalPreview((prev) => (prev?.runKey === preview.runKey ? null : prev));
        localPreviewTimerRef.current = null;
      }, duration);
    }
  };

  const handleStartMicTest = async () => {
    if (micTestRunning) {
      micStopRef.current?.();
      micStopRef.current = null;
      setMicTestRunning(false);
      setMicVolume(0);
      setMicTestStatus('Stopped');
      return;
    }

    onPauseLesson();
    setMicTestStatus('Requesting getUserMedia({ audio: true })...');
    setMicTestOk(null);

    const res = await startMicrophoneVolumeTest((level) => {
      setMicVolume(level);
    });
    await refreshPermission();

    if (res.ok) {
      micStopRef.current = res.stop;
      setMicTestRunning(true);
      setMicTestOk(true);
      setMicTestStatus('Success: microphone stream active');
    } else {
      setMicTestRunning(false);
      setMicTestOk(false);
      setMicTestStatus(`Failed: ${res.error ?? 'Unknown error'}`);
    }
  };

  const handleStartRecognitionTest = () => {
    if (recTestRunning) {
      recSessionRef.current?.stop();
      recSessionRef.current = null;
      setRecTestRunning(false);
      return;
    }

    if (micTestRunning) {
      micStopRef.current?.();
      micStopRef.current = null;
      setMicTestRunning(false);
      setMicVolume(0);
    }

    onPauseLesson();
    stopActiveRecognition();
    setRecInterim('');
    setRecResult('');
    setRecConfidence(null);
    setRecAlternatives([]);
    setRecError(null);
    setRecTestRunning(true);

    const session = startListening({
      lang: 'en-IN',
      initialSilenceTimeoutMs: 8000,
      onInterim: (text) => {
        setRecInterim(text);
      },
      onFinal: (transcript, alternatives, confidence) => {
        setRecTestRunning(false);
        setRecInterim('');
        setRecResult(transcript);
        setRecAlternatives(alternatives);
        setRecConfidence(confidence);
      },
      onError: (reason, raw) => {
        setRecTestRunning(false);
        setRecError(raw && raw !== reason ? `${reason} (${raw})` : reason);
      },
      onEnd: () => {
        setRecTestRunning(false);
        void refreshPermission();
      },
    });
    recSessionRef.current = session;
  };

  const handleSpeakTestLine = async () => {
    onPauseLesson();
    setSpeakTesting(true);
    setSpeakTestStatus('Speaking...');
    const res = await speak(
      "Hi! I'm Mithu! Very good! You are making progress. Let's speak English together!",
      'en-IN',
      { replace: true }
    );
    setSpeakTesting(false);
    if (res.cancelled) {
      setSpeakTestStatus('Cancelled');
    } else if (res.noVoiceAvailable) {
      setSpeakTestStatus('No voice available (caption fallback used)');
    } else {
      const via = res.source === 'audio-file' ? 'audio file' : 'browser voice';
      setSpeakTestStatus(`Finished (${via}): ${res.voiceUsed ?? 'default voice'}`);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Speech Diagnostics"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-[#23304A]/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 select-text cursor-default"
    >
      <div className="w-full max-w-2xl max-h-[92vh] bg-[#FFF7E8] border-2 border-[#23304A]/25 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-[#23304A]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-white border-b border-[#23304A]/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#2BB39A]" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
              Speech &amp; Microphone Diagnostics
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close diagnostics"
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-[#23304A]/10 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-sm">
          {/* Live Environment Status Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3">
              <div className="text-xs font-semibold text-[#23304A]/65">
                Web Speech Recognition API
              </div>
              <div className="mt-1 font-mono text-xs sm:text-sm font-bold">
                {snap.apiAvailable !== 'none' ? (
                  <span className="text-[#187A67]">window.{snap.apiAvailable} (present)</span>
                ) : (
                  <span className="text-[#C83D31]">Not available (none)</span>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3 flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#23304A]/65">
                  Microphone Permission
                </div>
                <div className="mt-1 font-mono text-xs sm:text-sm font-bold">
                  <span
                    className={
                      permissionState === 'granted'
                        ? 'text-[#187A67]'
                        : permissionState === 'denied'
                          ? 'text-[#C83D31]'
                          : 'text-[#9A5B00]'
                    }
                  >
                    {permissionState}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshPermission()}
                title="Refresh permission state"
                className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-[#23304A]/10 flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3">
              <div className="text-xs font-semibold text-[#23304A]/65">
                Running Inside Iframe
              </div>
              <div className="mt-1 font-mono text-xs sm:text-sm font-bold">
                {snap.inIframe ? (
                  <span className="text-[#9A5B00]">true (window.self !== window.top)</span>
                ) : (
                  <span className="text-[#187A67]">false (top-level window)</span>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3">
              <div className="text-xs font-semibold text-[#23304A]/65">
                Current Recognition &amp; Speech State
              </div>
              <div className="mt-1 font-mono text-xs sm:text-sm font-bold flex flex-wrap items-center gap-2">
                <span>{snap.currentLang}</span>
                <span className="text-xs font-normal text-[#23304A]/65">
                  (mic: {snap.isListening ? 'listening' : 'idle'} · tts:{' '}
                  {snap.isSpeaking ? 'speaking' : 'idle'})
                </span>
              </div>
            </div>
          </div>

          {/* Default Voices Detected */}
          <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3 text-xs space-y-1 font-mono">
            <div className="font-sans font-bold text-[#23304A]/70 uppercase tracking-wider text-[11px] mb-1">
              Selected Default Voices
            </div>
            <div>
              <span className="text-[#23304A]/65">en-IN:</span> {snap.defaultEnglishVoice}
            </div>
            <div>
              <span className="text-[#23304A]/65">mr-IN:</span> {snap.defaultMarathiVoice}
            </div>
            <div>
              <span className="text-[#23304A]/65">hi-IN:</span> {snap.defaultHindiVoice}
            </div>
          </div>

          {/* Interactive Tests */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Test Microphone */}
            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5 space-y-2.5">
              <button
                type="button"
                onClick={() => void handleStartMicTest()}
                className={`w-full min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  micTestRunning
                    ? 'bg-[#E8574A] text-white'
                    : 'bg-[#2BB39A] text-white hover:bg-[#249A84]'
                }`}
              >
                {micTestRunning ? (
                  <>
                    <Square className="w-4 h-4" />
                    <span>Stop mic test</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Test microphone</span>
                  </>
                )}
              </button>

              <p
                className={`text-[11px] font-mono break-words ${
                  micTestOk === true
                    ? 'text-[#187A67]'
                    : micTestOk === false
                      ? 'text-[#C83D31]'
                      : 'text-[#23304A]/75'
                }`}
              >
                {micTestStatus}
              </p>

              <div>
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#23304A]/70 mb-1">
                  <span>Input level</span>
                  <span className="tabular-nums font-mono">{micVolume}%</span>
                </div>
                <div className="w-full h-3 rounded-full bg-[#23304A]/10 overflow-hidden">
                  <div
                    className="h-full bg-[#2BB39A] transition-all duration-75"
                    style={{ width: `${micVolume}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Test Recognition */}
            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5 space-y-2.5">
              <button
                type="button"
                onClick={handleStartRecognitionTest}
                className={`w-full min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  recTestRunning
                    ? 'bg-[#E8574A] text-white'
                    : 'bg-[#23304A] text-white hover:bg-[#23304A]/90'
                }`}
              >
                {recTestRunning ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Stop rec test</span>
                  </>
                ) : (
                  <>
                    <Activity className="w-4 h-4" />
                    <span>Test recognition</span>
                  </>
                )}
              </button>

              <div className="text-[11px] font-mono space-y-1 min-h-[54px]">
                {recTestRunning && (
                  <p className="text-[#9A5B00]">
                    Listening (en-IN)... {recInterim ? `"${recInterim}"` : 'Speak now'}
                  </p>
                )}
                {recResult && (
                  <p className="text-[#187A67] break-words">
                    Heard: &ldquo;{recResult}&rdquo;
                    {recConfidence !== null ? ` (${Math.round(recConfidence * 100)}%)` : ''}
                  </p>
                )}
                {recAlternatives.length > 1 && (
                  <p className="text-[#23304A]/75 break-words">
                    Alts: {recAlternatives.join(' | ')}
                  </p>
                )}
                {recError && <p className="text-[#C83D31] break-words">Error: {recError}</p>}
                {!recTestRunning && !recResult && !recError && (
                  <p className="text-[#23304A]/60">Tap to test en-IN speech recognition</p>
                )}
              </div>
            </div>

            {/* Speak Test Line */}
            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5 space-y-2.5">
              <button
                type="button"
                onClick={() => void handleSpeakTestLine()}
                className="w-full min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer bg-[#F5A623] text-[#23304A] hover:bg-[#E09518] transition-colors"
              >
                <Volume2 className="w-4 h-4" />
                <span>{speakTesting ? 'Speaking...' : 'Speak test line'}</span>
              </button>
              <p className="text-[11px] font-mono break-words text-[#23304A]/80">
                {speakTestStatus}
              </p>
            </div>
          </div>

          {/* Idle Animation Diagnostics & Preview */}
          {idleDiagnostics && (() => {
            const elapsedSec = Math.max(
              0,
              (nowTick - idleDiagnostics.lastActivityAt) / 1000
            );
            const timelinePhase =
              elapsedSec >= IDLE_TIMELINE_CONFIG.sleepAtMs / 1000
                ? 'Sleepy (60s+)'
                : elapsedSec >= IDLE_TIMELINE_CONFIG.nudgeAtMs / 1000
                  ? 'Nudge window (45–60s)'
                  : elapsedSec >= IDLE_TIMELINE_CONFIG.livelyEndMs / 1000
                    ? 'Calm (20–45s)'
                    : 'Lively (0–20s)';
            const effectiveCurrent = localPreview ?? idleDiagnostics.activeBehavior;
            const currentLabel = effectiveCurrent
              ? `${effectiveCurrent.label} (${effectiveCurrent.name})`
              : idleDiagnostics.reducedMotion
                ? 'Reduced motion (gentle breathe only)'
                : idleDiagnostics.idleQuietMode
                  ? 'Quiet mode (breathe + slow bob)'
                  : 'Baseline breathe';

            const nextCountdownSec =
              idleDiagnostics.nextScheduledAt !== null
                ? Math.max(0, (idleDiagnostics.nextScheduledAt - nowTick) / 1000)
                : null;
            const nextLabel = idleDiagnostics.nextBehaviorLabel
              ? `${idleDiagnostics.nextBehaviorLabel} (${idleDiagnostics.nextBehaviorName})${
                  nextCountdownSec !== null ? ` in ${nextCountdownSec.toFixed(1)}s` : ''
                }`
              : idleDiagnostics.mascotState !== MASCOT_STATES.IDLE
                ? `Inactive (state: ${idleDiagnostics.mascotState})`
                : idleDiagnostics.idleQuietMode
                  ? 'Paused / Quiet mode'
                  : idleDiagnostics.reducedMotion
                    ? 'Skipped (prefers-reduced-motion)'
                    : 'Waiting for next schedule';

            return (
              <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#F5A623]" />
                    <span className="text-xs font-bold uppercase tracking-wider text-[#23304A]/70">
                      Mithu Idle Life Loop
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[#23304A]/70">
                    state: {idleDiagnostics.mascotState} · blink img:{' '}
                    {idleDiagnostics.blinkImageAvailable ? 'yes' : 'none'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-3 items-center">
                  <div className="rounded-2xl bg-[#FFF7E8] border border-[#23304A]/10 p-2 flex items-center justify-center min-h-[120px]">
                    <Mascot
                      state={MASCOT_STATES.IDLE}
                      size={104}
                      activeIdleBehavior={effectiveCurrent}
                      idleQuietMode={idleDiagnostics.idleQuietMode}
                      reducedMotion={idleDiagnostics.reducedMotion}
                      animationsPaused={idleDiagnostics.animationsPaused}
                    />
                  </div>

                  <div className="space-y-1.5 font-mono text-[11px]">
                    <div>
                      <span className="text-[#23304A]/60">Current behavior:</span>{' '}
                      <span className="font-bold text-[#187A67]">{currentLabel}</span>
                    </div>
                    <div>
                      <span className="text-[#23304A]/60">Since last activity:</span>{' '}
                      <span className="font-bold text-[#23304A]">
                        {elapsedSec.toFixed(1)}s
                      </span>{' '}
                      <span className="text-[#9A5B00]">[{timelinePhase}]</span>
                    </div>
                    <div>
                      <span className="text-[#23304A]/60">Next scheduled:</span>{' '}
                      <span className="font-bold text-[#23304A]">{nextLabel}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-bold text-[#23304A]/65 mb-1.5">
                    Play behavior (preview on Mithu):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {IDLE_BEHAVIORS.map((behavior) => {
                      const isActive = effectiveCurrent?.name === behavior.name;
                      const isMissingBlink =
                        behavior.type === 'fake_blink' && !idleDiagnostics.blinkImageAvailable;
                      return (
                        <button
                          key={behavior.name}
                          type="button"
                          onClick={() => handlePlayBehavior(behavior)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer transition-colors border ${
                            isActive
                              ? 'bg-[#2BB39A] text-white border-[#2BB39A]'
                              : 'bg-[#FFF7E8] text-[#23304A] border-[#23304A]/15 hover:bg-[#23304A]/10'
                          }`}
                        >
                          <Play className="w-3 h-3 shrink-0" />
                          <span>{behavior.label}</span>
                          {isMissingBlink && (
                            <span className="text-[9px] opacity-70">(no img)</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Test Command Matcher */}
          <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Command className="w-4 h-4 text-[#2BB39A]" />
                <span className="text-xs font-bold uppercase tracking-wider text-[#23304A]/70">
                  Test command
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1">
                  {(['mr', 'hi', 'en'] as NativeLanguageCode[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setTestCmdLang(code)}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${
                        testCmdLang === code
                          ? 'bg-[#2BB39A] text-white'
                          : 'bg-[#23304A]/10 text-[#23304A]/75 hover:bg-[#23304A]/15'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleRunAllExamples}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#23304A] text-white text-[11px] font-bold hover:bg-[#23304A]/90 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>Run all examples</span>
                </button>
              </div>
            </div>

            <input
              type="text"
              value={testCmdInput}
              onChange={(e) => setTestCmdInput(e.target.value)}
              placeholder="Type a command phrase (e.g. मिठू हिंदीत बोल, pause, मेरी प्रगति दिखाओ)..."
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#FFF7E8] border border-[#23304A]/20 text-xs sm:text-sm font-devanagari text-[#23304A] focus:outline-none focus:border-[#2BB39A]"
            />

            <div className="rounded-xl bg-[#1A2438] text-[#E6F4F1] px-3 py-2 font-mono text-[11px]">
              {!testCmdResult ? (
                <span className="text-[#E6F4F1]/55">
                  Type any phrase above to inspect matched command ID, action, and score.
                </span>
              ) : testCmdResult.matched ? (
                <div className="space-y-0.5">
                  <div>
                    <span className="text-[#2BB39A] font-bold">MATCH:</span>{' '}
                    <span className="text-white font-bold">{testCmdResult.commandId}</span>{' '}
                    <span className="text-[#F5A623]">
                      ({Math.round(testCmdResult.score * 100)}%)
                    </span>{' '}
                    <span className="text-[#BFEBD9]/75">
                      [action: {testCmdResult.action}
                      {testCmdResult.params?.language
                        ? `, lang: ${testCmdResult.params.language}`
                        : ''}
                      ]
                    </span>
                  </div>
                  <div className="text-[#BFEBD9]/75">
                    phrase: &ldquo;{testCmdResult.matchedPhrase}&rdquo; · cleaned: &ldquo;
                    {testCmdResult.cleanedInput}&rdquo;
                  </div>
                </div>
              ) : (
                <div>
                  <span className="text-[#F7A8A0] font-bold">NO MATCH</span>{' '}
                  <span className="text-[#BFEBD9]/75">
                    (cleaned: &ldquo;{testCmdResult.cleanedInput}&rdquo;)
                  </span>
                </div>
              )}
            </div>

            {exampleTestRun && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold">
                    <span className="text-[#187A67]">
                      {exampleTestRun.passedCount} passed
                    </span>{' '}
                    /{' '}
                    <span>{exampleTestRun.rows.length} total</span>
                    {exampleTestRun.failedCount > 0 && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-[#E8574A]/15 text-[#C83D31]">
                        {exampleTestRun.failedCount} failed
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFailuresOnly((v) => !v)}
                    className="text-[11px] font-semibold text-[#23304A]/75 hover:text-[#23304A] underline cursor-pointer"
                  >
                    {showFailuresOnly ? 'Show all rows' : 'Show failures only'}
                  </button>
                </div>

                <div className="max-h-60 overflow-y-auto rounded-xl border border-[#23304A]/15 bg-[#FFF7E8]">
                  <table className="w-full text-left border-collapse text-[11px] font-mono">
                    <thead className="sticky top-0 bg-white border-b border-[#23304A]/15 text-[#23304A]/75">
                      <tr>
                        <th className="py-1.5 px-2">Phrase</th>
                        <th className="py-1.5 px-2">Expected</th>
                        <th className="py-1.5 px-2">Matched</th>
                        <th className="py-1.5 px-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {exampleTestRun.rows
                        .filter((r) => !showFailuresOnly || !r.passed)
                        .map((row) => (
                          <tr
                            key={row.id}
                            className={`border-b border-[#23304A]/10 last:border-b-0 ${
                              row.passed ? '' : 'bg-[#E8574A]/15 text-[#9C2318] font-bold'
                            }`}
                          >
                            <td className="py-1 px-2 font-devanagari break-words max-w-[180px]">
                              <span className="text-[10px] uppercase text-[#23304A]/55 mr-1">
                                [{row.lang}]
                              </span>
                              {row.phrase}
                            </td>
                            <td className="py-1 px-2 break-all">{row.expected}</td>
                            <td className="py-1 px-2 break-all">
                              {row.actual}{' '}
                              <span className="text-[#23304A]/60">
                                ({Math.round(row.score * 100)}%)
                              </span>
                            </td>
                            <td className="py-1 px-2 text-right">
                              <span
                                className={
                                  row.passed
                                    ? 'text-[#187A67] font-bold'
                                    : 'text-[#C83D31] font-extrabold'
                                }
                              >
                                {row.passed ? 'PASS' : 'FAIL'}
                              </span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Command Attempt Log */}
          <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#23304A]/70">
                Command Attempt Log ({snap.commandLogs.length})
              </span>
            </div>

            <div className="max-h-40 overflow-y-auto rounded-xl bg-[#1A2438] text-[#E6F4F1] p-2.5 font-mono text-[11px] leading-relaxed space-y-1.5">
              {snap.commandLogs.length === 0 ? (
                <div className="text-[#E6F4F1]/50">No command attempts recorded yet.</div>
              ) : (
                snap.commandLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="break-words border-b border-white/10 pb-1 last:border-b-0"
                  >
                    <span className="text-[#BFEBD9]/65">[{entry.timestamp}]</span>{' '}
                    <span className="text-[#BFEBD9]">({entry.language})</span>{' '}
                    <span className="text-white">&ldquo;{entry.rawTranscript}&rdquo;</span>{' '}
                    <span className="text-[#BFEBD9]/65">-&gt;</span>{' '}
                    {entry.matchedCommandId ? (
                      <span className="text-[#2BB39A] font-bold">
                        {entry.matchedCommandId} ({Math.round(entry.score * 100)}%)
                      </span>
                    ) : (
                      <span className="text-[#F7A8A0] font-bold">no match</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live speak() Call Log */}
          <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#23304A]/70">
                speak() Call Log ({snap.speakLogs.length})
              </span>
              <button
                type="button"
                onClick={clearDiagnosticLogs}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#23304A]/70 hover:text-[#23304A] px-2 py-1 rounded-lg hover:bg-[#23304A]/5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>

            <div className="max-h-40 overflow-y-auto rounded-xl bg-[#1A2438] text-[#E6F4F1] p-2.5 font-mono text-[11px] leading-relaxed space-y-1.5">
              {snap.speakLogs.length === 0 ? (
                <div className="text-[#E6F4F1]/50">No speak() calls recorded yet.</div>
              ) : (
                snap.speakLogs.map((entry) => (
                  <div key={entry.id} className="break-words border-b border-white/10 pb-1 last:border-b-0">
                    <span className="text-[#BFEBD9]/65">[{entry.timestamp}]</span>{' '}
                    <span
                      className={
                        entry.status === 'finished'
                          ? 'text-[#2BB39A] font-bold'
                          : entry.status === 'speaking' || entry.status === 'queued'
                            ? 'text-[#F5A623] font-bold'
                            : 'text-[#F7A8A0] font-bold'
                      }
                    >
                      {entry.status.toUpperCase()}
                    </span>{' '}
                    <span
                      className={
                        entry.source === 'audio-file'
                          ? 'px-1.5 py-0.5 rounded bg-[#2BB39A]/25 text-[#BFEBD9] font-bold text-[10px]'
                          : entry.source === 'browser-voice'
                            ? 'px-1.5 py-0.5 rounded bg-[#F5A623]/20 text-[#F5A623] font-bold text-[10px]'
                            : 'px-1.5 py-0.5 rounded bg-[#E8574A]/25 text-[#F7A8A0] font-bold text-[10px]'
                      }
                    >
                      {entry.source === 'audio-file'
                        ? 'AUDIO FILE'
                        : entry.source === 'browser-voice'
                          ? 'BROWSER VOICE'
                          : 'NO VOICE'}
                    </span>{' '}
                    <span className="text-white/95">&ldquo;{entry.text}&rdquo;</span>
                    <div className="text-[#BFEBD9]/75 pl-2">
                      {entry.source === 'audio-file' ? 'file' : 'voice'}: {entry.voiceUsed} · lang:{' '}
                      {entry.language} · pitch: {entry.pitch.toFixed(2)} · rate:{' '}
                      {entry.rate.toFixed(2)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live Recognition Event Log */}
          <div className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#23304A]/70">
                Live Recognition Event Log ({snap.logs.length})
              </span>
            </div>

            <div className="max-h-40 overflow-y-auto rounded-xl bg-[#1A2438] text-[#E6F4F1] p-2.5 font-mono text-[11px] leading-relaxed space-y-1">
              {snap.logs.length === 0 ? (
                <div className="text-[#E6F4F1]/50">No recognition events recorded yet.</div>
              ) : (
                snap.logs.map((entry) => (
                  <div key={entry.id} className="break-words">
                    <span className="text-[#BFEBD9]/65">[{entry.timestamp}]</span>{' '}
                    <span
                      className={
                        entry.event.includes('error')
                          ? 'text-[#F7A8A0] font-bold'
                          : entry.event === 'result'
                            ? 'text-[#F5A623] font-bold'
                            : 'text-[#2BB39A] font-bold'
                      }
                    >
                      {entry.event}
                    </span>
                    {entry.detail ? <span className="text-white/90"> — {entry.detail}</span> : null}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
