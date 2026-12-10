# FinSight

FinSight is an India-first personal finance web app for recording transactions and reviewing financial activity in INR. It combines transaction management, document imports, budgets, goals, evidence-based summaries, and a deterministic financial copilot.

## Features

- Email and password sign-up, sign-in, and sign-out using an HTTP-only session cookie.
- Per-user transaction management, dashboard summaries, monthly budgets, savings goals, scenario simulation, in-app budget alerts, and CSV export.
- India-oriented merchant and UPI narrative normalization.
- A rule-based financial health indicator, category insights, heuristic anomaly flags, and a historical trend estimate. Forecasts need at least three recorded months; they are not evaluated ML predictions.
- A deterministic financial copilot that calculates responses from the signed-in user's data. It does not use an LLM or provide financial advice.
- CSV, Excel, and text-based PDF statement import with preview and confirmation. OCR and scanned-PDF extraction are not supported.
- Import appends safely and skips matching source IDs or normalized transaction fingerprints. SQL-backed imports record batches and support rollback; MongoDB-backed batch history and rollback are not implemented.
- Paid plan prices are previews. Razorpay checkout, paid report generation, and family accounts are not available; the UI does not simulate purchases.
- SQLite for local development and MongoDB Atlas for the included Render production setup.

## Technology

- Frontend: React 18, JavaScript/JSX, Vite, React Router, Axios, Recharts, and Lucide icons.
- API: Python, FastAPI, Pydantic, and Uvicorn.
- Data processing: Pandas.
- Persistence: SQLAlchemy with SQLite locally; PyMongo for MongoDB Atlas.
- Hosting: Render Blueprint (`render.yaml`). Vercel configuration is also included (`vercel.json`, `api/index.py`). GitHub Actions runs the CI workflow; Docker and production observability are not configured.

## Repository layout

```text
.
├── api/index.py                 # Serverless entry point
├── backend/main.py              # FastAPI app, router registration, health check, static frontend hosting
├── data/raw/                    # Source/demo data
├── frontend/
│   ├── public/data/             # Downloadable sample CSV files
│   └── src/                     # App shell, feature views, API client, styles
├── scripts/generate_dataset.py  # Generate synthetic transaction data
├── src/
│   ├── analytics/               # Insights and health score
│   ├── data/                    # CSV validation and cleaning
│   ├── database/                # SQLAlchemy, MongoDB store, models, repository
│   └── utils/                   # Formatting, constants, and logging
├── tests/                       # API, core, document parsing, and migration tests
├── requirements.txt             # Runtime Python dependencies
├── requirements-dev.txt         # Runtime plus test dependencies
├── alembic/                     # SQL schema migrations
├── render.yaml                  # Render Web Service configuration
└── vercel.json                  # Vercel frontend/API routing configuration
```

See [docs/repository-audit-and-roadmap.md](docs/repository-audit-and-roadmap.md) for the verified architecture, current gaps, migration risks, and staged implementation roadmap.

## Run locally

Run these commands from the repository root (the folder containing this README). Python 3.11+ and Node.js/npm are recommended.

### 1. Install dependencies

Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
cd frontend
npm ci
```

macOS/Linux:

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
cp .env.example .env
cd frontend
npm ci
```

Edit `.env` and set `AUTH_SECRET` to a private random value of at least 32 characters. Leave `MONGODB_URI` empty to use local SQLite, or set it to a MongoDB URI for local MongoDB development. Never commit `.env` or share its contents.

### 2. Start the API

Open a terminal at the repository root and run:

```powershell
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

On macOS/Linux, use the same command after activating the virtual environment. The local API is at `http://localhost:8000`; interactive API docs are at `http://localhost:8000/docs`.

### 3. Start the frontend

Open a second terminal, go to `frontend`, and run:

```powershell
npm run dev
```

Open the **Local** URL Vite prints (usually `http://localhost:5173`). Vite forwards `/api/*` requests to `http://127.0.0.1:8000`. Keep both terminals running. If Vite says port 5173 is busy, use the alternate URL it prints.

### 4. Run the automated tests

From the repository root with the virtual environment active:

```powershell
python -m pytest -q
```

### Database migrations

The Alembic baseline safely creates the current relational schema for a new database or adopts existing SQLite/PostgreSQL tables without deleting unowned legacy rows. Set `DATABASE_URL` for the target database, then run:

