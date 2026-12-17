import test from "node:test";
import assert from "node:assert/strict";
import { Voice } from "../src/studio/voice.ts";
import { Teacher } from "../src/studio/teacher.ts";
import { evaluateSentenceAttempt as match } from "../src/engine/matcher.ts";
for (const s of [
  "you like tea I",
  "I do not like tea",
  "I never like tea",
  "I like coffee",
  "I like tea not",
]) {
  test("reject " + s, () => {
    const result = match(s, "I like tea");
    assert.ok(!result.passed && result.score < 1);
  });
}
test("variants and contractions", () =>
  assert.ok(match("I’m fine!", "I am good", ["I am fine"]).passed));
test("confirm, place, coach and advance", () => {
  const t = new Teacher();
  t.reply("Hindi", 0.4);
  assert.equal(t.step, 0);
  for (const s of [
    "yes",
    "skip",
    "adult",
    "student",
    "work",
    "intermediate",
    "I feel good",
  ])
    t.reply(s, 1);
  assert.equal(t.lang, "hi");
  assert.equal(t.level, 2);
  const target = t.activity.targetText;
  assert.equal(t.reply("never " + target, 1).success, false);
  assert.equal(t.reply(target, 1).success, true);
  assert.equal(t.index, 1);
});
function setup(ctx, autoStart = true) {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const events = [],
    a = {};
  const v = new Voice(
    {
      speak(s, r, end, fail) {
        Object.assign(a, { end, fail });
        return () => events.push("stop");
      },
      listen(answer, fail, lang, started) {
        a.lang = lang;
        a.started = started;
        if (autoStart) started();
        Object.assign(a, { answer, fail });
        return () => events.push("abort");
      },
    },
    (s) => events.push(s),
    () => ({ line: "Next", success: true }),
  );
  v.play("hello");
  return { a, v, events, tick: (n) => ctx.mock.timers.tick(n) };
}
test("hands free cycle", (ctx) => {
  const { a, events, tick } = setup(ctx);
  a.end();
  tick(399);
  assert.ok(!a.answer);
  tick(1);
  a.answer("yes", 1);
  tick(350);
  tick(950);
  a.end();
  tick(400);
  assert.deepEqual(events, [
    "speaking",
    "stop",
    "responding",
    "requesting",
    "listening",
    "abort",
    "processing",
    "celebrating",
    "speaking",
    "stop",
    "responding",
    "requesting",
    "listening",
  ]);
});
test("pause invalidates stale callbacks and allows resume", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  const stale = a.end;
  v.pause();
  stale();
  tick(600);
  assert.equal(events.at(-1), "paused");
  v.play("again");
  a.end();
  tick(400);
  v.pause();
  a.answer("late", 1);
  tick(2000);
  assert.equal(events.at(-1), "paused");
});
test("silence retry bounded", (ctx) => {
  const { a, events, tick } = setup(ctx);
  for (let i = 0; i < 2; i++) {
    a.end();
    tick(400);
    a.fail("no-speech");
  }
  assert.equal(events.at(-1), "error");
});
test("denial and recovery", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  a.end();
  tick(400);
  a.fail("not-allowed");
  assert.equal(events.at(-1), "error");
  v.play("retry");
  tick(30000);
  assert.equal(events.at(-1), "error");
});

