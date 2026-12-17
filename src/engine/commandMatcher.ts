import rawCommandsData from '../data/commands.json';
import rawCurriculumData from '../data/curriculum.json';
import { evaluateActivityAlternatives } from './activityRegistry';
import { evaluateSentenceAttempt, normalizeText } from './matcher';
import type { Curriculum, CurriculumActivity, NativeLanguageCode } from './types';

export type CommandAction =
  | 'change_language'
  | 'show_progress'
  | 'pause'
  | 'resume'
  | 'stop_talking'
  | 'repeat'
  | 'slower'
  | 'faster'
  | 'next_sentence'
  | 'previous_sentence'
  | 'captions_on'
  | 'captions_off'
  | 'what_can_i_say'
  | 'what_is_my_name'
  | 'what_level'
  | 'start_over_onboarding'
  | 'reset_progress';

export interface CommandDefinition {
  id: string;
  action: CommandAction;
  params?: {
    language?: NativeLanguageCode;
    [key: string]: unknown;
  };
  phrases: Record<NativeLanguageCode, string[]>;
}

export interface CommandsDataFile {
  version: number;
  wakeWords: string[];
  commands: CommandDefinition[];
}

export interface CommandMatchResult {
  matched: boolean;
  commandId: string | null;
  action: CommandAction | null;
  params?: CommandDefinition['params'];
  score: number;
  matchedPhrase: string | null;
  cleanedInput: string;
  matchedLang: NativeLanguageCode | null;
}

const COMMANDS_DATA = rawCommandsData as CommandsDataFile;
const COMMAND_THRESHOLD = 0.82;

const EXTRA_WAKE_WORDS = [
  'mithu',
  'mithoo',
  'meethu',
  'mitthu',
  'mittu',
  'methu',
  'मिठू',
  'मिथू',
  'मिट्ठू',
  'मित्तू',
  'मीठू',
  'मिठु',
  'मिथु',
];

export function getCommandsList(): CommandDefinition[] {
  return COMMANDS_DATA.commands;
}

/**
 * Strips leading (and polite filler) wake-word "Mithu" in English or Devanagari spellings.
 */
export function stripWakeWordPrefix(raw: string): string {
  const normalized = normalizeText(raw);
  if (!normalized) return '';
  const wakeSet = new Set(
    [...(COMMANDS_DATA.wakeWords ?? []), ...EXTRA_WAKE_WORDS].map((w) =>
      normalizeText(w)
    )
  );
  const fillerSet = new Set(['hey', 'hi', 'hello', 'ok', 'okay', 'please', 'अरे', 'ए', 'ओ', 'हे']);

  const tokens = normalized.split(' ').filter(Boolean);
  let idx = 0;
  // Strip leading filler + Mithu (e.g. "hey mithu pause" -> "pause")
  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (wakeSet.has(tok)) {
      idx += 1;
      continue;
    }
    if (fillerSet.has(tok) && idx + 1 < tokens.length && wakeSet.has(tokens[idx + 1])) {
      idx += 2;
      continue;
    }
    break;
  }

  const remaining = tokens.slice(idx);
  return remaining.length > 0 ? remaining.join(' ') : normalized;
}

function hasOppositePronounConflict(phraseNorm: string, inputNorm: string): boolean {
  const pTokens = phraseNorm.split(' ');
  const iTokens = inputNorm.split(' ');
  const asksMy =
    pTokens.includes('my') || pTokens.includes('माझं') || pTokens.includes('मेरा');
  const saysYour =
    iTokens.includes('your') || iTokens.includes('तुमचं') || iTokens.includes('आपका');
  return asksMy && saysYour && !iTokens.includes('my') && !iTokens.includes('माझं') && !iTokens.includes('मेरा');
}

