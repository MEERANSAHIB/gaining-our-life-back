"""Resilience package exports (L11)."""

from app.resilience.fallback import ProviderCallOutcome, call_with_fallback

__all__ = ["ProviderCallOutcome", "call_with_fallback"]
