import type { AudioPort } from "./voice";
interface Recognition {
  lang: string;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }>>;
  }) => void;
  onerror: (e: { error: string }) => void;
  onstart: () => void;
  onend: () => void;
  abort(): void;
  start(): void;
}
type Browser = Window &
  Partial<
    Record<
      "SpeechRecognition" | "webkitSpeechRecognition",
      new () => Recognition
    >
  >;
export const locales = { en: "en-IN", hi: "hi-IN", mr: "mr-IN" } as const;
export function selectVoice<T extends { lang: string }>(
  voices: T[],
  language: keyof typeof locales,
) {
  const normalized = (v: T) => v.lang.replace("_", "-").toLowerCase();
  return (
    voices.find((v) => normalized(v) === locales[language].toLowerCase()) ??
    voices.find((v) => normalized(v).split("-")[0] === language)
  );
}
export const browser: AudioPort = {
  speak(text, rate, end, fail, plan, notice) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      fail("Speech output unavailable. Read the caption and type below.");
      return () => {};
    }
    const synth = window.speechSynthesis;
    let current: SpeechSynthesisUtterance | undefined;
    let closed = false;
    const fallback = () =>
      notice(
        "Local voice unavailable. Follow the translation below. Audio will use English.",
      );
    function run(native: boolean) {
      if (closed) return;
      const voices = synth.getVoices();
      const language = native ? (plan.explanationLanguage ?? plan.lang) : "en";
      const voice = selectVoice(voices, language);
      if (native && !voice) {
        fallback();
        run(false);
        return;
      }
      const u = new SpeechSynthesisUtterance(native ? plan.hint : text);
      current = u;
      u.lang = voice?.lang ?? locales[language];
      if (voice) u.voice = voice;
      u.rate = rate;
      u.onend = () => {
        if (!closed && current === u) {
          current = undefined;
          if (native && plan.explanationLanguage) run(false);
          else end();
        }
      };
      u.onerror = () => {
        if (closed || current !== u) return;
        current = undefined;
        if (native) {
          fallback();
          run(false);
        } else fail("Speech failed. Replay or type below.");
      };
      try {
        synth.resume();
        synth.speak(u);
      } catch {
        if (native) {
          fallback();
          run(false);
        } else fail("Voice unavailable. Use text below.");
      }
    }
    run((plan.explanationLanguage ?? plan.lang) !== "en" && !!plan.hint);
    return () => {
      closed = true;
      if (current) {
        current.onend = current.onerror = null;
        synth.cancel();
      }
    };
  },
  listen(answer, fail, lang, started) {
    const w = window as Browser;
    const Engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Engine) {
      fail("unsupported");
      return () => {};
    }
    if (window.speechSynthesis?.speaking) {
      fail("speech-active");
      return () => {};
    }
    const mic = new Engine();
    mic.onstart = started;
    mic.lang = locales[lang];
    mic.onresult = (e) => {
      const a = e.results[0]?.[0];
      if (a) answer(a.transcript, a.confidence);
      else fail("no-speech");
    };
    mic.onerror = (e) => fail(e.error);
    mic.onend = () => fail("ended");
    try {
      mic.start();
    } catch (e) {
      fail(
        e instanceof Error && e.name === "NotSupportedError"
          ? "language-not-supported"
          : e instanceof Error && e.name === "NotAllowedError"
            ? "not-allowed"
            : "unsupported",
      );
    }
    return () => {
      mic.onstart = mic.onresult = mic.onerror = mic.onend = () => {};
      try {
        mic.abort();
      } catch {
        /* already closed */
      }
    };
  },
};