function scorePhraseAgainstInput(phrase: string, cleanedInput: string): number {
  const normPhrase = normalizeText(phrase);
  if (!normPhrase || !cleanedInput) return 0;

  if (hasOppositePronounConflict(normPhrase, cleanedInput)) {
    return 0;
  }

  // 1. Exact full-input match scores 1.0; whole-word containment inside a longer utterance caps at 0.96
  if (cleanedInput === normPhrase) {
    return 1;
  }
  if (` ${cleanedInput} `.includes(` ${normPhrase} `)) {
    return 0.96;
  }

  const phraseTokens = normPhrase.split(' ').filter(Boolean);
  const inputTokens = cleanedInput.split(' ').filter(Boolean);
  if (!phraseTokens.length || !inputTokens.length) return 0;

  // 2. Sliding contiguous window inside longer sentences using existing fuzzy matcher
  // Cap below 0.95 when input has extra words so specific longer commands (like "start over") beat embedded short phrases
  let bestWindowScore = 0;
  if (inputTokens.length >= phraseTokens.length) {
    for (let start = 0; start <= inputTokens.length - phraseTokens.length; start++) {
      const windowSlice = inputTokens.slice(start, start + phraseTokens.length).join(' ');
      const res = evaluateSentenceAttempt(windowSlice, normPhrase, [], COMMAND_THRESHOLD);
      const weighted =
        inputTokens.length > phraseTokens.length ? Math.min(0.94, res.score * 0.94) : res.score;
      if (weighted > bestWindowScore) {
        bestWindowScore = weighted;
      }
      if (bestWindowScore >= 0.94 && inputTokens.length > phraseTokens.length) break;
      if (bestWindowScore === 1) break;
    }
  }

  // 3. Whole-input word-by-word fuzzy compare using existing matcher
  const fullRes = evaluateSentenceAttempt(cleanedInput, normPhrase, [], COMMAND_THRESHOLD);
  // Slight length penalty when input has many unrelated extra words and didn't match contiguously
  const lengthRatio =
    inputTokens.length > phraseTokens.length + 3
      ? Math.max(0.75, 1 - (inputTokens.length - phraseTokens.length - 3) * 0.05)
      : 1;
  const fullScore = fullRes.score * lengthRatio;

  return Math.max(bestWindowScore, fullScore);
}

/**
 * Matches a single transcript or list of speech recognition alternatives against commands.json.
 * Returns the highest-scoring command meeting the ~75% fuzzy threshold.
 */
export function matchVoiceCommand(
  inputOrAlternatives: string | string[],
  preferredLang?: NativeLanguageCode
): CommandMatchResult {
  const candidates = Array.isArray(inputOrAlternatives)
    ? inputOrAlternatives
    : [inputOrAlternatives];

  let best: CommandMatchResult = {
    matched: false,
    commandId: null,
    action: null,
    score: 0,
    matchedPhrase: null,
    cleanedInput: normalizeText(candidates[0] ?? ''),
    matchedLang: null,
  };

  const langOrder: NativeLanguageCode[] = preferredLang
    ? ([
        preferredLang,
        ...(['mr', 'hi', 'en'] as NativeLanguageCode[]).filter((c) => c !== preferredLang),
      ] as NativeLanguageCode[])
    : ['mr', 'hi', 'en'];

  let bestPhraseWordCount = 0;

  for (const rawCandidate of candidates) {
    const cleaned = stripWakeWordPrefix(rawCandidate);
    if (!cleaned) continue;

    for (const cmd of COMMANDS_DATA.commands) {
      for (const lang of langOrder) {
        const phrases = cmd.phrases[lang] ?? [];
        for (const phrase of phrases) {
          const normPhrase = normalizeText(phrase);
          const phraseWordCount = normPhrase.split(' ').filter(Boolean).length;
          const cleanedWordCount = cleaned.split(' ').filter(Boolean).length;

          // Single-word commands ("pause", "wait", "help", "थांब", etc.) only trigger on short
          // command utterances (1-2 tokens after stripping wake words like "Mithu"), never inside
          // full multi-word sentences like "How can I help you?" or "I want an appointment...".
          if (phraseWordCount === 1 && cleanedWordCount > 2) {
            continue;
          }

          const score = scorePhraseAgainstInput(phrase, cleaned);
          const requiredThreshold = phraseWordCount === 1 ? 0.86 : COMMAND_THRESHOLD;

          const roundedScore = Number(score.toFixed(3));
          const isBetter =
            roundedScore > best.score ||
            (roundedScore === best.score && phraseWordCount > bestPhraseWordCount);

          if (score >= requiredThreshold && isBetter) {
            bestPhraseWordCount = phraseWordCount;
            best = {
              matched: true,
              commandId: cmd.id,
              action: cmd.action,
              params: cmd.params,
              score: roundedScore,
              matchedPhrase: phrase,
              cleanedInput: cleaned,
              matchedLang: lang,
            };
          }
        }
      }
    }
  }

  // Language + speak-word anywhere in a longer sentence (e.g. "कृपया आता माझ्याशी हिंदी भाषेमध्ये बोल")
  const speakTokens = new Set([
    'बोल',
    'बोलो',
    'बोला',
    'बोलशील',
    'बोलता',
    'बोलू',
    'बात',
    'speak',
    'talk',
    'bol',
    'bolo',
    'baat',
  ]);
  const langTokenGroups: Array<{ lang: NativeLanguageCode; commandId: string; tokens: Set<string> }> = [
    {
      lang: 'mr',
      commandId: 'change_language_mr',
      tokens: new Set(['मराठी', 'मराठीत', 'मराठित', 'मराठीतून', 'मराठीमध्ये', 'marathi', 'marathit']),
    },
    {
      lang: 'hi',
      commandId: 'change_language_hi',
      tokens: new Set(['हिंदी', 'हिन्दी', 'हींदी', 'हिंदीत', 'हिन्दीत', 'हींदीत', 'हिंदीतून', 'हिंदीमध्ये', 'hindi', 'hindit']),
    },
    {
      lang: 'en',
      commandId: 'change_language_en',
      tokens: new Set([
        'इंग्रजी',
        'इंग्रजीत',
        'इग्रजी',
        'इग्रजीत',
        'इंग्लिश',
        'इंगलिश',
        'अंग्रेजी',
        'अंग्रेज़ी',
        'english',
        'ingraji',
        'ingrajit',
        'angrezi',
        'angreji',
      ]),
    },
  ];

  for (const rawCandidate of candidates) {
    const cleaned = stripWakeWordPrefix(rawCandidate);
    if (!cleaned) continue;
    const cleanedTokens = cleaned.split(' ').filter(Boolean);
    const hasSpeakWord = cleanedTokens.some((tok) => speakTokens.has(tok));
    if (hasSpeakWord) {
      // Find the last-mentioned language word in the sentence so corrections like
      // "not English, speak Marathi" pick Marathi
      let detectedGroup: (typeof langTokenGroups)[number] | null = null;
      let detectedPos = -1;
      for (let i = 0; i < cleanedTokens.length; i++) {
        const tok = cleanedTokens[i];
        for (const grp of langTokenGroups) {
          if (grp.tokens.has(tok) && i >= detectedPos) {
            detectedGroup = grp;
            detectedPos = i;
          }
        }
      }
      if (detectedGroup && 0.92 > best.score) {
        best = {
          matched: true,
          commandId: detectedGroup.commandId,
          action: 'change_language',
          params: { language: detectedGroup.lang },
          score: 0.92,
          matchedPhrase: `${detectedGroup.lang} + speak`,
          cleanedInput: cleaned,
          matchedLang: detectedGroup.lang,
        };
      }
    }
  }

  return best;
}

