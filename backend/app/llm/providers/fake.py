"""Deterministic fake/rule-based provider for offline tests, CI, and zero-key mode (L02, L07)."""

from __future__ import annotations

import re


async def generate_fake_completion(feature: str, model: str, user_prompt: str) -> tuple[str, int, int]:
    """Return a clean, deterministic Markdown response with realistic token counts."""
    _ = model
    top_bucket = _extract_field(user_prompt, r"peak_window=([^\n;]+)") or "Late Night"
    top_trigger = _extract_field(user_prompt, r"top_trigger=([^\n;]+)") or "Boredom"
    top_platform = _extract_field(user_prompt, r"top_platform=([^\n;]+)") or "Social media"

    if feature == "urge_check":
        text = (
            "### Ride this 90-second wave\n\n"
            f"- **Notice the cue:** Urges often hit around **{top_trigger}**.\n"
            f"- **Reality check:** Opening **{top_platform}** promises a break, "
            "yet past laps left frustration right after.\n"
            "- **Micro-action (next 90s):** Set your phone face down across the room, "
            "drink cold water, and finish 6 slow breaths."
        )
    else:
        text = (
            "### Your Detox Pattern Action Plan\n\n"
            f"- **Protect `{top_bucket}` first:** Most slips cluster here. "
            "Put your phone out of reach 30 minutes before this window starts.\n"
            f"- **Add friction to `{top_platform}`:** Log out or hide the icon so "
            f"`{top_trigger}` stops turning into an automatic tap.\n"
            "- **10-minute reset:** Pick one physical offline action before touching a screen."
        )

    in_tokens = max(40, len(user_prompt.split()) * 2)
    out_tokens = max(30, len(text.split()) * 2)
    return text, in_tokens, out_tokens


def _extract_field(text: str, pattern: str) -> str | None:
    match = re.search(pattern, text)
    return match.group(1).strip() if match else None