```powershell
python -m alembic upgrade head
```

The app still runs its compatibility `create_all` setup on startup. Wire Alembic into the deployment migration phase before adding future schema revisions.

## Environment variables

| Variable | Purpose | Local default / Render value |
| --- | --- | --- |
| `AUTH_SECRET` | Signs session tokens; must be at least 32 characters. | Set a private random value. Render Blueprint generates one. |
| `MONGODB_URI` | MongoDB Atlas connection string. | Blank for local SQLite; required by the Render Blueprint. |
| `MONGODB_DATABASE` | MongoDB database name. | `finsight` |
| `DATABASE_URL` | SQLAlchemy database URL when MongoDB is not used. | Local SQLite in `.env.example`. |
| `COOKIE_SAMESITE` | Session-cookie SameSite policy. | `lax` |
| `COOKIE_SECURE` | Require HTTPS for the session cookie. | `false` locally; `true` on Render. |
| `CORS_ORIGINS` | Comma-separated allowed origins for a separate frontend. | Empty for same-origin deployment. |
| `LOG_LEVEL` | Application log level. | `INFO` |

Render sets `RENDER=true`. In that environment the app refuses to fall back to local SQLite if MongoDB is missing or unreachable, because the free service filesystem is temporary. This prevents accounts and financial data from appearing to save and then disappearing after a restart.

## API overview

All application endpoints use the `/api` prefix. Transaction, budget, dashboard, and analytics routes require a signed-in user unless noted.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Health check including database connectivity; no sign-in required. |
| `POST` | `/api/auth/signup` | Create an account. |
| `POST` | `/api/auth/login` | Sign in. |
| `POST` | `/api/auth/logout` | Sign out and clear the session cookie. |
| `GET` | `/api/auth/me` | Get the current user; returns 401 when signed out. |
| `GET` | `/api/dashboard` | Totals, monthly values, categories, and recent transactions. |
| `GET`, `POST` | `/api/transactions` | List or create transactions. Supports `search`, `type`, and `category` query filters on GET. |
| `PUT`, `DELETE` | `/api/transactions/{transaction_id}` | Update or delete a transaction. |
| `GET` | `/api/analytics/expenses` | Expense total and category breakdown. |
| `GET` | `/api/analytics/income` | Income total and category breakdown. |
| `GET` | `/api/analytics/savings` | Savings, savings rate, and monthly values. |
| `GET` | `/api/analytics/monthly` | Monthly income, expense, and savings values. |
| `GET` | `/api/analytics/statistics` | Average, median, largest expense, and transaction count. |
| `GET` | `/api/analytics/health-score` | Rule-based financial health score. |
| `GET`, `POST` | `/api/budgets` | List or create/update a monthly category budget. |
| `PUT` | `/api/budgets/{budget_id}` | Update a budget. |
| `GET` | `/api/insights` | Rule-based insights for the signed-in user's transactions. |
| `GET` | `/api/analytics/anomalies` | Category-level heuristic flags based on recorded expenses. |
| `POST` | `/api/import/preview` | Preview a CSV, Excel, or text-based PDF statement before import. |
| `POST` | `/api/import` | Import a confirmed statement as multipart field `file`; use `confirm=true`. |
| `GET` | `/api/import/batches` | List SQL-backed import batches for the signed-in user. |
| `POST` | `/api/import/batches/{batch_id}/rollback` | Roll back an SQL-backed import batch. |
| `GET` | `/api/export/csv` | Download the signed-in user's transactions. |
| `GET` | `/api/analytics/forecast` | Return a historical trend estimate when at least three months of transactions are available. |
| `POST` | `/api/ai/copilot` | Run a deterministic, user-scoped financial analysis. |
| `GET`, `POST` | `/api/goals` | List or create savings goals. |
| `PUT`, `DELETE` | `/api/goals/{goal_id}` | Update or delete a savings goal. |
| `POST` | `/api/simulate/what-if` | Simulate savings from recorded monthly averages and supplied assumptions. |
| `GET` | `/api/alerts` | Evaluate and list in-app budget threshold alerts. |
| `GET` | `/api/monetization/plans` | Preview plan data; paid plans are marked not purchasable. |
| `GET` | `/api/monetization/subscription` | Read the subscription state associated with the signed-in user. |

The FastAPI interactive docs are available at `/docs` when the API is running.

