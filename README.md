# FinSight

**Understand your money. Predict your future. Decide smarter.**

FinSight is an India-first personal finance application for recording transactions and understanding spending in INR. It combines transaction management, statement imports, budgets, savings goals, financial summaries, forecasting, and an AI financial analyst.

> **Project status:** FinSight is an educational prototype, not a production financial service. Its summaries are informational and are not financial, tax, investment, or credit advice.

## What works today

- Account signup, login, logout, change-password, and account deletion using an HTTP-only session cookie. Password changes and logout revoke existing sessions server-side.
- User-scoped manual transaction management: create, edit, delete, search (description, merchant, category, and notes), cursor-paginated browsing (`POST /api/ledger/search`), bulk recategorization (`PATCH /api/ledger/category`), and CSV export.
- Transaction split into categorized parts, and delete-with-undo: deleted transactions are stashed and can be restored.
- Dashboard totals, monthly summaries, category insights, and a rule-based financial health indicator with a confidence label.
- Monthly category budgets with one-tap suggestions, savings goals, what-if scenario simulation, and in-app budget alerts with per-user notification preferences.
- India-oriented merchant and UPI description normalization.
- Conservative recurring-payment candidates based on repeated expenses with stable amounts and regular intervals; candidates can be marked reviewed.
- Heuristic category-level anomaly flags; flagged items can be dismissed per user.
- Cash-flow forecast from historical monthly trends. With two or more months of both income and expense data it produces a trend estimate; with a single month it falls back to a clearly-labeled preliminary flat average with a wider range. The UI states plainly when data is insufficient.
- Statement import for CSV, Excel (`.xlsx` and `.xls`), and selectable-text PDF, with preview, confirmation, duplicate checks, SQL-backed import history and rollback.
- An AI financial analyst (copilot): every figure is computed by deterministic rules; an optional LLM (Groq) only rephrases the answer. Each reply shows the tool that ran and an evidence panel. Without `GROQ_API_KEY`, the deterministic reply is served as-is.
- A client-side demo mode ("Explore demo data") that loads a synthetic ~6-month dataset for trying the app without importing anything.
- SQLite for local development; SQL databases and a MongoDB production path are supported. MongoDB is the configured production store on Render.
- Multi-stage `Dockerfile` builds the frontend and serves API + static UI in one container.

### Important limitations

- Scanned PDFs, receipt images, and OCR are not supported; scanned/image-only PDFs return a clear error instead of silently importing nothing.
- PDF extraction handles selectable text across common Indian statement date formats (`DD/MM/YYYY`, `YYYY-MM-DD`, `DD Mon YYYY`, `Mon DD, YYYY`, optional time) and `Dr`/`Cr`/`Withdrawal`/`Deposit` markers in either position; long digit strings without a marker or decimal are skipped as likely reference numbers. Check the preview before importing — narrations containing bare numbers can still be ambiguous.
- Health scores and anomaly flags are heuristics, and cash-flow output is a historical trend estimate — not a trained or evaluated ML forecast. Copilot answers are grounded in recorded transactions only; the LLM layer never computes figures.
- Recurring-payment results are heuristic candidates, not verified subscriptions or bills.
- Forecasting requires at least three recorded months. Results depend on the transactions provided and should not be treated as guaranteed predictions.
- Multi-currency accounting is not implemented; the product is INR-oriented.
- Plan names, prices (stored in paise), feature descriptions, and entitlements come from the database-backed catalog. Razorpay checkout is implemented end-to-end — `POST /api/monetization/orders` creates a provider order, `POST /api/monetization/verify` checks the payment signature and confirms the order status with Razorpay before marking the subscription verified, and `POST /api/monetization/webhook` processes signature-verified subscription lifecycle events. It activates only when `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` are set, a plan is flagged `purchasable`, and the deployment uses relational storage (Mongo deployments return 503). Default plans ship `purchasable=false` because no routes gate features on entitlements yet — flip the flag only after paid features exist. `/api/monetization/admin/metrics` requires an admin role and relational storage.
- Authentication applies a 10-failure-per-15-minute limiter per client address and endpoint. Failures are persisted in the app database, so the window is shared across workers and survives restarts; an in-memory fallback is used only if the store is unreachable.
- Per-user quotas limit copilot calls (40/hour) and statement imports (30/day). These are in-memory per worker — they blunt abusive clients but are not a global quota across multiple workers.
- Sessions are stateless signed cookies with a 30-day expiry plus a per-user server-side revocation marker; logout, password change, and account deletion invalidate outstanding tokens.
- Signup still returns HTTP 409 for a duplicate address. Its message is generic, but the status code can still reveal that an address is registered until an email-verification flow exists.
- `GET /api/transactions` still returns a user's full filtered list for dashboard/report consumers; large ledgers should use the cursor-paginated `POST /api/ledger/search` endpoint (limit ≤ 100, signed cursors, date-range and facet filters).

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React 18, JavaScript/JSX, Vite, React Router, Axios, Recharts |
| API | Python, FastAPI, Pydantic, Uvicorn |
| Data processing | Pandas, `openpyxl`, `xlrd`, and `pypdf` |
| AI polish | Optional Groq chat-completions call (`GROQ_API_KEY`) that only rephrases deterministic answers |
| Persistence | SQLAlchemy with SQLite/PostgreSQL; PyMongo for the production store |
| Billing | Plan catalog and entitlement resolution; Razorpay integration points stubbed pending credentials |
| Tests | Pytest and FastAPI `TestClient` |
| Deployment | Render (primary), Dockerfile, Render Blueprint, Vercel config, GitHub Actions CI |

