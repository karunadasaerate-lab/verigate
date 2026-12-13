import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  insertGateTelemetry,
  readGateTelemetry,
  type GateTelemetryRecord,
} from "@/lib/supabase";

export type DistilledSignal =
  | "paste_detected"
  | "rapid_submission"
  | "relevance_pass"
  | "relevance_block";

export type DistilledEvent = {
  attempt: number;
  avgMsPerChar: number;
  pasteCount: number;
  confidence: number;
  passed: boolean;
  distilledSignal: DistilledSignal;
};

type LocalRow =
  | { recordType: "event"; event: GateTelemetryRecord }
  | { recordType: "context"; summary: string; createdAt: string };

type LocalCache = { rows: LocalRow[] };

type DistilledIntelligence = {
  summary: string;
  worldContextSummary: string;
  totalEvents: number;
  passedEvents: number;
  pasteRate: number;
  avgMsPerChar: number;
  updatedAt: string | null;
};

const localCachePath = join(process.cwd(), ".next", "verigate-memory.json");
const maxLocalRows = 250;
const validDistilledSignals: readonly string[] = [
  "paste_detected",
  "rapid_submission",
  "relevance_pass",
  "relevance_block",
];
const defaultWorldContext =
  "Age-segmented world context is disabled. Challenge prompts remain general and age-neutral.";
let localCache: LocalCache | null = null;
let localWriteQueue: Promise<void> = Promise.resolve();

function isLocalRow(value: unknown): value is LocalRow {
  if (typeof value !== "object" || value === null || !("recordType" in value)) {
    return false;
  }
  const row = value as {
    recordType?: unknown;
    event?: unknown;
    summary?: unknown;
    createdAt?: unknown;
  };
  if (row.recordType === "event" && typeof row.event === "object" && row.event !== null) {
    const event = row.event as Partial<GateTelemetryRecord>;
    return (
      Number.isFinite(event.attempt) &&
      Number.isFinite(event.avgMsPerChar) &&
      Number.isFinite(event.pasteCount) &&
      Number.isFinite(event.confidence) &&
      typeof event.passed === "boolean" &&
      validDistilledSignals.includes(event.distilledSignal ?? "") &&
      typeof event.createdAt === "string"
    );
  }
  return (
    row.recordType === "context" &&
    typeof row.summary === "string" &&
    typeof row.createdAt === "string"
  );
}

async function readLocalCache(): Promise<LocalCache> {
  if (localCache) return localCache;

  try {
    const saved = JSON.parse(await readFile(localCachePath, "utf8")) as unknown;
    if (typeof saved === "object" && saved !== null && "rows" in saved) {
      const rows = (saved as { rows?: unknown }).rows;
      if (Array.isArray(rows)) {
        localCache = { rows: rows.filter(isLocalRow).slice(-maxLocalRows) };
        return localCache;
      }
    }
    console.warn("VeriGate local memory cache was invalid; starting a fresh cache.");
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined;
    if (code !== "ENOENT") {
      console.warn("Unable to read the VeriGate local memory cache.");
    }
  }

  localCache = { rows: [] };
  return localCache;
}

async function appendLocalRow(row: LocalRow): Promise<void> {
  const write = localWriteQueue.then(async () => {
    const cache = await readLocalCache();
    localCache = { rows: [...cache.rows, row].slice(-maxLocalRows) };
    await mkdir(dirname(localCachePath), { recursive: true });
    const tempPath = `${localCachePath}.${randomUUID()}.tmp`;
    await writeFile(tempPath, JSON.stringify(localCache), "utf8");
    await rename(tempPath, localCachePath);
  });

  localWriteQueue = write.catch((error: unknown) => {
    console.error("Unable to persist the VeriGate local memory cache.", error);
  });
  await write;
}

function sanitizeEvent(event: DistilledEvent): GateTelemetryRecord {
  const avgMsPerChar = Number.isFinite(event.avgMsPerChar)
    ? Math.max(0, Math.min(10000, event.avgMsPerChar))
    : 0;
  const pasteCount = Number.isFinite(event.pasteCount)
    ? Math.max(0, Math.min(100, Math.floor(event.pasteCount)))
    : 0;

  return {
    attempt: Math.max(1, Math.min(100, Math.floor(event.attempt))),
    avgMsPerChar,
    pasteCount,
    confidence: Number.isFinite(event.confidence)
      ? Math.max(0, Math.min(1, event.confidence))
      : 0,
    passed: event.passed,
    distilledSignal: event.distilledSignal,
    createdAt: new Date().toISOString(),
  };
}

export async function recordDistilledEvent(
  event: DistilledEvent,
): Promise<"supabase" | "memory"> {
  const record = sanitizeEvent(event);
  const savedToSupabase = await insertGateTelemetry(record);
  await appendLocalRow({ recordType: "event", event: record });
  return savedToSupabase ? "supabase" : "memory";
}

export async function recordWorldContextSummary(summary: string): Promise<void> {
  await appendLocalRow({
    recordType: "context",
    summary: summary.slice(0, 500),
    createdAt: new Date().toISOString(),
  });
}

export async function getDistilledIntelligence(): Promise<DistilledIntelligence> {
  const cache = await readLocalCache();
  const localEvents = cache.rows
    .filter((row): row is Extract<LocalRow, { recordType: "event" }> =>
      row.recordType === "event",
    )
    .map((row) => row.event);

  let storedEvents: GateTelemetryRecord[] = [];
  try {
    storedEvents = await readGateTelemetry();
  } catch {
    console.warn("Could not read gate telemetry; using the local memory cache.");
  }

  const uniqueEvents = new Map<string, GateTelemetryRecord>();
  for (const event of [...localEvents, ...storedEvents]) {
    const identity = [
      event.createdAt,
      event.attempt,
      event.avgMsPerChar,
      event.pasteCount,
      event.passed,
    ].join(":");
    uniqueEvents.set(identity, event);
  }
  const events = [...uniqueEvents.values()]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, maxLocalRows);
  const passedEvents = events.filter((event) => event.passed).length;
  const pasteEvents = events.filter((event) => event.pasteCount > 0).length;
  const avgMsPerChar =
    events.length > 0
      ? events.reduce((total, event) => total + event.avgMsPerChar, 0) / events.length
      : 0;
  const latestContext = [...cache.rows]
    .reverse()
    .find((row): row is Extract<LocalRow, { recordType: "context" }> =>
      row.recordType === "context",
    );
  const pasteRate = events.length > 0 ? pasteEvents / events.length : 0;
  const updatedAt = events[0]?.createdAt ?? latestContext?.createdAt ?? null;

  return {
    summary:
      `Anonymous anti-automation aggregate: ${events.length} attempts, ` +
      `${passedEvents} passed, ${Math.round(pasteRate * 100)}% included paste events, ` +
      `average ${avgMsPerChar.toFixed(1)} ms per character. Do not infer age from these metrics.`,
    worldContextSummary: latestContext?.summary ?? defaultWorldContext,
    totalEvents: events.length,
    passedEvents,
    pasteRate,
    avgMsPerChar,
    updatedAt,
  };
}
