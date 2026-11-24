import { AiRateLimiter } from "../services/ai.service.js";
import { AppError } from "../types/backend.types.js";
import { D1Database } from "./d1Types.js";

export class D1AiRateLimiter implements AiRateLimiter {
  constructor(private readonly db: D1Database) {}

  async consume(actorKey: string, maxRequests: number, windowMs: number): Promise<void> {
    const nowMs = Date.now();
    const safeWindowMs = Math.max(1, windowMs);
    const safeMax = Math.max(1, maxRequests);
    const windowStart = Math.floor(nowMs / safeWindowMs) * safeWindowMs;

    const row = await this.db
      .prepare(
        `INSERT INTO ai_rate_limits (actor_key, window_start, request_count, updated_at)
         VALUES (?1, ?2, 1, ?3)
         ON CONFLICT(actor_key, window_start) DO UPDATE SET
           request_count = ai_rate_limits.request_count + 1,
           updated_at = excluded.updated_at
         WHERE ai_rate_limits.request_count < ?4
         RETURNING request_count`
      )
      .bind(actorKey, windowStart, nowMs, safeMax)
      .first<{ request_count: number }>();

    if (!row) {
      throw new AppError(
        429,
        "AI_RATE_LIMITED",
        "Too many assistant requests. Please wait a moment and try again."
      );
    }

    // Best-effort pruning of expired rate-limit windows once per new window
    if (Number(row.request_count) === 1) {
      const expireBefore = windowStart - safeWindowMs * 2;
      await this.db
        .prepare("DELETE FROM ai_rate_limits WHERE window_start < ?1")
        .bind(expireBefore)
        .run()
        .catch(() => undefined);
    }
  }
}
