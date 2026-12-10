# FinSight repository audit and implementation roadmap

## Repository audit

### Current architecture

- **Frontend:** React 18 and Vite, implemented in JavaScript/JSX with a single main application module, Axios for API calls, and Recharts for charts.
- **API:** FastAPI with Pydantic request/response models and cookie-based authentication in `backend/main.py`.
- **Persistence:** SQLAlchemy models for users, budgets, and transactions. SQLite is the local default; PostgreSQL is supported through `DATABASE_URL`. An optional MongoDB path stores application users and transaction records while SQLAlchemy remains available for relational data.
- **Analytics:** Pandas-based dashboard summaries, deterministic insights, and a heuristic health score.
- **Imports:** CSV-only upload with schema validation, normalization, and a 4 MB / 100,000-row limit.
- **Deployment:** Render configuration and a Vercel serverless configuration exist. There is no Docker setup or CI workflow in the repository.
- **Tests:** Pytest covers data cleaning, analytics, authentication, transaction CRUD, budgets, CSV import/export, and Mongo date serialization.

### Verified functionality

The frontend production build passes. Backend tests are configured for pytest, but could not be collected in the current Windows environment because Windows App Control blocked SQLAlchemy's compiled `_processors_cy` extension. Authentication uses an HTTP-only cookie; transaction queries are scoped to the authenticated user. Dashboard and analytics are computed from recorded transactions. CSV parsing cleans invalid rows and normalizes common currency strings.

### Risks and gaps

1. **Data loss on import and startup (fixed in this milestone):** imports previously deleted all of a user's transactions before inserting the upload, and SQLite startup deleted unowned legacy transactions and budgets. Imports now append, generate stable IDs for rows without source IDs, and skip rows already imported from the same source/content. Startup preserves legacy rows; they remain inaccessible to user-scoped routes until explicitly reconciled.
2. **Financial precision (backend improved):** transaction and budget inputs now use `Decimal`, CSV values round to paise with half-up rounding, SQL stores `Numeric(12, 2)`, Mongo uses Decimal128, and dashboard totals sum Decimals before the existing numeric JSON response boundary. Some statistical heuristics and frontend chart calculations still use floating point; do not reuse those as authoritative balances.
3. **Schema evolution (baseline added):** Alembic now has an adoption migration for fresh and legacy SQLite/PostgreSQL schemas. SQLite batch alteration preserves legacy rows. Runtime `create_all` compatibility remains in place for now, so deployment migration execution still needs to be wired before subsequent schema changes.
4. **Multiple stores:** the Render Blueprint currently requires MongoDB, while Alembic migrates only SQL databases. The Mongo store persists users, transactions, and budgets but does not implement savings goals, alerts, subscription state, or import-batch history; some routes return empty success-shaped results or do nothing. Billing, planning, and audit records need a single durable source of truth. Do not wire Alembic into deployment until the target relational database and Mongo-to-relational data migration strategy are explicit.
5. **Import workflow:** CSV now has a preview and explicit confirmation before append. Import-batch history, detailed error-row reporting, and replace mode are still absent. Replace must not be offered until it has a transaction-safe rollback path.
6. **Product scope:** planning, alerts, a pricing preview, and basic admin counts exist. There is no LLM integration, evaluated ML model, complete OCR pipeline, provider-verified payment integration, or verified revenue analytics. Paid checkout is disabled; these features must remain described as planned until implemented and tested. Cash-flow estimates now require at least three months of real history, and the scenario simulator and copilot no longer substitute hard-coded financial values. The copilot's affordability arithmetic is not an affordability recommendation.
7. **Operations:** dependency lock/update policy, CI, migrations in deployment, backups, monitoring, and error reporting are not established.

### High-risk changes

- Financial schema changes and migrations must preserve all existing users, transactions, and budgets.
- Import replacement, de-duplication, and any bulk edits must be atomic and user-scoped.
- AI prompts must only receive the authenticated user's minimum necessary data; outputs must not be treated as verified financial advice.
- Subscription activation must follow provider-verified payment events, not client callbacks.
- Admin metrics and reports must be sourced from real, authorized records and must exclude test-mode revenue.

## Implementation roadmap

Work in small slices, with existing tests run after each change.

1. **Foundation and audit:** preserve existing behavior; stop destructive import defaults; establish migration strategy; improve financial precision; document architecture and supported behavior.
2. **Financial data and documents:** import preview, explicit append mode, idempotent batches, Excel/PDF parsing only after validation and privacy boundaries are designed.
3. **Analytics and ML:** add explainable comparisons, recurring-payment detection, anomaly baselines, and forecasts with evaluation and uncertainty disclosures.
4. **AI co-pilot:** add a provider abstraction, user-scoped tools, quotas, evidence links, redaction, and request/cost logging. Do not expose a pretend AI feature when no provider is configured.
5. **Planning:** goals, deterministic simulations, cash-flow estimates, and useful opt-in alerts.
6. **Monetization:** implement Razorpay sandbox only after official API review, webhook verification/idempotency, verified subscription state and entitlements, reports, and accurate billing metrics. The current fake checkout has been disabled and the admin metrics endpoint is role-protected.
7. **Business analytics:** privacy-conscious usage metrics, payment reconciliation, and formula-defined revenue/retention reporting.
8. **Production readiness:** security checks, CI, Docker where needed, migration rollout, backups, monitoring, and verified deployment procedures.
9. **Beta launch:** clear onboarding, public pricing only after checkout and entitlement flows work, user feedback, and a controlled launch review.

## Current milestone

CSV imports now show a preview and require a confirm action before appending. A CSV without transaction IDs receives stable user-scoped row IDs, including an occurrence suffix so genuinely repeated identical rows in the same statement are retained while re-imports are skipped. Existing rows remain untouched if an insert fails. SQLite startup no longer deletes unowned legacy rows. Alembic now adopts the existing SQL schema without discarding legacy records. Backend transaction and dashboard arithmetic retains Decimal precision; browser chart and display calculations remain numeric. Forecasts and what-if scenarios now require a real data baseline, and forecast UI labels the current calculation as a historical trend estimate rather than a trained ML model. Next foundation work should reconcile the Mongo/SQL persistence split and define a durable relational migration target before wiring migrations into deployment.
