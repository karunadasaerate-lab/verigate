import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import { evaluateResponses, generateAdaptiveChallenge } from "@/lib/ai-gate";
import { recordDistilledEvent, type DistilledSignal } from "@/lib/memory";
import { isDemoOriginAllowed } from "@/lib/origin";
import { getSiteKeyRecord } from "@/lib/supabase";

const demoSigningSecret = "verigate-local-demo-signing-key-not-for-production";

function parseSiteOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function getRequestOrigin(request: Request, requestedSiteOrigin?: string): string | null {
  if (requestedSiteOrigin) return parseSiteOrigin(requestedSiteOrigin);

  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");

  try {
    const origin = originHeader ? parseSiteOrigin(originHeader) : null;
    const refererOrigin = refererHeader ? parseSiteOrigin(refererHeader) : null;

    if ((originHeader && !origin) || (refererHeader && !refererOrigin)) return null;
    if (origin && refererOrigin && origin !== refererOrigin) return null;

    return origin ?? refererOrigin;
  } catch {
    return null;
  }
}

async function isAllowedOrigin(
  origin: string,
  siteKey: string,
  serverOrigin: string,
): Promise<boolean> {
  const configuredOrigins = (process.env.VERIGATE_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (siteKey === "pk_test_demo") {
    if (configuredOrigins.includes(origin)) return true;
    return isDemoOriginAllowed(origin, serverOrigin);
  }

  if (!siteKey.startsWith("pk_live_")) return false;
  const record = await getSiteKeyRecord(siteKey);
  if (!record) return false;

  try {
    return new URL(origin).host.toLowerCase() === record.domain.toLowerCase();
  } catch {
    return false;
  }
}

function validSiteKey(siteKey: string | null): siteKey is string {
  return siteKey === "pk_test_demo" || Boolean(siteKey?.match(/^pk_live_[A-Za-z0-9_-]+$/));
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function signingKey(siteKey: string, origin: string): Uint8Array | null {
  const configuredSecret = process.env.JWT_SECRET?.trim();
  if (configuredSecret && new TextEncoder().encode(configuredSecret).length >= 32) {
    return new TextEncoder().encode(configuredSecret);
  }

  let isLocalOrigin = false;
  try {
    const { hostname } = new URL(origin);
    isLocalOrigin = hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return null;
  }

  if (
    process.env.NODE_ENV !== "production" &&
    siteKey === "pk_test_demo" &&
    isLocalOrigin
  ) {
    console.warn("Using the local-only VeriGate demo signing key; configure a 32-byte JWT_SECRET.");
    return new TextEncoder().encode(demoSigningSecret);
  }

  console.error("VeriGate requires a JWT_SECRET of at least 32 bytes.");
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const serverOrigin = url.origin;
  const siteKey = url.searchParams.get("siteKey");
  const attempt = Number(url.searchParams.get("attempt") ?? "1");
  const origin = getRequestOrigin(request, url.searchParams.get("siteOrigin") ?? undefined);

  if (!validSiteKey(siteKey)) return json({ error: "Invalid site key." }, 400);
  if (!origin || !(await isAllowedOrigin(origin, siteKey, serverOrigin))) {
    return json({ error: "Origin is not authorized for this site key." }, 403);
  }
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 100) {
    return json({ error: "Invalid attempt." }, 400);
  }

  const key = signingKey(siteKey, origin);
  if (!key) {
    return json({ error: "JWT_SECRET must be at least 32 bytes." }, 503);
  }

  const previousQuestions = url.searchParams
    .getAll("previousQuestion")
    .slice(-12)
    .map((question) => question.slice(0, 200));
  const questions = await generateAdaptiveChallenge(attempt, previousQuestions);
  const challengeToken = await new SignJWT({
    siteKey,
    siteOrigin: origin,
    attempt,
    questions,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("verigate")
    .setAudience("gate-challenge")
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);

  return json({
    challengeToken,
    questions,
    attempt,
    basis: "disclosed_anti_automation",
    aiReviewEnabled: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}

export async function POST(request: Request) {
  let body: {
    siteKey?: unknown;
    attempt?: unknown;
    questions?: unknown;
    answers?: unknown;
    telemetry?: unknown;
    siteOrigin?: unknown;
    isAdult?: unknown;
    challengeToken?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const siteKey = typeof body.siteKey === "string" ? body.siteKey : null;
  const attempt = typeof body.attempt === "number" ? body.attempt : NaN;
  const questions = Array.isArray(body.questions)
    ? body.questions.filter((value): value is string => typeof value === "string")
    : [];
  const answers = Array.isArray(body.answers)
    ? body.answers.filter((value): value is string => typeof value === "string")
    : [];
  const challengeToken =
    typeof body.challengeToken === "string" ? body.challengeToken : "";
  const telemetryValue =
    typeof body.telemetry === "object" && body.telemetry !== null
      ? (body.telemetry as Record<string, unknown>)
      : {};
  const telemetry = {
    pasteCount:
      typeof telemetryValue.pasteCount === "number"
        ? telemetryValue.pasteCount
        : Number.NaN,
    typingDurationsMs: Array.isArray(telemetryValue.typingDurationsMs)
      ? telemetryValue.typingDurationsMs.filter(
          (value): value is number => typeof value === "number",
        )
      : [],
  };
  const requestedSiteOrigin =
    typeof body.siteOrigin === "string" ? body.siteOrigin : undefined;
  const origin = getRequestOrigin(request, requestedSiteOrigin);
  const serverOrigin = new URL(request.url).origin;

  if (!validSiteKey(siteKey)) return json({ error: "Invalid site key." }, 400);
  if (!origin || !(await isAllowedOrigin(origin, siteKey, serverOrigin))) {
    return json({ error: "Origin is not authorized for this site key." }, 403);
  }
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 100) {
    return json({ error: "Invalid attempt." }, 400);
  }

  const key = signingKey(siteKey, origin);
  if (!key) {
    return json({ error: "JWT_SECRET must be at least 32 bytes." }, 503);
  }

  if (!challengeToken) {
    return json({ error: "Challenge expired or is invalid." }, 400);
  }
  let challengePayload: JWTPayload;
  try {
    ({ payload: challengePayload } = await jwtVerify(challengeToken, key, {
      algorithms: ["HS256"],
      issuer: "verigate",
      audience: "gate-challenge",
    }));
  } catch {
    return json({ error: "Challenge expired or is invalid." }, 400);
  }
  if (
    challengePayload.siteKey !== siteKey ||
    challengePayload.siteOrigin !== origin ||
    challengePayload.attempt !== attempt ||
    !Array.isArray(challengePayload.questions) ||
    !challengePayload.questions.every((question) => typeof question === "string") ||
    JSON.stringify(challengePayload.questions) !== JSON.stringify(questions)
  ) {
    return json({ error: "Challenge expired or is invalid." }, 400);
  }

  const result = await evaluateResponses({
    questions,
    answers,
    telemetry,
    isAdult: body.isAdult === true,
  });
  const totalCharacters = answers.reduce((total, answer) => total + answer.length, 0);
  const totalTypingDuration = telemetry.typingDurationsMs.reduce(
    (total, duration) => total + duration,
    0,
  );
  const avgMsPerChar =
    totalCharacters > 0 ? totalTypingDuration / totalCharacters : 0;
  const distilledSignal: DistilledSignal =
    telemetry.pasteCount > 0
      ? "paste_detected"
      : avgMsPerChar > 0 && avgMsPerChar < 20
        ? "rapid_submission"
        : result.verified
          ? "relevance_pass"
          : "relevance_block";

  try {
    const storage = await recordDistilledEvent({
      attempt,
      avgMsPerChar,
      pasteCount: telemetry.pasteCount,
      confidence: result.confidence,
      passed: result.verified,
      distilledSignal,
    });
    console.log(
      `[VeriGate] /api/gate telemetry: ${storage === "supabase" ? "Supabase connected" : "memory fallback"}.`,
    );
  } catch (error) {
    console.error("Could not save anonymous anti-automation telemetry.", error);
    console.log("[VeriGate] /api/gate telemetry: memory fallback.");
  }

  if (!result.verified || result.confidence < 0.72) {
    return json({
      status: "cooldown",
      retryAfter: attempt === 1 ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000,
    });
  }

  const token = await new SignJWT({
    siteKey,
    siteOrigin: origin,
    basis: "explicit_18_plus_with_anti_automation",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("verigate")
    .setAudience("host-verification")
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(key);

  return json({ status: "approved", token });
}
