from __future__ import annotations

import logging
from collections import OrderedDict, deque
from hashlib import sha256
from threading import Lock
from time import monotonic, time

from fastapi import HTTPException, Request

logger = logging.getLogger(__name__)


class AuthAttemptLimiter:
    """Failure window for authentication endpoints.

    Failures are persisted to the app database (Mongo ``auth_attempts``
    collection or the ``auth_attempts`` SQL table) so the window survives
    restarts and is shared across workers. In-memory buckets remain as a
    fallback when the store is unavailable, and for callers that pass an
    explicit ``now`` value (unit tests).
    """

    def __init__(self, max_attempts: int = 10, window_seconds: int = 900, max_keys: int = 10_000):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._failures: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = Lock()

    @staticmethod
    def _key(client_address: str, action: str) -> str:
        return sha256(f"{action}:{client_address}".encode("utf-8")).hexdigest()

    @staticmethod
    def _store():
        try:
            from backend.core.deps import store

            return store
        except Exception:
            return None

    def _persistent_failures(self, bucket_key: str) -> list[float] | None:
        """Wall-clock failure timestamps within the window, or None if unavailable."""
        store = self._store()
        if store is None:
            return None
        since = time() - self.window_seconds
        try:
            if store.mongo is not None:
                return store.mongo.recent_auth_failures(bucket_key, since)
            from src.database.models import AuthAttempt

            session = store.session()
            try:
                rows = (
                    session.query(AuthAttempt.attempted_at)
                    .filter(AuthAttempt.bucket_key == bucket_key, AuthAttempt.attempted_at >= since)
                    .all()
                )
                return [row[0] for row in rows]
            finally:
                session.close()
        except Exception as exc:
            logger.warning("Auth rate limiter persistence read failed: %s", exc)
            return None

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
        key = self._key(client_address, action)
        if now is None:
            failures = self._persistent_failures(key)
            if failures is not None:
                failures.sort()
                if len(failures) >= self.max_attempts:
                    retry_after = max(1, int(self.window_seconds - (time() - failures[0])))
                    raise HTTPException(
                        status_code=429,
                        detail="Too many authentication attempts. Wait before trying again.",
                        headers={"Retry-After": str(retry_after)},
                    )
                return
            now = monotonic()
        current = now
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
        key = self._key(client_address, action)
        if now is None:
            store = self._store()
            if store is not None:
                try:
                    if store.mongo is not None:
                        store.mongo.record_auth_failure(key, time())
                    else:
                        from src.database.models import AuthAttempt

                        session = store.session()
                        try:
                            session.add(AuthAttempt(bucket_key=key, attempted_at=time()))
                            session.commit()
                        finally:
                            session.close()
                    return
                except Exception as exc:
                    logger.warning("Auth rate limiter persistence write failed: %s", exc)
            now = monotonic()
        current = now
        with self._lock:
            failures = self._active_failures(key, current)
            if not failures and key not in self._failures and len(self._failures) >= self.max_keys:
                self._failures.popitem(last=False)
            failures.append(current)
            self._failures[key] = failures
            self._failures.move_to_end(key)

    def clear(self, client_address: str, action: str) -> None:
        key = self._key(client_address, action)
        store = self._store()
        if store is not None:
            try:
                if store.mongo is not None:
                    store.mongo.clear_auth_failures(key)
                else:
                    from src.database.models import AuthAttempt

                    session = store.session()
                    try:
                        session.query(AuthAttempt).filter(AuthAttempt.bucket_key == key).delete()
                        session.commit()
                    finally:
                        session.close()
            except Exception as exc:
                logger.warning("Auth rate limiter persistence clear failed: %s", exc)
        with self._lock:
            self._failures.pop(key, None)

    def reset(self) -> None:
        """Clear both the in-memory window and persisted failures; used by tests."""
        store = self._store()
        if store is not None:
            try:
                if store.mongo is not None:
                    store.mongo.clear_all_auth_failures()
                else:
                    from src.database.models import AuthAttempt

                    session = store.session()
                    try:
                        session.query(AuthAttempt).delete()
                        session.commit()
                    finally:
                        session.close()
            except Exception as exc:
                logger.warning("Auth rate limiter persistence reset failed: %s", exc)
        with self._lock:
            self._failures.clear()


def request_client_address(request: Request) -> str:
    # Do not trust X-Forwarded-For here; only enable proxy headers behind a trusted proxy.
    return request.client.host if request.client else "unknown"


auth_attempt_limiter = AuthAttemptLimiter()
