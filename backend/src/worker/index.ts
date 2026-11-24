import { AppError } from "../types/backend.types.js";
import { createWorkerApiHandler, TrustFlowWorkerEnv } from "./app.js";

export type { TrustFlowWorkerEnv };

type WorkerApiHandler = ReturnType<typeof createWorkerApiHandler>;

const MAX_CACHED_HANDLERS = 16;
const dbIds = new WeakMap<object, number>();
let nextDbId = 1;
const handlerCache = new Map<string, WorkerApiHandler>();

function getDbIdentityKey(db: TrustFlowWorkerEnv["DB"]): number {
  if (!db || typeof db !== "object") {
    return 0;
  }
  let id = dbIds.get(db);
  if (id === undefined) {
    id = nextDbId++;
    dbIds.set(db, id);
  }
  return id;
}

function buildHandlerCacheKey(env: TrustFlowWorkerEnv): string {
  return JSON.stringify([
    getDbIdentityKey(env.DB),
    env.NODE_ENV ?? null,
    env.ALLOW_DEV_SANDBOX ?? null,
    env.PRIVY_APP_ID ?? null,
    env.VITE_PRIVY_APP_ID ?? null,
    env.PRIVY_APP_SECRET ?? null,
    env.PRIVY_VERIFICATION_KEY ?? null,
    env.PRIVY_API_BASE_URL ?? null,
    env.PRIVY_API_TIMEOUT_MS ?? null,
    env.APP_ORIGIN ?? null,
    env.TRUSTED_ORIGINS ?? null,
    env.STELLAR_HORIZON_URL ?? null,
    env.GEMINI_API_KEY ?? null,
    env.GEMINI_MODEL ?? null,
    env.AI_TIMEOUT_MS ?? null,
    env.AI_MAX_INPUT_CHARS ?? null,
    env.AI_MAX_OUTPUT_TOKENS ?? null,
    env.AI_RATE_LIMIT_MAX ?? null,
    env.AI_RATE_LIMIT_WINDOW_MS ?? null,
    env.SESSION_TTL_MS ?? null,
  ]);
}

function getOrCreateWorkerApiHandler(env: TrustFlowWorkerEnv): WorkerApiHandler {
  const key = buildHandlerCacheKey(env);
  const cached = handlerCache.get(key);
  if (cached) {
    // Refresh LRU order
    handlerCache.delete(key);
    handlerCache.set(key, cached);
    return cached;
  }

  const handler = createWorkerApiHandler({ env });
  if (handlerCache.size >= MAX_CACHED_HANDLERS) {
    const oldestKey = handlerCache.keys().next().value;
    if (oldestKey !== undefined) {
      handlerCache.delete(oldestKey);
    }
  }
  handlerCache.set(key, handler);
  return handler;
}

export default {
  async fetch(request: Request, env: TrustFlowWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        const api = getOrCreateWorkerApiHandler(env);
        return await api.handleApiRequest(request);
      } catch (err) {
        if (err instanceof AppError) {
          return new Response(
            JSON.stringify({
              error: err.message,
              code: err.code,
              ...(err.details ? { details: err.details } : {}),
            }),
            {
              status: err.statusCode,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
              },
            }
          );
        }
        console.error("[TrustFlow Worker] Initialization error:", err);
        return new Response(
          JSON.stringify({ error: "Internal server error", code: "INTERNAL_ERROR" }),
          {
            status: 500,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          }
        );
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
