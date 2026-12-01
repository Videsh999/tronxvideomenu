import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless, tamper-proof token for the public /bill/[token] page.
 *
 * - HMAC-SHA256 (domain-separated from session cookies) over a compact JSON payload.
 * - Payload only binds ONE order (kind "o") or ONE master bill (kind "b") in ONE restaurant,
 *   so a token can never reveal any other order.
 * - Expires (default 180 days) so old links stop working.
 */
export type ReceiptTokenKind = "o" | "b";
export type ReceiptTokenPayload = { v: 1; k: ReceiptTokenKind; r: string; i: string; iat: number; exp: number };

export const RECEIPT_TOKEN_TTL_SECONDS = 180 * 24 * 60 * 60;

function secretKey(): Buffer {
  const secret = process.env.RECEIPT_SIGNING_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error("Receipt signing is not configured (AUTH_SECRET missing).");
  return createHash("sha256").update(`tronx-receipt:v1:${secret}`).digest();
}

function b64u(buffer: Buffer): string {
  return buffer.toString("base64url");
}

function sign(payloadPart: string, key = secretKey()): string {
  return b64u(createHmac("sha256", key).update(payloadPart).digest().subarray(0, 18));
}

export function createReceiptToken(
  input: { kind: ReceiptTokenKind; restaurantId: string; id: string },
  options: { now?: number; ttlSeconds?: number; key?: Buffer } = {},
): string {
  const iat = Math.floor((options.now ?? Date.now()) / 1000);
  const payload: ReceiptTokenPayload = { v: 1, k: input.kind, r: input.restaurantId, i: input.id, iat, exp: iat + (options.ttlSeconds ?? RECEIPT_TOKEN_TTL_SECONDS) };
  const part = b64u(Buffer.from(JSON.stringify(payload), "utf8"));
  return `${part}.${sign(part, options.key)}`;
}

export function verifyReceiptToken(token: string | undefined | null, options: { now?: number; key?: Buffer } = {}): ReceiptTokenPayload | null {
  if (!token || token.length > 600) return null;
  const [part, signature, ...rest] = token.split(".");
  if (!part || !signature || rest.length) return null;
  let expected: string;
  try {
    expected = sign(part, options.key);
  } catch {
    return null;
  }
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as ReceiptTokenPayload;
    if (payload.v !== 1 || (payload.k !== "o" && payload.k !== "b") || !payload.r || !payload.i) return null;
    if (payload.exp <= Math.floor((options.now ?? Date.now()) / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
