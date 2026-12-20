"""Deployment smoke test for the FinSight API.

Checks liveness, readiness, static assets, auth enforcement, and (with
credentials) the login -> me -> logout -> revoked-session flow.

Usage:
    python scripts/smoke_test.py                          # local default
    python scripts/smoke_test.py https://finsight-7jnk.onrender.com
    python scripts/smoke_test.py <url> --email you@x.com --password secret
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from http.cookiejar import CookieJar


def request(opener: urllib.request.OpenerDirector, method: str, url: str, payload: dict | None = None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with opener.open(req, timeout=90) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")


def check(name: str, ok: bool, detail: str = "") -> bool:
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else ""))
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description="FinSight deployment smoke test")
    parser.add_argument("base_url", nargs="?", default="http://localhost:8000")
    parser.add_argument("--email", default=None)
    parser.add_argument("--password", default=None)
    parser.add_argument("--signup", action="store_true", help="sign up the account first if it does not exist")
    args = parser.parse_args()

    base = args.base_url.rstrip("/")
    results: list[bool] = []

    anon = urllib.request.build_opener()
    anon.addheaders = [("User-Agent", "finsight-smoke-test")]

    status, body = request(anon, "GET", f"{base}/healthz")
    results.append(check("GET /healthz", status == 200 and '"ok"' in body, f"{status} {body[:80]}"))

    status, body = request(anon, "GET", f"{base}/api/health")
    results.append(check("GET /api/health (db readiness)", status == 200, f"{status} {body[:80]}"))

    status, body = request(anon, "GET", f"{base}/")
    results.append(check("GET / serves frontend", status == 200 and "<html" in body.lower(), str(status)))

    status, _ = request(anon, "GET", f"{base}/api/transactions")
    results.append(check("GET /api/transactions rejects anonymous", status == 401, str(status)))

    status, _ = request(anon, "GET", f"{base}/api/monetization/plans")
    results.append(check("GET /api/monetization/plans", status == 200, str(status)))

    if args.email and args.password:
        jar = CookieJar()
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        opener.addheaders = [("User-Agent", "finsight-smoke-test")]

        if args.signup:
            status, body = request(opener, "POST", f"{base}/api/auth/signup", {"email": args.email, "password": args.password, "name": "Smoke Test"})
            print(f"INFO  signup -> {status} {body[:120]}")

        status, body = request(opener, "POST", f"{base}/api/auth/login", {"email": args.email, "password": args.password})
        ok = status == 200
        results.append(check("POST /api/auth/login", ok, f"{status} {body[:120]}"))

        if ok:
            status, _ = request(opener, "GET", f"{base}/api/auth/me")
            results.append(check("GET /api/auth/me authenticated", status == 200, str(status)))

            status, _ = request(opener, "POST", f"{base}/api/auth/logout")
            results.append(check("POST /api/auth/logout", status == 204, str(status)))

            status, _ = request(opener, "GET", f"{base}/api/auth/me")
            results.append(check("session revoked after logout", status == 401, str(status)))
    else:
        print("SKIP  authenticated flow (pass --email/--password to enable)")

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
