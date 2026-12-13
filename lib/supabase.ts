import "server-only";

import {
  createClient,
  type SupabaseClient as SupabaseClientType,
} from "@supabase/supabase-js";
import type { DistilledEvent } from "@/lib/memory";

export type SiteKeyRecord = {
  siteKey: string;
  domain: string;
  secretKeyHash: string;
  createdAt: string;
};

export type GateTelemetryRecord = DistilledEvent & {
  createdAt: string;
};

type SupabaseRow = {
  id?: number | string;
  site_key?: string;
  domain?: string;
  secret_key?: string;
  created_at?: string;
  attempt?: number;
  avg_ms_per_char?: number;
  paste_count?: number;
  confidence?: number;
  passed?: boolean;
  distilled_signal?: DistilledEvent["distilledSignal"];
};

type VeriGateDatabase = {
  public: {
    Tables: {
      gate_telemetry: {
        Row: {
          id: number;
          attempt: number;
          avg_ms_per_char: number;
          paste_count: number;
          confidence: number;
          passed: boolean;
          distilled_signal: DistilledEvent["distilledSignal"];
          created_at: string;
        };
        Insert: {
          id?: number;
          attempt: number;
          avg_ms_per_char: number;
          paste_count: number;
          confidence: number;
          passed: boolean;
          distilled_signal: DistilledEvent["distilledSignal"];
          created_at: string;
        };
        Update: Partial<{
          attempt: number;
          avg_ms_per_char: number;
          paste_count: number;
          confidence: number;
          passed: boolean;
          distilled_signal: DistilledEvent["distilledSignal"];
          created_at: string;
        }>;
        Relationships: [];
      };
      site_keys: {
        Row: {
          id: number;
          domain: string;
          site_key: string;
          secret_key: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          domain: string;
          site_key: string;
          secret_key: string;
          created_at: string;
        };
        Update: Partial<{
          domain: string;
          site_key: string;
          secret_key: string;
          created_at: string;
        }>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type SupabaseClient = SupabaseClientType<VeriGateDatabase>;

type MemoryStore = {
  siteKeys: Map<string, SiteKeyRecord>;
  telemetry: GateTelemetryRecord[];
};

type GlobalWithVeriGate = typeof globalThis & {
  __verigateStore?: MemoryStore;
  __verigateSupabaseClient?: SupabaseClient;
};

const globalState = globalThis as GlobalWithVeriGate;

function memoryStore(): MemoryStore {
  if (!globalState.__verigateStore) {
    globalState.__verigateStore = { siteKeys: new Map(), telemetry: [] };
  }
  return globalState.__verigateStore;
}

function fetchForApiKey(serviceRoleKey: string): typeof fetch {
  if (!serviceRoleKey.startsWith("sb_secret_")) return fetch;

  return (input, init) => {
    const requestHeaders = new Headers(
      input instanceof Request ? input.headers : undefined,
    );
    new Headers(init?.headers).forEach((value, name) => {
      requestHeaders.set(name, value);
    });
    requestHeaders.delete("Authorization");
    return fetch(input, { ...init, headers: requestHeaders });
  };
}

function getSupabaseClient(): SupabaseClient | null {
  if (globalState.__verigateSupabaseClient) {
    return globalState.__verigateSupabaseClient;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;

  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost") {
      throw new Error("Supabase URL must use HTTPS.");
    }

    const client = createClient<VeriGateDatabase>(parsedUrl.origin, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
      global: { fetch: fetchForApiKey(serviceRoleKey) },
    });
    globalState.__verigateSupabaseClient = client;
    return client;
  } catch (error) {
    console.error("Could not initialize the Supabase client; using memory fallback.", error);
    return null;
  }
}

function rememberTelemetry(record: GateTelemetryRecord) {
  const records = memoryStore().telemetry;
  records.unshift(record);
  if (records.length > 500) records.length = 500;
}

function mapTelemetryRow(row: SupabaseRow): GateTelemetryRecord | null {
  if (
    typeof row.attempt !== "number" ||
    typeof row.avg_ms_per_char !== "number" ||
    typeof row.paste_count !== "number" ||
    typeof row.confidence !== "number" ||
    typeof row.passed !== "boolean" ||
    typeof row.distilled_signal !== "string" ||
    typeof row.created_at !== "string"
  ) {
    return null;
  }
  return {
    attempt: row.attempt,
    avgMsPerChar: row.avg_ms_per_char,
    pasteCount: row.paste_count,
    confidence: row.confidence,
    passed: row.passed,
    distilledSignal: row.distilled_signal,
    createdAt: row.created_at,
  };
}

export async function insertGateTelemetry(
  record: GateTelemetryRecord,
): Promise<boolean> {
  rememberTelemetry(record);
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client
      .from("gate_telemetry")
      .insert({
        attempt: record.attempt,
        avg_ms_per_char: record.avgMsPerChar,
        paste_count: record.pasteCount,
        confidence: record.confidence,
        passed: record.passed,
        distilled_signal: record.distilledSignal,
        created_at: record.createdAt,
      })
      .abortSignal(AbortSignal.timeout(3000));

    if (error) throw error;
    return true;
  } catch (error) {
    console.error("Supabase insert failed for gate_telemetry; falling back to memory.", error);
    return false;
  }
}

export async function readGateTelemetry(limit = 250): Promise<GateTelemetryRecord[]> {
  const client = getSupabaseClient();
  if (!client) return memoryStore().telemetry.slice(0, limit);

  try {
    const { data, error } = await client
      .from("gate_telemetry")
      .select("attempt,avg_ms_per_char,paste_count,confidence,passed,distilled_signal,created_at")
      .order("created_at", { ascending: false })
      .limit(Math.max(1, Math.min(500, limit)))
      .abortSignal(AbortSignal.timeout(3000));

    if (error) throw error;
    return (data as SupabaseRow[])
      .map(mapTelemetryRow)
      .filter((row): row is GateTelemetryRecord => row !== null);
  } catch (error) {
    console.warn("Could not read gate_telemetry; using memory fallback.", error);
    return memoryStore().telemetry.slice(0, limit);
  }
}

function mapSiteKeyRow(row: SupabaseRow): SiteKeyRecord | null {
  if (
    typeof row.site_key !== "string" ||
    typeof row.domain !== "string" ||
    typeof row.secret_key !== "string" ||
    typeof row.created_at !== "string"
  ) {
    return null;
  }
  return {
    siteKey: row.site_key,
    domain: row.domain,
    secretKeyHash: row.secret_key,
    createdAt: row.created_at,
  };
}

export async function createSiteKeyRecord(
  record: SiteKeyRecord,
): Promise<"supabase" | "memory"> {
  memoryStore().siteKeys.set(record.siteKey, record);
  const client = getSupabaseClient();
  if (!client) return "memory";

  try {
    const { error } = await client
      .from("site_keys")
      .insert({
        site_key: record.siteKey,
        domain: record.domain,
        secret_key: record.secretKeyHash,
        created_at: record.createdAt,
      })
      .abortSignal(AbortSignal.timeout(3000));

    if (error) throw error;
    return "supabase";
  } catch (error) {
    console.error("Supabase insert failed for site_keys; falling back to memory.", error);
    return "memory";
  }
}

export async function getSiteKeyRecord(siteKey: string): Promise<SiteKeyRecord | null> {
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from("site_keys")
        .select("id,domain,site_key,secret_key,created_at")
        .eq("site_key", siteKey)
        .limit(1)
        .abortSignal(AbortSignal.timeout(3000));

      if (error) throw error;
      const record = (data as SupabaseRow[])
        .map(mapSiteKeyRow)
        .find((value): value is SiteKeyRecord => value !== null);
      if (record) {
        memoryStore().siteKeys.set(record.siteKey, record);
        return record;
      }
      return null;
    } catch (error) {
      console.warn("Could not read site_keys; using memory fallback.", error);
    }
  }

  return memoryStore().siteKeys.get(siteKey) ?? null;
}

export async function listSiteKeyRecords(): Promise<SiteKeyRecord[]> {
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from("site_keys")
        .select("id,domain,site_key,secret_key,created_at")
        .order("created_at", { ascending: false })
        .limit(100)
        .abortSignal(AbortSignal.timeout(3000));

      if (error) throw error;
      const records = (data as SupabaseRow[])
        .map(mapSiteKeyRow)
        .filter((record): record is SiteKeyRecord => record !== null);
      for (const record of records) {
        memoryStore().siteKeys.set(record.siteKey, record);
      }
      return records;
    } catch (error) {
      console.warn("Could not list site_keys; using memory fallback.", error);
    }
  }

  return [...memoryStore().siteKeys.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}
