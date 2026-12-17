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
import { Teacher } from "./teacher";
import { Voice, type State } from "./voice";
import { browser } from "./browser";
import type { Pose } from "./bird";
import "./studio.css";
function Bird({ pose }: { pose: Pose }) {
  const ref = useRef<HTMLCanvasElement>(null),
    current = useRef(pose);
  current.current = pose;
  const [fallback, set] = useState(false);
  useEffect(() => {
    const canvas = ref.current!;
    let closed = false,
      dispose: (() => void) | undefined;
    const fail = () => set(true);
    canvas.addEventListener("webglcontextlost", fail);
    if ((navigator as Navigator & { deviceMemory?: number }).deviceMemory! <= 2)
      fail();
    else
      import("./bird")
        .then(({ mount }) => {
          if (!closed) dispose = mount(canvas, () => current.current);
        })
        .catch(fail);
    return () => {
      closed = true;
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
const day = () => new Date().toDateString();
function today() {
  try {
    return Number(localStorage.getItem("bola:" + day())) || 0;
  } catch {
    return 0;
  }
}
export default function Studio() {
  const [t] = useState(() => new Teacher());
  const [line, caption] = useState(t.prompt),
    [state, status] = useState<State>("idle"),
    [message, note] = useState("");
  const [draft, type] = useState(""),
    [rate, speed] = useState(0.9),
    [allowed, consent] = useState(false);
  const [count, progress] = useState(today),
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
          caption(reply.line);
          setLang(t.lang);
          if (reply.success) {
            const n = today() + 1;
            progress(n);
            try {
              localStorage.setItem("bola:" + day(), String(n));
            } catch {
              progress(t.wins);
            }
          }
          return reply;
        },
      ),
  );
  useEffect(() => {
    function hide() {
      if (document.hidden) v.pause();
    }
    function stop() {
      v.pause();
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
      v.pause();
    };
  }, [v]);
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
          {["Beginner", "Intermediate", "Advanced"][t.level - 1]} · Level{" "}
          {t.level}
        </span>
        <button onClick={() => show("Progress")}>
          <Trophy size={17} /> Today {count}/5{" "}
          <progress max={5} value={count} />
        </button>
      </section>
      <Bird pose={pose} />
      <small role="status">
        {message ||
          {
            idle: "Meet Mithu",
            speaking: "Mithu is speaking",
            listening: "Mic on · Listening",
            processing: "Thinking…",
            responding: "Getting ready…",
            celebrating: "Great work!",
            paused: "Paused",
            error: "Try again",
          }[state]}
      </small>
      <h1 aria-live="polite">{line}</h1>
      {t.hint && <p lang={lang}>{t.hint}</p>}
      {!allowed && (
        <label>
          <input
            type="checkbox"
            checked={allowed}
            onChange={() => {
              v.pause("idle");
              consent(true);
            }}
          />{" "}
          I’m an adult or a supervising guardian and agree to voice practice. My
          browser may send speech to its service. Use a nickname or say “skip”.
        </label>
      )}
      <div className="actions">
        <button aria-label="Replay" onClick={play}>
          <RotateCcw />
        </button>
        <button
          className="primary"
          disabled={!allowed && !active}
          onClick={() => (active ? v.pause() : play())}
        >
          {active ? <Pause /> : state === "paused" ? <Play /> : <Mic />}
          {active
            ? "Pause"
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) {
            v.muted = !allowed;
            v.answer(draft);
            type("");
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
          onChange={(e) => type(e.target.value)}
          placeholder="Type an answer instead…"
        />
        <button aria-label="Send answer">
          <Send size={19} />
        </button>
      </form>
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
                }}
              >
                <option value="mr">मराठी</option>
                <option value="hi">हिंदी</option>
                <option value="en">English only</option>
              </select>
            </label>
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
          <p>
            {count} sentences today ·{" "}
            {count >= 5 ? "Daily star earned!" : 5 - count + " to earn a star"}
          </p>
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