import { language, placement } from "../src/studio/onboarding.ts";
import { browser, selectVoice, locales } from "../src/studio/browser.ts";
import { credit, stages, key } from "../src/studio/progress.ts";
import { feedback } from "../src/studio/teacher.ts";
import { existsSync } from "node:fs";
function memory() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k),
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}
function begin(db = memory(), stage = "beginner") {
  const t = new Teacher(db);
  for (const s of [
    "मराठी please",
    "माझे नाव सई",
    "child",
    "student",
    "travel",
    stage,
  ])
    t.reply(s, 1);
  return t;
}
test("mixed and native language choices", () => {
  for (const [input, code] of [
    ["please use मराठी", "mr"],
    ["मुझे Hindi चाहिए", "hi"],
    ["हिन्दी", "hi"],
    ["इंग्रजी please", "en"],
    ["English", "en"],
    ["unknown", undefined],
  ])
    assert.equal(language(input), code);
  assert.equal(placement("मध्यम"), 2);
  assert.equal(placement("उन्नत"), 3);
});
test("select matching Indian voice, same-language fallback or no match", () => {
  const voices = [{ lang: "hi-US" }, { lang: "hi_IN" }, { lang: "en-GB" }];
  assert.equal(selectVoice(voices, "hi"), voices[1]);
  assert.equal(selectVoice(voices, "en"), voices[2]);
  assert.equal(selectVoice(voices, "mr"), undefined);
});
test("browser synthesizes native hints and falls back to English when missing", () => {
  const calls = [],
    notices = [];
  globalThis.window = {
    speechSynthesis: {
      getVoices: () => [{ lang: "mr-IN" }],
      resume() {},
      speak: (u) => calls.push(u),
      cancel() {},
    },
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
  };
  globalThis.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance;
  try {
    for (const lang of ["mr", "hi"])
      browser.speak(
        "Nickname?",
        1,
        () => {},
        assert.fail,
        { lang, hint: "नाव?", done: false },
        (s) => notices.push(s),
      );
    assert.deepEqual(
      calls.map((u) => [u.lang, u.text]),
      [
        ["mr-IN", "नाव?"],
        ["en-IN", "Nickname?"],
      ],
    );
    assert.equal(notices.length, 1);
  } finally {
    delete globalThis.window;
    delete globalThis.SpeechSynthesisUtterance;
  }
});
test("recognizer locales, abort and missing browser support", () => {
  let mic;
  globalThis.window = {
    SpeechRecognition: class {
      start() {
        mic = this;
      }
      abort() {
        this.stopped = true;
      }
    },
  };
  try {
    for (const lang of ["mr", "hi", "en"]) {
      const stop = browser.listen(assert.fail, assert.fail, lang, () => {});
      assert.equal(mic.lang, locales[lang]);
      stop();
      assert.ok(mic.stopped);
      mic.onend();
    }
    delete window.SpeechRecognition;
    let reason;
    browser.listen(
      assert.fail,
      (r) => (reason = r),
      "mr",
      () => {},
    );
    assert.equal(reason, "unsupported");
  } finally {
    delete globalThis.window;
  }
});
test("onboarding reload excludes private replies and switches to English practice", () => {
  const db = memory(),
    t = new Teacher(db);
  t.reply("Hindi", 1);
  assert.equal(t.speech.lang, "hi");
  t.reply("मेरा नाम रिया", 1);
  const next = new Teacher(db);
  assert.equal(next.step, 2);
  assert.equal(next.lang, "hi");
  assert.equal(next.nickname, "");
  assert.equal(next.profile.id, t.profile.id);
  for (const s of ["child", "school", "travel", "मध्यम"]) next.reply(s, 1);
  assert.equal(next.level, 2);
  assert.equal(next.speech.lang, "en");
  assert.doesNotMatch(
    db.getItem(key),
    /रिया|child|school|travel|transcript|nickname|consent/,
  );
});
test("native confirmation", () => {
  const t = new Teacher(memory());
  t.reply("Marathi", 1);
  t.reply("Sam", 0.1);
  assert.equal(t.step, 1);
  t.reply("हो", 1);
  assert.equal(t.step, 2);
});
test("first lesson asks for an answer and counts one approved response only", () => {
  const db = memory(),
    t = begin(db);
  assert.equal(t.prompt, "How are you?");
  assert.equal(t.reply(t.prompt, 1).success, false);
  assert.equal(t.reply("Very well", 1).success, true);
  assert.equal(t.reply("Very well", 1).success, false);
  assert.equal(t.wins, 1);
  assert.equal(t.today, 1);
  const next = new Teacher(db);
  assert.equal(next.index, 1);
  assert.equal(next.lang, "mr");
  assert.equal(next.reply("goodnight", 1).success, true);
  assert.equal(next.reply("how may i help you", 1).success, true);
});
test("all 30 lessons survive reload, unlock levels, award badges and stop", () => {
  const db = memory();
  let t = begin(db);
  assert.deepEqual(
    stages.map((l) => l.length),
    [10, 10, 10],
  );
  for (const [i, a] of stages.flat().entries()) {
    assert.equal(t.activity.id, a.id);
    assert.equal(t.level, 1 + Math.floor(i / 10));
    assert.ok(t.reply(i ? a.targetText : "I’m fine", 1).success);
    t = new Teacher(db);
    assert.equal(t.wins, i + 1);
    assert.equal(t.profile.badges.length, Math.floor((i + 1) / 10));
  }
  assert.ok(t.done);
  assert.equal(t.level, 3);
  assert.equal(t.index, 9);
  assert.ok(!t.reply(t.activity.targetText, 1).success);
  assert.equal(t.wins, 30);
  assert.match(t.prompt, /finished Advanced/);
});
test("advanced placement does not award skipped badges", () => {
  const t = begin(memory(), "advanced");
  t.reply("I feel fine", 1);
  for (const a of stages[2]) t.reply(a.targetText, 1);
  assert.deepEqual(t.profile.badges, ["Advanced speaker"]);
  assert.equal(t.wins, 10);
  assert.ok(t.done);
});
test("day rollover preserves permanent progression and rejects duplicate and out of order credit", () => {
  const t = begin();
  const p = t.profile;
  assert.ok(credit(p, stages[0][0].id, "yesterday"));
  assert.ok(!credit(p, stages[0][0].id, "today"));
  assert.ok(!credit(p, stages[0][3].id, "today"));
  assert.ok(credit(p, stages[0][1].id, "today"));
  assert.equal(p.daily.ids.length, 1);
  assert.equal(t.wins, 2);
});
test("corrupt or blocked storage remains usable", () => {
  const db = memory();
  db.setItem(key, "{");
  assert.equal(new Teacher(db).step, 0);
  const t = begin({
    getItem() {
      throw Error();
    },
    setItem() {
      throw Error();
    },
  });
  assert.equal(t.saved, false);
  assert.equal(t.step, 6);
});
test("ordered transcription, negation, contractions and number equivalents", () => {
  for (const [spoken, target, ok] of [
    ["I didn’t understand that", "I did not understand that", true],
    ["I did understand that", "I did not understand that", false],
    ["I won’t call", "I will call", false],
    ["2 tickets", "two tickets", true],
    ["to tickets", "two tickets", false],
    ["I need a doctor", "I need a driver", false],
    ["I can go", "I can’t go", false],
    ["please please stop", "please stop", false],
    ["ill", "I will", false],
  ])
    assert.equal(match(spoken, target).passed, ok);
  assert.match(feedback("you are", "are you"), /order/);
  assert.match(feedback("i never go", "I go"), /negative/);
});
test("language rejection retries English once and stops on second rejection", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  v.plan = () => ({ lang: "mr", hint: "नाव?", done: false });
  v.play("name");
  a.end();
  tick(400);
  assert.equal(a.lang, "mr");
  a.fail("language-not-supported");
  assert.equal(a.lang, "en");
  assert.ok(events.includes("abort"));
  a.fail("language-not-supported");
  assert.equal(events.at(-1), "error");
});
test("replay aborts microphone and ignores late answer and old end events", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  const end = a.end;
  end();
  tick(400);
  const late = a.answer;
  v.play("repeat");
  late("wrong", 1);
  end();
  tick(400);
  assert.deepEqual(events.slice(-2), ["abort", "speaking"]);
  a.end();
  v.pause();
  tick(400);
  assert.equal(events.at(-1), "paused");
});
test("network interruption and retry", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  a.end();
  tick(400);
  a.fail("network");
  assert.equal(events.at(-1), "error");
  v.play("again");
  a.end();
  tick(400);
  assert.equal(events.at(-1), "listening");
});
test("course completion never restarts microphone", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  v.plan = () => ({ lang: "en", hint: "", done: true });
  v.play("finished");
  a.end();
  tick(400);
  assert.equal(events.at(-1), "paused");
  assert.ok(!a.answer);
});
test("all fallback image files exist", () => {
  for (const pose of [
    "idle",
    "wave",
    "talking",
    "listening",
    "thinking",
    "point",
    "happy",
    "celebrate",
    "retry",
  ])
    assert.ok(
      existsSync(
        new URL("../public/mascot/mithu_" + pose + ".png", import.meta.url),
      ),
    );
});

