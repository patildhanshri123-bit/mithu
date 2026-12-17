export interface WordMatchDetail {
  expectedWord: string;
  matched: boolean;
  spokenWord?: string;
}

export interface MatchResult {
  passed: boolean;
  score: number;
  matchedWordsCount: number;
  totalWordsCount: number;
  normalizedInput: string;
  matchedAgainst: string;
  wordDetails: WordMatchDetail[];
}

const CONTRACTION_MAP: Record<string, string> = {
  "i'm": 'i am',
  im: 'i am',
  "you're": 'you are',
  youre: 'you are',
  "what's": 'what is',
  whats: 'what is',
  "where's": 'where is',
  wheres: 'where is',
  "didn't": 'did not',
  didnt: 'did not',
  "i'll": 'i will',
  ill: 'i will',
  "can't": 'cannot',
  cant: 'cannot',
  "don't": 'do not',
  dont: 'do not',
  "it's": 'it is',
  its: 'it is',
  "let's": 'let us',
};

export function normalizeText(raw: string): string {
  const lower = raw.toLowerCase().trim();
  // Expand common contractions before stripping punctuation
  const preTokens = lower.split(/\s+/).map((tok) => {
    const cleanTok = tok.replace(/^[^\p{L}\p{M}\p{N}']+|[^\p{L}\p{M}\p{N}']+$/gu, '');
    return CONTRACTION_MAP[cleanTok] ?? tok;
  });
  return preTokens
    .join(' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function wordsFuzzyMatch(expected: string, actual: string): boolean {
  if (expected === actual) return true;
  if (!expected || !actual) return false;

  // Common phonetic/number equivalents in Web Speech API
  const synonyms: Record<string, string[]> = {
    two: ['2', 'to', 'too'],
    three: ['3'],
    four: ['4', 'for'],
    are: ['r'],
    you: ['u'],
    goodnight: ['good night'],
    ok: ['okay'],
    okay: ['ok'],
  };
  if (synonyms[expected]?.includes(actual) || synonyms[actual]?.includes(expected)) {
    return true;
  }

  const maxLen = Math.max(expected.length, actual.length);
  const dist = levenshtein(expected, actual);

  if (maxLen <= 2) {
    return dist === 0;
  }
  if (maxLen <= 4) {
    return dist <= 1;
  }
  const similarity = 1 - dist / maxLen;
  return similarity >= 0.74;
}

function compareTokenLists(expectedTokens: string[], actualTokens: string[]): MatchResult {
  if (expectedTokens.length === 0) {
    return {
      passed: false,
      score: 0,
      matchedWordsCount: 0,
      totalWordsCount: 0,
      normalizedInput: actualTokens.join(' '),
      matchedAgainst: '',
      wordDetails: [],
    };
  }

  const usedIndices = new Set<number>();
  const wordDetails: WordMatchDetail[] = [];
  let matchedWordsCount = 0;

  for (let i = 0; i < expectedTokens.length; i++) {
    const exp = expectedTokens[i];
    let foundIndex = -1;

    // Prefer nearby words in order, then anywhere unused
    for (let offset = 0; offset < actualTokens.length; offset++) {
      const candidates = [i + offset, i - offset];
      for (const idx of candidates) {
        if (idx >= 0 && idx < actualTokens.length && !usedIndices.has(idx)) {
          if (wordsFuzzyMatch(exp, actualTokens[idx])) {
            foundIndex = idx;
            break;
          }
        }
      }
      if (foundIndex !== -1) break;
    }

    if (foundIndex !== -1) {
      usedIndices.add(foundIndex);
      matchedWordsCount += 1;
      wordDetails.push({
        expectedWord: exp,
        matched: true,
        spokenWord: actualTokens[foundIndex],
      });
    } else {
      wordDetails.push({
        expectedWord: exp,
        matched: false,
      });
    }
  }

  const score = matchedWordsCount / expectedTokens.length;
  return {
    passed: false,
    score,
    matchedWordsCount,
    totalWordsCount: expectedTokens.length,
    normalizedInput: actualTokens.join(' '),
    matchedAgainst: expectedTokens.join(' '),
    wordDetails,
  };
}

export function evaluateSentenceAttempt(
  spokenOrTyped: string,
  targetText: string,
  answerVariants: string[] = [],
  passThreshold = 0.8
): MatchResult {
  const normalizedInput = normalizeText(spokenOrTyped);
  const actualTokens = normalizedInput ? normalizedInput.split(' ') : [];

  if (actualTokens.length === 0) {
    const targetTokens = normalizeText(targetText).split(' ').filter(Boolean);
    return {
      passed: false,
      score: 0,
      matchedWordsCount: 0,
      totalWordsCount: targetTokens.length,
      normalizedInput: '',
      matchedAgainst: targetText,
      wordDetails: targetTokens.map((w) => ({ expectedWord: w, matched: false })),
    };
  }

  const candidates = [targetText, ...answerVariants];
  let bestResult: MatchResult | null = null;

  for (const candidate of candidates) {
    const normCandidate = normalizeText(candidate);
    if (!normCandidate) continue;
    const expectedTokens = normCandidate.split(' ');
    const result = compareTokenLists(expectedTokens, actualTokens);
    result.matchedAgainst = candidate;
    result.passed = result.score >= passThreshold;

    if (!bestResult || result.score > bestResult.score) {
      bestResult = result;
    }
    if (result.score === 1) {
      break;
    }
  }

  if (!bestResult) {
    return {
      passed: false,
      score: 0,
      matchedWordsCount: 0,
      totalWordsCount: 0,
      normalizedInput,
      matchedAgainst: targetText,
      wordDetails: [],
    };
  }

  // Always compute wordDetails for display against the main targetText if it failed,
  // so the learner sees which words of the main sentence to focus on.
  if (!bestResult.passed) {
    const mainTokens = normalizeText(targetText).split(' ').filter(Boolean);
    const mainCheck = compareTokenLists(mainTokens, actualTokens);
    if (mainCheck.score >= bestResult.score) {
      bestResult = { ...mainCheck, matchedAgainst: targetText, passed: mainCheck.score >= passThreshold };
    } else {
      bestResult.wordDetails = mainCheck.wordDetails;
    }
  }

  return bestResult;
}
