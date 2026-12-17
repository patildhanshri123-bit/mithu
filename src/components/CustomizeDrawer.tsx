import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  FileUp,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { APP_CONFIG } from '../config';
import {
  collectSpeakableLines,
  DEFAULT_LANGUAGE_PACKS,
  getSentenceMeaning,
  getTrackText,
  getUiText,
  updateSpeakableLineInPack,
  validateCurriculumShape,
} from '../engine/dataLoader';
import { listRegisteredActivityTypes } from '../engine/activityRegistry';
import {
  checkAudioFileExists,
  mapNativeLangToSpeechLocale,
  speak,
} from '../engine/speech';
import type {
  AudioStatus,
  Curriculum,
  CurriculumActivity,
  LanguagePack,
  NativeLanguageCode,
  ReviewStatus,
} from '../engine/types';

interface CustomizeDrawerProps {
  open: boolean;
  onClose: () => void;
  curriculum: Curriculum;
  langPack: LanguagePack;
  allLangPacks: Record<NativeLanguageCode, LanguagePack>;
  nativeLang: NativeLanguageCode;
  showReviewBadge: boolean;
  onToggleReviewBadge: (enabled: boolean) => void;
  onChangeNativeLang: (code: NativeLanguageCode) => void;
  onUpdateLanguagePack: (code: NativeLanguageCode, nextPack: LanguagePack) => void;
  onSaveSentence: (params: {
    levelId: string;
    unitId: string;
    activityId?: string;
    sentenceId: string;
    targetText: string;
    meaningText: string;
    passThreshold: number;
    answerVariants: string[];
  }) => void;
  onImportCurriculum: (next: Curriculum) => void;
  onResetDefaults: () => void;
}

type DrawerTab = 'language' | 'audio' | 'sentences' | 'import_export' | 'modules';

