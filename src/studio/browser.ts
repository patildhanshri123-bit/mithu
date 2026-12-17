import type { AudioPort } from "./voice";
interface Recognition {
  lang: string;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }>>;
  }) => void;
  onerror: (e: { error: string }) => void;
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
export const browser: AudioPort = {
  speak(text, rate, end, fail) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = rate;
    let done = false;
    u.onend = () => {
      done = true;
      end();
    };
    u.onerror = () => fail("Speech failed. Replay or type below.");
    speechSynthesis.resume();
    speechSynthesis.speak(u);
    return () => {
      u.onend = u.onerror = null;
      if (!done) speechSynthesis.cancel();
    };
  },
  listen(answer, fail) {
    const w = window as Browser;
    const Engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Engine) {
      fail("This browser has no voice input. Type your answer.");
      return () => {};
    }
    const mic = new Engine();
    mic.lang = "en-IN";
    mic.onresult = (e) => {
      const a = e.results[0]?.[0];
      if (a) answer(a.transcript, a.confidence);
      else fail("no-speech");
    };
    mic.onerror = (e) => fail(e.error);
    mic.onend = () => fail("ended");
    mic.start();
    return () => {
      mic.onresult = mic.onerror = mic.onend = () => {};
      try {
        mic.abort();
      } catch {
        /* already closed */
      }
    };
  },
};
