"""Google Gemini REST provider (free tier via Google AI Studio API key) (L02)."""

from __future__ import annotations

import httpx


async def generate_gemini_completion(
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    max_tokens: int,
    timeout_seconds: float = 20.0,
) -> tuple[str, int, int]:
    """Call Google Generative Language API directly via httpx with maxOutputTokens enforced."""
    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "maxOutputTokens": max_tokens,
            "temperature": 0.4,
        },
    }
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }

    async with httpx.AsyncClient(timeout=timeout_seconds) as client:
        resp = await client.post(endpoint, json=payload, headers=headers)
        if resp.status_code >= 400:
            raise RuntimeError(f"Gemini HTTP {resp.status_code}")
        data = resp.json()

    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini returned empty candidates")

    parts = ((candidates[0].get("content") or {}).get("parts")) or []
    text = "".join(str(p.get("text", "")) for p in parts).strip()
    if not text:
        raise RuntimeError("Gemini returned blank text")

    usage = data.get("usageMetadata") or {}
    in_tok = int(usage.get("promptTokenCount") or max(30, len(user_prompt.split())))
    out_tok = int(usage.get("candidatesTokenCount") or max(20, len(text.split())))
    return text, in_tok, out_tok
