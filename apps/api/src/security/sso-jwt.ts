import { createHmac, timingSafeEqual } from "node:crypto";

export interface SsoJwtClaims {
  sub: string;
  uid?: number | string;
  exp?: number;
}

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

function base64UrlEncode(buffer: Buffer): string {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function signSsoJwtForTest(payload: Record<string, unknown>, secret: string): string {
  const header = base64UrlEncode(Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = base64UrlEncode(Buffer.from(JSON.stringify(payload)));
  const sig = base64UrlEncode(createHmac("sha256", secret).update(`${header}.${body}`).digest());
  return `${header}.${body}.${sig}`;
}

export function verifySsoJwt(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): SsoJwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string];
  try {
    const header = JSON.parse(base64UrlDecode(headerSeg).toString("utf8")) as { alg?: string };
    if (header.alg !== "HS256") return null;

    const expectedSig = createHmac("sha256", secret).update(`${headerSeg}.${payloadSeg}`).digest();
    const actualSig = base64UrlDecode(sigSeg);
    if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadSeg).toString("utf8")) as Partial<SsoJwtClaims>;
    if (typeof payload.sub !== "string" || !payload.sub.trim()) return null;
    if (typeof payload.exp === "number" && payload.exp <= nowSeconds) return null;

    return {
      sub: payload.sub.trim(),
      ...(payload.uid !== undefined ? { uid: payload.uid } : {}),
      ...(payload.exp !== undefined ? { exp: payload.exp } : {}),
    };
  } catch {
    return null;
  }
}

export function extractCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}
