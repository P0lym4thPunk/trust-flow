import crypto from "crypto";
import { AppError } from "../types/backend.types.js";

export interface JwkKey extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
  kty: string;
}

export interface JwtClaims {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
  [key: string]: unknown;
}

export type FetchLike = typeof fetch;

interface CachedJwks {
  keys: JwkKey[];
  fetchedAt: number;
}

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}

function getWebCryptoAlg(alg: string): {
  importParams: RsaHashedImportParams | EcKeyImportParams;
  verifyParams: AlgorithmIdentifier | EcdsaParams;
} {
  switch (alg) {
    case "RS256":
      return {
        importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        verifyParams: "RSASSA-PKCS1-v1_5",
      };
    case "RS384":
      return {
        importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-384" },
        verifyParams: "RSASSA-PKCS1-v1_5",
      };
    case "RS512":
      return {
        importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" },
        verifyParams: "RSASSA-PKCS1-v1_5",
      };
    case "ES256":
      return {
        importParams: { name: "ECDSA", namedCurve: "P-256" },
        verifyParams: { name: "ECDSA", hash: "SHA-256" },
      };
    case "ES384":
      return {
        importParams: { name: "ECDSA", namedCurve: "P-384" },
        verifyParams: { name: "ECDSA", hash: "SHA-384" },
      };
    default:
      throw new AppError(401, "UNSUPPORTED_JWT_ALG", `Unsupported JWT signing algorithm: ${alg}`);
  }
}

