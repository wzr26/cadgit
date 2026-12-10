import type {components} from './schema';

export type Me = components['schemas']['Me'];
export type Repo = components['schemas']['Repo'];
export type Org = components['schemas']['Org'];
export type Account = components['schemas']['Account'];
export type OrgMember = components['schemas']['OrgMember'];
export type Team = components['schemas']['Team'];
export type Branch = components['schemas']['Branch'];
export type LayerSummary = components['schemas']['LayerSummary'];
export type FeatureCollection = components['schemas']['FeatureCollection'];
export type DisplayFeature = components['schemas']['Feature'];
export type CommitSummary = components['schemas']['CommitSummary'];
export type CommitDetail = components['schemas']['CommitDetail'];
export type RepoStats = components['schemas']['RepoStats'];
export type Change = components['schemas']['Change'];
export type LayerChange = components['schemas']['LayerChange'];
export type DiffGeoJSON = components['schemas']['DiffGeoJSON'];
export type Compare = components['schemas']['Compare'];
export type ObjectHistoryEntry = components['schemas']['ObjectHistoryEntry'];
export type EventItem = components['schemas']['Event'];
export type FeedEvent = components['schemas']['FeedEvent'];
export type AccessToken = components['schemas']['AccessToken'];
export type PermissionInfo = {permission: string; sources: string[]};
export type Pull = components['schemas']['Pull'];

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/** Lỗi API cadgit: luôn có mã HTTP và mã lỗi dạng `{error:{code,message}}`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Giây chờ từ header `Retry-After` (chỉ có khi 429). */
  readonly retryAfter: number | null;
  /** Chi tiết kèm lỗi (ví dụ `conflicts` của 409 merge_conflict), nếu server gửi. */
  readonly details: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfter: number | null = null,
    details: unknown = undefined,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** AuthProvider đăng ký để `api()` báo khi gặp 401 giữa chừng. */
export function onUnauthorized(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined>;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false;
  const error = (value as {error?: unknown}).error;
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  return typeof record.code === 'string' && typeof record.message === 'string';
}

/**
 * Lời gọi API duy nhất của web: cùng origin (dev qua proxy Vite, thật qua
 * server phục vụ build), cookie phiên `credentials: 'include'`.
 */
export async function api<T>(path: string, options?: ApiOptions): Promise<T> {
  const method = options?.method ?? 'GET';
  let url = `/api/v1${path}`;
  if (options?.query !== undefined) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.toString();
    if (suffix.length > 0) url += `?${suffix}`;
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'include',
      headers: options?.body === undefined ? {} : {'Content-Type': 'application/json'},
      body: options?.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, 'network_error', 'Không nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.');
  }
  if (response.status === 401 && unauthorizedHandler !== null) {
    unauthorizedHandler();
  }
  if (response.status === 204) {
    return undefined as T;
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const retryAfter =
      response.status === 429 ? parseRetryAfter(response.headers.get('Retry-After')) : null;
    if (isApiErrorBody(payload)) {
      throw new ApiError(
        response.status,
        payload.error.code,
        payload.error.message,
        retryAfter,
        payload.error.details,
      );
    }
    throw new ApiError(response.status, 'unknown_error', `Máy chủ trả lỗi ${response.status}.`, retryAfter);
  }
  return payload as T;
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null) return null;
  const seconds = Number(value);
  if (Number.isInteger(seconds) && seconds >= 0) return seconds;
  return null;
}
