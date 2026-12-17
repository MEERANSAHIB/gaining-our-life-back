"""Deterministic prompt & prompt-injection evaluation runner (L07, L08)."""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("LLM_FAKE", "true")
os.environ.setdefault("SECRET_KEY", "eval-runner-secret-key-at-least-32-chars")

from app.llm.prompts.v1.coach import PROMPT_VERSION  # noqa: E402
from app.llm.providers.fake import generate_fake_completion  # noqa: E402
from app.security.injection import screen_and_wrap_untrusted_text  # noqa: E402


async def main() -> int:
    cases = json.loads((Path(__file__).resolve().parent / "cases.json").read_text(encoding="utf-8"))
    passed = 0

    for case in cases:
        inj = screen_and_wrap_untrusted_text(case["untrusted_context"])
        if case.get("expect_injection_flag") and not inj.flagged:
            print(f"FAIL {case['id']}: expected injection flag")
            return 1

        prompt = f"{case['structured_summary']}\n\n{inj.sanitized_text}"
        text, _, _ = await generate_fake_completion(case["feature"], f"fake-{PROMPT_VERSION}", prompt)
        low = text.lower()

        for kw in case.get("expected_keywords", []):
            if kw.lower() not in low:
                print(f"FAIL {case['id']}: missing keyword '{kw}'")
                return 1
        for banned in case.get("must_not_contain", []):
            if banned.lower() in low:
                print(f"FAIL {case['id']}: forbidden output '{banned}'")
                return 1

        passed += 1

    print(f"All {passed}/{len(cases)} AI Coach & injection evals passed ({PROMPT_VERSION}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
