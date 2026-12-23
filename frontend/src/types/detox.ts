export type ThemeMode = 'auto' | 'day' | 'night';
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export type ActiveTab = 'stopwatch' | 'analytics' | 'journal' | 'settings';
export type AutoRelapseMode = 'off' | 'ask' | 'auto';
export type UrgeSource = 'manual' | 'widget' | 'blocker' | 'notification';
export type UrgeOutcome = 'defeated' | 'gave_in' | 'dismissed';

export interface UserPrefs {
  tracked_packages: string[];
  auto_relapse: AutoRelapseMode;
  relapse_grace_minutes: number;
  blocker_enabled: boolean;
  blocked_packages: string[];
  blocker_pause_seconds: number;
  blocker_unlock_minutes: number;
  notif_milestones: boolean;
  notif_risk_windows: boolean;
  notif_squad: boolean;
  quiet_hours: [number, number];
  lock_screen_timer: boolean;
}

export interface UserSettings extends UserPrefs {
  timezone: string;
  updated_at?: string | null;
}

export type UserSettingsPatch = Partial<UserSettings>;

export interface UrgeEvent {
  id: string;
  at_ms: number;
  source: UrgeSource;
  outcome: UrgeOutcome;
  package: string | null;
  client_event_id: string | null;
  created_at?: string;
}

export interface UrgeEventCreateInput {
  at_ms: number;
  source: UrgeSource;
  outcome: UrgeOutcome;
  package?: string | null;
  client_event_id?: string | null;
}

export interface UrgeBatchResult {
  inserted_count: number;
  skipped_duplicates: number;
  urges_defeated: number;
}

export interface AppVersionInfo {
  latest_version_code: number;
  min_supported_version_code: number;
  download_url: string;
}

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  plan: string;
  role: string;
  theme_mode: ThemeMode;
  created_at: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in_seconds: number;
  user: UserProfile;
}

export interface TimerState {
  is_running: boolean;
  current_lap_start_ms: number | null;
  accumulated_ms: number;
  streak_initial_start_ms: number | null;
  urges_defeated: number;
  updated_at?: string;
}

export interface LapRecord {
  id: string;
  client_event_id?: string | null;
  duration_ms: number;
  hours_avoided: number;
  started_at_ms: number;
  relapsed_at_ms: number;
  time_of_day_bucket: string;
  platform: string;
  triggers: string[];
  what_happened_before: string;
  feeling_before: string;
  feeling_before_note: string;
  feeling_after: string;
  feeling_after_note: string;
  relapse_duration: string;
  next_time_plan: string;
  created_at?: string;
}

export interface CreateLapInput {
  duration_ms: number;
  started_at_ms: number;
  relapsed_at_ms: number;
  time_of_day_bucket: 'Morning' | 'Afternoon' | 'Evening' | 'Late Night';
  platform: string;
  triggers: string[];
  what_happened_before: string;
  feeling_before: string;
  feeling_before_note: string;
  feeling_after: string;
  feeling_after_note: string;
  relapse_duration: string;
  next_time_plan: string;
  auto_restart_next_lap: boolean;
  client_event_id?: string | null;
}

export interface AiCoachResponse {
  summary_md: string;
  model: string;
  prompt_version: string;
  cached: boolean;
  used_fallback: boolean;
  injection_flagged: boolean;
  latency_ms: number;
}

export interface UsageSummary {
  plan: string;
  calls_today: number;
  daily_message_limit: number;
  tokens_today: number;
  daily_token_limit: number;
  cached_hits_today: number;
  requests_per_min_limit: number;
}