### Billing status

Plan prices are previews only. Paid checkout and subscription activation are disabled until Razorpay order creation, provider-side payment verification, and webhook handling are implemented and tested. Do not configure production payment credentials or treat displayed plans as purchasable.

## Statement import formats

The following canonical columns apply to CSV files (Excel/PDF imports map supported bank headers or text lines to these fields).

Required CSV headers (case and surrounding whitespace are normalized):

```csv
date,description,amount,type
2026-10-01,Monthly salary,75000,Income
2026-10-03,Weekly groceries,2450.75,Expense
```

Optional headers: `transaction_id`, `category`, `payment_method`, `merchant`, and `notes`. Uploads are limited to 10 MB and 100,000 parsed rows. Statement imports normalize dates and monetary amounts using Decimal arithmetic, reject rows with invalid dates, amounts, descriptions, or transaction types, and show bounded row-level reasons in the preview. Excel imports support `.xlsx` and `.xls` and attempt to identify common statement headers; PDF imports extract selectable text using a limited set of common transaction-line patterns. Scanned PDFs requiring OCR are not supported. Review every preview before confirming.

**Imports append new verified transactions and skip duplicates based on transaction fingerprints, preserving your existing data.** A preview endpoint is provided before committing imports. A sample file is available at [frontend/public/data/sample_transactions.csv](frontend/public/data/sample_transactions.csv) and is served as `/data/sample_transactions.csv` after deployment.

## Deploy the full app on Render

The `render.yaml` Blueprint builds the frontend and serves it from FastAPI on the same Render origin. The API and frontend therefore share the same host and session cookie.

### Existing Render Web Service

If you already have a service connected to this repository, use its Settings page and set:

- **Runtime:** Python 3
- **Root Directory:** blank (repository root)
- **Build Command:** `pip install -r requirements.txt && npm --prefix frontend ci && npm --prefix frontend run build`
- **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/healthz`

On the Environment page, configure:

- `MONGODB_URI`: a valid Atlas connection URI copied from Atlas **Connect → Drivers**. Replace the password placeholder with the database user's password and URL-encode special characters. Do not include angle brackets around the password.
- `MONGODB_DATABASE`: `finsight`
- `AUTH_SECRET`: a private random value of at least 32 characters. Do not reuse the MongoDB password.
- `COOKIE_SECURE`: `true`
- `COOKIE_SAMESITE`: `lax`

Save the variables and deploy the latest commit. A successful deployment should serve the sign-in page at `/`; `/api/health` should return `{"status":"ok","service":"finsight-api"}`. The free Render instance can sleep when idle, so the first request after inactivity may be delayed.

### Render Blueprint

Alternatively, create or sync a Blueprint from `render.yaml`. It defines the Python web service, build/start commands, `/healthz`, generated `AUTH_SECRET`, and asks for `MONGODB_URI`. The application repository does not contain production secret values.

## Troubleshooting the current Render deployment

- **Root page returns `{"detail":"Not Found"}`:** that deployment is serving only the API or is running code from before the static frontend mount. Deploy the latest `main` commit with the build command above; the frontend build must create `frontend/dist/index.html`.
- **Logs say MongoDB DNS lookup failed for `_mongodb._tcp...`:** the hostname in `MONGODB_URI` does not resolve. Copy a fresh connection URI from the correct, active Atlas cluster and update the Render variable. Also check the Atlas database user and Network Access settings. The app now fails visibly on Render instead of silently switching to non-persistent SQLite.
- **`/api/health` returns 503 or Render marks the deployment unhealthy:** check the API runtime logs and MongoDB URI/cluster availability.
- **Sign-up or sign-in returns 503:** confirm `AUTH_SECRET` is set and is at least 32 characters, then verify MongoDB is reachable.
- **Browser shows an old build:** trigger a deploy of the latest `main` commit and hard-refresh the page after Render reports it Live.

## Vercel

The repository also contains Vercel configuration. For Vercel, set `AUTH_SECRET`, `MONGODB_URI`, and `MONGODB_DATABASE` in the Vercel project environment and deploy the frontend and API from the same project. Values configured only in Render are not automatically available to Vercel, and vice versa. The Render instructions above are the primary deployment path for this repository.

## License and use

FinSight is an educational personal finance tool. Its summaries and scores are informational and are not financial, tax, or credit advice.
