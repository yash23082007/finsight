from __future__ import annotations

import logging
from collections import OrderedDict, deque
from threading import Lock
from time import monotonic

from fastapi import HTTPException

logger = logging.getLogger(__name__)


class UserRateLimiter:
    """Per-user sliding-window request quota.

    In-memory and per-worker: it protects a single process from abusive
    clients (LLM spend, import parsing) but is not a global guarantee across
    multiple workers. Persistent quotas would need the shared store.
    """

    def __init__(self, max_requests: int, window_seconds: int, max_keys: int = 50_000):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = Lock()

    def check(self, user_key: str) -> None:
        now = monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            hits = self._hits.get(user_key)
            if hits is None:
                hits = deque()
                self._hits[user_key] = hits
            else:
                self._hits.move_to_end(user_key)
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (now - hits[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Rate limit reached. Please wait before trying again.",
                    headers={"Retry-After": str(retry_after)},
                )
            hits.append(now)
            if len(hits) == 1 and len(self._hits) > self.max_keys:
                self._hits.popitem(last=False)


def user_bucket(user: object, scope: str) -> str:
    user_id = user.get("id") if isinstance(user, dict) else getattr(user, "id", "anonymous")
    return f"{scope}:{user_id}"


# Generous defaults: a human user never hits these; scripts and runaway loops do.
copilot_limiter = UserRateLimiter(max_requests=40, window_seconds=3600)
import_limiter = UserRateLimiter(max_requests=30, window_seconds=86400)
