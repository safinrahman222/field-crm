/**
 * Central error model (design §8.3).
 *
 * Every failure becomes an AppError carrying a stable code, a plain-English
 * message, a retryable flag and optional per-field validation errors. Screens
 * never interpret raw Supabase/Postgres error strings — they call `toAppError`
 * once at the repository boundary and render `error.message`.
 */

export type AppErrorCode =
  | 'AUTH_001' | 'AUTH_002' | 'AUTH_003'
  | 'GEO_001' | 'GEO_002' | 'GEO_003'
  | 'VAL_001'
  | 'DB_001' | 'DB_002'
  | 'NET_001'
  | 'SYNC_001' | 'SYNC_002'
  | 'APR_001' | 'FIL_001' | 'EXP_001';

/** Retryable codes are safe to re-queue; terminal codes need user action. */
const ERROR_CATALOG: Record<AppErrorCode, { message: string; retryable: boolean }> = {
  AUTH_001: { message: 'Email or password is incorrect. Please try again.', retryable: false },
  AUTH_002: { message: 'This device is not registered or its binding is blocked. Contact your administrator.', retryable: false },
  AUTH_003: { message: 'This account is inactive or locked. Contact your administrator.', retryable: false },
  GEO_001: { message: 'Location permission was denied. Enable it in your browser settings to record punches and visits.', retryable: false },
  GEO_002: { message: 'GPS accuracy is too weak to confirm your location. Add a reason and submit an exception instead.', retryable: false },
  GEO_003: { message: 'You are outside the allowed area. Add a reason to record an exception punch.', retryable: false },
  VAL_001: { message: 'Please check the highlighted fields and try again.', retryable: false },
  DB_001: { message: 'You do not have permission to access this record.', retryable: false },
  DB_002: { message: 'This record already exists.', retryable: false },
  NET_001: { message: 'No network connection. Your work is saved on this device and will sync when you reconnect.', retryable: true },
  SYNC_001: { message: 'A newer decision from your manager was kept. Your local edit was saved as a new request.', retryable: false },
  SYNC_002: { message: 'Device storage is full. Free some space before capturing more photos.', retryable: false },
  APR_001: { message: 'A remark is required before you can save this decision.', retryable: false },
  FIL_001: { message: 'This file type or size is not allowed. Use JPEG, PNG, WebP or PDF up to 10 MB.', retryable: false },
  EXP_001: { message: 'The export could not be created. Narrow the filters and try again.', retryable: false },
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  readonly fieldErrors: Record<string, string>;

  constructor(
    code: AppErrorCode,
    options: { message?: string; fieldErrors?: Record<string, string> } = {},
  ) {
    const catalog = ERROR_CATALOG[code];
    super(options.message ?? catalog.message);
    this.name = 'AppError';
    this.code = code;
    this.retryable = catalog.retryable;
    this.fieldErrors = options.fieldErrors ?? {};
    // Maintain a proper prototype chain when targeting ES5-ish runtimes.
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

/** Shape of errors thrown by supabase-js / PostgREST. */
interface SupabaseLikeError {
  message?: string;
  code?: string;
  status?: number;
  details?: string;
}

/**
 * Convert an unknown thrown value into an AppError.
 * Postgres 42501 = RLS/permission denied; 23505 = unique conflict.
 * Network/5xx errors are treated as retryable NET_001.
 */
export function toAppError(error: unknown, fallbackCode: AppErrorCode = 'VAL_001'): AppError {
  if (error instanceof AppError) return error;

  const candidate = (typeof error === 'object' && error !== null ? error : {}) as SupabaseLikeError;
  const pgCode = candidate.code ?? '';
  const status = candidate.status ?? 0;

  if (pgCode === '42501' || status === 401 || status === 403) {
    return new AppError('DB_001');
  }
  if (pgCode === '23505') {
    return new AppError('DB_002');
  }
  if (!navigator.onLine || status === 0 || status >= 500) {
    return new AppError('NET_001', {
      message: candidate.message ? `${ERROR_CATALOG.NET_001.message} (${candidate.message})` : undefined,
    });
  }
  if (candidate.message) {
    // Preserve the server's human-readable text but keep a stable code.
    return new AppError(fallbackCode, { message: candidate.message });
  }
  return new AppError(fallbackCode);
}

/** Resolve the plain-English message for a code without constructing an error. */
export function errorMessage(code: AppErrorCode): string {
  return ERROR_CATALOG[code].message;
}
