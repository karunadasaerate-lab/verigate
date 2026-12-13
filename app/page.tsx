"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Check,
  CircleHelp,
  Clipboard,
  Code2,
  LockKeyhole,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from "lucide-react";

type VerifyResult = {
  valid?: boolean;
  bracket?: string;
  basis?: string;
  verifiedAt?: string;
  error?: string;
};

const embedSnippet =
  '<div id="verigate-widget" data-sitekey="pk_test_demo"></div>\n' +
  '<script src="http://localhost:3000/gate.js"></script>';

export default function Home() {
  const [token, setToken] = useState("");
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [replayResult, setReplayResult] = useState<VerifyResult | null>(null);
  const [attempt, setAttempt] = useState(1);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(0);
  const [typingSpeed, setTypingSpeed] = useState<number | null>(null);
  const [pasteEvents, setPasteEvents] = useState(0);
  const [widgetHeight, setWidgetHeight] = useState(420);
  const [copied, setCopied] = useState(false);
  const [worldContext, setWorldContext] = useState(
    "Age-segmented world feeds are disabled. The demo uses neutral, age-independent scenarios.",
  );
  const [worldBusy, setWorldBusy] = useState(false);
  const [worldError, setWorldError] = useState("");
  const widgetFrame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== widgetFrame.current?.contentWindow ||
        !event.data
      ) {
        return;
      }

      if (event.data.type === "VERIGATE_RESIZE") {
        const height = Number(event.data.height);
        if (Number.isFinite(height)) {
          setWidgetHeight(Math.max(240, Math.min(800, height)));
        }
      }

      if (event.data.type === "VERIGATE_STATUS") {
        setAttempt(Number(event.data.attempt) || 1);
        setCooldownUntil(Number(event.data.cooldownUntil) || 0);
        setPasteEvents(Number(event.data.pasteCount) || 0);
        setTypingSpeed(
          typeof event.data.typingSpeed === "number" &&
            Number.isFinite(event.data.typingSpeed)
            ? event.data.typingSpeed
            : null,
        );
      }

      if (event.data.type === "VERIGATE_VERIFIED" && typeof event.data.token === "string") {
        setToken(event.data.token);
        setReplayResult(null);
        setVerifyResult(null);
      }
    };
    window.addEventListener("message", receive);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("message", receive);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;

    fetch("/api/v1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, secretKey: "sk_test_demo" }),
    })
      .then(async (response) => {
        const data = (await response.json()) as VerifyResult;
        if (!response.ok) throw new Error(data.error ?? `Verification failed (${response.status}).`);
        return data;
      })
      .then((data) => {
        if (active) setVerifyResult(data);
      })
      .catch((error: unknown) => {
        if (active) {
          setVerifyResult({
            error: error instanceof Error ? error.message : "Verification request failed.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  const verifyAgain = async () => {
    if (!token) return;
    const response = await fetch("/api/v1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, secretKey: "sk_test_demo" }),
    });
    setReplayResult((await response.json()) as VerifyResult);
  };

  const copySnippet = async () => {
    await navigator.clipboard.writeText(embedSnippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const refreshWorldContext = async () => {
    setWorldBusy(true);
    setWorldError("");
    try {
      const response = await fetch("/api/cron/sync-world", { cache: "no-store" });
      const data = (await response.json()) as { snapshot?: string; error?: string };
      if (!response.ok || !data.snapshot) {
        throw new Error(data.error ?? "Unable to refresh the context snapshot.");
      }
      setWorldContext(data.snapshot);
    } catch (error) {
      setWorldError(
        error instanceof Error ? error.message : "Unable to refresh the context snapshot.",
      );
    } finally {
      setWorldBusy(false);
    }
  };

  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  const cooldownLabel = cooldownSeconds
    ? `${String(Math.floor(cooldownSeconds / 3600)).padStart(2, "0")}:${String(
        Math.floor((cooldownSeconds % 3600) / 60),
      ).padStart(2, "0")}:${String(cooldownSeconds % 60).padStart(2, "0")}`
    : "None";

  return (
    <main className="min-h-screen bg-[#080b12] text-slate-100">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_15%_5%,rgba(16,185,129,0.12),transparent_38%),radial-gradient(ellipse_at_90%_30%,rgba(59,130,246,0.08),transparent_35%)]" />
      <div className="relative mx-auto max-w-7xl px-5 pb-12 pt-6 sm:px-8">
        <header className="flex items-center justify-between border-b border-white/[0.07] pb-5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-emerald-300 text-slate-950">
              <ShieldCheck size={20} />
            </span>
            <span className="text-lg font-semibold tracking-tight">VeriGate</span>
            <span className="hidden rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-400 sm:inline">
              Developer preview
            </span>
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href="/" className="text-slate-300 transition hover:text-white">
              Live Widget Sandbox
            </Link>
            <Link href="/dashboard" className="text-slate-400 transition hover:text-white">
              Developer Dashboard <ArrowUpRight size={14} className="inline" />
            </Link>
          </nav>
        </header>

        <section className="grid gap-12 pb-12 pt-12 lg:grid-cols-[1fr_0.92fr] lg:gap-16 lg:pt-16">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-1.5 text-xs text-emerald-200">
              <span className="size-1.5 rounded-full bg-emerald-300" />
              Zero identity data. Explicit self-attestation.
            </div>
            <h1 className="max-w-2xl text-4xl font-semibold leading-[1.08] tracking-[-0.04em] sm:text-6xl">
              Age-gating infrastructure,
              <span className="text-emerald-300"> without the identity grab.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-slate-400">
              A minimal integration demo that asks users to confirm they are 18+. No documents,
              biometrics, or age inference. AI checks response relevance only. Self-attestation is not proof of age.
            </p>

            <div className="mt-9 overflow-hidden rounded-2xl border border-white/10 bg-[#0e131d] shadow-[0_24px_80px_rgba(0,0,0,0.26)]">
              <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <LockKeyhole size={16} className="text-emerald-300" />
                  <span className="text-sm font-medium">18+ Restricted Platform</span>
                </div>
                <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-500">
                  Live sandbox
                </span>
              </div>
              {verifyResult?.valid ? (
                <div className="p-6 sm:p-8">
                  <div className="mb-5 flex items-center gap-3">
                    <span className="grid size-10 place-items-center rounded-full bg-emerald-300/10 text-emerald-200">
                      <Check size={20} />
                    </span>
                    <div>
                      <p className="font-medium">Gate unlocked</p>
                      <p className="text-xs text-slate-400">Token accepted once by the host API</p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-black/20 p-4 font-mono text-xs leading-6">
                    <div><span className="text-slate-500">valid</span><span className="text-slate-600">: </span><span className="text-emerald-200">true</span></div>
                    <div><span className="text-slate-500">bracket</span><span className="text-slate-600">: </span><span className="text-sky-200">18+</span></div>
                    <div><span className="text-slate-500">basis</span><span className="text-slate-600">: </span><span className="text-amber-200">{verifyResult.basis}</span></div>
                    <div><span className="text-slate-500">verifiedAt</span><span className="text-slate-600">: </span><span className="text-slate-300">{verifyResult.verifiedAt}</span></div>
                  </div>
                  <p className="mt-3 break-all font-mono text-[10px] text-slate-600">
                    JWT {token.slice(0, 34)}…{token.slice(-16)}
                  </p>
                </div>
              ) : (
                <>
                  <div className="relative m-4 min-h-[150px] overflow-hidden rounded-xl border border-white/[0.07] bg-[#0a0e16]">
                    <div aria-hidden="true" className="space-y-3 p-6 opacity-40 blur-sm">
                      <div className="h-4 w-2/5 rounded bg-slate-500" />
                      <div className="h-3 w-full rounded bg-slate-700" />
                      <div className="h-3 w-5/6 rounded bg-slate-700" />
                      <div className="h-8 w-1/3 rounded-lg bg-slate-600" />
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center bg-[#0a0e16]/75">
                      <div className="max-w-xs px-6 text-center">
                        <div className="mx-auto mb-3 grid size-10 place-items-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-400">
                          <LockKeyhole size={18} />
                        </div>
                        <p className="text-sm font-medium">
                          {token ? "Checking token…" : "Content locked"}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Complete the challenge and 18+ affirmation below.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-white/[0.07] bg-[#0b1019] px-2 py-3">
                    <iframe
                      ref={widgetFrame}
                      title="VeriGate age self-attestation and anti-bot demo"
                      src="/embed?siteKey=pk_test_demo"
                      className="block w-full border-0"
                      style={{ height: `${widgetHeight}px` }}
                    />
                  </div>
                </>
              )}
              {verifyResult?.error && (
                <p role="alert" className="border-t border-rose-300/10 px-5 py-3 text-xs text-rose-200">
                  {verifyResult.error}
                </p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-emerald-300" /> Site-scoped JWT</span>
              <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-emerald-300" /> 10-minute expiry</span>
              <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-emerald-300" /> Single-use check</span>
            </div>
          </div>

          <aside id="integration" className="space-y-5 lg:pt-4">
            <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Code2 size={17} className="text-sky-300" />
                  <h2 className="text-sm font-semibold">Add the widget</h2>
                </div>
                <span className="text-[10px] uppercase tracking-[0.16em] text-slate-500">2 lines</span>
              </div>
              <p className="mb-4 text-xs leading-5 text-slate-400">
                Place the container where the gate should appear. Verify the resulting token on your server.
              </p>
              <div className="relative rounded-xl border border-white/[0.07] bg-[#080b12] p-4 pr-12">
                <pre className="overflow-x-auto font-mono text-[11px] leading-6 text-slate-300">
                  <code>{embedSnippet}</code>
                </pre>
                <button
                  type="button"
                  onClick={() => void copySnippet()}
                  aria-label="Copy embed snippet"
                  className="absolute right-3 top-3 grid size-8 place-items-center rounded-lg border border-white/10 text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
                >
                  {copied ? <Check size={14} /> : <Clipboard size={14} />}
                </button>
              </div>
              <p className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-amber-200/80">
                <CircleHelp size={14} className="mt-0.5 shrink-0" />
                Demo only: self-attestation is not robust age assurance. Configure allowed origins and durable challenge/replay storage before production.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-5 sm:p-6">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">Privacy-safe context snapshot</h2>
                  <p className="mt-1 text-[10px] text-slate-500">
                    No Reddit or age-segmented sources are queried.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={worldBusy}
                  onClick={() => void refreshWorldContext()}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-[11px] text-slate-300 transition hover:bg-white/[0.05] disabled:opacity-50"
                >
                  <RefreshCw size={13} className={worldBusy ? "animate-spin" : ""} />
                  Refresh
                </button>
              </div>
              <p className="text-xs leading-5 text-slate-400">{worldContext}</p>
              {worldError && (
                <p role="alert" className="mt-2 text-xs text-rose-200">{worldError}</p>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Activity size={17} className="text-emerald-300" />
                  <h2 className="text-sm font-semibold">Widget inspector</h2>
                </div>
                <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-200">
                  <span className="size-1.5 rounded-full bg-emerald-300" /> Live
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <InspectorItem label="Attempt" value={String(attempt).padStart(2, "0")} icon={<RotateCcw size={14} />} />
                <InspectorItem label="Cooldown" value={cooldownLabel} icon={<Activity size={14} />} />
                <InspectorItem
                  label="Typing speed"
                  value={typingSpeed === null ? "Awaiting input" : `${typingSpeed.toFixed(1)} chars/s`}
                  icon={<Terminal size={14} />}
                />
                <InspectorItem
                  label="Paste events"
                  value={String(pasteEvents)}
                  icon={<Clipboard size={14} />}
                />
              </div>
              <p className="mt-4 text-[11px] leading-5 text-slate-500">
                Timing and paste events are disclosed, processed only for anti-automation, and not sent to an AI provider. Cooldown is stored locally.
              </p>
              <div className="mt-5 border-t border-white/[0.07] pt-4">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium">Single-use replay protection</p>
                    <p className="mt-1 text-[10px] text-slate-500">Reuse the last token to see the API reject it.</p>
                  </div>
                  <button
                    type="button"
                    disabled={!verifyResult?.valid}
                    onClick={() => void verifyAgain()}
                    className="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Test replay
                  </button>
                </div>
                {replayResult && (
                  <div className={`rounded-lg px-3 py-2 font-mono text-[11px] ${replayResult.error ? "bg-rose-300/[0.07] text-rose-200" : "bg-emerald-300/[0.07] text-emerald-200"}`}>
                    {replayResult.error ? `409 / rejected: ${replayResult.error}` : "Unexpected acceptance"}
                  </div>
                )}
              </div>
            </div>

            <p className="px-1 text-center text-[10px] leading-5 text-slate-600">
              VeriGate demo · No identity is created or shared across sites
            </p>
          </aside>
        </section>
      </div>
    </main>
  );
}

function InspectorItem({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3">
      <div className="mb-2 flex items-center gap-1.5 text-[10px] text-slate-500">
        {icon} {label}
      </div>
      <p className="font-mono text-xs text-slate-200">{value}</p>
    </div>
  );
}
