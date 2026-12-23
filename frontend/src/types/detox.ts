export type ThemeMode = 'auto' | 'day' | 'night';
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export type ActiveTab = 'stopwatch' | 'analytics' | 'journal' | 'coach' | 'squad' | 'settings';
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
  strict_hours?: [number, number] | null;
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

export type ScreenTimeRange = '7d' | '30d' | '90d';

export interface ScreenTimeDayItem {
  day: string;
  package: string;
  foreground_ms: number;
  opens: number;
}

export interface ScreenTimeAppTotal {
  package: string;
  foreground_ms: number;
  opens: number;
}

export interface ScreenTimeDayPoint {
  day: string;
  foreground_ms: number;
  opens: number;
}

export interface ScreenTimeSummary {
  range: ScreenTimeRange;
  total_ms: number;
  avg_daily_ms: number;
  baseline_daily_ms: number | null;
  tracked_days: number;
  per_app: ScreenTimeAppTotal[];
  series: ScreenTimeDayPoint[];
}

export interface RelapsePrefill {
  platform?: string;
  relapsedAtMs?: number;
  source?: 'manual' | 'detected';
}

export type ShareLevel = 'time' | 'relapses' | 'urges';
export type CheerPreset = 'Proud of you' | 'Keep going' | "You've got this" | 'One more hour';

export interface SquadSummary {
  id: string;
  name: string;
  invite_code: string;
  invite_url: string;
  role: string;
  share_level: ShareLevel;
  member_count: number;
  streak_days: number;
  created_at: string;
}

export interface SquadMemberStatus {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  role: string;
  share_level: ShareLevel;
  is_running: boolean;
  current_lap_start_ms: number | null;
  accumulated_ms: number;
  relapses_today?: number | null;
  urges_defeated?: number | null;
}

export interface SquadStatus {
  id: string;
  name: string;
  invite_code: string;
  invite_url: string;
  streak_days: number;
  members: SquadMemberStatus[];
}

export interface SquadEventItem {
  id: string;
  kind: string;
  actor_name: string;
  target_name: string | null;
  payload: Record<string, unknown>;
  created_at: string;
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
  source?: 'manual' | 'detected';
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

export interface JournalEntry {
  id: string;
  day: string;
  mood: number;
  energy: number | null;
  sleep_hours: number | null;
  tags: string[];
  note: string | null;
  note_ciphertext: string | null;
  sentiment: number | null;
  emotions: string[] | null;
  crisis_detected?: boolean;
}

export interface JournalUpsertInput {
  mood: number;
  energy: number | null;
  sleep_hours: number | null;
  tags: string[];
  note: string | null;
  note_ciphertext: string | null;
}

export interface JournalInsightItem {
  factor: string;
  rho: number;
  n: number;
  summary: string;
}

export interface JournalInsightsResponse {
  total_entries: number;
  insights: JournalInsightItem[];
}

export interface JournalKeyBundle {
  wrapped_dek: string;
  salt: string;
  kdf: string;
  kdf_params: { iterations?: number };
  recovery_wrapped_dek: string;
  check_blob: string;
  rotated_at: string | null;
}

export interface JournalKeyPutInput {
  wrapped_dek: string;
  salt: string;
  kdf: string;
  kdf_params: { iterations: number };
  recovery_wrapped_dek: string;
  check_blob: string;
}

export interface CoachConversationSummary {
  id: string;
  title: string;
  updated_at: string;
}

export interface CoachMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tokens: number;
}

export interface CoachConversationDetail {
  id: string;
  title: string;
  messages: CoachMessageItem[];
}

export interface CoachMemoryItem {
  id: string;
  source_type: string;
  source_id: string | null;
  text: string;
  created_at: string;
}

export interface SyncTimerEventPushItem {
  id: string;
  kind: 'start' | 'pause' | 'reset' | 'backdate';
  at_ms: number;
  payload?: { start_time_ms?: number };
  device_id?: string;
}

export interface SyncPushResponse {
  inserted_count: number;
  skipped_duplicates: number;
  timer: {
    is_running: boolean;
    current_lap_start_ms: number | null;
    accumulated_ms: number;
    streak_initial_start_ms: number | null;
  };
  server_time_ms: number;
}
