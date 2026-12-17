import type {
  AiCoachResponse,
  AuthTokenResponse,
  CreateLapInput,
  LapRecord,
  TimerState,
  UsageSummary,
  UserProfile,
} from '../types/detox';

const API_BASE = (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let coldStartListener: ((waking: boolean) => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function onColdStartChange(cb: (waking: boolean) => void): () => void {
  coldStartListener = cb;
  return () => {
    coldStartListener = null;
  };
}

function notifyColdStart(waking: boolean): void {
  if (coldStartListener) coldStartListener(waking);
}

export async function warmUpBackend(): Promise<void> {
  try {
    await fetch('/health', { method: 'GET', credentials: 'include' });
  } catch {
    // Non-blocking background wake-up for Render Free tier
  }
}

async function silentRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const resp = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!resp.ok) {
        accessToken = null;
        return null;
      }
      const data = (await resp.json()) as AuthTokenResponse;
      accessToken = data.access_token;
      return accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  attempt = 0,
  allowRefresh = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let resp: Response;
  try {
    resp = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    // Network drop or Render cold start timeout: retry cleanly with backoff.
    if (attempt < 2) {
      notifyColdStart(true);
      await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
      const res = await request<T>(path, options, attempt + 1, allowRefresh);
      notifyColdStart(false);
      return res;
    }
    notifyColdStart(false);
    throw new ApiError('Unable to reach server. Check your connection or try again in a moment.', 503);
  }

  if ((resp.status === 502 || resp.status === 504) && attempt < 2) {
    notifyColdStart(true);
    await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
    const res = await request<T>(path, options, attempt + 1, allowRefresh);
    notifyColdStart(false);
    return res;
  }

  notifyColdStart(false);

  if (resp.status === 401 && allowRefresh && path !== '/auth/login' && path !== '/auth/register' && path !== '/auth/refresh') {
    const newTok = await silentRefresh();
    if (newTok) {
      return request<T>(path, options, attempt, false);
    }
  }

  if (!resp.ok) {
    const retryAfter = resp.headers.get('Retry-After');
    let detail = `Request failed (${resp.status})`;
    try {
      const errJson = (await resp.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore non-json errors
    }
    throw new ApiError(detail, resp.status, retryAfter ? Number(retryAfter) : undefined);
  }

  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

export const api = {
  async register(email: string, password: string, display_name: string): Promise<AuthTokenResponse> {
    const res = await request<AuthTokenResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, display_name }),
    });
    accessToken = res.access_token;
    return res;
  },

  async login(email: string, password: string): Promise<AuthTokenResponse> {
    const res = await request<AuthTokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    accessToken = res.access_token;
    return res;
  },

  async tryRestoreSession(): Promise<AuthTokenResponse | null> {
    try {
      const tok = await silentRefresh();
      if (!tok) return null;
      const user = await request<UserProfile>('/auth/me');
      return {
        access_token: tok,
        token_type: 'bearer',
        expires_in_seconds: 900,
        user,
      };
    } catch {
      return null;
    }
  },

  async logout(): Promise<void> {
    await request<void>('/auth/logout', { method: 'POST' }, 0, false);
    accessToken = null;
  },

  updateProfile(patch: { display_name?: string; theme_mode?: 'auto' | 'day' | 'night' }): Promise<UserProfile> {
    return request<UserProfile>('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  getTimer(): Promise<TimerState> {
    return request<TimerState>('/timer');
  },

  startTimer(): Promise<TimerState> {
    return request<TimerState>('/timer/start', { method: 'POST' });
  },

  resetTimer(): Promise<TimerState> {
    return request<TimerState>('/timer/reset', { method: 'POST' });
  },

  backdateTimer(startTimeMs: number): Promise<TimerState> {
    return request<TimerState>('/timer/backdate', {
      method: 'POST',
      body: JSON.stringify({ start_time_ms: startTimeMs }),
    });
  },

  markUrgeDefeated(): Promise<TimerState> {
    return request<TimerState>('/timer/urge-defeated', { method: 'POST' });
  },

  listLaps(): Promise<LapRecord[]> {
    return request<LapRecord[]>('/laps');
  },

  createLap(payload: CreateLapInput): Promise<{ lap: LapRecord; timer: TimerState }> {
    return request<{ lap: LapRecord; timer: TimerState }>('/laps', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteLap(lapId: string): Promise<void> {
    return request<void>(`/laps/${encodeURIComponent(lapId)}`, { method: 'DELETE' });
  },

  importLaps(payload: Record<string, unknown>): Promise<{ imported_count: number; skipped_duplicates: number }> {
    return request('/laps/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  loadDemoLaps(): Promise<{ imported_count: number; skipped_duplicates: number }> {
    return request('/laps/demo', { method: 'POST' });
  },

  resetAllData(): Promise<TimerState> {
    return request<TimerState>('/account/data', { method: 'DELETE' });
  },

  getPatternCoach(includeNotes: boolean, focusQuestion: string): Promise<AiCoachResponse> {
    return request<AiCoachResponse>('/ai/pattern-coach', {
      method: 'POST',
      body: JSON.stringify({ include_notes: includeNotes, focus_question: focusQuestion }),
    });
  },

  getUrgeCheck(currentTrigger: string, includeNotes: boolean): Promise<AiCoachResponse> {
    return request<AiCoachResponse>('/ai/urge-check', {
      method: 'POST',
      body: JSON.stringify({ current_trigger: currentTrigger, include_notes: includeNotes }),
    });
  },

  getUsageMe(): Promise<UsageSummary> {
    return request<UsageSummary>('/usage/me');
  },
};
