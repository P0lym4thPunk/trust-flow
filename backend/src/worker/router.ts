import { StellarRpcAdapter } from "../adapters/stellarRpc.adapter.js";
import { AgreementService } from "../services/agreement.service.js";
import { AiService } from "../services/ai.service.js";
import { AuthService } from "../services/auth.service.js";
import { AppError, SessionRecord, UserRecord } from "../types/backend.types.js";

const MAX_JSON_BODY_BYTES = 256 * 1024;

export interface WorkerApiServices {
  authService: AuthService;
  agreementService: AgreementService;
  aiService: AiService;
  stellarRpc: StellarRpcAdapter;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return jsonResponse(
      {
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
      err.statusCode
    );
  }
  console.error("[TrustFlow Worker] Unexpected error:", err);
  return jsonResponse(
    {
      error: "Internal server error",
      code: "INTERNAL_ERROR",
    },
    500
  );
}

async function parseJsonBody(request: Request): Promise<Record<string, any>> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLen = parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_JSON_BODY_BYTES) {
      throw new AppError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 256kb limit.");
    }
  }

  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_JSON_BODY_BYTES) {
    throw new AppError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 256kb limit.");
  }

  if (buffer.byteLength === 0) {
    return {};
  }

  const text = new TextDecoder("utf-8").decode(buffer).trim();
  if (!text) {
    return {};
  }

  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, any>;
    }
    return {};
  } catch {
    throw new AppError(400, "INVALID_JSON", "Malformed JSON request body.");
  }
}

async function requireAuth(
  request: Request,
  authService: AuthService
): Promise<{ user: UserRecord; session: SessionRecord }> {
  const authHeader = request.headers.get("authorization") ?? undefined;
  const authResult = await authService.getUserFromBearerToken(authHeader);
  if (!authResult) {
    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Authentication required. Provide a valid Bearer session token."
    );
  }
  return authResult;
}

function getActorIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "anonymous";
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function createWorkerApiRouter(services: WorkerApiServices) {
  const { authService, agreementService, aiService, stellarRpc } = services;

  return async function handleWorkerApiRequest(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      const rawPath = url.pathname;
      const normalizedPath =
        rawPath.length > 1 && rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath;
      const method = request.method.toUpperCase();

      if (!normalizedPath.startsWith("/api/") && normalizedPath !== "/api") {
        return jsonResponse({ error: "API route not found.", code: "NOT_FOUND" }, 404);
      }

      const subPath = normalizedPath.slice(4) || "/";
      const segments = subPath.split("/").filter(Boolean);

      // --- /api/auth/* ---
      if (segments[0] === "auth") {
        if (method === "GET" && segments.length === 2 && segments[1] === "capabilities") {
          return jsonResponse(authService.getAuthCapabilities());
        }

        if (method === "POST" && segments.length === 2 && segments[1] === "privy-sync") {
          const authHeader = request.headers.get("authorization");
          const headerToken =
            authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;
          const body = await parseJsonBody(request);
          const accessToken =
            typeof body.accessToken === "string" && body.accessToken.trim().length > 0
              ? body.accessToken
              : headerToken;
          const stellarAddress = body.stellarAddress as string | undefined;
          const result = await authService.authenticateWithPrivy({
            accessToken: accessToken || "",
            stellarAddress,
          });
          return jsonResponse(result);
        }

        if (method === "POST" && segments.length === 2 && segments[1] === "sandbox") {
          const body = await parseJsonBody(request);
          const persona = typeof body.persona === "string" && body.persona ? body.persona : "alice";
          const result = await authService.authenticateSandbox(persona);
          return jsonResponse(result);
        }

        if (method === "POST" && segments.length === 3 && segments[1] === "wallet" && segments[2] === "link") {
          const { user } = await requireAuth(request, authService);
          const body = await parseJsonBody(request);
          const result = await authService.linkExternalWallet(user, body.stellarAddress);
          return jsonResponse(result);
        }

        if (
          method === "POST" &&
          segments.length === 4 &&
          segments[1] === "wallets" &&
          segments[2] === "external" &&
          segments[3] === "challenge"
        ) {
          const { user } = await requireAuth(request, authService);
          const body = await parseJsonBody(request);
          const address = typeof body.address === "string" ? body.address : "";
          const provider = typeof body.provider === "string" ? body.provider : undefined;
          const result = await authService.createExternalWalletChallenge(user, address, provider);
          return jsonResponse(result);
        }

        if (
          method === "POST" &&
          segments.length === 4 &&
          segments[1] === "wallets" &&
          segments[2] === "external" &&
          segments[3] === "verify"
        ) {
          const { user } = await requireAuth(request, authService);
          const body = await parseJsonBody(request);
          const result = await authService.verifyExternalWalletChallenge(user, {
            challengeId: body.challengeId,
            address: body.address,
            signature: body.signature,
          });
          return jsonResponse(result);
        }

        if (method === "DELETE" && segments.length === 3 && segments[1] === "wallets") {
          const { user } = await requireAuth(request, authService);
          const walletId = decodeSegment(segments[2]);
          const result = await authService.unlinkExternalWallet(user, walletId);
          return jsonResponse(result);
        }

        if (method === "GET" && segments.length === 2 && segments[1] === "me") {
          const authHeader = request.headers.get("authorization") ?? undefined;
          const authResult = await authService.getUserFromBearerToken(authHeader);
          if (!authResult) {
            return jsonResponse({ user: null, wallet: null });
          }
          const wallet = await authService.getWalletSnapshot(authResult.user);
          return jsonResponse({ user: authResult.user, wallet });
        }

        if (method === "POST" && segments.length === 2 && segments[1] === "logout") {
          const authHeader = request.headers.get("authorization") ?? undefined;
          await authService.revokeToken(authHeader);
          return jsonResponse({ success: true });
        }

        return jsonResponse({ error: "Auth endpoint not found.", code: "NOT_FOUND" }, 404);
      }

      // --- /api/agreements/* ---
      if (segments[0] === "agreements") {
        const { user } = await requireAuth(request, authService);

        if (method === "GET" && segments.length === 1) {
          const list = await agreementService.listForUser(user);
          return jsonResponse(list);
        }

        if (method === "POST" && segments.length === 1) {
          const body = await parseJsonBody(request);
          const created = await agreementService.createAgreement(user, body as any);
          return jsonResponse(created, 201);
        }

        if (method === "GET" && segments.length === 2) {
          const agreementId = decodeSegment(segments[1]);
          const agreement = await agreementService.getForUser(user, agreementId);
          return jsonResponse(agreement);
        }

        if (method === "POST" && segments.length === 3) {
          const agreementId = decodeSegment(segments[1]);
          const action = segments[2];
          const body = await parseJsonBody(request);

          if (action === "accept") {
            const updated = await agreementService.acceptAgreement(user, agreementId, {
              role: body.role,
              canonicalHash: body.canonicalHash,
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "request-changes") {
            const updated = await agreementService.requestChanges(user, agreementId, {
              reason: body.reason,
              updatedTerms: body.updatedTerms,
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "fulfil") {
            const updated = await agreementService.submitFulfilment(user, agreementId, {
              notes: body.notes,
              evidenceUrl: body.evidenceUrl,
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "approve") {
            const updated = await agreementService.approveFulfilment(user, agreementId, {
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "cancel-request") {
            const updated = await agreementService.requestCancellation(user, agreementId, {
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "cancel-withdraw") {
            const updated = await agreementService.withdrawCancellation(user, agreementId, {
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "cancel-confirm") {
            const updated = await agreementService.confirmCancellation(user, agreementId, {
              expectedVersion: body.expectedVersion,
            });
            return jsonResponse(updated);
          }

          if (action === "fund" || action === "release" || action === "refund") {
            throw new AppError(
              501,
              "PHASE_2_REQUIRED",
              "On-chain funding, release, and refund execution require Phase 2 Trustless Work integration and cannot be performed client-side."
            );
          }
        }

        return jsonResponse({ error: "Agreement endpoint not found.", code: "NOT_FOUND" }, 404);
      }

      // --- /api/ai/* ---
      if (segments[0] === "ai") {
        const { user } = await requireAuth(request, authService);

        if (method === "GET" && segments.length === 2 && segments[1] === "info") {
          return jsonResponse(aiService.getModelInfo());
        }

        if (method === "POST" && segments.length === 2 && segments[1] === "draft") {
          const body = await parseJsonBody(request);
          const { prompt, transactionType = "WORK", userRole = "PAYER" } = body;
          const actorKey = user.id || getActorIp(request);
          const result = await aiService.draftAgreement(prompt, transactionType, userRole, actorKey);
          return jsonResponse(result);
        }

        if (method === "POST" && segments.length === 2 && segments[1] === "check") {
          const body = await parseJsonBody(request);
          const actorKey = user.id || getActorIp(request);
          const result = await aiService.checkAgreement(body.terms, actorKey);
          return jsonResponse(result);
        }

        return jsonResponse({ error: "AI endpoint not found.", code: "NOT_FOUND" }, 404);
      }

      // --- /api/escrow/* ---
      if (segments[0] === "escrow") {
        await requireAuth(request, authService);

        if (method === "POST" && segments.length === 2 && segments[1] === "prepare") {
          throw new AppError(
            501,
            "PHASE_2_REQUIRED",
            "On-chain escrow execution (prepare, fund, release, refund) is scheduled for Phase 2 Trustless Work integration."
          );
        }

        if (
          method === "POST" &&
          segments.length === 3 &&
          (segments[2] === "fund" || segments[2] === "fulfil" || segments[2] === "release")
        ) {
          throw new AppError(
            501,
            "PHASE_2_REQUIRED",
            "On-chain escrow execution (prepare, fund, release, refund) is scheduled for Phase 2 Trustless Work integration."
          );
        }

        if (method === "GET" && segments.length === 4 && segments[1] === "tx" && segments[3] === "verify") {
          const hash = decodeSegment(segments[2]);
          if (!hash || !/^[a-fA-F0-9]{64}$/.test(hash)) {
            throw new AppError(
              400,
              "INVALID_TX_HASH",
              "A valid 64-character hex Stellar transaction hash is required."
            );
          }
          const result = await stellarRpc.verifyTransaction(hash);
          return jsonResponse(result);
        }

        return jsonResponse({ error: "Escrow endpoint not found.", code: "NOT_FOUND" }, 404);
      }

      return jsonResponse({ error: "API route not found.", code: "NOT_FOUND" }, 404);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