See the [repository audit and roadmap](docs/repository-audit-and-roadmap.md) for architectural details, known risks, and staged next steps.

## Run locally

### Prerequisites

- Python 3.10 or later (CI currently runs Python 3.12)
- Node.js 20 and npm
- Git

### 1. Install dependencies

From the repository root, create a Python environment and install the backend and test dependencies:

**Windows PowerShell**

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
```

**macOS/Linux**

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
cp .env.example .env
```

Set `AUTH_SECRET` in `.env` to a private random value of at least 32 characters. Keep `.env` local; never commit or share its contents. Leave `MONGODB_URI` blank to use the local SQLite database. Optionally set `GROQ_API_KEY` to enable the conversational polish layer for copilot replies.

Install the frontend dependencies:

```powershell
npm --prefix frontend ci
```

### 2. Start the API

In a terminal at the repository root, with the Python environment activated:

```powershell
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

The API is available at `http://localhost:8000`; interactive API documentation is at `http://localhost:8000/docs`.

### 3. Start the frontend

In a second terminal:

```powershell
cd frontend
npm run dev
```

Open the local URL printed by Vite. Keep the API and frontend terminals running while using the app.

### 4. Run checks

From the repository root:

```powershell
python -m pytest -q
```

Build the frontend:

```powershell
npm --prefix frontend run build
```

GitHub Actions runs the backend tests and frontend production build on pushes and pull requests.

## Configuration

The application loads a root `.env` file when present. Available settings:

| Variable | Purpose | Local default |
| --- | --- | --- |
| `AUTH_SECRET` | Signs session tokens; set a private value of at least 32 characters. | Must be configured |
| `DATABASE_URL` | SQLAlchemy database URL. | `sqlite:///data/processed/finsight.db` |
| `MONGODB_URI` | Optional MongoDB connection string. | Blank (SQLite) |
| `MONGODB_DATABASE` | MongoDB database name. | `finsight` |
| `GROQ_API_KEY` | Enables LLM polish for copilot replies (phrasing only; figures stay deterministic). | Unset (deterministic replies) |
| `GROQ_MODEL` | Groq chat model override. | `openai/gpt-oss-120b` |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Reserved for payment checkout; orders/verify currently return 503. | Unset |
| `COOKIE_SAMESITE` | Session-cookie SameSite policy (`lax`, `strict`, or `none`). | `lax` |
| `COOKIE_SECURE` | Require HTTPS for the session cookie. | `false` locally |
| `CORS_ORIGINS` | Comma-separated allowed origins for a separate frontend. | Built-in localhost list |
| `LOG_LEVEL` | Application log level. | `INFO` |

When running on Render, the app requires MongoDB rather than falling back to SQLite on the service's temporary filesystem. Configure a reachable Atlas cluster and valid credentials before deployment.

## Statement imports

Accepted formats are CSV, Excel (`.xlsx` and `.xls`), and text-based PDF. Uploads are limited to **10 MB** and **100,000 rows**.

The standard CSV columns are:

```csv
date,description,amount,type
2026-10-01,Monthly salary,75000,Income
2026-10-03,Weekly groceries,2450.75,Expense
```

Headers are case-insensitive; surrounding whitespace is ignored. Optional columns are `transaction_id`, `category`, `payment_method`, `merchant`, and `notes`.

