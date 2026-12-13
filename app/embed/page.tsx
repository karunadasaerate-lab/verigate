"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, LoaderCircle, ShieldCheck } from "lucide-react";

type GateState =
  | "loading"
  | "ready"
  | "loadingChallenge"
  | "challenge"
  | "submitting"
  | "approved"
  | "cooldown"
  | "error";

function parentOrigin(): string {
  try {
    return document.referrer ? new URL(document.referrer).origin : window.location.origin;
  } catch {
    return window.location.origin;
  }
}

function getTypingDurations(starts: Array<number | null>): number[] {
  const now = Date.now();
  return starts.map((startedAt) => (startedAt ? now - startedAt : 0));
}

function markTypingStart(starts: Array<number | null>, index: number, value: string) {
  if (value && !starts[index]) starts[index] = Date.now();
}

export default function EmbedPage() {
  const [siteKey, setSiteKey] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [aiReviewEnabled, setAiReviewEnabled] = useState<boolean | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState(["", ""]);
  const [confirmed, setConfirmed] = useState(false);
  const [attempt, setAttempt] = useState(1);
  const [state, setState] = useState<GateState>("loading");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [pasteCount, setPasteCount] = useState(0);
  const [typingDurationsMs, setTypingDurationsMs] = useState([0, 0]);
  const [errorMessage, setErrorMessage] = useState("");
  const typingStartedAt = useRef<Array<number | null>>([null, null]);

  const publishStatus = useCallback(
    (
      nextAttempt: number,
      until: number,
      nextPasteCount = 0,
      nextDurations: number[] = [0, 0],
      characterCounts: number[] = [0, 0],
    ) => {
      if (window.parent === window) return;
      const totalCharacters = characterCounts.reduce((total, count) => total + count, 0);
      const totalDuration = nextDurations.reduce((total, duration) => total + duration, 0);
      const typingSpeed =
        totalDuration > 0 ? (totalCharacters / totalDuration) * 1000 : null;

      window.parent.postMessage(
        {
          type: "VERIGATE_STATUS",
          attempt: nextAttempt,
          cooldownUntil: until,
          pasteCount: nextPasteCount,
          typingSpeed,
        },
        parentOrigin(),
      );
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      if (cancelled) return;

      try {
        const key = new URLSearchParams(window.location.search).get("siteKey") ?? "";
        const savedAttempt = Number(localStorage.getItem("vg_attempt") ?? "1");
        const nextAttempt =
          Number.isInteger(savedAttempt) && savedAttempt > 0 ? savedAttempt : 1;
        const savedCooldown = Number(localStorage.getItem("vg_cooldown") ?? "0");
        const until = Number.isFinite(savedCooldown) ? savedCooldown : 0;

        setSiteKey(key);
        setAttempt(nextAttempt);
        setCooldownUntil(until);
        setState(until > Date.now() ? "cooldown" : "ready");
        publishStatus(nextAttempt, until);
      } catch {
        setErrorMessage("Local storage is unavailable; this widget cannot retain its cooldown.");
        setState("error");
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [publishStatus]);

  useEffect(() => {
    const updateCountdown = () => {
      const seconds = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setRemainingSeconds(seconds);
      if (cooldownUntil > 0 && seconds === 0 && state === "cooldown") {
        setState("ready");
        localStorage.removeItem("vg_cooldown");
      }
      publishStatus(
        attempt,
        seconds > 0 ? cooldownUntil : 0,
        pasteCount,
        typingDurationsMs,
        answers.map((answer) => answer.length),
      );
    };

    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [answers, attempt, cooldownUntil, pasteCount, publishStatus, state, typingDurationsMs]);

  const loadChallenge = async () => {
    if (!siteKey || !confirmed || state === "loadingChallenge") return;
    if (cooldownUntil > Date.now()) {
      setState("cooldown");
      return;
    }

    setState("loadingChallenge");
    setErrorMessage("");

    try {
      let previousQuestions: string[] = [];
      try {
        const saved: unknown = JSON.parse(
          localStorage.getItem("vg_previous_questions") ?? "[]",
        );
        if (Array.isArray(saved)) {
          previousQuestions = saved.filter(
            (value): value is string => typeof value === "string",
          );
        }
      } catch {
        localStorage.removeItem("vg_previous_questions");
      }

      const query = new URLSearchParams({
        siteKey,
        siteOrigin: parentOrigin(),
        attempt: String(attempt),
      });
      for (const question of previousQuestions) {
        query.append("previousQuestion", question);
      }

      const response = await fetch(`/api/gate?${query}`, { cache: "no-store" });
      const data = (await response.json()) as {
        challengeToken?: string;
        questions?: string[];
        aiReviewEnabled?: boolean;
        error?: string;
      };
      if (
        !response.ok ||
        typeof data.challengeToken !== "string" ||
        !Array.isArray(data.questions) ||
        data.questions.length !== 2
      ) {
        throw new Error(data.error ?? "Unable to load the anti-automation challenge.");
      }

      setChallengeToken(data.challengeToken);
      setAiReviewEnabled(data.aiReviewEnabled === true);
      setQuestions(data.questions);
      setAnswers(["", ""]);
      setPasteCount(0);
      setTypingDurationsMs([0, 0]);
      typingStartedAt.current = [null, null];
      localStorage.setItem(
        "vg_previous_questions",
        JSON.stringify([...previousQuestions, ...data.questions].slice(-24)),
      );
      setState("challenge");
      publishStatus(attempt, cooldownUntil, 0, [0, 0], [0, 0]);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to load the challenge.",
      );
      setState("error");
    }
  };

  const updateAnswer = (index: number, value: string) => {
    markTypingStart(typingStartedAt.current, index, value);

    const nextAnswers = [...answers];
    nextAnswers[index] = value;
    const nextDurations = getTypingDurations(typingStartedAt.current);
    setAnswers(nextAnswers);
    setTypingDurationsMs(nextDurations);
    publishStatus(
      attempt,
      cooldownUntil,
      pasteCount,
      nextDurations,
      nextAnswers.map((answer) => answer.length),
    );
  };

  const recordPaste = () => {
    const nextPasteCount = pasteCount + 1;
    setPasteCount(nextPasteCount);
    publishStatus(
      attempt,
      cooldownUntil,
      nextPasteCount,
      typingDurationsMs,
      answers.map((answer) => answer.length),
    );
  };

  const submit = async () => {
    if (!siteKey || !challengeToken || !confirmed || state !== "challenge") return;
    setState("submitting");
    setErrorMessage("");

    const finalDurations = getTypingDurations(typingStartedAt.current);
    setTypingDurationsMs(finalDurations);
    publishStatus(
      attempt,
      cooldownUntil,
      pasteCount,
      finalDurations,
      answers.map((answer) => answer.length),
    );

    try {
      const response = await fetch("/api/gate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteKey,
          siteOrigin: parentOrigin(),
          attempt,
          challengeToken,
          questions,
          answers,
          isAdult: confirmed,
          telemetry: {
            typingDurationsMs: finalDurations,
            pasteCount,
          },
        }),
      });
      const data = (await response.json()) as {
        status?: string;
        token?: string;
        retryAfter?: number;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? "The request could not be completed.");

      if (data.status === "approved" && data.token) {
        setState("approved");
        localStorage.removeItem("vg_attempt");
        localStorage.removeItem("vg_cooldown");
        window.parent.postMessage(
          { type: "VERIGATE_VERIFIED", token: data.token },
          parentOrigin(),
        );
        return;
      }

      const nextAttempt = attempt + 1;
      const until = Date.now() + (data.retryAfter ?? 60 * 60 * 1000);
      localStorage.setItem("vg_attempt", String(nextAttempt));
      localStorage.setItem("vg_cooldown", String(until));
      setAttempt(nextAttempt);
      setCooldownUntil(until);
      setState("cooldown");
      publishStatus(nextAttempt, until, pasteCount, finalDurations, answers.map((answer) => answer.length));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "The request could not be completed.",
      );
      setState("error");
    }
  };

  const resetCooldown = () => {
    localStorage.removeItem("vg_cooldown");
    setCooldownUntil(0);
    setState("ready");
    setConfirmed(false);
    publishStatus(attempt, 0, pasteCount, typingDurationsMs);
  };

  useEffect(() => {
    const resize = () => {
      window.parent.postMessage(
        { type: "VERIGATE_RESIZE", height: document.documentElement.scrollHeight },
        parentOrigin(),
      );
    };
    const observer = new ResizeObserver(resize);
    observer.observe(document.documentElement);
    resize();
    return () => observer.disconnect();
  }, []);

  const timeLabel = `${String(Math.floor(remainingSeconds / 3600)).padStart(2, "0")}:${String(
    Math.floor((remainingSeconds % 3600) / 60),
  ).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`;

  return (
    <main className="mx-auto w-full max-w-[400px] p-4 font-sans text-slate-100">
      <section className="rounded-2xl border border-white/10 bg-[#111827] p-5 shadow-2xl shadow-black/20">
        <div className="mb-4 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-emerald-400/10 text-emerald-300">
            <ShieldCheck size={21} />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-wide">VeriGate</p>
            <p className="text-xs text-slate-400">18+ self-attestation + anti-bot</p>
          </div>
          <span className="ml-auto rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-400">
            Disclosed checks
          </span>
        </div>

        <p className="mb-4 text-sm leading-6 text-slate-300">
          The challenge checks response relevance and automation, not age. Typing duration
          and paste-event count are sent to VeriGate.{" "}
          {aiReviewEnabled === true
            ? "Your two answers are sent to Gemini for relevance checks only—not age scoring."
            : aiReviewEnabled === false
              ? "Gemini answer review is not configured; local checks are used."
              : "If Gemini is configured, your answers are sent there for relevance checks only—not age scoring."}{" "}
          This demo does not store answers. Pasted answers fail the anti-automation check.
        </p>

        {state === "loading" && (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-400">
            <LoaderCircle className="animate-spin" size={16} /> Loading…
          </div>
        )}

        {state === "ready" && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-sm leading-5 text-slate-200">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-1 accent-emerald-400"
              />
              I confirm I am 18 years of age or older.
            </label>
            <button
              type="button"
              disabled={!confirmed}
              onClick={() => void loadChallenge()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Verify I am 18+ <ArrowRight size={16} />
            </button>
            <p className="text-[11px] leading-5 text-slate-500">
              This is self-attestation, not proof of age. Challenge answers are not evaluated
              for age or life experience.
            </p>
          </div>
        )}

        {state === "loadingChallenge" && (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-400">
            <LoaderCircle className="animate-spin" size={16} /> Preparing your challenge…
          </div>
        )}

        {state === "challenge" && (
          <div className="space-y-3">
            {questions.map((question, index) => (
              <label
                key={`${question}-${index}`}
                className="block rounded-xl border border-white/10 bg-white/[0.03] p-3.5"
              >
                <span className="mb-2 block text-sm leading-5 text-slate-200">
                  {index + 1}. {question}
                </span>
                <textarea
                  value={answers[index]}
                  maxLength={600}
                  rows={2}
                  onChange={(event) => updateAnswer(index, event.target.value)}
                  onPaste={recordPaste}
                  placeholder="Type a short response…"
                  className="w-full resize-y rounded-lg border border-white/10 bg-[#0b111c] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-600 focus:border-emerald-300/50"
                />
              </label>
            ))}
            <label className="flex cursor-pointer items-start gap-3 px-1 py-1 text-xs leading-5 text-slate-400">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-1 accent-emerald-400"
              />
              I confirm I am 18 or older.
            </label>
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>Paste events: {pasteCount}</span>
              <span>Timing is used only for anti-automation.</span>
            </div>
            <button
              type="button"
              disabled={!confirmed}
              onClick={() => void submit()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Submit challenge <ArrowRight size={16} />
            </button>
          </div>
        )}

        {state === "submitting" && (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-400">
            <LoaderCircle className="animate-spin" size={16} /> Checking challenge…
          </div>
        )}

        {state === "approved" && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-300/10 px-4 py-3 text-sm text-emerald-200">
            <Check size={17} /> Verification complete.
          </div>
        )}

        {state === "cooldown" && (
          <div className="space-y-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-4">
            <p className="text-sm text-slate-200">Please wait before trying again.</p>
            <p className="font-mono text-lg tabular-nums text-amber-200">{timeLabel}</p>
            {process.env.NODE_ENV !== "production" && (
              <button
                type="button"
                onClick={resetCooldown}
                className="text-xs text-slate-400 underline decoration-dotted underline-offset-4 hover:text-white"
              >
                [Dev: Reset Timer]
              </button>
            )}
          </div>
        )}

        {state === "error" && (
          <div className="space-y-2 rounded-xl border border-rose-300/20 bg-rose-300/[0.06] p-4">
            <p role="alert" className="text-sm text-rose-200">{errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="text-xs text-slate-300 underline underline-offset-4"
            >
              Try again
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
