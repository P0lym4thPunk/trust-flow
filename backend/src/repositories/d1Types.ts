/**
 * Structural TypeScript definitions matching Cloudflare Workers D1Database API.
 * Keeps Node/Express builds and tests cleanly decoupled from ambient Worker globals.
 */

export interface D1Meta {
  changed_db?: boolean;
  changes?: number;
  duration?: number;
  last_row_id?: number;
  rows_read?: number;
  rows_written?: number;
  size_after?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  error?: string;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  raw<T = unknown[]>(): Promise<T[]>;
}

export interface D1ExecResult {
  count: number;
  duration: number;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<D1ExecResult>;
}

export function getD1ErrorMessage(err: unknown): string {
  if (!err || typeof err !== "object") return String(err || "");
  const e = err as { message?: unknown; cause?: unknown };
  const base = typeof e.message === "string" ? e.message : String(err);
  const causeMsg =
    e.cause && typeof e.cause === "object" && typeof (e.cause as { message?: unknown }).message === "string"
      ? (e.cause as { message: string }).message
      : "";
  return causeMsg ? `${base} (${causeMsg})` : base;
}

export function isSqliteConstraintError(err: unknown): boolean {
  const msg = getD1ErrorMessage(err);
  return /SQLITE_CONSTRAINT|UNIQUE constraint failed|CHECK constraint failed|FOREIGN KEY constraint failed/i.test(
    msg
  );
}
