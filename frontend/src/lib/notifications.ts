/**
 * Pure milestone scheduling math for local notifications (F4).
 */
export interface UpcomingMilestone {
  id: string;
  title: string;
  fireAtMs: number;
}

const MILESTONE_HOURS: { id: string; hours: number; title: string }[] = [
  { id: 'm1', hours: 24, title: '24 hours social-free!' },
  { id: 'm2', hours: 72, title: '3 full days clean!' },
  { id: 'm3', hours: 168, title: 'One week warrior — 7 days!' },
  { id: 'm4', hours: 336, title: 'Habit breaker — 14 days!' },
  { id: 'm5', hours: 720, title: 'Life reclaimed — 30 days!' },
];

export function computeUpcomingMilestones(
  lapStartMs: number | null,
  isRunning: boolean,
  nowMs: number,
  limit = 3,
): UpcomingMilestone[] {
  if (!isRunning || !lapStartMs || lapStartMs <= 0) return [];
  return MILESTONE_HOURS.map((m) => ({
    id: m.id,
    title: m.title,
    fireAtMs: lapStartMs + m.hours * 3_600_000,
  }))
    .filter((m) => m.fireAtMs > nowMs)
    .slice(0, limit);
}
