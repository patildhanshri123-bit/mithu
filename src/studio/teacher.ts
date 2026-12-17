import curriculum from "../data/curriculum.json" with { type: "json" };
import mr from "../data/lang/mr.json" with { type: "json" };
import hi from "../data/lang/hi.json" with { type: "json" };
import { normalizeText, evaluateSentenceAttempt } from "../engine/matcher.ts";
import { language, placement, questions, type Language } from "./onboarding.ts";
export interface Provider {
  reply(input: string, confidence: number): { line: string; success: boolean };
}
const stages = curriculum.levels.map((l) =>
  l.units.flatMap((u) => u.activities),
);
export class Teacher implements Provider {
  step = 0;
  lang: Language = "en";
  level = 1;
  index = 0;
  wins = 0;
  retry = false;
  pending = "";
  nickname = "";
  opening = true;
  get activity() {
    return stages[this.level - 1][this.index]!;
  }
  get prompt() {
    if (this.step < questions.length) return questions[this.step][0];
    if (this.opening) return "How are you feeling today?";
    return "Can you say this? " + this.activity.targetText;
  }
  get hint() {
    if (this.lang === "en") return "";
    const m = this.lang === "mr";
    if (this.step < 6) return questions[this.step][m ? 1 : 2];
    if (this.opening) return m ? "आज तुला कसे वाटते?" : "आज आपको कैसा लग रहा है?";
    const pack: Record<string, { text: string }> = m
      ? mr.sentences
      : hi.sentences;
    return (
      (this.retry ? (m ? "शब्दांचा क्रम तपास. " : "शब्दों का क्रम जाँचें। ") : "") +
      (pack[this.activity.sentenceId]?.text ?? "")
    );
  }
  reply(input: string, c: number) {
    const say = (line: string, success = false) => ({ line, success });
    if (this.pending) {
      const previous = this.pending;
      this.pending = "";
      if (!/^(yes|correct|right|yeah)$/i.test(normalizeText(input)))
        return say(this.prompt);
      input = previous;
    } else if (c < 0.65 && input.length <= 60) {
      this.pending = input;
      return say("I heard “" + input + "”. Is that right?");
    } else if (c < 0.65) return say("Could you try again? " + this.prompt);
    const s = normalizeText(input);
    if (!s) return say(this.prompt);
    if (this.step < 6) {
      let intro = "";
      if (this.step === 0) {
        const choice = language(input);
        if (!choice && s !== "skip") return say(this.prompt);
        this.lang = choice ?? this.lang;
      }
      if (this.step === 1 && s !== "skip") {
        const name = s.replace(/^(my name is|i am|call me) /, "").split(" ")[0];
        if (/^[\p{L}\p{M}]{1,20}$/u.test(name)) {
          this.nickname = name[0].toUpperCase() + name.slice(1);
          intro = "Nice to meet you, " + this.nickname + "! ";
        }
      }
      if (this.step === 4 && /work|job|interview/.test(s))
        intro = "We can practise English for work. ";
      if (this.step === 5) this.level = placement(s);
      this.step++;
      return say(intro + this.prompt);
    }
    if (this.opening) {
      const feeling = s.match(
        /^(?:i (?:am|feel) |doing )?(?:very |really )?(fine|great|well|good|happy|sad|tired|okay|nervous|excited|not bad|not well)(?: today)?(?: thank you| thanks)?$/,
      )?.[1];
      if (!feeling) {
        this.retry = true;
        return say(
          "Use “I am” before a feeling. Try “I am happy” or “I am tired”.",
        );
      }
      this.opening = false;
      this.retry = false;
      return say(
        (/sad|tired|nervous|not well/.test(feeling)
          ? "Let’s take it slowly. "
          : "Good to hear! ") + this.prompt,
      );
    }
    const a = this.activity;
    if (!evaluateSentenceAttempt(input, a.targetText, [], 1).passed) {
      this.retry = true;
      const neg = /\b(not|never|no|cannot)\b/;
      return say(
        (neg.test(s) !== neg.test(normalizeText(a.targetText))
          ? "A negative changes the meaning. "
          : "Check the words and their order. ") +
          "Try again. " +
          a.targetText,
      );
    }
    this.retry = false;
    this.wins++;
    if (++this.index === stages[this.level - 1].length) {
      this.index = 0;
      this.level = Math.min(stages.length, this.level + 1);
    }
    return say(
      (this.wins % 5 ? "Nicely said! " : "Five more sentences! ") + this.prompt,
      true,
    );
  }
}
