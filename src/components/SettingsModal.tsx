import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Trash2, Volume2, X } from 'lucide-react';
import { getVoiceDefaultsForLang } from '../config';
import { getUiText } from '../engine/dataLoader';
import {
  getDefaultVoiceForLang,
  getVoicesForLanguage,
  mapNativeLangToSpeechLocale,
  speak,
  subscribeVoices,
} from '../engine/speech';
import type {
  AppSettings,
  LanguagePack,
  LearnerProfile,
  NativeLanguageCode,
} from '../engine/types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  profile: LearnerProfile | null;
  langPack: LanguagePack;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onReplayOnboarding: () => void;
  onResetProgress: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  profile,
  langPack,
  settings,
  onUpdateSettings,
  onReplayOnboarding,
  onResetProgress,
}) => {
  const [, setVoiceTick] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  useEffect(() => {
    if (!open) return;
    return subscribeVoices(() => {
      setVoiceTick((t) => t + 1);
    });
  }, [open]);

  const currentLang: NativeLanguageCode = settings.nativeLanguage;
  const currentLocale = mapNativeLangToSpeechLocale(currentLang);
  const langDefaults = getVoiceDefaultsForLang(currentLang);
  const currentPitch = settings.voicePitchByLang?.[currentLang] ?? langDefaults.pitch;
  const currentSpeed = settings.speechSpeedByLang?.[currentLang] ?? langDefaults.rate;

  const { voices: availableVoices, isFallbackToHindi } = useMemo(
    () => getVoicesForLanguage(currentLang),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentLang, open]
  );

  const defaultVoice = useMemo(
    () => getDefaultVoiceForLang(currentLocale),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentLocale, open]
  );

  const selectedVoiceURI = settings.selectedVoices[currentLang] ?? '';

  if (!open) return null;

  const handleVoiceChange = (voiceURI: string) => {
    const nextVoices = { ...settings.selectedVoices };
    if (!voiceURI) {
      delete nextVoices[currentLang];
    } else {
      nextVoices[currentLang] = voiceURI;
    }
    onUpdateSettings({ selectedVoices: nextVoices });
  };

  const handlePitchChange = (pitchVal: number) => {
    onUpdateSettings({
      voicePitch: pitchVal,
      voicePitchByLang: {
        ...settings.voicePitchByLang,
        [currentLang]: pitchVal,
      },
    });
  };

  const handleSpeedChange = (speedVal: number) => {
    onUpdateSettings({
      speechSpeed: speedVal,
      speechSpeedByLang: {
        ...settings.speechSpeedByLang,
        [currentLang]: speedVal,
      },
    });
  };

  const handlePreviewVoice = async () => {
    setPreviewPlaying(true);
    const sampleText =
      currentLang === 'en'
        ? "Hi! I'm Mithu! Super job, let's speak English together!"
        : langPack.onboarding.waveGreeting.text;
    await speak(sampleText, currentLocale, {
      lineId: langPack.onboarding.waveGreeting.id ?? 'greeting_01',
      audio: langPack.onboarding.waveGreeting.audio,
      replace: true,
      voiceURI: selectedVoiceURI || undefined,
      pitch: currentPitch,
      rate: currentSpeed,
    });
    setPreviewPlaying(false);
  };

  const handleResetVoiceDefaults = () => {
    const nextVoices = { ...settings.selectedVoices };
    delete nextVoices[currentLang];
    onUpdateSettings({
      voicePitch: langDefaults.pitch,
      speechSpeed: langDefaults.rate,
      voicePitchByLang: {
        ...settings.voicePitchByLang,
        [currentLang]: langDefaults.pitch,
      },
      speechSpeedByLang: {
        ...settings.speechSpeedByLang,
        [currentLang]: langDefaults.rate,
      },
      selectedVoices: nextVoices,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#23304A]/45 backdrop-blur-[2px] p-4 select-text cursor-default"
    >
      <div className="w-full max-w-md max-h-[90vh] bg-[#FFF7E8] border-2 border-[#23304A] rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 bg-white border-b border-[#23304A]/15 flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold text-[#23304A]">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#FFF7E8] text-[#23304A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {profile && (
            <div className="bg-white border border-[#23304A]/15 rounded-2xl p-4 text-sm">
              <div className="font-bold text-[#23304A]">{profile.name}</div>
              <div className="text-xs text-[#23304A]/70 mt-0.5">
                Age {profile.age} · Goal: {profile.goal} · Language: {langPack.nativeName}
              </div>
            </div>
          )}

          {/* Mithu's Voice Picker + Per-Language Pitch & Speed Sliders */}
          <div className="bg-white border border-[#23304A]/15 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#23304A]">Mithu&apos;s voice</h3>
                <p className="text-xs text-[#23304A]/65">
                  Language: {langPack.englishName} ({currentLocale})
                  {isFallbackToHindi ? ' · using Hindi fallback voices' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetVoiceDefaults}
                className="text-xs font-semibold text-[#187A67] hover:underline cursor-pointer"
              >
                Reset default
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Mithu's voice"
                value={selectedVoiceURI}
                onChange={(e) => handleVoiceChange(e.target.value)}
                className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-xl bg-[#FFF7E8] border border-[#23304A]/20 text-xs sm:text-sm font-medium text-[#23304A] focus:outline-none focus:border-[#2BB39A]"
              >
                <option value="">
                  Auto ({currentLang === 'en' ? 'Young & cheerful' : 'Natural female default'}
                  {defaultVoice ? `: ${defaultVoice.name}` : ''})
                </option>
                {availableVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void handlePreviewVoice()}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#2BB39A] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#249A84] transition-colors cursor-pointer shrink-0"
              >
                <Volume2 className="w-4 h-4" />
                <span>{previewPlaying ? 'Playing...' : 'Preview'}</span>
              </button>
            </div>

            {availableVoices.length === 0 && (
              <p className="text-xs text-[#9A5B00] bg-[#F5A623]/15 rounded-xl px-3 py-2">
                No {langPack.englishName} voice is installed on this browser yet. Mithu will show temporary captions automatically.
              </p>
            )}

            {/* Pitch Slider */}
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-[#23304A]">
                <span>
                  Pitch ({langPack.englishName} default: {langDefaults.pitch.toFixed(2)})
                </span>
                <span className="tabular-nums font-mono">{currentPitch.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.6}
                step={0.05}
                value={currentPitch}
                onChange={(e) => handlePitchChange(parseFloat(e.target.value))}
                aria-label="Mithu voice pitch"
                className="w-full accent-[#2BB39A] cursor-pointer"
              />
            </label>

            {/* Speed Slider */}
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-[#23304A]">
                <span>
                  Speed ({langPack.englishName} default: {langDefaults.rate.toFixed(2)}x)
                </span>
                <span className="tabular-nums font-mono">{currentSpeed.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.4}
                step={0.05}
                value={currentSpeed}
                onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
                aria-label="Mithu voice speed"
                className="w-full accent-[#2BB39A] cursor-pointer"
              />
            </label>
          </div>

          <label className="flex items-start justify-between gap-4 bg-white border border-[#23304A]/15 rounded-2xl p-4 cursor-pointer">
            <div>
              <div className="text-sm font-bold text-[#23304A]">
                Show &ldquo;unreviewed translation&rdquo; badge
              </div>
              <p className="text-xs text-[#23304A]/70 mt-1">
                Shown inside Progress and Customize screens for draft translations.
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.showReviewBadge}
              onChange={(e) => onUpdateSettings({ showReviewBadge: e.target.checked })}
              className="mt-1 w-5 h-5 accent-[#2BB39A] cursor-pointer shrink-0"
            />
          </label>

          <div className="flex flex-col gap-2.5">
            <PWAInstallButton label={getUiText(langPack, 'install_app').text} />

            <button
              type="button"
              onClick={() => {
                onClose();
                onReplayOnboarding();
              }}
              className="w-full min-h-[46px] px-4 rounded-xl bg-white border border-[#23304A]/20 text-sm font-bold text-[#23304A] inline-flex items-center justify-center gap-2 hover:bg-[#BFEBD9]/40 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-[#2BB39A]" />
              <span className="font-devanagari">{getUiText(langPack, 'replay_onboarding').text}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onResetProgress();
              }}
              className="w-full min-h-[46px] px-4 rounded-xl bg-white border border-[#E8574A]/40 text-sm font-bold text-[#E8574A] inline-flex items-center justify-center gap-2 hover:bg-[#E8574A]/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Reset Profile &amp; Progress</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
