import mr from "../data/lang/mr.json" with { type: "json" };
import hi from "../data/lang/hi.json" with { type: "json" };
import { normalizeText, evaluateSentenceAttempt } from "../engine/matcher.ts";
import { language, placement, questions, type Language } from "./onboarding.ts";
import {
  restore,
  position,
  credit,
  stages,
  key,
  type Store,
  type Profile,
} from "./progress.ts";
export interface Provider {
  reply(input: string, confidence: number): { line: string; success: boolean };
}
export function feedback(s: string, target: string, lang: Language = "en") {
  const explain = (en: string, mr: string, hi: string) =>
    ({ en, mr, hi })[lang];
  const expected = normalizeText(target);
  const neg = /\b(not|never|no|cannot|nothing|without)\b/;
  if (neg.test(s) !== neg.test(expected))
    return explain(
      "A negative changes the meaning. Listen for the difference.",
      "नकार दिल्यास अर्थ बदलतो. पुन्हा ऐक.",
      "नकार से अर्थ बदल जाता है। फिर से सुनें।",
    );
  const words = s.split(" "),
    goal = expected.split(" ");
  if ([...words].sort().join(" ") === [...goal].sort().join(" "))
    return explain(
      "You have the words! Let’s put them in order.",
      "शब्द बरोबर आहेत. आता ते योग्य क्रमाने म्हण.",
      "शब्द सही हैं। अब उन्हें सही क्रम में बोलें।",
    );
  const i = goal.findIndex((word, i) => words[i] !== word);
  if (words.length > goal.length)
    return explain(
      "Try again with just the words in the caption.",
      "फक्त दाखवलेले शब्द म्हण.",
      "सिर्फ़ दिखाए गए शब्द बोलें।",
    );
  if (lang !== "en")
    return lang === "mr"
      ? "पुन्हा ऐक आणि तेच वाक्य म्हण."
      : "फिर सुनें और वही वाक्य बोलें।";
  return (
    "Almost there. Listen for “" +
    goal.slice(Math.max(0, i), Math.max(0, i) + 2).join(" ") +
    "”."
  );
}
// Confirmation is a single follow-up, never another lesson answer.
export function confirmation(raw: string): "yes" | "no" | undefined {
  const text = normalizeText(raw.replace(/\bthat[’']s\b/gi, "that is"));
  if (
    /^(?:no|nope|no thanks|not correct|not right|no mithu|नहीं|नही|नाही|जी नहीं|नको|नकोय|नो)$/.test(
      text,
    )
  )
    return "no";
  if (
    /^(?:(?:yes|yeah|yep|yes please|yes mithu|yes please mithu|yes it is|yes that is correct|yes that is right|that is correct|that is right|correct|right|absolutely|हो|होय|हाँ|हां|जी हाँ|जी हां|सही|बरोबर|येस|यस|haan|han|ho|hoy)(?: |$)){1,3}$/.test(
      text,
    )
  )
    return "yes";
}
export class Teacher implements Provider {
  profile: Profile;
  store?: Store;
  saved = true;
  private snapshot: string | null | undefined;
  conflict = false;
  retry = false;
  private lastAttempt = "";
  pending = "";
  private askedFor = "";
  nickname = "";
  constructor(store?: Store) {
    this.store = store;
    try {
      this.snapshot = store?.getItem(key) ?? null;
    } catch {
      this.saved = false;
    }
    this.profile = restore(store);
  }
  save() {
    this.profile.updatedAt = Date.now();
    try {
      if (this.store) {
        if ((this.store.getItem(key) ?? null) !== this.snapshot) {
          this.conflict = true;
          this.saved = false;
          return;
        }
        const value = JSON.stringify(this.profile);
        this.store.setItem(key, value);
        this.snapshot = value;
        this.saved = true;
      } else this.saved = false;
    } catch {
      this.saved = false;
    }
  }
  get step() {
    return this.profile.step;
  }
  get lang() {
    return this.profile.language;
  }
  set lang(lang: Language) {
    this.profile.language = lang;
    this.save();
  }
  get level() {
    return position(this.profile).level;
  }
  get index() {
    return position(this.profile).index;
  }
  get done() {
    return position(this.profile).done;
  }
  get wins() {
    return this.profile.completed.length;
  }
  get today() {
    return this.profile.daily.date === new Date().toDateString()
      ? this.profile.daily.ids.length
      : 0;
  }
  get activity() {
    return stages[this.level - 1][this.index];
  }
  get opening() {
    return !this.profile.warmedUp;
  }
  get prompt() {
    if (this.step < 6) return questions[this.step][0];
    if (this.done)
      return "You finished Advanced! You’ve completed all lessons from your starting level.";
    if (this.opening) return "How are you feeling today?";
    return this.activity.type === "conversation_turn"
      ? this.activity.targetText
      : "Repeat after me. " + this.activity.targetText;
  }
  get hint() {
    if (this.lang === "en" || this.done) return "";
    const m = this.lang === "mr";
    if (this.pending)
      return m
        ? "मी बरोबर ऐकले का? हो किंवा नाही म्हणा."
        : "क्या मैंने सही सुना? हाँ या नहीं कहें।";
    if (this.step < 6) return questions[this.step][m ? 1 : 2];
    if (this.opening)
      return m
        ? "आज तुला कसे वाटते? इंग्रजीत सांग."
        : "आज आपको कैसा लग रहा है? अंग्रेज़ी में बताइए।";
    const pack: Record<string, { text: string }> = m
      ? mr.sentences
      : hi.sentences;
    return (
      (this.retry && !this.pending
        ? (this.activity.type === "conversation_turn"
            ? m
              ? "प्रश्नाचे उत्तर दे."
              : "सवाल का जवाब दें।"
            : feedback(this.lastAttempt, this.activity.targetText, this.lang)) +
          " "
        : "") + (pack[this.activity.sentenceId]?.text ?? "")
    );
  }
  get speech() {
    const lang = this.step < 6 ? this.lang : "en";
    return {
      lang,
      hint: this.hint,
      explanationLanguage:
        this.step === 6 && !this.done && !this.pending && this.lang !== "en"
          ? this.lang
          : undefined,
      done: this.done,
    };
  }
  reply(input: string, c: number) {
    const say = (line: string, success = false) => ({
      line,
      success: success && !this.conflict,
    });
    if (this.conflict)
      return say("Progress changed in another tab. Reload to continue.");
    if (this.done) return say(this.prompt);
    const decision = confirmation(input);
    const previous = this.pending;
    this.pending = "";
    if (previous) {
      if (decision === "no") return say(this.prompt);
      if (decision === "yes") input = previous;
      else if (
        this.step < 6 &&
        normalizeText(input) !== normalizeText(previous)
      ) {
        // A new explicit choice can replace the tentative language. Avoid
        // saving an unrecognised confirmation as an onboarding field.
        if (this.step !== 0 || !language(input)) return say(this.prompt);
      }
      // During practice, score a replacement utterance directly below.
    } else if (decision) {
      return say(this.prompt);
    }
    const s = normalizeText(input);
    if (!s) return say(this.prompt);
    const turn = this.step < 6 ? "setup-" + this.step : this.activity.id;
    const uncertain =
      !previous && c < 0.65 && this.askedFor !== turn && input.length <= 60;
    const ask = () => {
      this.askedFor = turn;
      this.pending = input;
      return say("I heard “" + input + "”. Is that right?");
    };
    if (this.step < 6) {
      if (uncertain && s !== "skip" && (this.step !== 0 || language(input)))
        return ask();
      let intro = "";
      if (this.step === 0) {
        const choice = language(input);
        if (!choice && s !== "skip")
          return say("Please choose one language. Tap मराठी, हिंदी or English.");
        this.profile.language = choice ?? "en";
      }
      if (this.step === 1 && !/^(skip|छोड़ें|पुढे|वगळा|स्किप)$/.test(s)) {
        const name = s
          .replace(/^(my name is|i am|call me|मेरा नाम|माझे नाव|माझं नाव) /, "")
          .split(" ")[0];
        if (/^[\p{L}\p{M}]{1,20}$/u.test(name)) {
          this.nickname = name[0].toUpperCase() + name.slice(1);
          intro = "Nice to meet you, " + this.nickname + "! ";
        }
      }
      if (this.step === 4 && /work|job|interview|नोकरी|नौकरी/.test(s))
        intro = "We can practise English for work. ";
      if (this.step === 5)
        this.profile.start = Math.min(placement(s), stages.length);
      if (this.step === 5 && this.profile.start === 1)
        this.profile.warmedUp = true;
      this.profile.step++;
      this.save();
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
      this.profile.warmedUp = true;
      this.retry = false;
      this.save();
      return say(
        (/sad|tired|nervous|not well/.test(feeling)
          ? "Let’s take it slowly. "
          : "Good to hear! ") + this.prompt,
      );
    }
    const a = this.activity;
    const conversation = a.type === "conversation_turn";
    const [first, ...rest] = a.answerVariants;
    if (
      !evaluateSentenceAttempt(
        input,
        conversation ? first : a.targetText,
        conversation ? rest : a.answerVariants,
        1,
      ).passed
    ) {
      if (uncertain && !this.retry) return ask();
      this.retry = true;
      this.lastAttempt = s;
      return say(
        conversation
          ? "Try answering with “I’m fine, thank you.” How are you?"
          : feedback(s, a.targetText) + " Try again. " + a.targetText,
      );
    }
    this.retry = false;
    this.lastAttempt = "";
    const before = this.profile.badges.length;
    if (!credit(this.profile, a.id, new Date().toDateString()))
      return say(this.prompt);
    this.save();
    const praise =
      this.profile.badges.length > before
        ? "You earned the " + this.profile.badges.at(-1) + " badge! "
        : this.today === 5
          ? "Daily star earned! "
          : "Nicely said! ";
    return say(praise + this.prompt, true);
  }
}
