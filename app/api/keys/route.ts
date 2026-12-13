import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDistilledIntelligence } from "@/lib/memory";
import {
  createSiteKeyRecord,
  listSiteKeyRecords,
} from "@/lib/supabase";

const demoSiteKey = "pk_test_demo";

function isAdminRequest(request: Request, configuredToken: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix)) return false;

  const presented = Buffer.from(authorization.slice(prefix.length));
  const expected = Buffer.from(configuredToken);
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

function normalizeDomain(value: unknown, allowPublicDomains: boolean): string | null {
  if (typeof value !== "string" || value.trim().length > 260) return null;
  const input = value.trim();
  if (!input) return null;

  try {
    const url = new URL(input.includes("://") ? input : `https://${input}`);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      (!isLocal && (!allowPublicDomains || !url.hostname.includes(".") || url.protocol !== "https:"))
    ) {
      return null;
    }

    return url.host.toLowerCase();
  } catch {
    return null;
  }
}

function embedSnippet(siteKey: string, request: Request): string {
  const widgetUrl =
    process.env.VERIGATE_WIDGET_URL?.trim() || new URL(request.url).origin;
  return (
    `<div id="verigate-widget" data-sitekey="${siteKey}"></div>\n` +
    `<script src="${widgetUrl}/gate.js"></script>`
  );
}

function statsResponse(intelligence: Awaited<ReturnType<typeof getDistilledIntelligence>>) {
  return {
    attempts: intelligence.totalEvents,
    passed: intelligence.passedEvents,
    blocked: intelligence.totalEvents - intelligence.passedEvents,
    passRate:
      intelligence.totalEvents > 0
        ? intelligence.passedEvents / intelligence.totalEvents
        : 0,
    pasteRate: intelligence.pasteRate,
    avgMsPerChar: intelligence.avgMsPerChar,
    updatedAt: intelligence.updatedAt,
  };
}

export async function GET(request: Request) {
  const adminToken = process.env.VERIGATE_ADMIN_TOKEN?.trim();
  if (process.env.NODE_ENV === "production" && !adminToken) {
    return Response.json(
      { error: "Live key management is disabled until VERIGATE_ADMIN_TOKEN is configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (adminToken && !isAdminRequest(request, adminToken)) {
    return Response.json(
      { error: "A valid dashboard admin token is required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [intelligence, records] = await Promise.all([
    getDistilledIntelligence(),
    adminToken ? listSiteKeyRecords() : Promise.resolve([]),
  ]);
  return Response.json(
    {
      mode: adminToken ? "live_key_admin" : "test_only",
      adminRequired: Boolean(adminToken),
      siteKey: demoSiteKey,
      liveKeyProvisioning: Boolean(adminToken),
      keys: records.map(({ siteKey, domain, createdAt }) => ({
        siteKey,
        domain,
        createdAt,
      })),
      stats: statsResponse(intelligence),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  let body: { domain?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const adminToken = process.env.VERIGATE_ADMIN_TOKEN?.trim();
  if (adminToken && !isAdminRequest(request, adminToken)) {
    return Response.json({ error: "A valid dashboard admin token is required." }, { status: 401 });
  }
  if (process.env.NODE_ENV === "production" && !adminToken) {
    return Response.json(
      { error: "Live key management is disabled until VERIGATE_ADMIN_TOKEN is configured." },
      { status: 503 },
    );
  }

  const domain = normalizeDomain(body.domain, Boolean(adminToken));
  if (!domain) {
    return Response.json(
      {
        error: adminToken
          ? "Enter a valid HTTPS domain or localhost address."
          : "The unauthenticated preview accepts localhost only. Configure VERIGATE_ADMIN_TOKEN for live domains.",
      },
      { status: 400 },
    );
  }

  if (!adminToken) {
    return Response.json(
      {
        mode: "test_only",
        domain,
        siteKey: demoSiteKey,
        secretKey: null,
        liveKeyProvisioning: false,
        embedSnippet: embedSnippet(demoSiteKey, request),
        message: "Local preview only; no secret key is issued.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (new TextEncoder().encode(process.env.JWT_SECRET?.trim() ?? "").length < 32) {
    return Response.json(
      { error: "Live key provisioning requires a JWT_SECRET of at least 32 bytes." },
      { status: 503 },
    );
  }

  const siteKey = `pk_live_${randomBytes(24).toString("base64url")}`;
  const secretKey = `sk_live_${randomBytes(32).toString("base64url")}`;
  const storage = await createSiteKeyRecord({
    siteKey,
    domain,
    secretKeyHash: createHash("sha256").update(secretKey).digest("hex"),
    createdAt: new Date().toISOString(),
  });

  return Response.json(
    {
      mode: "live_key_admin",
      domain,
      siteKey,
      secretKey,
      liveKeyProvisioning: true,
      storage,
      embedSnippet: embedSnippet(siteKey, request),
      message: "Copy the secret key now; it cannot be retrieved again.",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
