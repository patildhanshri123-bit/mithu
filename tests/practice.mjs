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
function setup(ctx) {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const events = [],
    a = {};
  const v = new Voice(
    {
      speak(s, r, end, fail) {
        Object.assign(a, { end, fail });
        return () => events.push("stop");
      },
      listen(answer, fail) {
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
    "listening",
    "abort",
    "processing",
    "celebrating",
    "speaking",
    "stop",
    "responding",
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
