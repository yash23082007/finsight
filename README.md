# FinSight

**Understand your money. Predict your future. Decide smarter.**

FinSight is an India-first personal finance application for recording transactions and understanding spending in INR. It combines transaction management, statement imports, budgets, savings goals, financial summaries, and a deterministic financial copilot.

> **Project status:** FinSight is an educational prototype, not a production financial service. Its summaries are informational and are not financial, tax, investment, or credit advice.

## What works today

- Account signup, login, and logout using an HTTP-only session cookie.
- User-scoped manual transaction management and CSV export.
- Dashboard totals, monthly summaries, category insights, and a rule-based financial health indicator.
- Monthly category budgets, savings goals, scenario simulation, and in-app budget alerts.
- India-oriented merchant and UPI description normalization.
- Conservative recurring-payment candidates based on repeated expenses with stable amounts and regular intervals.
- Statement import for CSV, Excel (`.xlsx` and `.xls`), and selectable-text PDF, with preview, confirmation, duplicate checks, and SQL-backed import history and rollback.
- A deterministic financial copilot that calculates responses from the signed-in user's recorded transactions.
- SQLite for local development; SQL databases and an optional MongoDB persistence path are supported.

### Important limitations

- Scanned PDFs, receipt images, and OCR are not supported.
- PDF extraction handles selectable text and a limited set of transaction-line formats; check the preview before importing.
- The copilot does not use an LLM. Health scores and anomaly flags are heuristics, and cash-flow output is a historical trend estimate—not a trained or evaluated ML forecast.
- Recurring-payment results are heuristic candidates, not verified subscriptions or bills.
- Forecasting requires at least three recorded months. Results depend on the transactions provided and should not be treated as guaranteed predictions.
- Multi-currency accounting is not implemented; the product is INR-oriented.
- Plan names, prices (stored in paise), feature descriptions, and entitlements come from the database-backed catalog. Paid plans remain previews: checkout, verified provider webhooks, paid reports, and family accounts are not implemented, and paid plans are not purchasable.
- Authentication applies a 10-failure-per-15-minute limiter per client address and endpoint. Failures are persisted in the app database, so the window is shared across workers and survives restarts; an in-memory fallback is used only if the store is unreachable.
- Sessions are stateless signed cookies with a 30-day expiry. Logout and account deletion revoke sessions server-side via a per-user revocation marker; a token copied before revocation stays valid only until expiry or secret rotation.
- Signup still returns HTTP 409 for a duplicate address. Its message is generic, but the status code can still reveal that an address is registered until an email-verification flow exists.
- MongoDB is the production store and supports transactions, budgets, goals, alerts, import batches with rollback, and user preferences. The relational (SQLite/PostgreSQL) path is retained for development and tests.
- A multi-stage `Dockerfile` and `.dockerignore` build the frontend and serve the API + static UI in one container. API requests are logged with method, path, status, and duration; unhandled exceptions return a generic 500 and are logged server-side.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React 18, JavaScript/JSX, Vite, React Router, Axios, Recharts |
| API | Python, FastAPI, Pydantic, Uvicorn |
| Data processing | Pandas, `openpyxl`, `xlrd`, and `pypdf` |
| Persistence | SQLAlchemy with SQLite/PostgreSQL; optional PyMongo |
| Tests | Pytest and FastAPI `TestClient` |
| Deployment configuration | Render Blueprint and Vercel configuration; GitHub Actions CI |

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

Set `AUTH_SECRET` in `.env` to a private random value of at least 32 characters. Keep `.env` local; never commit or share its contents. Leave `MONGODB_URI` blank to use the local SQLite database.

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
| `COOKIE_SAMESITE` | Session-cookie SameSite policy (`lax`, `strict`, or `none`). | `lax` |
| `COOKIE_SECURE` | Require HTTPS for the session cookie. | `false` locally |
| `CORS_ORIGINS` | Comma-separated allowed origins for a separate frontend. | Blank |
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

A sample statement is available at [`frontend/public/data/sample_transactions.csv`](frontend/public/data/sample_transactions.csv) and is served at `/data/sample_transactions.csv` after deployment.

## API overview

