import { StellarRpcAdapter } from "../adapters/stellarRpc.adapter.js";
import {
  buildWorkerRuntimeConfig,
  RuntimeConfigOverrides,
  RuntimeEnvSource,
} from "../config/runtime.config.js";
import { AgreementRepository } from "../repositories/agreement.repository.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import { D1AgreementRepository } from "../repositories/d1Agreement.repository.js";
import { D1AiRateLimiter } from "../repositories/d1AiRateLimit.repository.js";
import { D1AuthRepository } from "../repositories/d1Auth.repository.js";
import { D1Database } from "../repositories/d1Types.js";
import { KeyedOperationLock } from "../repositories/operationLock.js";
import { AgreementService } from "../services/agreement.service.js";
import { AiRateLimiter, AiService } from "../services/ai.service.js";
import { AuthService } from "../services/auth.service.js";
import { FetchLike, JwtVerifierService } from "../services/jwtVerifier.service.js";
import { PrivyClientService } from "../services/privyClient.service.js";
import { AppError } from "../types/backend.types.js";
import { createWorkerApiRouter } from "./router.js";

export interface AssetsFetcher {
  fetch(request: Request | string, init?: RequestInit): Promise<Response>;
}

export interface TrustFlowWorkerEnv extends RuntimeEnvSource {
  DB?: D1Database;
  ASSETS?: AssetsFetcher;
  NODE_ENV?: string;
  ALLOW_DEV_SANDBOX?: string;
  PRIVY_APP_ID?: string;
  VITE_PRIVY_APP_ID?: string;
  PRIVY_APP_SECRET?: string;
  PRIVY_VERIFICATION_KEY?: string;
  PRIVY_API_BASE_URL?: string;
  PRIVY_API_TIMEOUT_MS?: string;
  APP_ORIGIN?: string;
  TRUSTED_ORIGINS?: string;
  STELLAR_HORIZON_URL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  AI_TIMEOUT_MS?: string;
  AI_MAX_INPUT_CHARS?: string;
  AI_MAX_OUTPUT_TOKENS?: string;
  AI_RATE_LIMIT_MAX?: string;
  AI_RATE_LIMIT_WINDOW_MS?: string;
  SESSION_TTL_MS?: string;
}

export interface CreateWorkerApiHandlerOptions {
  env: TrustFlowWorkerEnv;
  runtimeOverrides?: Omit<RuntimeConfigOverrides, "dataDir">;
  authRepo?: AuthRepository;
  agreementRepo?: AgreementRepository;
  aiRateLimiter?: AiRateLimiter;
  jwtVerifier?: JwtVerifierService;
  fetchFn?: FetchLike;
  privyClient?: PrivyClientService;
}

export function createWorkerApiHandler(options: CreateWorkerApiHandlerOptions) {
  const { env } = options;

  if (!options.authRepo && !env.DB) {
    throw new AppError(500, "D1_BINDING_MISSING", "Cloudflare D1 binding DB is not configured.");
  }

  const config = buildWorkerRuntimeConfig(env, options.runtimeOverrides);
  const fetchFn: FetchLike =
    options.fetchFn ||
    ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));

  const authRepo = options.authRepo || new D1AuthRepository(env.DB!);
  const agreementRepo = options.agreementRepo || new D1AgreementRepository(env.DB!);

  const jwtVerifier = options.jwtVerifier || new JwtVerifierService(fetchFn);
  const privyClient =
    options.privyClient ||
    new PrivyClientService(fetchFn, {
      baseUrl: config.auth.privyApiBaseUrl,
      timeoutMs: config.auth.privyApiTimeoutMs,
    });
  const operationLock = new KeyedOperationLock();

  const authService = new AuthService(
    authRepo,
    config.auth,
    jwtVerifier,
    config.horizonUrl,
    fetchFn,
    privyClient,
    config.isProd,
    agreementRepo,
    operationLock
  );
  const agreementService = new AgreementService(agreementRepo, authRepo, operationLock);
  const aiRateLimiter = options.aiRateLimiter || (env.DB ? new D1AiRateLimiter(env.DB) : undefined);
  const aiService = new AiService(config.ai, aiRateLimiter);
  const stellarRpc = new StellarRpcAdapter(config.horizonUrl);

  const handleApiRequest = createWorkerApiRouter({
    authService,
    agreementService,
    aiService,
    stellarRpc,
  });

  return {
    handleApiRequest,
    config,
    authRepo,
    agreementRepo,
    authService,
    agreementService,
    aiService,
    stellarRpc,
    jwtVerifier,
  };
}
