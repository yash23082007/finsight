# FinSight repository audit and implementation roadmap

## Repository audit

### Current architecture

- **Frontend:** React 18 and Vite, implemented in JavaScript/JSX. The app shell routes to dedicated transaction, budget, insights, AI copilot, goals, forecast, reports, notifications, subscription, and settings views. Axios handles API calls and Recharts renders charts.
- **API:** FastAPI with Pydantic request/response models and cookie-based authentication in `backend/main.py`.
- **Persistence:** SQLAlchemy models for users, transactions, budgets, goals, alerts, imports, subscriptions, payments, and plans. SQLite is the local default; PostgreSQL is supported through `DATABASE_URL`. An optional MongoDB path stores application users and financial records; the plan catalog is stored in the selected persistence path.
- **Analytics:** Pandas-based dashboard summaries, deterministic insights, and a heuristic health score.
- **Imports:** CSV, Excel, and selectable-text PDF parsing with preview, confirmation, duplicate checks, row-level invalid data diagnostics, Decimal-based amount parsing, and a 10 MB / 100,000-row limit. There is no OCR for scanned PDFs.
- **Deployment:** Render and Vercel configurations and a GitHub Actions CI workflow exist. There is no Docker setup.
- **Tests:** Pytest covers data cleaning, analytics, authentication, transaction CRUD, budgets, imports/exports, document parsing, migrations, and Mongo date serialization.

### Verified functionality

Latest local verification: 44 backend tests pass under Python 3.14, and the frontend production build passes with Vite. Pytest emits a configuration deprecation warning about the default async fixture loop scope. GitHub Actions is configured to run backend tests under Python 3.12 and build the frontend with Node 20. Authentication uses an HTTP-only cookie, and transaction queries are scoped to the authenticated user.

### Risks and gaps

1. **Data loss on import and startup (fixed in this milestone):** imports previously deleted all of a user's transactions before inserting the upload, and SQLite startup deleted unowned legacy transactions and budgets. Imports now append, generate stable IDs for rows without source IDs, and skip rows already imported from the same source/content. Startup preserves legacy rows; they remain inaccessible to user-scoped routes until explicitly reconciled.
2. **Financial precision (backend improved):** transaction and budget inputs now use `Decimal`, CSV values round to paise with half-up rounding, SQL stores `Numeric(12, 2)`, Mongo uses Decimal128, and dashboard totals sum Decimals before the existing numeric JSON response boundary. Some statistical heuristics and frontend chart calculations still use floating point; do not reuse those as authoritative balances.
3. **Schema evolution:** Alembic has adoption migrations for fresh and legacy SQLite/PostgreSQL schemas. Revision 0003 adds the plan catalog and subscription verification state. SQLite batch alteration preserves legacy rows. Runtime `create_all` compatibility remains in place, and deployment migration execution still needs to be wired.
4. **Multiple stores:** the Render Blueprint currently requires MongoDB, while Alembic migrates only SQL databases. The Mongo store persists users, transactions, and budgets but does not implement savings goals, alerts, subscription state, or import-batch history; some routes return empty success-shaped results or do nothing. Billing, planning, and audit records need a single durable source of truth. Do not wire Alembic into deployment until the target relational database and Mongo-to-relational data migration strategy are explicit.
5. **Import workflow:** statement preview, explicit confirmation, idempotent append, capped row-level validation errors, SQL import history, and SQL rollback exist. Replace mode, OCR, and Mongo import history/rollback are absent. Replace must not be offered until it has a transaction-safe rollback path.
6. **Product scope:** planning, budget-triggered in-app alerts, a database-backed pricing catalog, and basic admin counts exist. Paid entitlements require provider verification metadata, a current billing period, and an enabled/purchasable plan. The app has no provider webhook to write that verification state yet, so paid checkout, premium reports, and family accounts remain disabled. There is no LLM integration, evaluated ML model, OCR pipeline, or verified revenue reporting. The copilot is deterministic keyword-based analysis, not an LLM agent. Cash-flow estimates require at least three real months of history; simulations use historical averages and scenario inputs. Copilot affordability arithmetic is not an affordability recommendation.
7. **Operations:** GitHub Actions CI exists. Dependency lock/update policy, deployment-time migrations, Docker, backups, monitoring, and error reporting are not established.

### High-risk changes

- Financial schema changes and migrations must preserve all existing users, transactions, and budgets.
- Import replacement, de-duplication, and any bulk edits must be atomic and user-scoped.
- AI prompts must only receive the authenticated user's minimum necessary data; outputs must not be treated as verified financial advice.
- Subscription activation must follow provider-verified payment events, not client callbacks.
- Admin metrics and reports must be sourced from real, authorized records and must exclude test-mode revenue.

## Implementation roadmap

Work in small slices, with existing tests run after each change.

1. **Foundation and audit:** preserve existing behavior; stop destructive import defaults; establish migration strategy; improve financial precision; document architecture and supported behavior.
2. **Financial data and documents:** harden existing CSV/Excel/text-PDF parsing, add row-level import diagnostics, add OCR only with privacy and confidence controls, and implement import history/rollback for the selected persistence store.
3. **Analytics and ML:** expand explainable comparisons, evaluate and improve recurring-payment detection, add personal-history anomaly baselines, and replace simple forecasts with evaluated predictions and uncertainty disclosures.
4. **AI co-pilot:** add a provider abstraction, user-scoped tools, quotas, evidence links, redaction, and request/cost logging. Do not expose a pretend AI feature when no provider is configured.
5. **Planning:** goals, deterministic simulations, historical cash-flow estimates, and useful opt-in alerts. Current in-app alerts are budget-triggered on notification-page load; scheduled/email alerts remain future work.
6. **Monetization:** add provider order creation and webhook verification/idempotency, then connect provider events to the verified entitlement state. Keep checkout disabled until that path is tested. Paid reports and accurate cash/revenue metrics remain future work. The admin metrics endpoint is role-protected.
7. **Business analytics:** privacy-conscious usage metrics, payment reconciliation, and formula-defined revenue/retention reporting.
8. **Production readiness:** security checks, CI, Docker where needed, migration rollout, backups, monitoring, and verified deployment procedures.
9. **Beta launch:** clear onboarding, public pricing only after checkout and entitlement flows work, user feedback, and a controlled launch review.

## Current milestone

Current implementation slice: the plan catalog is database-backed in SQL and Mongo modes, with prices stored as integer paise. Seed data is insert-only, so changing a catalog record is not overwritten on restart. SQL subscriptions now carry `billing_verified` and `verified_at`; paid access also requires an enabled and purchasable catalog plan, a provider subscription ID, and a future billing-period end. The order and verification endpoints still return 503, so no client can activate a paid plan. New tests cover database-driven pricing, seed preservation, paid-access gating, and migration creation. Existing user-owned Mongo goals/alerts edits are preserved. Next, exercise the full app against an isolated local database and continue with verified provider webhook support only after the corresponding payment flow is implemented and tested.
