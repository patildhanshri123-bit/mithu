import type { Language } from "./onboarding.ts";
export type SpeechPlan = {
  lang: Language;
  explanationLanguage?: Language;
  hint: string;
  done: boolean;
};
export type State =
  | "idle"
  | "speaking"
  | "requesting"
  | "listening"
  | "processing"
  | "responding"
  | "celebrating"
  | "paused"
  | "error";
export interface AudioPort {
  speak(
    text: string,
    rate: number,
    end: () => void,
    fail: (reason: string) => void,
    plan: SpeechPlan,
    notice: (s: string) => void,
  ): () => void;
  listen(
    answer: (s: string, c: number) => void,
    fail: (reason: string) => void,
    lang: Language,
    started: () => void,
  ): () => void;
}
export class Voice {
  private generation = 0;
  private stop = () => {};
  private timer: ReturnType<typeof setTimeout> | undefined;
  private audio: AudioPort;
  private show: (state: State, message: string) => void;
  private teach: (
    text: string,
    confidence: number,
  ) => { line: string; success: boolean };
  plan: () => SpeechPlan = () => ({ lang: "en", hint: "", done: false });
  notice = (s: string) => {};
  englishMic = false;
  rate = 0.9;
  muted = false;
  constructor(audio: AudioPort, show: Voice["show"], teach: Voice["teach"]) {
    this.audio = audio;
    this.show = show;
    this.teach = teach;
  }
  private cancel() {
    ++this.generation;
    clearTimeout(this.timer);
    this.stop();
    this.stop = () => {};
    return this.generation;
  }
  pause(state: State = "paused", message = "") {
    this.cancel();
    this.show(state, message);
  }
  private guard(id: number, action: () => void) {
    if (id === this.generation) action();
  }
  play(text: string, retries = 0) {
    const id = this.cancel();
    const plan = this.plan();
    this.notice("");
    this.show("speaking", "");
    const fail = (message: string) =>
      this.guard(id, () => this.pause("error", message));
    this.timer = setTimeout(
      () => fail("Voice timed out. Replay or type below."),
      plan.explanationLanguage ? 45000 : 30000,
    );
    try {
      const stop = this.audio.speak(
        text,
        this.rate,
        () =>
          this.guard(id, () => {
            if (plan.done) {
              this.pause("paused", "Course complete");
              return;
            }
            const next = this.cancel();
            this.show("responding", "");
            this.timer = setTimeout(
              () => this.guard(next, () => this.listen(text, retries)),
              400,
            );
          }),
        fail,
        plan,
        (s) => this.guard(id, () => this.notice(s)),
      );
      if (id === this.generation) this.stop = stop;
      else stop();
    } catch {
      fail("Voice unavailable. Read the caption and type below.");
    }
  }
  private listen(text: string, retries: number) {
    if (this.muted) {
      this.pause("paused", "Text mode");
      return;
    }
    const id = this.cancel();
    const lang = this.englishMic ? "en" : this.plan().lang;
    this.show("requesting", "Waiting for microphone…");
    const fail = (reason: string) =>
      this.guard(id, () => {
        if (reason === "language-not-supported" && lang !== "en") {
          this.englishMic = true;
          this.notice(
            "This speech service rejected the language. Trying English input. You can also type.",
          );
          this.listen(text, retries);
          return;
        }
        if (reason === "speech-active") {
          this.pause(
            "error",
            "Audio is still playing. Wait for it to finish, then resume.",
          );
          return;
        }
        if (reason === "unsupported" || reason === "language-not-supported") {
          this.pause(
            "error",
            "Voice input unavailable here. Type your answer below.",
          );
          return;
        }
        if (
          listening &&
          ["no-speech", "ended"].includes(reason) &&
          retries < 1
        ) {
          this.play(text, retries + 1);
          return;
        }
        this.pause(
          "error",
          reason === "not-allowed" || reason === "service-not-allowed"
            ? "Allow microphone access in browser settings or type below."
            : reason === "network"
              ? "Check your connection, then retry or type."
              : "No clear audio. Try again in a quiet place or type below.",
        );
      });
    // A permission prompt isn't learner silence. Never auto-retry an unopened mic.
    let listening = false;
    this.timer = setTimeout(
      () =>
        this.guard(id, () =>
          this.pause(
            "error",
            "Microphone did not start. Check permission, retry or type below.",
          ),
        ),
      30000,
    );
    try {
      const stop = this.audio.listen(
        (s, c) =>
          this.guard(id, () =>
            s.trim() ? this.answer(s, c) : fail("no-speech"),
          ),
        fail,
        lang,
        () =>
          this.guard(id, () => {
            if (listening) return;
            listening = true;
            clearTimeout(this.timer);
            this.timer = setTimeout(() => fail("no-speech"), 15000);
            this.show(
              "listening",
              "Mic on · " +
                { mr: "मराठी", hi: "हिंदी", en: "English" }[lang] +
                " requested",
            );
          }),
      );
      if (id === this.generation) this.stop = stop;
      else stop();
    } catch {
      fail("unsupported");
    }
  }
  answer(s: string, c = 1) {
    if (this.plan().done) return;
    if (!s.trim() || s.length > 180) {
      this.pause("error", "Use a short answer of up to 180 characters.");
      return;
    }
    const id = this.cancel();
    this.show("processing", "");
    this.timer = setTimeout(
      () =>
        this.guard(id, () => {
          const result = this.teach(s.trim(), c);
          if (id !== this.generation) return;
          this.show(result.success ? "celebrating" : "responding", "");
          this.timer = setTimeout(
            () => this.guard(id, () => this.play(result.line)),
            result.success ? 950 : 180,
          );
        }),
      350,
    );
  }
}
