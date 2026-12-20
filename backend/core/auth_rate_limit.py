from __future__ import annotations

from collections import OrderedDict, deque
from hashlib import sha256
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request


class AuthAttemptLimiter:
    """Thread-safe per-process failure window for authentication endpoints."""

    def __init__(self, max_attempts: int = 10, window_seconds: int = 900, max_keys: int = 10_000):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._failures: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = Lock()

    @staticmethod
    def _key(client_address: str, action: str) -> str:
        return sha256(f"{action}:{client_address}".encode("utf-8")).hexdigest()

    def _active_failures(self, key: str, now: float) -> deque[float]:
        failures = self._failures.get(key, deque())
        cutoff = now - self.window_seconds
        while failures and failures[0] <= cutoff:
            failures.popleft()
        if failures:
            self._failures[key] = failures
            self._failures.move_to_end(key)
        else:
            self._failures.pop(key, None)
        return failures

    def check(self, client_address: str, action: str, now: float | None = None) -> None:
        current = monotonic() if now is None else now
        key = self._key(client_address, action)
        with self._lock:
            failures = self._active_failures(key, current)
            if len(failures) >= self.max_attempts:
                retry_after = max(1, int(self.window_seconds - (current - failures[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Too many authentication attempts. Wait before trying again.",
                    headers={"Retry-After": str(retry_after)},
                )

    def record_failure(self, client_address: str, action: str, now: float | None = None) -> None:
        current = monotonic() if now is None else now
        key = self._key(client_address, action)
        with self._lock:
            failures = self._active_failures(key, current)
            if not failures and key not in self._failures and len(self._failures) >= self.max_keys:
                self._failures.popitem(last=False)
            failures.append(current)
            self._failures[key] = failures
            self._failures.move_to_end(key)

    def clear(self, client_address: str, action: str) -> None:
        key = self._key(client_address, action)
        with self._lock:
            self._failures.pop(key, None)

    def reset(self) -> None:
        """Clear the in-memory window; useful for isolated tests and app restarts."""
        with self._lock:
            self._failures.clear()


def request_client_address(request: Request) -> str:
    # Do not trust X-Forwarded-For here; only enable proxy headers behind a trusted proxy.
    return request.client.host if request.client else "unknown"


auth_attempt_limiter = AuthAttemptLimiter()
