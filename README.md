# FinSight

Explore the public demo at the app root or open `/#/local` to review a CSV or text PDF in the browser. See the [implementation plan and verification guide](docs/blueprint-implementation.md) and [launch kit](docs/launch-kit.md).


**Understand your money. Predict your future. Decide smarter.**

FinSight is an India-first personal finance application for recording transactions and understanding spending in INR. It combines transaction management, statement imports, budgets, savings goals, financial summaries, forecasting, and an AI financial analyst.

## Features

- **Accounts & security** — signup, login, logout, change-password, and account deletion with HTTP-only session cookies. Sessions revoke server-side on logout, password change, and deletion. Brute-force protection on auth endpoints, per-user quotas on AI and import endpoints.
- **Transactions** — create, edit, delete, search (description, merchant, category, notes), split into categorized parts, and undo delete/edit/split. Cursor-paginated browsing with date-range filters and bulk recategorization.
- **Statement imports** — CSV, Excel (`.xlsx`/`.xls`), and text-based PDF with preview, confirmation, duplicate detection, import batches, and one-click rollback.
- **Dashboard & insights** — income/expense/savings totals, monthly trends, category breakdowns, cash-flow charts, financial health score with confidence labeling, spending anomaly flags, and recurring-payment detection.
- **Planning** — monthly category budgets with smart suggestions, savings goals, what-if scenario simulation, and configurable notifications.
- **Forecasting** — cash-flow projections with confidence ranges, from a single month of history up to full trend estimates.
- **AI Financial Analyst** — ask questions in plain language and get answers computed by deterministic rules, optionally phrased by an LLM. Every reply names the tool that ran and shows its evidence.
- **Demo mode** — explore a synthetic six-month dataset instantly, no import needed.
- **Billing-ready** — plan catalog, entitlements, Razorpay order creation, signature-verified payment confirmation, and subscription webhooks.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React 18, JavaScript/JSX, Vite, React Router, Axios, Recharts |
| API | Python, FastAPI, Pydantic, Uvicorn |
| Data processing | Pandas, `openpyxl`, `xlrd`, and `pypdf` |
| AI polish | Optional Groq chat-completions call (`GROQ_API_KEY`) that only rephrases deterministic answers |
| Persistence | SQLAlchemy with SQLite/PostgreSQL; PyMongo for the production store |
| Billing | Plan catalog, entitlement resolution, Razorpay orders/verify/webhook |
| Tests | Pytest and FastAPI `TestClient` |
| Deployment | Render (primary), Dockerfile, Render Blueprint, Vercel config, GitHub Actions CI |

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
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Payment checkout, verification, and webhook signature checks. | Unset |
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

The import flow validates the file, parses and normalizes transaction rows, previews valid records and bounded row-level rejection reasons, then waits for user confirmation before saving. Invalid dates, amounts, descriptions, and transaction types are rejected once per row. Monetary parsing uses `Decimal` and rounds to paise. Known merchant and UPI rules fill in merchant, category, and payment-method values automatically.

Imports append rather than replace existing transactions. Rows without source IDs receive stable user-scoped fingerprints; matching prior imports are skipped. SQL-backed imports record a batch and can be rolled back. **Review the preview before confirming.**

A sample statement is available at [`frontend/public/data/sample_transactions.csv`](frontend/public/data/sample_transactions.csv) and is served at `/data/sample_transactions.csv` after deployment. The API also serves it at `GET /api/import/sample.csv`.

## API overview

Application API routes use the `/api` prefix. User-data endpoints require a signed-in user; public routes include the health check, plan preview, and the Razorpay webhook.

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
| `GET` | `/api/transactions/deleted` | List stashed (deleted) transactions |
| `POST` | `/api/transactions/{transaction_id}/restore` | Restore a stashed transaction |
| `POST` | `/api/transactions/{transaction_id}/split` | Split a transaction into categorized parts |
| `POST` | `/api/ledger/search` | Cursor-paginated transaction search (limit ≤ 100, signed cursors, date range, category facets) |
| `PATCH` | `/api/ledger/category` | Atomically recategorize up to 100 selected transactions |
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
| `POST` | `/api/monetization/orders` | Create a Razorpay order |
| `POST` | `/api/monetization/verify` | Verify payment signature and activate subscription |
| `POST` | `/api/monetization/webhook` | Signature-verified Razorpay subscription lifecycle events |
| `GET` | `/api/monetization/admin/metrics` | Admin revenue metrics (admin role, relational storage only) |

Use `/docs` while the API is running for the interactive OpenAPI documentation.

## Database migrations

The Alembic migrations support fresh and existing SQLite/PostgreSQL schemas. Set `DATABASE_URL` to the intended SQL database, then run:

```powershell
python -m alembic upgrade head
```

The application also runs a compatibility `create_all` setup on startup. The current Render setup uses MongoDB, whose collections are managed by the store layer at runtime.

## Deployment

### Render (primary configuration)

The repository includes a `Dockerfile` (multi-stage: builds the frontend, serves API + static UI in one container) and a Render Blueprint in `render.yaml`. To deploy:

1. Create or sync a Blueprint from this repository.
2. Create a MongoDB Atlas cluster and database user.
3. Configure the `MONGODB_URI` Blueprint variable with the Atlas connection string; allow the Render service to connect through Atlas Network Access.
4. Keep the generated `AUTH_SECRET`; ensure `COOKIE_SECURE=true` and `COOKIE_SAMESITE=lax`.
5. Optionally set `GROQ_API_KEY` for conversational copilot replies, and the `RAZORPAY_*` variables for payments.
6. Deploy and verify `/healthz` and `/api/health`. Render deploys are manual — use **Manual Deploy → Deploy latest commit** after pushing.

Render's free service filesystem is temporary, so production data lives in MongoDB Atlas. The app fails visibly if MongoDB is unavailable rather than silently switching to ephemeral storage.

For an existing Render Web Service, use the repository root as the root directory and these commands:

```text
Build: pip install -r requirements.txt && npm --prefix frontend ci && npm --prefix frontend run build
Start: uvicorn backend.main:app --host 0.0.0.0 --port $PORT
Health check: /healthz
```

Or deploy the `Dockerfile` directly. Vercel configuration is also present, but Render is the primary documented deployment path.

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
- **Render reports a MongoDB DNS or connection failure:** check the Atlas URI, database user, cluster status, and Network Access rules.
- **The health check fails:** inspect the service logs and verify MongoDB connectivity; Render checks `/healthz`.
- **Sign-in or sign-up fails:** verify that `AUTH_SECRET` is configured and MongoDB is reachable on Render.
- **Copilot replies are plain text:** set `GROQ_API_KEY` for conversational phrasing; figures are identical either way.
- **A statement row is skipped:** inspect its row number and field-level errors in the import preview.

## Further reading

- [Repository audit and implementation roadmap](docs/repository-audit-and-roadmap.md)
- [Sample transaction statement](frontend/public/data/sample_transactions.csv)