function csvEscape(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const CustomizeDrawer: React.FC<CustomizeDrawerProps> = ({
  open,
  onClose,
  curriculum,
  langPack,
  allLangPacks,
  nativeLang,
  showReviewBadge,
  onToggleReviewBadge,
  onChangeNativeLang,
  onUpdateLanguagePack,
  onSaveSentence,
  onImportCurriculum,
  onResetDefaults,
}) => {
  const [tab, setTab] = useState<DrawerTab>('language');

  // Audio files tab state
  const [audioTabLang, setAudioTabLang] = useState<NativeLanguageCode>(nativeLang);
  const [missingAudioOnly, setMissingAudioOnly] = useState(false);
  const [audioFilePresence, setAudioFilePresence] = useState<Record<string, boolean>>({});
  const [checkingAudioFiles, setCheckingAudioFiles] = useState(false);
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);

  useEffect(() => {
    setAudioTabLang(nativeLang);
  }, [nativeLang]);

  const audioTargetPack =
    allLangPacks[audioTabLang] ?? DEFAULT_LANGUAGE_PACKS[audioTabLang] ?? langPack;

  const speakableLines = useMemo(
    () => collectSpeakableLines(audioTargetPack),
    [audioTargetPack]
  );

  const scanAudioFiles = useCallback(
    async (forceRefresh = false) => {
      if (!speakableLines.length) return;
      setCheckingAudioFiles(true);
      try {
        const entries = await Promise.all(
          speakableLines.map(async (item) => {
            const exists = await checkAudioFileExists(item.audio, forceRefresh);
            return [item.audio, exists] as const;
          })
        );
        setAudioFilePresence((prev) => ({
          ...prev,
          ...Object.fromEntries(entries),
        }));
      } finally {
        setCheckingAudioFiles(false);
      }
    },
    [speakableLines]
  );

  useEffect(() => {
    if (open && tab === 'audio') {
      void scanAudioFiles(false);
    }
  }, [open, tab, scanAudioFiles]);

  // Add/Edit sentence form state
  const firstLevel = curriculum.levels[0];
  const firstUnit = firstLevel?.units[0];
  const [selectedLevelId, setSelectedLevelId] = useState(firstLevel?.id ?? 'level_1');
  const [selectedUnitId, setSelectedUnitId] = useState(firstUnit?.id ?? 'level_1_unit_1');
  const [editingActivityId, setEditingActivityId] = useState<string>('__new__');
  const [englishText, setEnglishText] = useState('');
  const [meaningText, setMeaningText] = useState('');
  const [variantsText, setVariantsText] = useState('');
  const [threshold, setThreshold] = useState(0.8);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Import/Export state
  const [importJsonText, setImportJsonText] = useState('');
  const [importStatus, setImportStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  if (!open) return null;

  const currentLevel =
    curriculum.levels.find((l) => l.id === selectedLevelId) ?? curriculum.levels[0];
  const currentUnit =
    currentLevel?.units.find((u) => u.id === selectedUnitId) ?? currentLevel?.units[0];

  const handleSelectEditActivity = (actId: string) => {
    setEditingActivityId(actId);
    setFormError(null);
    setFormSuccess(null);
    if (actId === '__new__') {
      setEnglishText('');
      setMeaningText('');
      setVariantsText('');
      setThreshold(0.8);
      return;
    }
    const found: CurriculumActivity | undefined = currentUnit?.activities.find(
      (a) => a.id === actId
    );
    if (found) {
      setEnglishText(found.targetText);
      setMeaningText(getSentenceMeaning(langPack, found.sentenceId).text);
      setVariantsText((found.answerVariants ?? []).join(', '));
      setThreshold(found.passThreshold ?? 0.8);
    }
  };

  const handleSaveSentenceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedEn = englishText.trim();
    const trimmedMeaning = meaningText.trim();
    if (trimmedEn.length < 2) {
      setFormError('English sentence must be at least 2 characters.');
      return;
    }
    if (trimmedMeaning.length < 1) {
      setFormError(`Please enter a ${langPack.englishName} meaning.`);
      return;
    }
    if (Number.isNaN(threshold) || threshold < 0.5 || threshold > 1) {
      setFormError('Pass threshold must be between 0.50 and 1.00.');
      return;
    }

    const existing = currentUnit?.activities.find((a) => a.id === editingActivityId);
    const sentenceId = existing?.sentenceId ?? `custom_${Date.now()}`;
    const variants = variantsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    onSaveSentence({
      levelId: currentLevel.id,
      unitId: currentUnit.id,
      activityId: existing?.id,
      sentenceId,
      targetText: trimmedEn,
      meaningText: trimmedMeaning,
      passThreshold: threshold,
      answerVariants: variants,
    });

    setFormSuccess(
      existing ? 'Sentence updated live!' : 'New sentence added live to unit!'
    );
    if (!existing) {
      setEnglishText('');
      setMeaningText('');
      setVariantsText('');
    }
  };

  const handleDownloadJson = () => {
    const payload = JSON.stringify(curriculum, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bola-english-curriculum.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportRecordingCsv = () => {
    const rows: string[] = [
      ['line_id', 'language', 'text', 'expected_file_name', 'review_status', 'audio_status']
        .map(csvEscape)
        .join(','),
    ];

    const langs: NativeLanguageCode[] = ['mr', 'hi', 'en'];
    for (const code of langs) {
      const pack = allLangPacks[code] ?? DEFAULT_LANGUAGE_PACKS[code];
      const items = collectSpeakableLines(pack);
      for (const item of items) {
        if (missingAudioOnly && audioFilePresence[item.audio] === true) {
          continue;
        }
        rows.push(
          [
            item.id,
            item.language,
            item.text,
            item.expectedFileName,
            item.review_status,
            item.audio_status,
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }

    // UTF-8 BOM so Excel displays Marathi & Hindi Devanagari properly
    const csvContent = `\uFEFF${rows.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bola-english-recording-lines.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePlayAudioLine = async (
    lineId: string,
    text: string,
    audio: string,
    lang: NativeLanguageCode
  ) => {
    setPlayingLineId(lineId);
    const spokenSample = text.replaceAll('{name}', lang === 'en' ? 'Friend' : 'मित्रा');
    await speak(spokenSample, mapNativeLangToSpeechLocale(lang), {
      replace: true,
      lineId,
      audio,
    });
    setPlayingLineId((curr) => (curr === lineId ? null : curr));
  };

  const handleToggleReviewStatus = (lineId: string, currentStatus: ReviewStatus) => {
    const nextStatus: ReviewStatus =
      currentStatus === 'approved' ? 'needs_owner_review' : 'approved';
    const nextPack = updateSpeakableLineInPack(audioTargetPack, lineId, {
      review_status: nextStatus,
    });
    onUpdateLanguagePack(audioTabLang, nextPack);
  };

  const handleChangeAudioStatus = (lineId: string, nextStatus: AudioStatus) => {
    const nextPack = updateSpeakableLineInPack(audioTargetPack, lineId, {
      audio_status: nextStatus,
    });
    onUpdateLanguagePack(audioTabLang, nextPack);
  };

  const handleImportSubmit = (rawText: string) => {
    setImportStatus(null);
    try {
      const parsed = JSON.parse(rawText) as unknown;
      const check = validateCurriculumShape(parsed);
      if (!check.valid) {
        setImportStatus({ ok: false, msg: check.error ?? 'Invalid curriculum JSON.' });
        return;
      }
      onImportCurriculum(parsed as Curriculum);
      setImportStatus({ ok: true, msg: 'Curriculum imported and applied live!' });
    } catch (err) {
      setImportStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Invalid JSON syntax.',
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setImportJsonText(text);
      handleImportSubmit(text);
    };
    reader.readAsText(file);
  };

  const filteredAudioLines = missingAudioOnly
    ? speakableLines.filter((item) => audioFilePresence[item.audio] !== true)
    : speakableLines;

  const presentCount = speakableLines.filter(
    (item) => audioFilePresence[item.audio] === true
  ).length;

  const registeredTypes = listRegisteredActivityTypes();

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#23304A]/45 backdrop-blur-[2px] select-text cursor-default"
      role="dialog"
      aria-modal="true"
      aria-label="Customize Bola English"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-lg bg-[#FFF7E8] h-full flex flex-col border-l-2 border-[#23304A] shadow-2xl">
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-white border-b border-[#23304A]/15 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#23304A]">
              {getUiText(langPack, 'customize').text}
            </h2>
            <p className="text-xs text-[#23304A]/70">
              Language packs, audio files, live curriculum editor, and modules
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customize drawer"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#FFF7E8] text-[#23304A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Navigation Tabs */}
        <div className="px-4 py-2.5 bg-white border-b border-[#23304A]/10 flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'language', label: 'Language' },
              { id: 'audio', label: 'Audio files' },
              { id: 'sentences', label: 'Sentences' },
              { id: 'import_export', label: 'Import / Export' },
              { id: 'modules', label: 'Modules' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-[#23304A] text-white'
                  : 'bg-[#FFF7E8] text-[#23304A] hover:bg-[#BFEBD9]/40'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {tab === 'language' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold text-[#23304A]">Native Language Pack</h3>
                <p className="text-xs text-[#23304A]/70 mt-1">
                  Updates UI labels, Mithu&apos;s prompts, and sentence meanings immediately.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  {APP_CONFIG.supportedNativeLanguages.map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => onChangeNativeLang(lang.code)}
                      className={`min-h-[58px] px-3 py-2 rounded-xl border-2 text-center transition-colors cursor-pointer ${
                        nativeLang === lang.code
                          ? 'bg-[#2BB39A] border-[#23304A] text-white'
                          : 'bg-white border-[#23304A]/15 text-[#23304A] hover:border-[#2BB39A]'
                      }`}
                    >
                      <div className="font-devanagari text-base font-bold">{lang.label}</div>
                      <div className="text-[11px] opacity-85">{lang.englishLabel}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-[#23304A]/10">
                <label className="flex items-start justify-between gap-4 bg-white border border-[#23304A]/15 rounded-2xl p-4 cursor-pointer">
                  <div>
                    <div className="text-sm font-bold text-[#23304A]">
                      Show &ldquo;unreviewed translation&rdquo; badge
                    </div>
                    <p className="text-xs text-[#23304A]/70 mt-1 leading-relaxed">
                      Highlights Marathi and Hindi draft strings tagged{' '}
                      <code className="text-[11px] bg-[#FFF7E8] px-1 rounded">
                        needs_owner_review
                      </code>
                      .
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={showReviewBadge}
                    onChange={(e) => onToggleReviewBadge(e.target.checked)}
                    className="mt-1 w-5 h-5 accent-[#2BB39A] cursor-pointer shrink-0"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="space-y-4">
              {/* Top Controls */}
              <div className="bg-white border border-[#23304A]/15 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#23304A]">
                      Recorded Audio &amp; Line Review
                    </h3>
                    <p className="text-xs text-[#23304A]/70 mt-0.5">
                      {presentCount} / {speakableLines.length} audio files detected in{' '}
                      <code className="bg-[#FFF7E8] px-1 rounded">public/audio/{audioTabLang}/</code>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void scanAudioFiles(true)}
                    disabled={checkingAudioFiles}
                    className="min-h-[36px] px-3 rounded-xl bg-[#FFF7E8] border border-[#23304A]/20 text-xs font-semibold text-[#23304A] inline-flex items-center gap-1.5 hover:bg-[#BFEBD9]/40 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${checkingAudioFiles ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh</span>
                  </button>
                </div>

                {/* Language Filter */}
                <div className="grid grid-cols-3 gap-2">
                  {APP_CONFIG.supportedNativeLanguages.map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => setAudioTabLang(lang.code)}
                      className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                        audioTabLang === lang.code
                          ? 'bg-[#2BB39A] border-[#23304A] text-white'
                          : 'bg-[#FFF7E8] border-[#23304A]/15 text-[#23304A]'
                      }`}
                    >
                      {lang.englishLabel} ({lang.code})
                    </button>
                  ))}
                </div>

                {/* Missing Filter + Export CSV */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#23304A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={missingAudioOnly}
                      onChange={(e) => setMissingAudioOnly(e.target.checked)}
                      className="w-4 h-4 accent-[#2BB39A] cursor-pointer"
                    />
                    <span>Missing audio only</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleExportRecordingCsv}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#23304A] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#23304A]/90 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export lines for recording</span>
                  </button>
                </div>
              </div>

              {/* Lines List */}
              <div className="space-y-2.5">
                {filteredAudioLines.length === 0 ? (
                  <div className="bg-white border border-[#23304A]/15 rounded-2xl p-5 text-center text-xs text-[#23304A]/70">
                    All lines in {audioTargetPack.englishName} have matching audio files.
                  </div>
                ) : (
                  filteredAudioLines.map((item) => {
                    const hasFile = audioFilePresence[item.audio] === true;
                    const isPlaying = playingLineId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="bg-white border border-[#23304A]/15 rounded-2xl p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {hasFile ? (
                                <CheckCircle2
                                  className="w-4 h-4 text-[#187A67] shrink-0"
                                  aria-label="Audio file exists"
                                />
                              ) : (
                                <XCircle
                                  className="w-4 h-4 text-[#C83D31] shrink-0"
                                  aria-label="Audio file missing"
                                />
                              )}
                              <code className="text-[11px] font-mono font-bold text-[#23304A] bg-[#FFF7E8] px-1.5 py-0.5 rounded">
                                {item.id}
                              </code>
                              <span className="text-[11px] font-semibold uppercase text-[#23304A]/65">
                                {item.language}
                              </span>
                            </div>

                            <p className="font-devanagari text-sm font-medium text-[#23304A] mt-1.5 leading-snug">
                              {item.text}
                            </p>
                            <p className="text-[11px] font-mono text-[#23304A]/60 mt-1 break-all">
                              {item.expectedFileName}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void handlePlayAudioLine(
                                item.id,
                                item.text,
                                item.audio,
                                item.language
                              )
                            }
                            aria-label={`Play ${item.id}`}
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                              isPlaying
                                ? 'bg-[#F5A623] text-[#23304A]'
                                : 'bg-[#2BB39A] text-white hover:bg-[#249A84]'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{isPlaying ? 'Playing' : 'Play'}</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#23304A]/10">
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleReviewStatus(item.id, item.review_status)
                            }
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                              item.review_status === 'approved'
                                ? 'bg-[#BFEBD9]/60 border-[#2BB39A] text-[#187A67]'
                                : 'bg-[#FFF7E8] border-[#23304A]/20 text-[#23304A]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {item.review_status === 'approved'
                                ? 'Approved'
                                : 'Mark as approved'}
                            </span>
                          </button>

                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#23304A]/75">
                            <span>Audio status:</span>
                            <select
                              aria-label={`Audio status for ${item.id}`}
                              value={item.audio_status}
                              onChange={(e) =>
                                handleChangeAudioStatus(
                                  item.id,
                                  e.target.value as AudioStatus
                                )
                              }
                              className="min-h-[32px] px-2 rounded-lg bg-[#FFF7E8] border border-[#23304A]/20 text-[11px] font-semibold text-[#23304A] cursor-pointer"
                            >
                              <option value="none">none</option>
                              <option value="draft">draft</option>
                              <option value="approved">approved</option>
                            </select>
                          </label>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'sentences' && (
            <form onSubmit={handleSaveSentenceSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#23304A] mb-1">
                    Level
                  </label>
                  <select
                    value={currentLevel?.id}
                    onChange={(e) => {
                      const nextLvl = curriculum.levels.find((l) => l.id === e.target.value);
                      setSelectedLevelId(e.target.value);
                      if (nextLvl?.units[0]) {
                        setSelectedUnitId(nextLvl.units[0].id);
                        setEditingActivityId('__new__');
                      }
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#23304A]/20 text-sm text-[#23304A]"
                  >
                    {curriculum.levels.map((l) => (
                      <option key={l.id} value={l.id}>
                        Level {l.order}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#23304A] mb-1">
                    Unit
                  </label>
                  <select
                    value={currentUnit?.id}
                    onChange={(e) => {
                      setSelectedUnitId(e.target.value);
                      setEditingActivityId('__new__');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#23304A]/20 text-sm text-[#23304A]"
                  >
                    {currentLevel?.units.map((u, idx) => (
                      <option key={u.id} value={u.id}>
                        Unit {idx + 1}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#23304A] mb-1">
                  Add New or Edit Existing Sentence
                </label>
                <select
                  value={editingActivityId}
                  onChange={(e) => handleSelectEditActivity(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#23304A]/20 text-sm text-[#23304A]"
                >
                  <option value="__new__">+ Add a new sentence to this unit</option>
                  {currentUnit?.activities.map((act, i) => (
                    <option key={act.id} value={act.id}>
                      {i + 1}. {act.targetText}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#23304A] mb-1">
                  English Sentence (Target)
                </label>
                <input
                  type="text"
                  value={englishText}
                  onChange={(e) => setEnglishText(e.target.value)}
                  placeholder="e.g. Where is the nearest bus stop?"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#23304A]/20 text-sm text-[#23304A]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#23304A] mb-1">
                  {langPack.englishName} Meaning ({langPack.nativeName})
                </label>
                <input
                  type="text"
                  value={meaningText}
                  onChange={(e) => setMeaningText(e.target.value)}
                  placeholder="Enter meaning in active language..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#23304A]/20 font-devanagari text-sm text-[#23304A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#23304A] mb-1">
                    Accepted Variants (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={variantsText}
                    onChange={(e) => setVariantsText(e.target.value)}
                    placeholder="wheres the bus stop, ..."
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#23304A]/20 text-sm text-[#23304A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#23304A] mb-1">
                    Pass Threshold ({Math.round(threshold * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.05}
                    value={threshold}
                    onChange={(e) => setThreshold(parseFloat(e.target.value))}
                    className="w-full mt-2 accent-[#2BB39A]"
                  />
                </div>
              </div>

              {formError && (
                <p className="text-xs font-semibold text-[#E8574A]">{formError}</p>
              )}
              {formSuccess && (
                <p className="text-xs font-semibold text-[#2BB39A] flex items-center gap-1.5">
                  <Check className="w-4 h-4" />
                  <span>{formSuccess}</span>
                </p>
              )}

              <button
                type="submit"
                className="w-full min-h-[46px] rounded-xl bg-[#2BB39A] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#249A84] transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {editingActivityId === '__new__' ? 'Add Sentence Live' : 'Save Changes Live'}
                </span>
              </button>
            </form>
          )}

          {tab === 'import_export' && (
            <div className="space-y-5">
              <div className="bg-white border border-[#23304A]/15 rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#23304A]">Export Curriculum JSON</h3>
                <p className="text-xs text-[#23304A]/70">
                  Download the current curriculum JSON (including any live edits) to edit or share.
                </p>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#23304A] text-white text-xs font-bold inline-flex items-center gap-2 hover:bg-[#23304A]/90 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download curriculum.json</span>
                </button>
              </div>

              <div className="bg-white border border-[#23304A]/15 rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#23304A]">Import Curriculum JSON</h3>
                <label className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#23304A]/20 bg-[#FFF7E8] text-xs font-semibold text-[#23304A] hover:bg-[#BFEBD9]/40 cursor-pointer">
                  <FileUp className="w-4 h-4 text-[#2BB39A]" />
                  <span>Upload .json file</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                <textarea
                  rows={6}
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  placeholder="Or paste curriculum JSON here..."
                  className="w-full p-3 rounded-xl bg-[#FFF7E8]/60 border border-[#23304A]/20 font-mono text-xs text-[#23304A]"
                />

                {importStatus && (
                  <p
                    className={`text-xs font-semibold ${
                      importStatus.ok ? 'text-[#2BB39A]' : 'text-[#E8574A]'
                    }`}
                  >
                    {importStatus.msg}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleImportSubmit(importJsonText)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#2BB39A] text-white text-xs font-bold hover:bg-[#249A84] cursor-pointer"
                  >
                    Validate &amp; Apply JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetDefaults();
                      setImportStatus({ ok: true, msg: 'Restored default curriculum & packs.' });
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[#23304A]/20 text-xs font-semibold text-[#23304A] inline-flex items-center gap-1.5 hover:bg-[#FFF7E8] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Defaults</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'modules' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#23304A]">
                  Extensible Activity Registry &amp; Upcoming Tracks
                </h3>
                <p className="text-xs text-[#23304A]/70 mt-1 leading-relaxed">
                  New modules plug into <code className="bg-white px-1 rounded">activityRegistry.ts</code>{' '}
                  and <code className="bg-white px-1 rounded">curriculum.json</code> without changing the
                  lesson engine.
                </p>
              </div>

              <div className="space-y-3">
                {curriculum.tracks.map((track) => {
                  const reg = registeredTypes.find((r) => r.type === track.activityType);
                  return (
                    <div
                      key={track.id}
                      className="bg-white border border-[#23304A]/15 rounded-2xl p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-[#2BB39A]" />
                          <span className="font-devanagari text-sm font-bold text-[#23304A]">
                            {getTrackText(langPack, track.titleKey).text}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-[#23304A]/70">
                          {track.activityType} · {reg?.isImplemented ? 'live' : 'registered stub'}
                        </span>
                      </div>
                      <p className="font-devanagari text-xs text-[#23304A]/75">
                        {getTrackText(langPack, track.descriptionKey).text}
                      </p>
                      {track.sampleSchema && (
                        <pre className="p-2.5 rounded-xl bg-[#FFF7E8] border border-[#23304A]/10 text-[11px] font-mono text-[#23304A]/85 overflow-x-auto">
                          {JSON.stringify(track.sampleSchema, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
