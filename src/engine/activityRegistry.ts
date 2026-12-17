import { APP_CONFIG } from '../config';
import { evaluateSentenceAttempt, type MatchResult } from './matcher';
import type { ActivityType, CurriculumActivity } from './types';

export interface ActivityEvaluationContext {
  activity: CurriculumActivity;
  learnerInput: string;
}

export interface ActivityHandler {
  type: ActivityType;
  label: string;
  isImplemented: boolean;
  evaluate: (ctx: ActivityEvaluationContext) => MatchResult;
}

const registry = new Map<ActivityType, ActivityHandler>();

export function registerActivityType(handler: ActivityHandler): void {
  registry.set(handler.type, handler);
}

export function getActivityHandler(type: ActivityType): ActivityHandler | undefined {
  return registry.get(type);
}

export function listRegisteredActivityTypes(): ActivityHandler[] {
  return Array.from(registry.values());
}

export function evaluateActivityAlternatives(
  activity: CurriculumActivity,
  alternatives: string[]
): { passed: boolean; score: number } {
  const handler = getActivityHandler(activity.type);
  if (!handler) return { passed: false, score: 0 };
  const candidates = alternatives.length ? alternatives : [''];
  let best = { passed: false, score: 0 };
  for (const candidate of candidates) {
    const res = handler.evaluate({
      activity,
      learnerInput: candidate,
    });
    if (res.score > best.score || (res.passed && !best.passed)) {
      best = { passed: res.passed, score: res.score };
    }
    if (best.passed && best.score === 1) break;
  }
  return best;
}

// Register built-in repeat_sentence activity
registerActivityType({
  type: 'repeat_sentence',
  label: 'Repeat Sentence',
  isImplemented: true,
  evaluate: ({ activity, learnerInput }) =>
    evaluateSentenceAttempt(
      learnerInput,
      activity.targetText,
      activity.answerVariants ?? [],
      activity.passThreshold ?? APP_CONFIG.defaultPassThreshold
    ),
});

// Register built-in conversation_turn activity (accepts natural reply variants)
registerActivityType({
  type: 'conversation_turn',
  label: 'Conversation Turn',
  isImplemented: true,
  evaluate: ({ activity, learnerInput }) => {
    const variants = activity.answerVariants ?? [];
    if (variants.length > 0) {
      return evaluateSentenceAttempt(
        learnerInput,
        variants[0],
        variants.slice(1),
        activity.passThreshold ?? APP_CONFIG.defaultPassThreshold
      );
    }
    return evaluateSentenceAttempt(
      learnerInput,
      activity.targetText,
      [],
      activity.passThreshold ?? APP_CONFIG.defaultPassThreshold
    );
  },
});

// Register extensible future activity types so tracks preview cleanly without changing the engine
registerActivityType({
  type: 'vocabulary_quiz',
  label: 'Vocabulary Quiz',
  isImplemented: false,
  evaluate: () => ({
    passed: false,
    score: 0,
    matchedWordsCount: 0,
    totalWordsCount: 0,
    normalizedInput: '',
    matchedAgainst: '',
    wordDetails: [],
  }),
});

registerActivityType({
  type: 'grammar_builder',
  label: 'Grammar Builder',
  isImplemented: false,
  evaluate: () => ({
    passed: false,
    score: 0,
    matchedWordsCount: 0,
    totalWordsCount: 0,
    normalizedInput: '',
    matchedAgainst: '',
    wordDetails: [],
  }),
});

registerActivityType({
  type: 'roleplay_dialogue',
  label: 'Roleplay Dialogue',
  isImplemented: false,
  evaluate: () => ({
    passed: false,
    score: 0,
    matchedWordsCount: 0,
    totalWordsCount: 0,
    normalizedInput: '',
    matchedAgainst: '',
    wordDetails: [],
  }),
});

registerActivityType({
  type: 'accent_drill',
  label: 'Accent Drill',
  isImplemented: false,
  evaluate: () => ({
    passed: false,
    score: 0,
    matchedWordsCount: 0,
    totalWordsCount: 0,
    normalizedInput: '',
    matchedAgainst: '',
    wordDetails: [],
  }),
});