test("daily star survives rollover without double credit", () => {
  const db = memory(),
    t = begin(db);
  for (const a of stages[0].slice(0, 6)) credit(t.profile, a.id, "day one");
  credit(t.profile, stages[0][6].id, "day two");
  t.save();
  const after = new Teacher(db);
  assert.deepEqual(after.profile.starDays, ["day one"]);
  assert.equal(after.profile.daily.ids.length, 1);
  assert.equal(after.wins, 7);
});
test("pause during processing prevents evaluation", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  a.end();
  tick(400);
  a.answer("late", 1);
  v.pause();
  tick(5000);
  assert.equal(events.at(-1), "paused");
  assert.ok(!events.includes("celebrating"));
});

test("reject ambiguous, negative and partial language choices", () => {
  for (const input of [
    "Hindi or Marathi",
    "not Hindi",
    "मराठी नको",
    "Hindistan",
  ]) {
    const t = new Teacher(memory());
    t.reply(input, 1);
    assert.equal(t.step, 0);
  }
});
test("old tab cannot roll back newer credit or resurrect an erased profile", () => {
  const db = memory(),
    first = begin(db),
    second = new Teacher(db);
  first.reply("I am good", 1);
  second.lang = "hi";
  assert.equal(second.conflict, true);
  assert.equal(new Teacher(db).index, 1);
  db.removeItem(key);
  first.lang = "en";
  assert.equal(first.conflict, true);
  assert.ok(!db.getItem(key));
});
test("failed retry feedback is translated and never persisted", () => {
  const db = memory(),
    t = begin(db);
  t.reply("I am good", 1);
  t.reply("night good", 1);
  assert.match(t.hint, /क्रमाने/);
  assert.equal(t.speech.explanationLanguage, "mr");
  t.lang = "hi";
  assert.match(t.hint, /क्रम में/);
  assert.equal(t.speech.lang, "en");
  assert.doesNotMatch(db.getItem(key), /night good/);
  assert.match(feedback("i never go", "I go", "hi"), /नकार/);
});
test("allow a slow permission prompt and count silence from capture start", (ctx) => {
  const { a, v, events, tick } = setup(ctx, false);
  a.end();
  tick(400);
  tick(20000);
  assert.equal(events.at(-1), "requesting");
  a.started();
  tick(14999);
  assert.equal(events.at(-1), "listening");
  tick(1);
  assert.equal(events.at(-1), "speaking");
  v.pause();
});
test("a stalled permission prompt aborts without replay or late activation", (ctx) => {
  const { a, events, tick } = setup(ctx, false);
  a.end();
  tick(400);
  tick(30000);
  a.started();
  assert.deepEqual(events.slice(-2), ["abort", "error"]);
});
test("permission restored in same session allows a fresh turn", (ctx) => {
  const { a, v, events, tick } = setup(ctx);
  a.end();
  tick(400);
  const stale = a.answer;
  a.fail("not-allowed");
  v.play("resume");
  a.end();
  tick(400);
  stale("old", 1);
  assert.equal(events.at(-1), "listening");
  a.answer("new", 1);
  tick(350);
  assert.equal(events.at(-1), "celebrating");
});
test("requesting recognition while synthesis is still active is blocked", () => {
  let error;
  globalThis.window = {
    speechSynthesis: { speaking: true },
    SpeechRecognition: class {
      constructor() {
        assert.fail();
      }
    },
  };
  try {
    browser.listen(assert.fail, (e) => (error = e), "en", assert.fail);
    assert.equal(error, "speech-active");
  } finally {
    delete globalThis.window;
  }
});
test("lesson explanation precedes English, and cancellation suppresses queued speech", () => {
  const calls = [];
  const api = {
    getVoices: () => [{ lang: "hi-IN" }, { lang: "en-IN" }],
    resume() {},
    cancel() {},
    speak: (u) => calls.push(u),
  };
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  globalThis.window = { speechSynthesis: api, SpeechSynthesisUtterance };
  const plan = {
    lang: "en",
    hint: "शुभ रात्रि",
    explanationLanguage: "hi",
    done: false,
  };
  let ends = 0;
  const play = () =>
    browser.speak(
      "Good night",
      1,
      () => ends++,
      assert.fail,
      plan,
      assert.fail,
    );
  try {
    const stop = play();
    const stale = calls[0].onend;
    stop();
    stale();
    assert.equal(calls.length, 1);
    play();
    calls[1].onend();
    assert.equal(ends, 0);
    assert.deepEqual(
      calls.map((u) => u.lang),
      ["hi-IN", "hi-IN", "en-IN"],
    );
    calls[2].onend();
    assert.equal(ends, 1);
  } finally {
    delete globalThis.window;
    delete globalThis.SpeechSynthesisUtterance;
  }
});

