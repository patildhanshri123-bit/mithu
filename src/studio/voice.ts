export type State =
  | "idle"
  | "speaking"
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
  ): () => void;
  listen(
    answer: (s: string, c: number) => void,
    fail: (reason: string) => void,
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
    this.show("speaking", "");
    const fail = (message: string) =>
      this.guard(id, () => this.pause("error", message));
    this.timer = setTimeout(
      () => fail("Voice timed out. Replay or type below."),
      30000,
    );
    try {
      const stop = this.audio.speak(
        text,
        this.rate,
        () =>
          this.guard(id, () => {
            const next = this.cancel();
            this.show("responding", "");
            this.timer = setTimeout(
              () => this.guard(next, () => this.listen(text, retries)),
              400,
            );
          }),
        fail,
      );
      if (id === this.generation) this.stop = stop;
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
    this.show("listening", "");
    const fail = (reason: string) =>
      this.guard(id, () => {
        if (["no-speech", "ended"].includes(reason) && retries < 1) {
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
    this.timer = setTimeout(() => fail("no-speech"), 15000);
    try {
      const stop = this.audio.listen(
        (s, c) =>
          this.guard(id, () =>
            s.trim() ? this.answer(s, c) : fail("no-speech"),
          ),
        fail,
      );
      if (id === this.generation) this.stop = stop;
    } catch {
      fail("unsupported");
    }
  }
  answer(s: string, c = 1) {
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