The import flow validates the file, parses and normalizes transaction rows, previews valid records and bounded row-level rejection reasons, then waits for user confirmation before saving. Invalid dates, amounts, descriptions, and transaction types are rejected once per row. Monetary parsing uses `Decimal` and rounds to paise. Known merchant and UPI rules can fill missing merchant, category, and payment-method values; categorization confidence is left unset because no calibrated model is available.

Imports append rather than replace existing transactions. Rows without source IDs receive stable user-scoped fingerprints; matching prior imports are skipped, while repeated identical rows within one statement are retained. SQL-backed imports record a batch and can be rolled back. **Review the preview before confirming.** OCR, scanned-document extraction, and receipt-image processing are not supported.

A sample statement is available at [`frontend/public/data/sample_transactions.csv`](frontend/public/data/sample_transactions.csv) and is served at `/data/sample_transactions.csv` after deployment. The API also serves it at `GET /api/import/sample.csv`.

## API overview

Application API routes use the `/api` prefix. User-data endpoints require a signed-in user; public routes include the health check and plan preview.

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | API and persistence health check |
| `POST` | `/api/auth/signup` | Create an account |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/logout` | Sign out (revokes sessions) |
| `POST` | `/api/auth/change-password` | Change password (revokes sessions) |
| `GET` | `/api/auth/me` | Get the current user |
| `DELETE` | `/api/auth/me` | Delete the account |
| `GET` | `/api/dashboard` | Dashboard totals, monthly values, categories, and recent transactions |
| `GET`, `POST` | `/api/transactions` | List (search/type/category filters) or create transactions |
| `PUT`, `DELETE` | `/api/transactions/{transaction_id}` | Update or delete a transaction (delete stashes for undo) |
| `POST` | `/api/ledger/search` | Cursor-paginated transaction search (limit ≤ 100, signed cursors, date range, category facets) |
| `PATCH` | `/api/ledger/category` | Atomically recategorize up to 100 selected transactions |
| `GET` | `/api/transactions/deleted` | List stashed (deleted) transactions |
| `POST` | `/api/transactions/{transaction_id}/restore` | Restore a stashed transaction |
| `POST` | `/api/transactions/{transaction_id}/split` | Split a transaction into categorized parts |
| `GET` | `/api/budgets` | List budgets |
| `GET` | `/api/budgets/suggestions` | Suggested budgets from recorded spending |
| `POST`, `PUT`, `DELETE` | `/api/budgets[/{budget_id}]` | Create/update or delete a budget |
| `GET`, `POST` | `/api/goals` | List or create savings goals |
| `PUT`, `DELETE` | `/api/goals/{goal_id}` | Update or delete a goal |
| `POST` | `/api/simulate/what-if` | Scenario calculation from recorded averages and assumptions |
| `GET`, `PUT` | `/api/alerts/preferences` | Read or update notification preferences |
| `GET` | `/api/alerts` | In-app budget-threshold alerts |
| `POST` | `/api/alerts/{alert_id}/read` | Mark an alert read |
| `GET` | `/api/analytics/expenses` | Expense totals by period/category |
| `GET` | `/api/analytics/income` | Income totals |
| `GET` | `/api/analytics/savings` | Savings and savings-rate figures |
| `GET` | `/api/analytics/monthly` | Monthly aggregates |
| `GET` | `/api/analytics/statistics` | Spending statistics |
| `GET` | `/api/analytics/health-score` | Rule-based financial health indicator with confidence |
| `GET` | `/api/insights` | Rule-based financial insights |
| `GET` | `/api/insights/summary` | Health score, anomalies, recurring candidates, and insights from one analysis read |
| `GET` | `/api/analytics/anomalies` | Heuristic category-level spending flags |
| `POST` | `/api/analytics/anomalies/dismissal` | Dismiss an anomaly flag |
| `GET` | `/api/analytics/recurring` | Candidate recurring payments from regular, stable expenses |
| `POST` | `/api/analytics/recurring/marks` | Mark a recurring candidate reviewed |
| `GET` | `/api/analytics/forecast` | Trend estimate with ≥3 months; labeled preliminary flat average with 1–2 months |
| `POST` | `/api/ai/copilot` | Deterministic analysis of the signed-in user's data, optionally LLM-polished |
| `POST` | `/api/import/preview` | Preview a supported statement |
| `GET` | `/api/import/sample.csv` | Download the sample statement |
| `POST` | `/api/import` | Save a confirmed statement (`confirm=true`) |
| `GET` | `/api/import/batches` | List SQL-backed import batches |
| `POST` | `/api/import/batches/{batch_id}/rollback` | Roll back an SQL-backed import batch |
| `GET` | `/api/export/csv` | Export the signed-in user's transactions |
| `GET` | `/api/monetization/plans` | Preview plan information |
| `GET` | `/api/monetization/subscription` | Read subscription state |
| `POST` | `/api/monetization/orders` | Create a Razorpay order (503 until keys configured and plan purchasable; relational storage only) |
| `POST` | `/api/monetization/verify` | Verify payment signature + provider order status, then activate subscription |
| `POST` | `/api/monetization/webhook` | Signature-verified Razorpay subscription lifecycle events |
| `GET` | `/api/monetization/admin/metrics` | Admin revenue metrics (admin role, relational storage only) |

Use `/docs` while the API is running for the interactive OpenAPI documentation.

## Database migrations

The Alembic migrations support fresh and existing SQLite/PostgreSQL schemas. Set `DATABASE_URL` to the intended SQL database, then run:

```powershell
python -m alembic upgrade head
```

The application still runs a compatibility `create_all` setup on startup. Deployment-time migrations are not wired into the Render Blueprint. The current Render setup uses MongoDB, which is not managed by these Alembic migrations; Mongo collections are created/updated by the store layer at runtime. Resolve the persistence and migration strategy before applying future schema changes in production.

## Deployment

### Render (primary configuration)

The repository includes a `Dockerfile` (multi-stage: builds the frontend, serves API + static UI in one container) and a Render Blueprint in `render.yaml`. To deploy:

1. Create or sync a Blueprint from this repository.
2. Create a MongoDB Atlas cluster and database user.
3. Configure the `MONGODB_URI` Blueprint variable with the Atlas connection string; allow the Render service to connect through Atlas Network Access.
4. Keep the generated `AUTH_SECRET`; ensure `COOKIE_SECURE=true` and `COOKIE_SAMESITE=lax`.
5. Optionally set `GROQ_API_KEY` for conversational copilot replies.
6. Deploy and verify `/healthz` and `/api/health`. Render deploys are manual — use **Manual Deploy → Deploy latest commit** after pushing.

Render's free service filesystem is temporary. Do not rely on local SQLite for persistent production data. The app deliberately fails visibly if MongoDB is unavailable instead of silently switching to ephemeral storage.

For an existing Render Web Service, use the repository root as the root directory and these commands:

```text
Build: pip install -r requirements.txt && npm --prefix frontend ci && npm --prefix frontend run build
Start: uvicorn backend.main:app --host 0.0.0.0 --port $PORT
Health check: /healthz
```

Or deploy the `Dockerfile` directly. Vercel configuration is also present, but Render is the primary documented deployment path. Environment variables configured on one provider are not available to the other.

## Project layout

```text
backend/                 FastAPI app, routes, services, and configuration
frontend/                React app, styles, assets, and sample statement
src/analytics/           Financial summaries and heuristic analysis
src/data/                Statement parsing, validation, and cleaning
src/database/            SQLAlchemy models, MongoDB store, and repository
src/billing/             Plan catalog, entitlements, and payment provider hooks
alembic/                 SQL schema migrations
tests/                   Backend, API, import, and migration tests
docs/                    Repository audit and implementation roadmap
Dockerfile               Multi-stage production image
render.yaml              Render Blueprint
vercel.json              Vercel routing configuration
```

## Troubleshooting

- **The root page returns `{"detail":"Not Found"}`:** confirm the frontend build completed and deploy the latest commit; the production build should create `frontend/dist/index.html`.
- **Render reports a MongoDB DNS or connection failure:** check the Atlas URI, database user, cluster status, and Network Access rules. Do not put database credentials in source files.
- **The health check fails:** inspect the service logs and verify MongoDB connectivity; Render checks `/healthz`.
- **Sign-in or sign-up fails:** verify that `AUTH_SECRET` is configured and MongoDB is reachable on Render.
- **Copilot replies are plain text:** set `GROQ_API_KEY`; without it the deterministic reply is served unchanged (figures are identical either way).
- **A statement row is skipped:** inspect its row number and field-level errors in the import preview. Check that the file uses a supported format and required fields.
- **Scanned PDF import fails:** expected — OCR is not supported; export a CSV/Excel from the source instead.

## Further reading

- [Repository audit and implementation roadmap](docs/repository-audit-and-roadmap.md)
- [Sample transaction statement](frontend/public/data/sample_transactions.csv)
