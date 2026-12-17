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
  "i'm": "i am",
  im: "i am",
  "you're": "you are",
  youre: "you are",
  "what's": "what is",
  whats: "what is",
  "where's": "where is",
  wheres: "where is",
  "didn't": "did not",
  didnt: "did not",
  "i'll": "i will",
  "won't": "will not",
  "isn't": "is not",
  "aren't": "are not",
  "doesn't": "does not",
  "i've": "i have",
  "couldn't": "could not",
  "wouldn't": "would not",
  "can't": "cannot",
  cant: "cannot",
  "don't": "do not",
  dont: "do not",
  "it's": "it is",

  "let's": "let us",
};

export function normalizeText(raw: string): string {
  const lower = raw.replace(/’/g, "'").toLowerCase().trim();
  // Expand common contractions before stripping punctuation
  const preTokens = lower.split(/\s+/).map((tok) => {
    const cleanTok = tok.replace(
      /^[^\p{L}\p{M}\p{N}']+|[^\p{L}\p{M}\p{N}']+$/gu,
      "",
    );
    return Object.hasOwn(CONTRACTION_MAP, cleanTok)
      ? CONTRACTION_MAP[cleanTok]
      : tok;
  });
  return preTokens
    .join(" ")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compareTokenLists(
  expectedTokens: string[],
  actualTokens: string[],
): MatchResult {
  if (expectedTokens.length === 0) {
    return {
      passed: false,
      score: 0,
      matchedWordsCount: 0,
      totalWordsCount: 0,
      normalizedInput: actualTokens.join(" "),
      matchedAgainst: "",
      wordDetails: [],
    };
  }

  const digits: Record<string, string> = {
    two: "2",
    three: "3",
    four: "4",
    okay: "ok",
  };
  const canonical = (word: string) =>
    Object.hasOwn(digits, word) ? digits[word] : word;
  const wordDetails = expectedTokens.map((expectedWord, i) => ({
    expectedWord,
    spokenWord: actualTokens[i],
    matched:
      i < actualTokens.length &&
      canonical(expectedWord) === canonical(actualTokens[i]),
  }));
  const matchedWordsCount = wordDetails.filter((w) => w.matched).length;
  const score =
    matchedWordsCount / Math.max(expectedTokens.length, actualTokens.length);
  return {
    passed: false,
    score,
    matchedWordsCount,
    totalWordsCount: expectedTokens.length,
    normalizedInput: actualTokens.join(" "),
    matchedAgainst: expectedTokens.join(" "),
    wordDetails,
  };
}

export function evaluateSentenceAttempt(
  spokenOrTyped: string,
  targetText: string,
  answerVariants: string[] = [],
  passThreshold = 0.8,
): MatchResult {
  const normalizedInput = normalizeText(spokenOrTyped);
  const actualTokens = normalizedInput ? normalizedInput.split(" ") : [];

  if (actualTokens.length === 0) {
    const targetTokens = normalizeText(targetText).split(" ").filter(Boolean);
    return {
      passed: false,
      score: 0,
      matchedWordsCount: 0,
      totalWordsCount: targetTokens.length,
      normalizedInput: "",
      matchedAgainst: targetText,
      wordDetails: targetTokens.map((w) => ({
        expectedWord: w,
        matched: false,
      })),
    };
  }

  const candidates = [targetText, ...answerVariants];
  let bestResult: MatchResult | null = null;

  for (const candidate of candidates) {
    const normCandidate = normalizeText(candidate);
    if (!normCandidate) continue;
    const expectedTokens = normCandidate.split(" ");
    const result = compareTokenLists(expectedTokens, actualTokens);
    result.matchedAgainst = candidate;
    result.passed = result.score === 1 && passThreshold <= 1;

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
    const mainTokens = normalizeText(targetText).split(" ").filter(Boolean);
    const mainCheck = compareTokenLists(mainTokens, actualTokens);
    if (mainCheck.score >= bestResult.score) {
      bestResult = {
        ...mainCheck,
        matchedAgainst: targetText,
        passed: mainCheck.score === 1 && passThreshold <= 1,
      };
    } else {
      bestResult.wordDetails = mainCheck.wordDetails;
    }
  }

  return bestResult;
}
