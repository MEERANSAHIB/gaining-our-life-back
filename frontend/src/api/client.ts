import type {
  AiCoachResponse,
  AppVersionInfo,
  AuthTokenResponse,
  CheerPreset,
  CreateLapInput,
  LapRecord,
  ScreenTimeDayItem,
  ScreenTimeRange,
  ScreenTimeSummary,
  ShareLevel,
  SquadEventItem,
  SquadStatus,
  SquadSummary,
  TimerState,
  UrgeBatchResult,
  UrgeEvent,
  UrgeEventCreateInput,
  UrgeSource,
  UsageSummary,
  UserProfile,
  UserSettings,
  UserSettingsPatch,
} from '../types/detox';

const API_BASE = (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/+$/, '');
const ACCESS_TOKEN_STORAGE_KEY = 'lifeback_access_token_v1';

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage quota / private browsing errors
  }
}

let accessToken: string | null = readStoredToken();
let refreshPromise: Promise<string | null> | null = null;
let coldStartListener: ((waking: boolean) => void) | null = null;

const authChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lifeback_auth_v1') : null;
if (authChannel) {
  authChannel.onmessage = (event: MessageEvent<{ type?: string; token?: string | null }>) => {
    if (!event.data) return;
    if (event.data.type === 'token') {
      accessToken = event.data.token ?? null;
      writeStoredToken(accessToken);
    } else if (event.data.type === 'logout') {
      accessToken = null;
      writeStoredToken(null);
    }
  };
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
  writeStoredToken(token);
  if (authChannel) {
    authChannel.postMessage({ type: token ? 'token' : 'logout', token });
  }
}

export function getAccessToken(): string | null {
  if (!accessToken) accessToken = readStoredToken();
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
        // Check if another tab concurrently rotated the token and saved a fresh one.
        const latest = readStoredToken();
        if (latest && latest !== accessToken) {
          accessToken = latest;
          return latest;
        }
        setAccessToken(null);
        return null;
      }
      const data = (await resp.json()) as AuthTokenResponse;
      setAccessToken(data.access_token);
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
    setAccessToken(res.access_token);
    return res;
  },

  async login(email: string, password: string): Promise<AuthTokenResponse> {
    const res = await request<AuthTokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAccessToken(res.access_token);
    return res;
  },

  /** Android app: finish Google sign-in by redeeming the deep-link code with the PKCE verifier. */
  async googleAppExchange(code: string, verifier: string): Promise<AuthTokenResponse> {
    const res = await request<AuthTokenResponse>(
      '/auth/google/app-exchange',
      { method: 'POST', body: JSON.stringify({ code, verifier }) },
      0,
      false,
    );
    setAccessToken(res.access_token);
    return res;
  },

  async tryRestoreSession(): Promise<AuthTokenResponse | null> {
    try {
      // First check /auth/me using stored access token or httpOnly access cookie,
      // avoiding unnecessary refresh-token rotation across concurrent tabs.
      const user = await request<UserProfile>('/auth/me');
      return {
        access_token: getAccessToken() || '',
        token_type: 'bearer',
        expires_in_seconds: 900,
        user,
      };
    } catch {
      setAccessToken(null);
      return null;
    }
  },

  async logout(): Promise<void> {
    try {
      await request<void>('/auth/logout', { method: 'POST' }, 0, false);
    } finally {
      setAccessToken(null);
    }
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

  markUrgeDefeated(payload?: {
    source?: UrgeSource;
    at_ms?: number;
    client_event_id?: string;
    package?: string | null;
  }): Promise<TimerState> {
    return request<TimerState>('/timer/urge-defeated', {
      method: 'POST',
      body: payload ? JSON.stringify(payload) : undefined,
    });
  },

  listUrges(params?: { from_ms?: number; to_ms?: number }): Promise<UrgeEvent[]> {
    const q = new URLSearchParams();
    if (params?.from_ms !== undefined) q.set('from_ms', String(params.from_ms));
    if (params?.to_ms !== undefined) q.set('to_ms', String(params.to_ms));
    const suffix = q.toString() ? `?${q.toString()}` : '';
    return request<UrgeEvent[]>(`/urges${suffix}`);
  },

  postUrgeBatch(events: UrgeEventCreateInput[]): Promise<UrgeBatchResult> {
    return request<UrgeBatchResult>('/urges/batch', {
      method: 'POST',
      body: JSON.stringify({ events }),
    });
  },

  getSettings(): Promise<UserSettings> {
    return request<UserSettings>('/settings');
  },

  updateSettings(patch: UserSettingsPatch): Promise<UserSettings> {
    return request<UserSettings>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  getAppVersion(): Promise<AppVersionInfo> {
    return request<AppVersionInfo>('/app/version', {}, 0, false);
  },

  putScreenTimeDaily(days: ScreenTimeDayItem[]): Promise<{ upserted_count: number }> {
    return request<{ upserted_count: number }>('/screen-time/daily', {
      method: 'PUT',
      body: JSON.stringify({ days }),
    });
  },

  getScreenTimeSummary(range: ScreenTimeRange = '7d'): Promise<ScreenTimeSummary> {
    return request<ScreenTimeSummary>(`/screen-time/summary?range=${range}`);
  },

  listSquads(): Promise<SquadSummary[]> {
    return request<SquadSummary[]>('/squads');
  },

  createSquad(name: string): Promise<SquadSummary> {
    return request<SquadSummary>('/squads', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  joinSquad(code: string): Promise<SquadSummary> {
    return request<SquadSummary>('/squads/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  getSquadStatus(squadId: string): Promise<SquadStatus> {
    return request<SquadStatus>(`/squads/${encodeURIComponent(squadId)}/status`);
  },

  getSquadFeed(squadId: string): Promise<SquadEventItem[]> {
    return request<SquadEventItem[]>(`/squads/${encodeURIComponent(squadId)}/feed`);
  },

  cheerSquadMember(squadId: string, toUserId: string, preset: CheerPreset): Promise<void> {
    return request<void>(`/squads/${encodeURIComponent(squadId)}/cheer`, {
      method: 'POST',
      body: JSON.stringify({ to_user_id: toUserId, preset }),
    });
  },

  nudgeSquadMember(squadId: string, toUserId: string): Promise<void> {
    return request<void>(`/squads/${encodeURIComponent(squadId)}/nudge`, {
      method: 'POST',
      body: JSON.stringify({ to_user_id: toUserId }),
    });
  },

  updateMySquadPrefs(squadId: string, shareLevel: ShareLevel): Promise<void> {
    return request<void>(`/squads/${encodeURIComponent(squadId)}/me`, {
      method: 'PATCH',
      body: JSON.stringify({ share_level: shareLevel }),
    });
  },

  leaveSquad(squadId: string): Promise<void> {
    return request<void>(`/squads/${encodeURIComponent(squadId)}/leave`, { method: 'POST' });
  },

  createShareLink(payload: {
    kind: 'milestone' | 'lap';
    lap_id?: string;
    milestone_hours?: number;
    label?: string;
  }): Promise<{ token: string; url: string; kind: string }> {
    return request('/share-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getRiskProfile(): Promise<{
    model_version: string;
    heatmap: number[];
    top_windows: { bin: number; label: string; score: number }[];
    metrics: { cold_start?: boolean; n_laps?: number; min_laps_required?: number };
    computed_at: string;
  }> {
    return request('/insights/risk');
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
