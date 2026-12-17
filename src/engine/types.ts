export type NativeLanguageCode = 'mr' | 'hi' | 'en';
export type TargetLanguageCode = 'en' | (string & {});

export type ReviewStatus = 'needs_owner_review' | 'approved';
export type AudioStatus = 'none' | 'draft' | 'approved';

export interface LocalizedText {
  id?: string;
  text: string;
  review_status: ReviewStatus;
  audio?: string;
  audio_status?: AudioStatus;
  transliteration?: string;
}

export type ActivityType =
  | 'repeat_sentence'
  | 'conversation_turn'
  | 'vocabulary_quiz'
  | 'roleplay_dialogue'
  | 'grammar_builder'
  | 'accent_drill';

export interface CurriculumActivity {
  id: string;
  type: ActivityType;
  sentenceId: string;
  targetText: string;
  passThreshold: number;
  answerVariants?: string[];
}

export interface CurriculumUnit {
  id: string;
  titleKey: string;
  activities: CurriculumActivity[];
}

export interface CurriculumLevel {
  id: string;
  order: number;
  titleKey: string;
  descriptionKey: string;
  units: CurriculumUnit[];
}

export interface UpcomingTrack {
  id: string;
  titleKey: string;
  descriptionKey: string;
  activityType: ActivityType;
  active: boolean;
  subTopics?: string[];
  sampleSchema?: Record<string, unknown>;
}

export interface Curriculum {
  version: number;
  target_language: TargetLanguageCode;
  levels: CurriculumLevel[];
  tracks: UpcomingTrack[];
}

export type CommandLineKey =
  | 'cmd_not_understood'
  | 'cmd_lang_switched_mr'
  | 'cmd_lang_switched_hi'
  | 'cmd_lang_switched_en'
  | 'cmd_show_progress'
  | 'cmd_paused'
  | 'cmd_resumed'
  | 'cmd_slower'
  | 'cmd_faster'
  | 'cmd_next_sentence'
  | 'cmd_previous_sentence'
  | 'cmd_captions_on'
  | 'cmd_captions_off'
  | 'cmd_help_list'
  | 'cmd_what_is_my_name'
  | 'cmd_what_is_my_name_unknown'
  | 'cmd_what_level'
  | 'cmd_confirm_start_over'
  | 'cmd_confirm_reset_progress'
  | 'cmd_cancelled'
  | 'cmd_reset_done'
  | 'cmd_hint_teach'
  | 'cmd_nothing_to_repeat';

export interface LanguagePack {
  languageCode: NativeLanguageCode;
  native_language: NativeLanguageCode;
  nativeName: string;
  englishName: string;
  ui: Record<string, LocalizedText>;
  onboarding: {
    waveGreeting: LocalizedText;
    askName: LocalizedText;
    askAge: LocalizedText;
    askGoal: LocalizedText;
    askNativeLang: LocalizedText;
    menuPrompt: LocalizedText;
    returningGreeting: LocalizedText;
    startLessonsLine: LocalizedText;
    wakeGreeting: LocalizedText;
    micPermissionExplain: LocalizedText;
    goals: Record<LearningGoal, LocalizedText>;
    confirmName: LocalizedText;
    confirmAge: LocalizedText;
    invalidAge: LocalizedText;
  };
  feedback: {
    praiseLines: LocalizedText[];
    retryLines: LocalizedText[];
    revealAnswerLines: LocalizedText[];
    unitCompletePrompt: LocalizedText;
    levelCompleteLines: LocalizedText[];
    listeningPrompt: LocalizedText;
    nowYouSayIt: LocalizedText;
    silencePrompt: LocalizedText;
    repeatAfterMe: LocalizedText;
    answerInEnglish: LocalizedText;
    micBlocked: LocalizedText;
    micNotFound: LocalizedText;
    micNetworkError: LocalizedText;
    typingFallbackPrompt: LocalizedText;
    idleNudgeLines?: LocalizedText[];
  };
  commands?: Partial<Record<CommandLineKey, LocalizedText>>;
  tracks: Record<string, LocalizedText>;
  sentences: Record<string, LocalizedText>;
}

export type LearningGoal = 'job' | 'school' | 'travel' | 'confidence' | 'other';

export interface LearnerProfile {
  name: string;
  age: number;
  goal: LearningGoal;
  native_language: NativeLanguageCode;
  target_language: TargetLanguageCode;
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface ProgressState {
  completedActivityIds: string[];
  completedUnitIds: string[];
  unlockedLevelOrder: number;
  streakCount: number;
  lastPracticedDate: string | null;
  totalPracticedCount: number;
  currentActivityId?: string | null;
  onboardingCommandHintDone?: boolean;
  firstSentenceCommandHintDone?: boolean;
}

export interface AppSettings {
  speechSpeed: number;
  voicePitch: number;
  voicePitchByLang: Record<NativeLanguageCode, number>;
  speechSpeedByLang: Record<NativeLanguageCode, number>;
  selectedVoices: Partial<Record<NativeLanguageCode, string>>;
  captionsEnabled: boolean;
  showReviewBadge: boolean;
  nativeLanguage: NativeLanguageCode;
}
