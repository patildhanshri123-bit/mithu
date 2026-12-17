import rawCurriculum from '../data/curriculum.json';
import rawEn from '../data/lang/en.json';
import rawHi from '../data/lang/hi.json';
import rawMr from '../data/lang/mr.json';
import type {
  CommandLineKey,
  Curriculum,
  LanguagePack,
  LocalizedText,
  NativeLanguageCode,
} from './types';

export const DEFAULT_CURRICULUM: Curriculum = rawCurriculum as Curriculum;

export const DEFAULT_LANGUAGE_PACKS: Record<NativeLanguageCode, LanguagePack> = {
  en: rawEn as LanguagePack,
  mr: rawMr as LanguagePack,
  hi: rawHi as LanguagePack,
};

export function getUiText(
  pack: LanguagePack,
  key: string,
  fallback = ''
): LocalizedText {
  return (
    pack.ui[key] ??
    DEFAULT_LANGUAGE_PACKS.en.ui[key] ?? {
      text: fallback || key,
      review_status: 'approved',
    }
  );
}

export function getTrackText(pack: LanguagePack, key: string): LocalizedText {
  return (
    pack.tracks[key] ??
    DEFAULT_LANGUAGE_PACKS.en.tracks[key] ?? {
      text: key,
      review_status: 'approved',
    }
  );
}

export function getSentenceMeaning(
  pack: LanguagePack,
  sentenceId: string
): LocalizedText {
  return (
    pack.sentences[sentenceId] ??
    DEFAULT_LANGUAGE_PACKS.en.sentences[sentenceId] ?? {
      text: '',
      review_status: 'approved',
    }
  );
}

export function getCommandLine(
  pack: LanguagePack,
  key: CommandLineKey
): LocalizedText {
  return (
    pack.commands?.[key] ??
    DEFAULT_LANGUAGE_PACKS[pack.languageCode]?.commands?.[key] ??
    DEFAULT_LANGUAGE_PACKS.en.commands?.[key] ?? {
      id: key,
      text: key,
      review_status: 'approved',
    }
  );
}

