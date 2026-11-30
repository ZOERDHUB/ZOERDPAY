# Private Bill audit implementation report

## Scope and baseline

This work continues in the existing `main` checkout of `ZOERDHUB/ZOERDPAY`. The requested Directive 069 participant-authentication/email-template change was not applicable to this repository; the checkout has no `apps/api` OTP mailer or corresponding email-template system. The active scope is the Private Bill API and deployment/security audit.

No production host, production database, wallet, or customer data was accessed or changed. No branch push, merge, production deployment, database migration, or commit was performed.

## Findings addressed in source

- Production frontend builds now fail closed when no Private Bill backend is configured; simulated orders remain local-development only and in memory.
- Backend quotes are server-issued, signed, time-limited, Decimal-based, and verified before order creation. New order access tokens are random and stored hashed.
- Order read/cancel/payment routes require the capability token; public receipt submission has been removed. Recipient account numbers are masked in API output.
- Admin order edits are limited to superusers, with payment/recipient details read-only and payout-status transitions constrained.
- Production settings require a secret and allowed hosts; CORS, security headers/cookies, and scoped rate limits are configured.
- The Vite debug collector and unused browser-side ZPay client were removed to avoid collecting form/network data or exposing a client key.
- The stale `test_order.py` script was removed because it attempted real order creation using a hard-coded quote, and the script no longer matched signed-quote requirements.
- Vercel no longer runs migrations during a build. Deployment and rollback notes require an explicit backup and controlled migration step.

## Verified limits and unresolved blockers

- This source has no OTP-based participant authentication, branded email template builder, or staff MFA. Those requirements do not map to the checked-out application.
- There is no fiat payout provider and no connected blockchain indexer/receipt ingestion endpoint. Admin completion is not provider proof of payout.
- The Vercel Django deployment, PostgreSQL persistence, static-file/admin delivery, shared cache behavior, and actual ZPay integration remain unverified.
- Do not accept real funds; see [SECURITY.md](../private-bill-api/SECURITY.md).

## Automated verification status

**Completed locally.**

- Frontend: `pnpm check` passed; `pnpm test` passed (3 files, 9 tests); `pnpm build` passed. The commands emitted an engine warning because the environment uses Node 24.15.0 while the project declares Node `>=22 <23`.
- Backend: Django tests passed (28 tests); `manage.py check` passed; `makemigrations --check --dry-run` reported no changes.
- Python dependencies: `pip-audit -r requirements.txt` reported no known vulnerabilities.
- Frontend production dependencies: `pnpm audit --prod` remains non-zero, reporting 0 critical, 22 high, 52 moderate, and 12 low findings. This is an unresolved release risk.
- Browser check: the local production preview with no configured API displayed the unavailable-service message and stayed on the initial transfer step; no demo order was created. This is local fail-closed evidence, not hosted deployment or participant-authentication evidence.
- `git diff --check` passed. No Linux AMD64 build, checksum, artifact, or release verification was produced.

## Source identity and artifact

No release artifact or checksum was produced. The working tree contains uncommitted changes, so it is not a clean, reproducible release source. This checkout is not a verified Linux AMD64 release and is not deployment-approved.
