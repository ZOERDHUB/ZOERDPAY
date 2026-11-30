# Private Bill deployment and rollback

## Release status

This checkout is **not approved for live customer payments**. The Vercel configuration is present but has not been validated against a deployed Django function, persistent database, ZPay service, or static-file delivery. There is no payout provider or connected chain monitor. Do not configure production wallet credentials or accept customer funds as a deployment test.

## Required environment

Use separate credentials and databases for local, staging, and production. Keep secrets in the hosting provider's secret manager; never commit `.env` files or expose server values through `VITE_` variables.

### Django backend

- `DJANGO_SECRET_KEY`: unique, high-entropy secret, different per environment.
- `DJANGO_ALLOWED_HOSTS`: comma-separated deployed API hostnames. Required with `DJANGO_DEBUG=false`.
- `DJANGO_DEBUG`: `false` in deployed environments.
- `DJANGO_CORS_ALLOWED_ORIGINS`: exact frontend origins, comma-separated; do not use `*`.
- `DATABASE_URL`: persistent managed PostgreSQL URL with TLS required by the database provider. SQLite is not persistent on Vercel serverless functions.
- `ZPAY_API_BASE_URL`, `ZPAY_API_KEY`: only if using a trusted ZPay service. URL must be HTTPS outside local development.
- `PAYMENT_TOLERANCE_ZEC`: default `0.000001` ZEC; verify this business rule and alerting before use.
- `ZEC_CONFIRMATION_THRESHOLD`: required confirmations for the standalone receipt processor. The ZPay polling code does not independently establish blockchain confirmations.
- Optional rate-limit overrides: `API_ANON_RATE_LIMIT`, `API_QUOTE_RATE_LIMIT`, `API_ORDER_CREATE_RATE_LIMIT`.
- `SUPER_ADMIN_PASSWORD`: temporary bootstrap input only. Set it in the command environment, not in source control or deployment logs.

See `.env.example` for local-only placeholders.

### Frontend

Set `VITE_PRIVATE_BILL_API_BASE_URL` to the backend's public HTTPS base URL in the Vercel frontend project. This variable is compiled into public browser code and must contain no credentials.

## Controlled deployment procedure

1. Deploy and exercise the frontend and API in staging first. Use a provider sandbox or a dedicated non-production wallet; never simulate customer funds in production.
2. Verify production environment variable names and host/origin values without printing their values.
3. Before any schema change, take a database-provider snapshot or verified export and confirm a restore procedure. Check the migration plan using `python manage.py migrate --plan`.
4. Apply migrations as an explicit release operation with `python manage.py migrate --noinput`. The checked-in Vercel `buildCommand` runs `collectstatic`; it intentionally does not mutate a database.
5. Verify the migration state, API health, quote validation, invalid-quote rejection, order access-token enforcement, masked recipient fields, and error handling in a controlled environment.
6. Confirm static asset delivery, Django admin authentication, backup/restore, monitoring, rate limits, and alerting on the actual hosting platform. These are not verified by the checked-in config.
7. Do not make a go-live decision until chain monitoring, payout execution/reconciliation, admin MFA, audit access policy, and incident/rollback procedures are independently implemented and tested.

The approved bootstrap command is `python manage.py create_super_admin`. It creates only the fixed `ZOERDHUB` / `zoerdhub@gmail.com` identity if absent. It does not reset or promote an existing user. Run it only with an operator-provided `SUPER_ADMIN_PASSWORD`, then remove that variable from the execution environment. This command does not enroll MFA; privileged MFA is a release blocker.

## Rollback

1. Stop order creation and customer-facing payment instructions before rollback. Do not cancel or alter existing ZPay payment requests automatically.
2. Redeploy the last known application build if the issue is code-only and its schema remains compatible.
3. If a database migration must be rolled back, first assess data loss and compatibility with the database owner. Prefer restoring the pre-migration snapshot into a controlled environment and verifying it before any production restore. Decimal precision changes can make reverse conversion lossy; do not blindly reverse migration `0004`.
4. Reconcile all outstanding payment requests and customer records against the provider and chain before resuming service.
5. Record the incident, affected build/source revision, migration state, restore point, and operator approvals.

No automatic production deployment, migration, database reset, or rollback was performed for this audit.