function pemToSpkiDer(pem: string): Uint8Array {
  if (/-----BEGIN PUBLIC KEY-----/i.test(pem)) {
    const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    const raw = Buffer.from(b64, "base64");
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  const exported = crypto.createPublicKey(pem).export({ type: "spki", format: "der" });
  const buf = Buffer.isBuffer(exported) ? exported : Buffer.from(exported);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export class JwtVerifierService {
  private readonly jwksCache = new Map<string, CachedJwks>();
  private readonly fetchFn: FetchLike;

  constructor(fetchFn: FetchLike = globalThis.fetch) {
    this.fetchFn = fetchFn;
  }

  private async fetchJwks(jwksUrl: string, forceRefresh = false): Promise<JwkKey[]> {
    const cached = this.jwksCache.get(jwksUrl);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
      return cached.keys;
    }

    let res: Response;
    try {
      res = await this.fetchFn(jwksUrl, { method: "GET" });
    } catch (err: any) {
      throw new AppError(502, "JWKS_FETCH_FAILED", `Unable to fetch signing keys: ${err?.message || "network error"}`);
    }

    if (!res.ok) {
      throw new AppError(502, "JWKS_FETCH_FAILED", `Signing key endpoint returned status ${res.status}`);
    }

    const body = (await res.json()) as { keys?: JwkKey[] };
    if (!body || !Array.isArray(body.keys) || body.keys.length === 0) {
      throw new AppError(502, "JWKS_INVALID", "Signing key endpoint returned no keys.");
    }

    this.jwksCache.set(jwksUrl, { keys: body.keys, fetchedAt: Date.now() });
    return body.keys;
  }

  public async verifyJwt(
    token: string,
    options: {
      expectedIssuers: string[];
      expectedAudience: string;
      jwksUrl?: string;
      verificationKeyPem?: string;
      clockSkewSeconds?: number;
    }
  ): Promise<JwtClaims> {
    if (!token || typeof token !== "string") {
      throw new AppError(401, "INVALID_TOKEN", "Authorization token is required.");
    }

    const parts = token.trim().split(".");
    if (parts.length !== 3) {
      throw new AppError(401, "INVALID_TOKEN", "Malformed JWT token.");
    }

    const [encodedHeader, encodedPayload, encodedSig] = parts;

    let header: { alg?: string; kid?: string; typ?: string };
    let claims: JwtClaims;
    try {
      header = JSON.parse(base64UrlDecode(encodedHeader).toString("utf-8"));
      claims = JSON.parse(base64UrlDecode(encodedPayload).toString("utf-8"));
    } catch {
      throw new AppError(401, "INVALID_TOKEN", "Unable to parse JWT header or payload.");
    }

    if (!header.alg) {
      throw new AppError(401, "INVALID_TOKEN", "JWT header missing algorithm.");
    }

    const { importParams, verifyParams } = getWebCryptoAlg(header.alg);
    const signingInput = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
    const signatureBytes = base64UrlDecode(encodedSig);
    const subtle = globalThis.crypto.subtle;

    let verified = false;

    if (options.verificationKeyPem) {
      try {
        const spkiDer = pemToSpkiDer(options.verificationKeyPem);
        const publicKey = await subtle.importKey(
          "spki",
          toArrayBuffer(spkiDer),
          importParams,
          false,
          ["verify"]
        );
        verified = await subtle.verify(
          verifyParams,
          publicKey,
          toArrayBuffer(signatureBytes),
          toArrayBuffer(signingInput)
        );
      } catch {
        verified = false;
      }
    } else if (options.jwksUrl) {
      let keys = await this.fetchJwks(options.jwksUrl, false);
      let candidate = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];

      if (!candidate && header.kid) {
        keys = await this.fetchJwks(options.jwksUrl, true);
        candidate = keys.find((k) => k.kid === header.kid);
      }

      if (!candidate) {
        throw new AppError(401, "UNKNOWN_KEY_ID", "No matching signing key found for token.");
      }

      try {
        const publicKey = await subtle.importKey(
          "jwk",
          candidate as JsonWebKey,
          importParams,
          false,
          ["verify"]
        );
        verified = await subtle.verify(
          verifyParams,
          publicKey,
          toArrayBuffer(signatureBytes),
          toArrayBuffer(signingInput)
        );
      } catch {
        verified = false;
      }
    } else {
      throw new AppError(503, "VERIFIER_UNCONFIGURED", "No JWT verification key or JWKS URL configured.");
    }

    if (!verified) {
      throw new AppError(401, "INVALID_SIGNATURE", "JWT cryptographic signature verification failed.");
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const skew = options.clockSkewSeconds ?? 30;

    if (typeof claims.exp !== "number" || claims.exp + skew < nowSec) {
      throw new AppError(401, "TOKEN_EXPIRED", "Authentication token has expired.");
    }
    if (typeof claims.nbf === "number" && claims.nbf - skew > nowSec) {
      throw new AppError(401, "TOKEN_NOT_ACTIVE", "Authentication token is not valid yet.");
    }

    if (!claims.iss || !options.expectedIssuers.includes(claims.iss)) {
      throw new AppError(401, "INVALID_ISSUER", "Token issuer mismatch.");
    }

    const audMatch = Array.isArray(claims.aud)
      ? claims.aud.includes(options.expectedAudience)
      : claims.aud === options.expectedAudience;
    if (!audMatch) {
      throw new AppError(401, "INVALID_AUDIENCE", "Token audience mismatch.");
    }

    return claims;
  }

  public async verifyPrivyAccessToken(
    accessToken: string,
    config: { appId: string; verificationKeyPem?: string | null }
  ): Promise<{
    sub: string;
    claims: JwtClaims;
  }> {
    const claims = await this.verifyJwt(accessToken, {
      expectedIssuers: ["privy.io"],
      expectedAudience: config.appId,
      verificationKeyPem: config.verificationKeyPem || undefined,
      jwksUrl: config.verificationKeyPem
        ? undefined
        : `https://auth.privy.io/api/v1/apps/${encodeURIComponent(config.appId)}/jwks.json`,
    });

    if (typeof claims.sub !== "string" || !claims.sub) {
      throw new AppError(401, "INVALID_SUBJECT", "Privy token missing subject identifier.");
    }

    return { sub: claims.sub, claims };
  }
}
