import type { DayPart, LapRecord, TimerState } from '../types/detox';

export const PLATFORM_OPTIONS = [
  'Instagram',
  'YouTube / Shorts',
  'TikTok / Reels',
  'X / Twitter',
  'Reddit',
  'Facebook',
  'LinkedIn',
  'WhatsApp / Telegram',
  'Other',
] as const;

export const TRIGGER_OPTIONS = [
  'Boredom',
  'Muscle Memory / Phone Unlock',
  'Stuck on a Hard Task',
  'Procrastinating',
  'In Bed / Waking or Sleeping',
  'Notification',
  'Stress / Overwhelmed',
  'Lonely / Tired',
  'Waiting / In Transit',
] as const;

export const FEELING_BEFORE_OPTIONS = [
  'Anxious',
  'Restless',
  'Bored',
  'Brain-Fogged',
  'Stressed',
  'Curious',
  'Tired',
  'Urge / Craving',
] as const;

export const FEELING_AFTER_OPTIONS = [
  'Guilty',
  'Drained',
  'Regretful',
  'Numb',
  'Still Bored',
  'Distracted',
  'Relieved',
  'Motivated to Reset',
] as const;

export const RELAPSE_DURATION_OPTIONS = [
  '< 5 mins',
  '15 mins',
  '30 mins',
  '1+ hour',
] as const;

export const NEGATIVE_AFTER_FEELINGS = [
  'Regretful',
  'Brain-Fogged',
  'Still Bored',
  'Guilty',
  'Drained',
  'Distracted',
  'Anxious',
  'Numb',
] as const;

export const MILESTONES = [
  { id: 'm1', title: 'Day One Hero', targetHours: 24, desc: '24 hours social-free' },
  { id: 'm2', title: 'Three-Day Reset', targetHours: 72, desc: '3 full days clean' },
  { id: 'm3', title: 'One Week Warrior', targetHours: 168, desc: '7 days freedom' },
  { id: 'm4', title: 'Habit Breaker', targetHours: 336, desc: '14 days mastered' },
  { id: 'm5', title: 'Life Reclaimed', targetHours: 720, desc: '30 days transformed' },
] as const;

export function createIdleTimer(): TimerState {
  return {
    is_running: false,
    current_lap_start_ms: null,
    accumulated_ms: 0,
    streak_initial_start_ms: null,
    urges_defeated: 0,
  };
}

export function getElapsedMs(timer: TimerState, nowMs = Date.now()): number {
  if (timer.is_running && timer.current_lap_start_ms) {
    return Math.max(0, timer.accumulated_ms + (nowMs - timer.current_lap_start_ms));
  }
  return Math.max(0, timer.accumulated_ms);
}

export function formatDurationCompact(ms: number): string {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}

export function formatHoursLabel(ms: number): string {
  const hrs = ms / (1000 * 60 * 60);
  if (hrs >= 48) return `${(hrs / 24).toFixed(1)} days (${hrs.toFixed(1)} hrs)`;
  return `${hrs.toFixed(2)} hrs`;
}

export function getTimeOfDayBucket(
  dateObj: Date,
): 'Morning' | 'Afternoon' | 'Evening' | 'Late Night' {
  const hour = dateObj.getHours();
  if (hour >= 6 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 17) return 'Afternoon';
  if (hour >= 17 && hour < 22) return 'Evening';
  return 'Late Night';
}

export function formatDateTimeReadable(epochMs: number | null): string {
  if (!epochMs) return '';
  return new Date(epochMs).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getClockDayPart(date = new Date()): DayPart {
  const h = date.getHours();
  if (h >= 6 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

export function getSampleLaps(): LapRecord[] {
  const now = Date.now();
  const hr = 3600 * 1000;
  return [
    {
      id: `local-demo-3`,
      duration_ms: 19.75 * hr,
      hours_avoided: 19.75,
      started_at_ms: now - 29 * hr,
      relapsed_at_ms: now - 9.25 * hr,
      time_of_day_bucket: 'Late Night',
      platform: 'Reddit',
      triggers: ['Boredom', 'Lonely / Tired'],
      what_happened_before: 'Finished dinner and sat on the couch without a plan for the evening.',
      feeling_before: 'Bored',
      feeling_before_note: 'Restless and under-stimulated.',
      feeling_after: 'Still Bored',
      feeling_after_note: "Mindlessly refreshed threads and didn't even enjoy it.",
      relapse_duration: '1+ hour',
      next_time_plan: 'Pick up a physical book immediately after eating dinner.',
    },
    {
      id: `local-demo-2`,
      duration_ms: 14.2 * hr,
      hours_avoided: 14.2,
      started_at_ms: now - 44 * hr,
      relapsed_at_ms: now - 29.8 * hr,
      time_of_day_bucket: 'Afternoon',
      platform: 'YouTube / Shorts',
      triggers: ['Stuck on a Hard Task', 'Procrastinating'],
      what_happened_before: 'Hit a roadblock on a difficult task and opened a new browser tab.',
      feeling_before: 'Stressed',
      feeling_before_note: 'Felt mentally blocked and wanted quick relief.',
      feeling_after: 'Brain-Fogged',
      feeling_after_note: 'Task was still waiting for me, plus my focus was scattered.',
      relapse_duration: '15 mins',
      next_time_plan: 'Take a 5-minute walk outside instead of opening new tabs.',
    },
    {
      id: `local-demo-1`,
      duration_ms: 6.5 * hr,
      hours_avoided: 6.5,
      started_at_ms: now - 52 * hr,
      relapsed_at_ms: now - 45.5 * hr,
      time_of_day_bucket: 'Late Night',
      platform: 'Instagram',
      triggers: ['In Bed / Waking or Sleeping', 'Lonely / Tired', 'Muscle Memory / Phone Unlock'],
      what_happened_before: 'Brought phone to bed to set alarm, thumb automatically tapped Instagram.',
      feeling_before: 'Tired',
      feeling_before_note: 'Exhausted after long day, wanted 5 mins of distraction.',
      feeling_after: 'Regretful',
      feeling_after_note: 'Scrolled reels for 45 mins and lost sleep.',
      relapse_duration: '30 mins',
      next_time_plan: 'Put phone on charging desk across the bedroom.',
    },
  ];
}
