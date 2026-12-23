/**
 * Client-side crisis keyword check (F7/F6) — runs instantly offline before any network or AI call.
 */
const CRISIS_RE =
  /\b(kill myself|end my life|suicide|suicidal|want to die|self[- ]harm|hurt myself)\b/i;

export function hasCrisisKeywords(text: string): boolean {
  return CRISIS_RE.test(text);
}

export const CRISIS_HELP_TEXT =
  'If you are feeling overwhelmed, please reach out for free 24/7 support: Tele-MANAS 14416 (India) or a trusted person near you.';
