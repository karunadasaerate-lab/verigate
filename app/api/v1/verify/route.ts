import { createHash, timingSafeEqual } from "node:crypto";
import { jwtVerify } from "jose";
import { getSiteKeyRecord } from "@/lib/supabase";

const demoSigningSecret = "verigate-local-demo-signing-key-not-for-production";
const consumedTokens = new Map<string, number>();

function configuredOrigins(): string[] {
  return (process.env.VERIGATE_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function allowedOrigin(origin: string): boolean {
  if (configuredOrigins().includes(origin)) return true;
  if (process.env.NODE_ENV === "production") return false;

  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (origin && allowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

function json(body: unknown, status: number, origin: string | null) {
  return Response.json(body, { status, headers: corsHeaders(origin) });
}

function equalSecret(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return (
    actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes)
  );
}

function signingKey(origin: string | null): Uint8Array | null {
  const configuredSecret = process.env.JWT_SECRET?.trim();
  if (configuredSecret && new TextEncoder().encode(configuredSecret).length >= 32) {
    return new TextEncoder().encode(configuredSecret);
  }

  if (origin && process.env.NODE_ENV !== "production") {
    try {
      const { hostname } = new URL(origin);
      if (hostname === "localhost" || hostname === "127.0.0.1") {
        console.warn("Using the local-only VeriGate demo signing key; configure a 32-byte JWT_SECRET.");
        return new TextEncoder().encode(demoSigningSecret);
      }
    } catch {
      return null;
    }
  }

  console.error("VeriGate requires a JWT_SECRET of at least 32 bytes.");
  return null;
}

export async function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !allowedOrigin(origin)) {
    return json({ error: "Origin is not authorized." }, 403, origin);
  }
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigin(origin)) {
    return json({ error: "Origin is not authorized." }, 403, origin);
  }

  let body: { token?: unknown; secretKey?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400, origin);
  }

  if (typeof body.token !== "string" || typeof body.secretKey !== "string") {
    return json({ error: "Token and secret key are required." }, 400, origin);
  }

  const key = signingKey(origin);

  if (!key) {
    return json({ error: "JWT_SECRET is not configured." }, 503, origin);
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(body.token, key, {
      algorithms: ["HS256"],
      issuer: "verigate",
      audience: "host-verification",
    }));
  } catch {
    return json({ error: "Invalid or expired token." }, 401, origin);
  }

  if (
    typeof payload.jti !== "string" ||
    typeof payload.siteKey !== "string" ||
    !/^pk_(test_demo|live_[A-Za-z0-9_-]+)$/.test(payload.siteKey) ||
    typeof payload.siteOrigin !== "string" ||
    payload.basis !== "explicit_18_plus_with_anti_automation" ||
    (origin && payload.siteOrigin !== origin)
  ) {
    return json({ error: "Token claims do not match this site." }, 401, origin);
  }

  if (payload.siteKey === "pk_test_demo") {
    const expectedSecret =
      process.env.VERIGATE_SECRET_KEY?.trim() ||
      (process.env.NODE_ENV !== "production" ? "sk_test_demo" : undefined);
    if (!expectedSecret) {
      return json({ error: "Test verification is not configured." }, 503, origin);
    }
    if (!equalSecret(body.secretKey, expectedSecret)) {
      return json({ error: "Invalid secret key." }, 401, origin);
    }
  } else {
    const siteKey = await getSiteKeyRecord(payload.siteKey);
    let tokenDomain: string;
    try {
      tokenDomain = new URL(payload.siteOrigin).host.toLowerCase();
    } catch {
      return json({ error: "Token claims do not match this site." }, 401, origin);
    }
    if (!siteKey || siteKey.domain.toLowerCase() !== tokenDomain) {
      return json({ error: "Site key is invalid." }, 401, origin);
    }
    const presentedHash = createHash("sha256").update(body.secretKey).digest("hex");
    if (!equalSecret(presentedHash, siteKey.secretKeyHash)) {
      return json({ error: "Invalid secret key." }, 401, origin);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  for (const [jti, expiresAt] of consumedTokens) {
    if (expiresAt <= now) consumedTokens.delete(jti);
  }

  if (consumedTokens.has(payload.jti)) {
    return json({ error: "Token has already been used." }, 409, origin);
  }
  consumedTokens.set(payload.jti, payload.exp ?? now + 600);

  return json(
    {
      valid: true,
      bracket: "18+",
      basis: "explicit_18_plus_with_anti_automation",
      verifiedAt: new Date().toISOString(),
    },
    200,
    origin,
  );
}