Application API routes use the `/api` prefix. User-data endpoints require a signed-in user; public routes include the health check and plan preview.

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | API and persistence health check |
| `POST` | `/api/auth/signup` | Create an account |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/logout` | Sign out |
| `GET` | `/api/auth/me` | Get the current user |
| `GET` | `/api/dashboard` | Dashboard totals, monthly values, categories, and recent transactions |
| `GET`, `POST` | `/api/transactions` | List or create transactions |
| `PUT`, `DELETE` | `/api/transactions/{transaction_id}` | Update or delete a transaction |
| `GET`, `POST` | `/api/budgets` | List or create/update monthly budgets |
| `GET`, `POST` | `/api/goals` | List or create savings goals |
| `POST` | `/api/import/preview` | Preview a supported statement |
| `POST` | `/api/import` | Save a confirmed statement (`confirm=true`) |
| `GET` | `/api/import/batches` | List SQL-backed import batches |
| `POST` | `/api/import/batches/{batch_id}/rollback` | Roll back an SQL-backed import batch |
| `GET` | `/api/export/csv` | Export the signed-in user's transactions |
| `GET` | `/api/insights` | Rule-based financial insights |
| `GET` | `/api/insights/summary` | Health score, anomalies, recurring candidates, and insights from one analysis read |
| `GET` | `/api/analytics/health-score` | Rule-based financial health indicator |
| `GET` | `/api/analytics/anomalies` | Heuristic category-level spending flags |
| `GET` | `/api/analytics/recurring` | Candidate recurring payments from regular, stable expenses |
| `GET` | `/api/analytics/forecast` | Historical trend estimate when enough data is available |
| `POST` | `/api/ai/copilot` | Deterministic analysis of the signed-in user's data |
| `POST` | `/api/simulate/what-if` | Scenario calculation from recorded averages and assumptions |
| `GET` | `/api/alerts` | In-app budget-threshold alerts |
| `GET` | `/api/monetization/plans` | Preview plan information |
| `GET` | `/api/monetization/subscription` | Read subscription state |

Use `/docs` while the API is running for the interactive OpenAPI documentation.

## Database migrations

The Alembic migrations support fresh and existing SQLite/PostgreSQL schemas. Revision 0003 adds the configurable plans catalog and provider-verification fields for subscriptions. Set `DATABASE_URL` to the intended SQL database, then run:

```powershell
python -m alembic upgrade head
```

The application still runs a compatibility `create_all` setup on startup. Deployment-time migrations are not wired into the Render Blueprint. The current Render setup uses MongoDB, which is not managed by these Alembic migrations; resolve the persistence and migration strategy before applying future schema changes in production.

## Deployment

### Render (primary configuration)

The repository includes a Render Blueprint in `render.yaml`. It builds the frontend and serves it from FastAPI on the same origin. To deploy:

1. Create or sync a Blueprint from this repository.
2. Create a MongoDB Atlas cluster and database user.
3. Configure the `MONGODB_URI` Blueprint variable with the Atlas connection string; allow the Render service to connect through Atlas Network Access.
4. Keep the generated `AUTH_SECRET`; ensure `COOKIE_SECURE=true` and `COOKIE_SAMESITE=lax`.
5. Deploy and verify `/healthz` and `/api/health`.

Render's free service filesystem is temporary. Do not rely on local SQLite for persistent production data. The app deliberately fails visibly if MongoDB is unavailable instead of silently switching to ephemeral storage.

For an existing Render Web Service, use the repository root as the root directory and these commands:

```text
Build: pip install -r requirements.txt && npm --prefix frontend ci && npm --prefix frontend run build
Start: uvicorn backend.main:app --host 0.0.0.0 --port $PORT
Health check: /healthz
```

Vercel configuration is also present, but Render is the primary documented deployment path. Environment variables configured on one provider are not available to the other.

## Project layout

```text
backend/                 FastAPI app, routes, services, and configuration
frontend/                React app, styles, assets, and sample statement
src/analytics/           Financial summaries and heuristic analysis
src/data/                Statement parsing, validation, and cleaning
src/database/            SQLAlchemy models, MongoDB store, and repository
src/billing/             Plan catalog and verified entitlement resolution
alembic/                 SQL schema migrations
tests/                   Backend, API, import, and migration tests
docs/                    Repository audit and implementation roadmap
render.yaml              Render Blueprint
vercel.json              Vercel routing configuration
```

## Troubleshooting

- **The root page returns `{"detail":"Not Found"}`:** confirm the frontend build completed and deploy the latest commit; the production build should create `frontend/dist/index.html`.
- **Render reports a MongoDB DNS or connection failure:** check the Atlas URI, database user, cluster status, and Network Access rules. Do not put database credentials in source files.
- **The health check fails:** inspect the service logs and verify MongoDB connectivity; Render checks `/healthz`.
- **Sign-in or sign-up fails:** verify that `AUTH_SECRET` is configured and MongoDB is reachable on Render.
- **A statement row is skipped:** inspect its row number and field-level errors in the import preview. Check that the file uses a supported format and required fields.

## Further reading

- [Repository audit and implementation roadmap](docs/repository-audit-and-roadmap.md)
- [Sample transaction statement](frontend/public/data/sample_transactions.csv)
