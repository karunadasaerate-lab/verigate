"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Check,
  Clipboard,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

type DashboardStats = {
  attempts: number;
  passed: number;
  blocked: number;
  passRate: number;
  pasteRate: number;
  avgMsPerChar: number;
  updatedAt: string | null;
};

type DashboardKey = {
  siteKey: string;
  domain: string;
  createdAt: string;
};

type DashboardResponse = {
  stats?: DashboardStats;
  keys?: DashboardKey[];
  mode?: "test_only" | "live_key_admin";
  error?: string;
};

const initialStats: DashboardStats = {
  attempts: 0,
  passed: 0,
  blocked: 0,
  passRate: 0,
  pasteRate: 0,
  avgMsPerChar: 0,
  updatedAt: null,
};

export default function DashboardPage() {
  const [domain, setDomain] = useState("");
  const [siteKey, setSiteKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [storageBackend, setStorageBackend] = useState<"supabase" | "memory" | "">("");
  const [snippet, setSnippet] = useState("");
  const [stats, setStats] = useState(initialStats);
  const [keys, setKeys] = useState<DashboardKey[]>([]);
  const [adminToken, setAdminToken] = useState("");
  const [mode, setMode] = useState<"test_only" | "live_key_admin">("test_only");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const loadStats = useCallback(async () => {
    const response = await fetch("/api/keys", {
      cache: "no-store",
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    });
    const data = (await response.json()) as DashboardResponse;
    if (!response.ok || !data.stats) {
      throw new Error(data.error ?? "Unable to load telemetry.");
    }
    setStats(data.stats);
    setKeys(data.keys ?? []);
    setMode(data.mode ?? "test_only");
    setError("");
  }, [adminToken]);

  useEffect(() => {
    let active = true;
    fetch("/api/keys", {
      cache: "no-store",
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    })
      .then(async (response) => {
        const data = (await response.json()) as DashboardResponse;
        if (!response.ok || !data.stats) {
          throw new Error(data.error ?? "Unable to load telemetry.");
        }
        if (active) {
          setStats(data.stats);
          setKeys(data.keys ?? []);
          setMode(data.mode ?? "test_only");
          setError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Unable to load telemetry.");
        }
      });

    return () => {
      active = false;
    };
  }, [adminToken]);

  const createTestIntegration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/keys", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
        },
        body: JSON.stringify({ domain }),
      });
      const data = (await response.json()) as {
        siteKey?: string;
        secretKey?: string | null;
        embedSnippet?: string;
        storage?: "supabase" | "memory";
        mode?: "test_only" | "live_key_admin";
        error?: string;
      };
      if (!response.ok || !data.siteKey || !data.embedSnippet) {
        throw new Error(data.error ?? "Unable to create the integration.");
      }
      setSiteKey(data.siteKey);
      setSecretKey(data.secretKey ?? "");
      setStorageBackend(data.storage ?? "");
      setSnippet(data.embedSnippet);
      setMode(data.mode ?? "test_only");
      await loadStats();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create the integration.");
    } finally {
      setBusy(false);
    }
  };

  const copySnippet = async () => {
    if (!snippet) return;
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const refreshStats = async () => {
    try {
      setError("");
      await loadStats();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to refresh telemetry.");
    }
  };

  return (
    <main className="min-h-screen bg-[#080b12] text-slate-100">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_15%_5%,rgba(16,185,129,0.12),transparent_38%),radial-gradient(ellipse_at_90%_30%,rgba(59,130,246,0.08),transparent_35%)]" />
      <div className="relative mx-auto max-w-6xl px-5 pb-12 pt-6 sm:px-8">
        <header className="flex items-center justify-between border-b border-white/[0.07] pb-5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-emerald-300 text-slate-950">
              <ShieldCheck size={20} />
            </span>
            <span className="text-lg font-semibold tracking-tight">VeriGate</span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-2 text-sm text-slate-400 transition hover:text-white"
          >
            <ArrowLeft size={15} /> Live widget sandbox
          </Link>
        </header>

        <section className="mx-auto max-w-4xl py-12">
          <div className="mb-8">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-1.5 text-xs text-emerald-200">
              <KeyRound size={13} /> Developer preview
            </p>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Developer portal
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
              Provision domain-bound site keys and inspect anonymous anti-automation aggregates.
              Live secrets are displayed only once when created.
            </p>
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
            <section className="rounded-2xl border border-white/10 bg-[#0e131d] p-5 sm:p-6">
              <div className="mb-5 flex items-center gap-2.5">
                <KeyRound size={17} className="text-sky-300" />
                <h2 className="text-sm font-semibold">
                  {mode === "live_key_admin" ? "Create live integration" : "Test integration"}
                </h2>
              </div>
              <form onSubmit={createTestIntegration} className="space-y-4">
                <label className="block text-xs text-slate-400">
                  Dashboard admin token
                  <input
                    value={adminToken}
                    onChange={(event) => setAdminToken(event.target.value)}
                    type="password"
                    autoComplete="off"
                    placeholder="Required when VERIGATE_ADMIN_TOKEN is configured"
                    className="mt-2 w-full rounded-xl border border-white/10 bg-[#080b12] px-3.5 py-3 text-sm text-white outline-none placeholder:text-slate-600 focus:border-emerald-300/50"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Website domain
                  <input
                    value={domain}
                    onChange={(event) => setDomain(event.target.value)}
                    placeholder="localhost:3000"
                    autoComplete="url"
                    className="mt-2 w-full rounded-xl border border-white/10 bg-[#080b12] px-3.5 py-3 text-sm text-white outline-none placeholder:text-slate-600 focus:border-emerald-300/50"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy || !domain.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy ? <RefreshCw size={15} className="animate-spin" /> : <KeyRound size={15} />}
                  {mode === "live_key_admin" ? "Create live keys" : "Create test integration"}
                </button>
              </form>

              {siteKey && (
                <div className="mt-5 space-y-4 border-t border-white/[0.07] pt-5">
                  <div>
                    <p className="mb-2 text-[10px] uppercase tracking-wider text-slate-500">
                      {mode === "live_key_admin" ? "Live site key" : "Test site key"}
                    </p>
                    <code className="block rounded-lg bg-black/25 px-3 py-2 font-mono text-sm text-emerald-200">
                      {siteKey}
                    </code>
                  </div>
                  {secretKey && (
                    <div>
                      <p className="mb-2 text-[10px] uppercase tracking-wider text-amber-200">
                        Secret key — shown once
                      </p>
                      <code className="block break-all rounded-lg border border-amber-300/15 bg-amber-300/[0.04] px-3 py-2 font-mono text-xs text-amber-100">
                        {secretKey}
                      </code>
                    </div>
                  )}
                  {storageBackend && (
                    <p className="text-[11px] text-slate-400">
                      Key storage:{" "}
                      <span className={storageBackend === "supabase" ? "text-emerald-200" : "text-amber-200"}>
                        {storageBackend === "supabase" ? "Supabase" : "in-memory fallback (not durable)"}
                      </span>
                    </p>
                  )}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">
                        Embed snippet
                      </p>
                      <button
                        type="button"
                        onClick={() => void copySnippet()}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
                      >
                        {copied ? <Check size={13} /> : <Clipboard size={13} />}
                        {copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-xl border border-white/[0.07] bg-[#080b12] p-3 font-mono text-[11px] leading-6 text-slate-300">
                      {snippet}
                    </pre>
                  </div>
                </div>
              )}

              <p className="mt-5 flex items-start gap-2 rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3 text-[11px] leading-5 text-amber-100/80">
                <LockKeyhole size={14} className="mt-0.5 shrink-0" />
                Live provisioning requires <code>VERIGATE_ADMIN_TOKEN</code>. Secret keys are
                stored as SHA-256 hashes and cannot be retrieved after creation. Without admin
                configuration, only the localhost test key is available.
              </p>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#0e131d] p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Activity size={17} className="text-emerald-300" />
                  <h2 className="text-sm font-semibold">Anonymous telemetry</h2>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshStats()}
                  aria-label="Refresh telemetry"
                  className="grid size-8 place-items-center rounded-lg border border-white/10 text-slate-400 transition hover:bg-white/[0.05] hover:text-white"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Attempts" value={String(stats.attempts)} />
                <Stat label="Passed" value={String(stats.passed)} />
                <Stat label="Blocked" value={String(stats.blocked)} />
                <Stat label="Pass rate" value={`${Math.round(stats.passRate * 100)}%`} />
                <Stat label="Paste event rate" value={`${Math.round(stats.pasteRate * 100)}%`} />
                <Stat label="Avg ms / char" value={stats.avgMsPerChar.toFixed(1)} />
              </div>
              <p className="mt-4 text-[11px] leading-5 text-slate-500">
                Aggregates contain no answers, names, IP addresses, or age-likelihood scores.
                {stats.updatedAt ? ` Updated ${new Date(stats.updatedAt).toLocaleString()}.` : " No events recorded yet."}
              </p>
            </section>
          </div>

          {keys.length > 0 && (
            <section className="mt-5 rounded-2xl border border-white/10 bg-[#0e131d] p-5 sm:p-6">
              <h2 className="mb-4 text-sm font-semibold">Provisioned site keys</h2>
              <div className="space-y-2">
                {keys.map((key) => (
                  <div
                    key={key.siteKey}
                    className="flex flex-col gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <code className="font-mono text-xs text-emerald-200">{key.siteKey}</code>
                    <span className="text-xs text-slate-400">{key.domain}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {error && (
            <p role="alert" className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/[0.06] p-3 text-sm text-rose-200">
              {error}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3">
      <p className="text-[10px] text-slate-500">{label}</p>
      <p className="mt-2 font-mono text-sm text-slate-200">{value}</p>
    </div>
  );
}
