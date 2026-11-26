# FinSight

FinSight is a personal finance analyzer with a React frontend and a Python analytics backend. It turns transaction data into dashboards, spending insights, and money-health scoring using clear, rule-based analysis.

The project is designed for educational analysis and lightweight personal finance tracking.

## What the project does

- Tracks income and expense transactions.
- Calculates dashboard totals, monthly trends, and category breakdowns.
- Cleans CSV imports and validates required transaction columns.
- Analyzes recorded categories and monthly spending without predictive models.
- Produces deterministic financial-health insights and scores.
- Supports SQLite for local development and optional PostgreSQL/MongoDB when configured.

## Tech stack

- Frontend: React 18, Vite, React Router, Axios, Recharts
- API: FastAPI, Pydantic, SQLAlchemy, Uvicorn
- Analytics: Pandas with rule-based summaries
- Database: SQLite locally; PostgreSQL/Neon or MongoDB when configured

## Project structure

```text
finsight/
├── README.md               # Project overview and setup
├── it.md                  # Python data-science usage overview
├── main.py                # Vercel serverless FastAPI entry point
├── api/index.py           # Compatibility entry for serverless routes
├── backend/main.py        # Main FastAPI application
├── frontend/              # React + Vite dashboard app
├── src/
│   ├── analytics/         # Health score and insight generation
│   ├── data/              # CSV validation and cleaning
│   ├── database/          # SQLAlchemy models, repository, database setup
│   └── utils/             # Logging and formatting helpers
├── data/
│   ├── raw/               # Demo data source files
│   └── processed/         # SQLite output cache and generated DBs
├── scripts/               # Utility scripts
├── tests/                 # Pytest verification suite
├── requirements.txt      # Runtime dependencies
├── requirements-dev.txt   # Dev and test dependencies
├── pytest.ini            # Pytest configuration
├── vercel.json           # Vercel deployment config
└── .env.example          # Environment variable template
```

## Quick start

### 1) Create a virtual environment

Windows PowerShell:

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
```

macOS/Linux:

```bash
python3 -m venv venv
. venv/bin/activate
pip install -r requirements-dev.txt
```

### 2) Start the API

From the `finsight` project directory, open a terminal and run:

```powershell
.\venv\Scripts\python.exe -m uvicorn backend.main:app --reload --port 8000
```

Keep this terminal open while using the app. The API runs at `http://localhost:8000`; its documentation is available at `http://localhost:8000/docs`.

### 3) Start the frontend

Open a second terminal in the `finsight` project directory and run:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. The Vite development server proxies API requests to `http://localhost:8000`.

If port 8000 is already in use, start the API on another port (for example, `8001`) and set `VITE_API_URL` before starting the frontend:

```powershell
# API terminal
.\venv\Scripts\python.exe -m uvicorn backend.main:app --reload --port 8001

# Frontend terminal
cd frontend
$env:VITE_API_URL = "http://localhost:8001/api"
npm run dev
```

### 4) Run tests

```powershell
.\venv\Scripts\python.exe -m pytest -q
```

## Environment variables

Create a local `.env` file from the included template if needed:

- `DATABASE_URL` for a PostgreSQL or SQLite override
- `AUTH_SECRET` for signed auth tokens (minimum 32 characters)
- `MONGODB_URI` and `MONGODB_DATABASE` for optional MongoDB mode

Never commit real secrets or production connection strings.

## CSV import rules

Imported files should include:

```text
date,description,amount,type
```

Optional columns include `transaction_id`, `category`, `payment_method`, `merchant`, and `notes`.

The cleaning pipeline:

- normalizes dates and currency strings
- removes invalid rows
- fills missing optional fields with defaults
- preserves repeated transactions while generating fresh IDs for blanks or duplicates

## Data processing and analytics

The backend uses Python to clean transaction data and produce financial summaries:

- `pandas` cleans and aggregates transaction data
- `SQLAlchemy` stores cleaned results in SQLite/PostgreSQL for app queries

The main data and analytics modules are:

- `src/data/cleaner.py` for import normalization and cleanup
- `src/data/validator.py` for schema validation
- `src/analytics/health_score.py` for heuristic scoring
- `src/analytics/insights.py` for deterministic summaries

## Deployment notes

### Deploy the complete app on Render

The repository includes `render.yaml` for a single Render Web Service. The service builds the Vite frontend and serves it from FastAPI on the same origin as `/api`, so the browser does not need cross-origin cookies or a separate frontend host.

1. In Render, create a Blueprint from this repository, or update the existing Web Service with the commands below.
2. Set the build command to `pip install -r requirements.txt && npm --prefix frontend ci && npm --prefix frontend run build`.
3. Keep the start command as `uvicorn backend.main:app --host 0.0.0.0 --port $PORT` and set the health check path to `/healthz`.
4. Set `MONGODB_URI` to the Atlas connection string and `MONGODB_DATABASE` to `finsight`. Set `AUTH_SECRET` to a random secret with at least 32 characters. Keep the cookie settings from `render.yaml` (`COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`).
5. Deploy. The service root should show the FinSight sign-in page; `/api/health` should return `{"status":"ok","service":"finsight-api"}`.

Use MongoDB (or another persistent database) on Render. The default local SQLite file is not durable across free-service restarts and redeploys.

The current `vercel.json` builds the Vite frontend and routes `/api/*` to the FastAPI function in `api/index.py`. Both run under the same Vercel origin, so leave `VITE_API_URL` unset or set it to `/api`.

Set these variables in the Vercel project for every environment you deploy (at least Production):

- `AUTH_SECRET`: a random secret at least 32 characters long.
- `MONGODB_URI`: the MongoDB Atlas connection string, with a URL-encoded database password.
- `MONGODB_DATABASE`: `finsight`.
- Leave `DATABASE_URL` unset when using MongoDB.

The Vercel function reads Vercel environment variables; values configured only on Render or in a local `.env` file are not passed to it. Redeploy after changing Vercel environment variables. The app sets secure cookies automatically on Vercel; `COOKIE_SAMESITE=lax` is suitable for the same-origin setup.

### Optional Render API

To run the API on Render instead, set the Vercel `/api/*` rewrite destination to `https://<your-render-service>.onrender.com/api/:path*` and keep `VITE_API_URL` unset or set to `/api`. Configure `AUTH_SECRET`, `MONGODB_URI`, `MONGODB_DATABASE`, `CORS_ORIGINS`, `COOKIE_SAMESITE`, and `COOKIE_SECURE` on the Render service. The current Vercel rewrite targets the Vercel function, so Render is not used by the frontend unless you switch that route.

For a SQL deployment, set `DATABASE_URL` to a persistent PostgreSQL connection string. Local SQLite storage is suitable for development, not persistent hosting.

## Disclaimer

FinSight is an educational financial tool. It does not replace professional financial advice, tax advice, or credit scoring. Scores and insights are informational summaries, not financial recommendations.
