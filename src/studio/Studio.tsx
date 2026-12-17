import { useState, useEffect, useRef } from "react";
import {
  Mic,
  Pause,
  RotateCcw,
  Send,
  BookOpen,
  Trophy,
  Settings2,
  Play,
  AudioLines,
} from "lucide-react";
import { local, key, names, stages } from "./progress";
import { Teacher } from "./teacher";
import { Voice, type State } from "./voice";
import { browser } from "./browser";
import type { Pose } from "./bird";
import "./studio.css";
function Bird({ pose }: { pose: Pose }) {
  const ref = useRef<HTMLCanvasElement>(null),
    current = useRef(pose);
  const update = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    current.current = pose;
    update.current?.();
  }, [pose]);
  const [fallback, set] = useState(false);
  useEffect(() => {
    const canvas = ref.current!;
    let closed = false,
      dispose: (() => void) | undefined;
    const fail = () => {
      closed = true;
      dispose?.();
      dispose = undefined;
      update.current = undefined;
      set(true);
    };
    canvas.addEventListener("webglcontextlost", fail);
    if ((navigator as Navigator & { deviceMemory?: number }).deviceMemory! <= 2)
      fail();
    else
      import("./bird")
        .then(({ mount }) => {
          if (!closed) {
            const model = mount(canvas, () => current.current);
            dispose = model.dispose;
            update.current = model.refresh;
          }
        })
        .catch(fail);
    return () => {
      closed = true;
      update.current = undefined;
      canvas.removeEventListener("webglcontextlost", fail);
      dispose?.();
    };
  }, []);
  return (
    <div className="garden" data-pose={pose}>
      {fallback ? (
        <img
          alt="Mithu"
          src={
            "/mascot/mithu_" + (pose === "curious" ? "thinking" : pose) + ".png"
          }
        />
      ) : (
        <canvas ref={ref} aria-label="Mithu, your green parrot teacher" />
      )}
    </div>
  );
}
export default function Studio() {
  const [t] = useState(() => new Teacher(local()));
  const [line, caption] = useState(t.prompt),
    [state, status] = useState<State>("idle"),
    [message, note] = useState("");
  const [draft, type] = useState(""),
    [rate, speed] = useState(0.9),
    [allowed, consent] = useState(false);
  const [notice, warn] = useState(""),
    [panel, open] = useState(""),
    [lang, setLang] = useState(t.lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const [v] = useState(
    () =>
      new Voice(
        browser,
        (s, m) => {
          status(s);
          note(m);
        },
        (s, c) => {
          const reply = t.reply(s, c);
          if (t.conflict) {
            v.pause();
            consent(false);
          }
          caption(reply.line);
          setLang(t.lang);
          return reply;
        },
      ),
  );
  v.plan = () => t.speech;
  v.notice = warn;
  const count = t.today;
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = setInterval(() => refresh((n) => n + 1), 60000);
    return () => clearInterval(id);
  }, []);
  function submit(text: string) {
    v.muted = !allowed;
    v.answer(text);
    type("");
  }
  useEffect(() => {
    function hide() {
      if (document.hidden) v.pause();
    }
    function stop() {
      v.pause();
    }
    function changed(e: StorageEvent) {
      if (e.key === key || e.key === null) {
        v.pause();
        t.conflict = true;
        t.saved = false;
        consent(false);
        refresh((n) => n + 1);
      }
    }
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("storage", changed);
      window.removeEventListener("pagehide", stop);
      v.pause();
    };
  }, [v]);
  if (t.conflict)
    return (
      <main className="studio">
        <h1>Progress changed in another tab</h1>
        <p>Reload to use the latest saved lesson on this device.</p>
        <button className="primary" onClick={() => location.reload()}>
          Reload progress
        </button>
      </main>
    );
  const active = !["idle", "paused", "error"].includes(state);
  const pose: Pose =
    state === "speaking"
      ? "talking"
      : state === "listening"
        ? "listening"
        : state === "processing"
          ? "thinking"
          : state === "celebrating"
            ? t.wins % 5
              ? "happy"
              : "celebrate"
            : t.done
              ? "idle"
              : state === "idle"
                ? "wave"
                : t.retry
                  ? "retry"
                  : t.pending
                    ? "curious"
                    : state === "responding"
                      ? "point"
                      : "idle";
  function show(name: string) {
    if (active) v.pause();
    open(name);
    dialog.current?.showModal();
  }
  function play() {
    v.muted = !allowed;
    v.play(line);
  }
  return (
    <main className="studio">
      <header>
        <strong>
          <AudioLines /> Bola English
        </strong>
        <button aria-label="Settings" onClick={() => show("Settings")}>
          <Settings2 />
        </button>
      </header>
      <section>
        <span>
          {names[t.level - 1]} · Level {t.level}
        </span>
        <button onClick={() => show("Progress")}>
          <Trophy size={17} /> Today {Math.min(count, 5)}/5{" "}
          <progress max={5} value={count} />
        </button>
      </section>
      <div className="lesson">
        {t.done
          ? "Course complete"
          : t.step < 6
            ? "Welcome · " + (t.step + 1) + " of 6"
            : t.opening
              ? "Warm-up"
              : "Lesson " + (t.index + 1) + " of " + stages[t.level - 1].length}
      </div>
      <Bird pose={pose} />
      <small role="status">
        {message ||
          {
            idle: t.done
              ? "Course complete"
              : t.step === 0
                ? "Meet Mithu"
                : "Welcome back",
            speaking: "Mithu is speaking",
            requesting: "Requesting microphone…",
            listening: "Mic on · Listening",
            processing: "Thinking…",
            responding: "Getting ready…",
            celebrating: "Great work!",
            paused: "Paused",
            error: "Try again",
          }[state]}
      </small>
      <h1 aria-live="polite" lang="en-IN">
        {line}
      </h1>
      {t.hint && (
        <p className="translation" lang={lang}>
          {t.hint}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {!t.saved && (
        <p role="alert">Progress cannot be saved here. Keep this tab open.</p>
      )}
      {t.step === 0 && !t.pending && (
        <div className="choices">
          {["मराठी", "हिंदी", "English"].map((x) => (
            <button key={x} onClick={() => submit(x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      {t.step === 5 && !t.pending && (
        <div className="choices">
          {names.map((x) => (
            <button key={x} onClick={() => submit(x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      {t.step > 0 && t.step < 5 && !t.pending && (
        <button className="skip" onClick={() => submit("skip")}>
          Skip this question
        </button>
      )}
      {t.done && (
        <button className="primary rewards" onClick={() => show("Progress")}>
          View badges
        </button>
      )}
      {!allowed && !t.done && (
        <label>
          <input
            type="checkbox"
            checked={allowed}
            onChange={() => {
              v.pause("idle");
              consent(true);
            }}
          />{" "}
          {lang === "mr"
            ? "मी प्रौढ किंवा सोबत असलेला पालक आहे आणि आवाजाच्या सरावाला संमती देतो. ब्राउझर आवाज त्याच्या सेवेकडे पाठवू शकतो. टोपणनाव वापरा किंवा प्रश्न वगळा. इथे फक्त निनावी प्रगती जतन होते."
            : lang === "hi"
              ? "मैं वयस्क या साथ मौजूद अभिभावक हूँ और बोलने के अभ्यास की अनुमति देता हूँ। ब्राउज़र आवाज़ अपनी सेवा को भेज सकता है। उपनाम लें या सवाल छोड़ें। यहाँ सिर्फ़ अनाम प्रगति सहेजी जाती है।"
              : "I’m an adult or a supervising guardian and agree to voice practice. My browser may send speech to its service. Use a nickname or say “skip”. Only anonymous progress is saved on this device."}
        </label>
      )}
      <div className="actions">
        <button aria-label="Replay" onClick={play}>
          <RotateCcw />
        </button>
        <button
          className="primary"
          disabled={(!allowed || t.done) && !active}
          onClick={() => (active ? v.pause() : play())}
        >
          {active ? <Pause /> : state === "paused" ? <Play /> : <Mic />}
          {active
            ? "Pause"
            : t.done
              ? "Finished"
              : state === "idle"
                ? "Start speaking"
                : state === "error"
                  ? "Retry voice"
                  : "Resume"}
        </button>
        <button
          onClick={() => {
            v.rate = rate === 0.9 ? 1 : rate === 1 ? 0.7 : 0.9;
            speed(v.rate);
          }}
          aria-label="Change speech speed"
        >
          {rate}×
        </button>
      </div>
      {!t.done && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) {
              submit(draft);
            }
          }}
        >
          <input
            aria-label="Answer"
            maxLength={180}
            value={draft}
            onFocus={() => {
              if (active) v.pause();
            }}
            onChange={(e) => {
              if (active) v.pause();
              type(e.target.value);
            }}
            placeholder="Type an answer instead…"
          />
          <button aria-label="Send answer">
            <Send size={19} />
          </button>
        </form>
      )}
      <footer>
        <button onClick={() => show("Vocabulary")}>
          <BookOpen size={18} /> Vocabulary
        </button>
        <a href="?classic">Classic lessons</a>
        {allowed && (
          <button
            onClick={() => {
              v.pause("idle");
              location.reload();
            }}
          >
            End
          </button>
        )}
      </footer>
      <dialog ref={dialog}>
        <h2>{panel}</h2>
        {panel === "Settings" ? (
          <>
            <label>
              Explanation language{" "}
              <select
                value={lang}
                onChange={(e) => {
                  t.lang = e.target.value as typeof lang;
                  setLang(t.lang);
                  v.englishMic = false;
                  warn("");
                }}
              >
                <option value="mr">मराठी</option>
                <option value="hi">हिंदी</option>
                <option value="en">English only</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                key={String(v.englishMic)}
                defaultChecked={v.englishMic}
                onChange={(e) => {
                  v.englishMic = e.target.checked;
                  warn("");
                }}
              />{" "}
              Use English microphone input for onboarding
            </label>
            <button
              onClick={() => {
                if (
                  confirm("Erase Studio progress and badges on this device?")
                ) {
                  try {
                    const db = local();
                    if (!db) throw Error();
                    db.removeItem(key);
                    location.reload();
                  } catch {
                    alert("Unable to access device storage.");
                  }
                }
              }}
            >
              Erase Studio progress
            </button>
            <button
              onClick={() => {
                v.pause("idle");
                consent(false);
                dialog.current?.close();
              }}
            >
              Turn off microphone
            </button>
          </>
        ) : panel === "Progress" ? (
          <>
            <p>
              {t.wins} lessons completed · {t.profile.starDays.length} daily
              stars
            </p>
            {stages.map((stage, i) => (
              <p key={i}>
                {names[i]} ·{" "}
                {stage.filter((a) => t.profile.completed.includes(a.id)).length}
                /{stage.length}{" "}
                {t.profile.badges.includes(names[i] + " speaker")
                  ? "★ " + names[i] + " speaker"
                  : i + 1 > t.level
                    ? "Locked"
                    : i + 1 < t.profile.start
                      ? "Skipped at placement"
                      : ""}
              </p>
            ))}
            <p>Levels 4–9 · Planned, unavailable</p>
            <p>
              {count} lessons today ·{" "}
              {count >= 5
                ? "Daily star earned!"
                : 5 - count + " to earn a star"}
            </p>
          </>
        ) : (
          <p>
            Repeat — say again
            <br />
            Slowly — at a gentle pace
            <br />
            Station — a place to catch a train
            <br />
            Appointment — a planned meeting
            <br />
            Opinion — what you think
          </p>
        )}
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </dialog>
    </main>
  );
}