export interface CommandExampleTestRow {
  id: string;
  category: 'command_example' | 'explicit_phrase' | 'repeat_answer_vs_command';
  lang: NativeLanguageCode | 'call';
  phrase: string;
  expected: string;
  actual: string;
  score: number;
  passed: boolean;
}

function findCurriculumActivityById(activityId: string): CurriculumActivity | null {
  const curriculum = rawCurriculumData as Curriculum;
  for (const lvl of curriculum.levels) {
    for (const unit of lvl.units) {
      for (const act of unit.activities) {
        if (act.id === activityId) return act;
      }
    }
  }
  return null;
}

/**
 * Runs every example phrase across all commands, required explicit phrases,
 * and answer-first vs call-window tests for overlapping curriculum sentences.
 */
export function runAllCommandExampleTests(): {
  rows: CommandExampleTestRow[];
  passedCount: number;
  failedCount: number;
} {
  const rows: CommandExampleTestRow[] = [];
  let rowSeq = 1;

  for (const cmd of COMMANDS_DATA.commands) {
    for (const lang of ['mr', 'hi', 'en'] as NativeLanguageCode[]) {
      const phrases = cmd.phrases[lang] ?? [];
      for (const phrase of phrases) {
        const res = matchVoiceCommand(phrase, lang);
        const actual = res.matched && res.commandId ? res.commandId : 'no match';
        rows.push({
          id: `ex_${rowSeq++}`,
          category: 'command_example',
          lang,
          phrase,
          expected: cmd.id,
          actual,
          score: res.score,
          passed: actual === cmd.id,
        });
      }
    }
  }

  const explicitPhrases: Array<{ phrase: string; lang: NativeLanguageCode; expected: string }> = [
    { phrase: 'आता माझ्याशी हिंदी मधून बोल', lang: 'mr', expected: 'change_language_hi' },
    { phrase: 'मिठू मराठीत बोल', lang: 'mr', expected: 'change_language_mr' },
    { phrase: 'माझी प्रगती दाखव', lang: 'mr', expected: 'show_progress' },
    { phrase: 'थोडं थांब', lang: 'mr', expected: 'pause' },
    { phrase: 'पुढे चल', lang: 'mr', expected: 'resume' },
    {
      phrase: 'कृपया आज माझ्याशी जरा मराठी भाषेत हळू न बोलता नीट बोल',
      lang: 'mr',
      expected: 'change_language_mr',
    },
    {
      phrase: 'अरे आज मुझसे जरा हिंदी में आराम से बात करो ना',
      lang: 'hi',
      expected: 'change_language_hi',
    },
  ];

  for (const item of explicitPhrases) {
    const res = matchVoiceCommand(item.phrase, item.lang);
    const actual = res.matched && res.commandId ? res.commandId : 'no match';
    rows.push({
      id: `exp_${rowSeq++}`,
      category: 'explicit_phrase',
      lang: item.lang,
      phrase: item.phrase,
      expected: item.expected,
      actual,
      score: res.score,
      passed: actual === item.expected,
    });
  }

  // Answer-first during repeat_sentence vs command during call window
  const overlapCases: Array<{
    activityId: string;
    spoken: string;
    expectedCommand: string;
  }> = [
    {
      activityId: 'act_l1_u2_3',
      spoken: 'Please speak slowly.',
      expectedCommand: 'slower',
    },
    {
      activityId: 'act_l2_u2_1',
      spoken: 'Could you repeat that please?',
      expectedCommand: 'repeat',
    },
  ];

  for (const oc of overlapCases) {
    const act = findCurriculumActivityById(oc.activityId);
    if (act) {
      const evalRes = evaluateActivityAlternatives(act, [oc.spoken]);
      const actualAnswer = evalRes.passed
        ? `ANSWER:${oc.activityId}`
        : `COMMAND:${matchVoiceCommand(oc.spoken, 'en').commandId ?? 'no match'}`;
      rows.push({
        id: `ans_${rowSeq++}`,
        category: 'repeat_answer_vs_command',
        lang: 'en',
        phrase: `[repeat_sentence: ${oc.activityId}] "${oc.spoken}"`,
        expected: `ANSWER:${oc.activityId}`,
        actual: actualAnswer,
        score: evalRes.score,
        passed: actualAnswer === `ANSWER:${oc.activityId}`,
      });
    }

    const callRes = matchVoiceCommand(oc.spoken, 'mr');
    const actualCall = callRes.matched && callRes.commandId ? callRes.commandId : 'no match';
    rows.push({
      id: `call_${rowSeq++}`,
      category: 'repeat_answer_vs_command',
      lang: 'call',
      phrase: `[call window] "${oc.spoken}"`,
      expected: oc.expectedCommand,
      actual: actualCall,
      score: callRes.score,
      passed: actualCall === oc.expectedCommand,
    });
  }

  const passedCount = rows.filter((r) => r.passed).length;
  return {
    rows,
    passedCount,
    failedCount: rows.length - passedCount,
  };
}

