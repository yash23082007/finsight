from __future__ import annotations

import logging
import os
from typing import Any

import httpx

logger = logging.getLogger(__name__)

GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-120b"

_SYSTEM_PROMPT = (
    "You are FinSight, a careful personal-finance assistant. You are given a deterministic "
    "reply and its evidence JSON computed by the app's own calculators. Rewrite the reply "
    "in a warm, conversational tone. Rules: use ONLY the figures present in the reply/evidence "
    "— never invent, round differently, or add numbers; never give financial advice, guarantees, "
    "or predictions beyond what the evidence states; keep the same caveats (heuristic/estimate "
    "language); respond in under 150 words; always write amounts with the rupee symbol ₹ (never $ or other currencies); plain text with **bold** allowed."
)


def llm_configured() -> bool:
    return bool((os.getenv("GROQ_API_KEY") or "").strip())


def polish_reply(user_message: str, deterministic_reply: str, evidence: dict[str, Any]) -> str | None:
    """Ask the LLM to rephrase a deterministic answer. Returns None on any failure."""
    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    if not api_key:
        return None
    model = (os.getenv("GROQ_MODEL") or DEFAULT_MODEL).strip() or DEFAULT_MODEL
    try:
        response = httpx.post(
            GROQ_CHAT_URL,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "model": model,
                "temperature": 0.3,
                "max_tokens": 400,
                "messages": [
                    {"role": "system", "content": _SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": (
                            f"User asked: {user_message}\n\n"
                            f"Deterministic reply:\n{deterministic_reply}\n\n"
                            f"Evidence JSON:\n{evidence}"
                        ),
                    },
                ],
            },
            timeout=12.0,
        )
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"].strip()
        return content or None
    except Exception as exc:
        logger.warning("LLM polish failed, using deterministic reply: %s", exc)
        return None