test("browser end before permission never triggers a second request", (ctx) => {
  const { a, events, tick } = setup(ctx, false);
  a.end();
  tick(400);
  a.fail("ended");
  tick(2000);
  assert.equal(events.at(-1), "error");
  assert.equal(events.filter((x) => x === "requesting").length, 1);
});

test("correct spoken answers advance even with zero ASR confidence", () => {
  const t = begin(memory());
  assert.ok(t.reply("I'm fine", 0).success);
  assert.equal(t.pending, "");
  assert.ok(t.reply("goodnight", 0.1).success);
  assert.equal(t.pending, "");
  assert.equal(t.wins, 2);
});
test("uncertain incorrect answer cannot earn credit by confirmation", () => {
  const t = begin(memory());
  t.reply("wrong answer", 0.1);
  assert.ok(t.pending);
  assert.equal(t.reply("yes", 0).success, false);
  assert.equal(t.wins, 0);
});

test("zero-confidence yes variants resolve a pending answer only once", () => {
  for (const yes of [
    "Yes.",
    "YES, yes!",
    "Yes, that's right.",
    "yes please",
    "yeah",
    "जी हाँ",
    "होय",
    "यस",
    "येस",
  ]) {
    const t = new Teacher(memory());
    t.reply("Hindi", 0);
    assert.equal(t.pending, "Hindi");
    t.reply(yes, 0);
    assert.equal(t.lang, "hi", yes);
    assert.equal(t.step, 1);
    t.reply(yes, 0);
    assert.equal(t.pending, "");
    assert.equal(t.step, 1);
  }
});
test("negative and ambiguous confirmations never approve or repeat a guess", () => {
  for (const no of [
    "no",
    "nope",
    "yes, no",
    "yes, not correct",
    "नाही",
    "नहीं",
    "unrelated",
  ]) {
    const t = new Teacher(memory());
    t.reply("Hindi", 0.1);
    t.reply(no, 0);
    assert.equal(t.step, 0);
    assert.equal(t.pending, "");
    assert.equal(t.lang, "en");
    t.reply("Marathi", 0.1);
    assert.equal(t.lang, "mr");
    assert.equal(t.step, 1);
  }
});
test("a direct correction during confirmation counts exactly once", () => {
  const t = begin();
  t.reply("wrong answer", 0);
  assert.ok(t.pending);
  assert.ok(t.reply("very well", 0).success);
  assert.equal(t.pending, "");
  assert.equal(t.index, 1);
  t.reply("yes", 0);
  assert.equal(t.index, 1);
  assert.equal(t.pending, "");
});
test("same incorrect transcript cannot trigger a confirmation cycle", () => {
  const t = begin();
  t.reply("wrong answer", 0);
  t.reply("yes please", 0);
  for (let i = 0; i < 4; i++) {
    assert.equal(t.reply("wrong answer", 0).success, false);
    assert.equal(t.pending, "");
  }
  assert.equal(t.wins, 0);
  assert.ok(t.reply("I am good", 0).success);
});
test("a recognized low-confidence warm-up goes straight to practice", () => {
  const t = begin(memory(), "intermediate");
  t.reply("I am happy", 0);
  assert.equal(t.pending, "");
  assert.equal(t.opening, false);
  assert.equal(t.wins, 0);
});
test("12 consecutive recognition turns across the level boundary with no manual restart", (ctx) => {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const t = begin(),
    inputs = stages
      .flat()
      .slice(0, 12)
      .map((a, i) => (i ? a.targetText : "I am fine"));
  let speaking = false,
    listening = false,
    end,
    respond,
    starts = 0;
  const v = new Voice(
    {
      speak(text, rate, finish) {
        assert.ok(!listening && !speaking);
        speaking = true;
        end = finish;
        return () => {
          speaking = false;
        };
      },
      listen(answer, fail, lang, started) {
        assert.ok(!speaking && !listening);
        assert.equal(lang, "en");
        listening = true;
        starts++;
        respond = answer;
        started();
        return () => {
          listening = false;
        };
      },
    },
    (state) => assert.notEqual(state, "error"),
    (s, c) => t.reply(s, c),
  );
  v.plan = () => t.speech;
  v.play(t.prompt);
  for (const [i, s] of inputs.entries()) {
    end();
    ctx.mock.timers.tick(400);
    assert.ok(listening);
    respond(s, i % 2 ? 0.1 : 0);
    assert.equal(listening, false);
    ctx.mock.timers.tick(350);
    assert.equal(t.wins, i + 1);
    assert.equal(t.pending, "");
    ctx.mock.timers.tick(950);
    assert.ok(speaking);
  }
  end();
  ctx.mock.timers.tick(400);
  assert.equal(starts, 13);
  assert.equal(t.level, 2);
  assert.equal(t.index, 2);
  v.pause();
  assert.ok(!listening);
});