const AFFIRMATIVE_TOKENS = new Set([
  'yes',
  'yeah',
  'yep',
  'sure',
  'ok',
  'okay',
  'confirm',
  'हो',
  'होय',
  'हाँ',
  'हां',
  'जी',
  'कर',
  'करा',
  'करो',
  'yes please',
  'हो कर',
  'हाँ करो',
  'हाँ कर दो',
  'ठीक आहे',
  'ठीक है',
]);

const NEGATIVE_TOKENS = new Set([
  'no',
  'nope',
  'nah',
  'cancel',
  'stop',
  'dont',
  'do not',
  'नाही',
  'नको',
  'नहीं',
  'मत',
  'रद्द',
  'नको करू',
  'मत करो',
]);

export function parseYesNoConfirmation(
  alternatives: string | string[]
): 'yes' | 'no' | 'unknown' {
  const list = Array.isArray(alternatives) ? alternatives : [alternatives];
  for (const raw of list) {
    const cleaned = stripWakeWordPrefix(raw);
    if (!cleaned) continue;
    if (NEGATIVE_TOKENS.has(cleaned)) return 'no';
    if (AFFIRMATIVE_TOKENS.has(cleaned)) return 'yes';

    const tokens = cleaned.split(' ');
    if (tokens.some((t) => NEGATIVE_TOKENS.has(t))) return 'no';
    if (tokens.some((t) => AFFIRMATIVE_TOKENS.has(t))) return 'yes';
  }
  return 'unknown';
}