export function interpolateText(
  template: string,
  vars: Record<string, string | number>
): string {
  return Object.entries(vars).reduce(
    (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
    template
  );
}

export function validateCurriculumShape(data: unknown): {
  valid: boolean;
  error?: string;
} {
  if (!data || typeof data !== 'object') {
    return { valid: false, error: 'Curriculum must be a JSON object.' };
  }
  const obj = data as Partial<Curriculum>;
  if (!obj.target_language || typeof obj.target_language !== 'string') {
    return { valid: false, error: 'Missing target_language string.' };
  }
  if (!Array.isArray(obj.levels) || obj.levels.length === 0) {
    return { valid: false, error: 'Curriculum must contain at least one level.' };
  }
  for (const lvl of obj.levels) {
    if (!lvl.id || !Array.isArray(lvl.units) || lvl.units.length === 0) {
      return {
        valid: false,
        error: `Level "${lvl.id ?? 'unknown'}" must have at least one unit.`,
      };
    }
    for (const unit of lvl.units) {
      if (!unit.id || !Array.isArray(unit.activities) || unit.activities.length === 0) {
        return {
          valid: false,
          error: `Unit "${unit.id ?? 'unknown'}" must have at least one activity.`,
        };
      }
      for (const act of unit.activities) {
        if (!act.id || !act.sentenceId || !act.targetText || typeof act.targetText !== 'string') {
          return {
            valid: false,
            error: `Activity in unit "${unit.id}" is missing id, sentenceId, or targetText.`,
          };
        }
      }
    }
  }
  return { valid: true };
}

export interface SpeakableLineItem {
  id: string;
  section: 'onboarding' | 'feedback' | 'sentences' | 'commands';
  text: string;
  language: NativeLanguageCode;
  audio: string;
  expectedFileName: string;
  review_status: 'needs_owner_review' | 'approved';
  audio_status: 'none' | 'draft' | 'approved';
}

function toAudioUrl(lang: NativeLanguageCode, id: string, existingAudio?: string): string {
  if (existingAudio && existingAudio.trim()) {
    return existingAudio.startsWith('/public/')
      ? existingAudio.slice('/public'.length)
      : existingAudio;
  }
  return `/audio/${lang}/${id}.mp3`;
}

function toExpectedDiskPath(lang: NativeLanguageCode, id: string, existingAudio?: string): string {
  const url = toAudioUrl(lang, id, existingAudio);
  return url.startsWith('/') ? `public${url}` : `public/${url}`;
}

export function collectSpeakableLines(pack: LanguagePack): SpeakableLineItem[] {
  const lang = pack.languageCode;
  const items: SpeakableLineItem[] = [];

  const pushEntry = (
    section: SpeakableLineItem['section'],
    fallbackId: string,
    entry: LocalizedText | undefined
  ) => {
    if (!entry) return;
    const id = entry.id || fallbackId;
    items.push({
      id,
      section,
      text: entry.text,
      language: lang,
      audio: toAudioUrl(lang, id, entry.audio),
      expectedFileName: toExpectedDiskPath(lang, id, entry.audio),
      review_status: entry.review_status,
      audio_status: entry.audio_status ?? 'none',
    });
  };

  // Onboarding
  pushEntry('onboarding', 'greeting_01', pack.onboarding.waveGreeting);
  pushEntry('onboarding', 'onboarding_ask_name', pack.onboarding.askName);
  pushEntry('onboarding', 'onboarding_confirm_name', pack.onboarding.confirmName);
  pushEntry('onboarding', 'onboarding_ask_age', pack.onboarding.askAge);
  pushEntry('onboarding', 'onboarding_confirm_age', pack.onboarding.confirmAge);
  pushEntry('onboarding', 'onboarding_invalid_age', pack.onboarding.invalidAge);
  pushEntry('onboarding', 'onboarding_ask_goal', pack.onboarding.askGoal);
  pushEntry('onboarding', 'onboarding_ask_lang', pack.onboarding.askNativeLang);
  pushEntry('onboarding', 'onboarding_menu_prompt', pack.onboarding.menuPrompt);
  pushEntry('onboarding', 'welcome_back', pack.onboarding.returningGreeting);
  pushEntry('onboarding', 'onboarding_start_lessons', pack.onboarding.startLessonsLine);
  pushEntry('onboarding', 'wake_greeting', pack.onboarding.wakeGreeting);
  pushEntry('onboarding', 'onboarding_mic_explain', pack.onboarding.micPermissionExplain);
  Object.entries(pack.onboarding.goals).forEach(([goalKey, goalEntry]) => {
    pushEntry('onboarding', `goal_${goalKey}`, goalEntry);
  });

  // Feedback
  pack.feedback.praiseLines.forEach((entry, i) =>
    pushEntry('feedback', `praise_0${i + 1}`, entry)
  );
  pack.feedback.retryLines.forEach((entry, i) =>
    pushEntry('feedback', `retry_0${i + 1}`, entry)
  );
  pack.feedback.revealAnswerLines.forEach((entry, i) =>
    pushEntry('feedback', `reveal_0${i + 1}`, entry)
  );
  pushEntry('feedback', 'unit_complete', pack.feedback.unitCompletePrompt);
  pack.feedback.levelCompleteLines.forEach((entry, i) =>
    pushEntry('feedback', `level_complete_0${i + 1}`, entry)
  );
  pushEntry('feedback', 'listening_prompt', pack.feedback.listeningPrompt);
  pushEntry('feedback', 'now_you_say_it', pack.feedback.nowYouSayIt);
  pushEntry('feedback', 'silence_prompt', pack.feedback.silencePrompt);
  pushEntry('feedback', 'repeat_after_me', pack.feedback.repeatAfterMe);
  pushEntry('feedback', 'answer_in_english', pack.feedback.answerInEnglish);
  pushEntry('feedback', 'mic_blocked', pack.feedback.micBlocked);
  pushEntry('feedback', 'mic_not_found', pack.feedback.micNotFound);
  pushEntry('feedback', 'mic_network_error', pack.feedback.micNetworkError);
  pushEntry('feedback', 'typing_fallback_prompt', pack.feedback.typingFallbackPrompt);
  (pack.feedback.idleNudgeLines ?? []).forEach((entry, i) =>
    pushEntry('feedback', `idle_nudge_0${i + 1}`, entry)
  );

  // Sentences
  Object.entries(pack.sentences).forEach(([sentenceId, entry]) => {
    pushEntry('sentences', sentenceId, entry);
  });

  // Commands
  if (pack.commands) {
    Object.entries(pack.commands).forEach(([cmdKey, entry]) => {
      if (entry) pushEntry('commands', cmdKey, entry);
    });
  }

  return items;
}

export function updateSpeakableLineInPack(
  pack: LanguagePack,
  lineId: string,
  patch: Partial<Pick<LocalizedText, 'review_status' | 'audio_status'>>
): LanguagePack {
  const patchEntry = (entry: LocalizedText, fallbackId: string): LocalizedText => {
    const id = entry.id || fallbackId;
    if (id !== lineId) return entry;
    return {
      ...entry,
      id,
      ...patch,
    };
  };

  return {
    ...pack,
    onboarding: {
      ...pack.onboarding,
      waveGreeting: patchEntry(pack.onboarding.waveGreeting, 'greeting_01'),
      askName: patchEntry(pack.onboarding.askName, 'onboarding_ask_name'),
      askAge: patchEntry(pack.onboarding.askAge, 'onboarding_ask_age'),
      askGoal: patchEntry(pack.onboarding.askGoal, 'onboarding_ask_goal'),
      askNativeLang: patchEntry(pack.onboarding.askNativeLang, 'onboarding_ask_lang'),
      menuPrompt: patchEntry(pack.onboarding.menuPrompt, 'onboarding_menu_prompt'),
      returningGreeting: patchEntry(pack.onboarding.returningGreeting, 'welcome_back'),
      startLessonsLine: patchEntry(pack.onboarding.startLessonsLine, 'onboarding_start_lessons'),
      wakeGreeting: patchEntry(pack.onboarding.wakeGreeting, 'wake_greeting'),
      micPermissionExplain: patchEntry(pack.onboarding.micPermissionExplain, 'onboarding_mic_explain'),
      confirmName: patchEntry(pack.onboarding.confirmName, 'onboarding_confirm_name'),
      confirmAge: patchEntry(pack.onboarding.confirmAge, 'onboarding_confirm_age'),
      invalidAge: patchEntry(pack.onboarding.invalidAge, 'onboarding_invalid_age'),
      goals: {
        job: patchEntry(pack.onboarding.goals.job, 'goal_job'),
        school: patchEntry(pack.onboarding.goals.school, 'goal_school'),
        travel: patchEntry(pack.onboarding.goals.travel, 'goal_travel'),
        confidence: patchEntry(pack.onboarding.goals.confidence, 'goal_confidence'),
        other: patchEntry(pack.onboarding.goals.other, 'goal_other'),
      },
    },
    feedback: {
      ...pack.feedback,
      praiseLines: pack.feedback.praiseLines.map((e, i) => patchEntry(e, `praise_0${i + 1}`)),
      retryLines: pack.feedback.retryLines.map((e, i) => patchEntry(e, `retry_0${i + 1}`)),
      revealAnswerLines: pack.feedback.revealAnswerLines.map((e, i) =>
        patchEntry(e, `reveal_0${i + 1}`)
      ),
      unitCompletePrompt: patchEntry(pack.feedback.unitCompletePrompt, 'unit_complete'),
      levelCompleteLines: pack.feedback.levelCompleteLines.map((e, i) =>
        patchEntry(e, `level_complete_0${i + 1}`)
      ),
      listeningPrompt: patchEntry(pack.feedback.listeningPrompt, 'listening_prompt'),
      nowYouSayIt: patchEntry(pack.feedback.nowYouSayIt, 'now_you_say_it'),
      silencePrompt: patchEntry(pack.feedback.silencePrompt, 'silence_prompt'),
      repeatAfterMe: patchEntry(pack.feedback.repeatAfterMe, 'repeat_after_me'),
      answerInEnglish: patchEntry(pack.feedback.answerInEnglish, 'answer_in_english'),
      micBlocked: patchEntry(pack.feedback.micBlocked, 'mic_blocked'),
      micNotFound: patchEntry(pack.feedback.micNotFound, 'mic_not_found'),
      micNetworkError: patchEntry(pack.feedback.micNetworkError, 'mic_network_error'),
      typingFallbackPrompt: patchEntry(pack.feedback.typingFallbackPrompt, 'typing_fallback_prompt'),
      idleNudgeLines: (pack.feedback.idleNudgeLines ?? []).map((e, i) =>
        patchEntry(e, `idle_nudge_0${i + 1}`)
      ),
    },
    sentences: Object.fromEntries(
      Object.entries(pack.sentences).map(([k, entry]) => [k, patchEntry(entry, k)])
    ),
    commands: pack.commands
      ? Object.fromEntries(
          Object.entries(pack.commands)
            .filter((pair): pair is [string, LocalizedText] => Boolean(pair[1]))
            .map(([k, entry]) => [k, patchEntry(entry, k)])
        )
      : undefined,
  };
}

