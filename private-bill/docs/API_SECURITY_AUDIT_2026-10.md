# Private Bill API security and release audit

Status: **NOT APPROVED FOR LIVE CUSTOMER PAYMENTS**

## Scope

Reviewed the frontend transfer adapter and order flow, Django routes/models/admin/payment helpers/settings, Vercel configurations, migrations, tests, and existing handoff documentation in the current `ZOERDHUB/ZOERDPAY` checkout. This checkout does not contain the OTP participant-authentication/email-template product described by Directive 069.

No live VPS, production database, wallet, or customer data was accessed or changed.

## Issues addressed

- Production no longer silently falls back to local demo orders when the backend URL is unset.
- Demo orders are in-memory only and development-only.
- Backend quote values use Decimal arithmetic and a short-lived signed quote token; order creation validates the token and quote values.
- New orders use a random bearer capability with only its hash persisted. Order read/cancel/payment routes check the capability.
- Public receipt submission was removed, recipient account numbers are masked in API output, and ZPay orders cannot be locally cancelled.
- Admin viewing/changing is restricted to active superusers; sensitive order values are read-only and payout-state transitions are constrained.
- Production settings require explicit secret and host configuration; wildcard CORS was removed, security headers/cookies and endpoint throttling were configured.
- The Vite debug collector that captured request bodies/form values and the unused browser-side ZPay client were removed.
- Removed a stale manual order script that attempted real order creation with hard-coded quote fields.
- Replaced Vercel build-time migrations with `collectstatic`; documented explicit migration and rollback procedures.

See [IMPLEMENTATION_REPORT.md](../IMPLEMENTATION_REPORT.md), [SECURITY.md](../../private-bill-api/SECURITY.md), and [DEPLOYMENT.md](../../private-bill-api/DEPLOYMENT.md).

## Release blockers

- No production fiat payout provider or payout reconciliation is implemented.
- No chain indexer/receipt ingestion is connected; the receipt-processing helper is not exposed as an authenticated internal route.
- The ZPay status polling path is not a substitute for independent on-chain confirmations.
- Mandatory MFA for administrators is not implemented.
- Shared-cache behavior for throttling, real Vercel deployment behavior, persistent PostgreSQL configuration, static asset/admin delivery, and ZPay integration have not been verified.
- A ZPay request can be allocated before local order persistence; failure after allocation requires provider reconciliation.
- Legacy orders without token hashes retain UUID-v4 order IDs as tracking capabilities and need an explicit migration/retirement policy.

## Verification state

Local automated verification completed:

- Backend: 28 Django tests passed; Django system checks passed; migration check reported no model changes.
- Frontend: TypeScript check passed; 9 tests across 3 files passed; production build passed. The environment emitted a Node engine warning (Node 24.15.0 versus the declared `>=22 <23` range).
- Python dependency audit: `pip-audit -r requirements.txt` reported no known vulnerabilities.
- Frontend production dependency audit: `pnpm audit --prod` exits non-zero with 0 critical, 22 high, 52 moderate, and 12 low findings; these remain unresolved.
- Local production-preview browser check confirmed that an unset API base URL blocks transfers and does not create a demo order. This does not verify a hosted deployment or payment flow.
- `git diff --check` passed.

No comprehensive static-analysis or secret-scanning result is claimed. No Linux AMD64 release artifact, checksum, or deployment evidence was produced. The working tree remains modified and uncommitted.

## Decision

**NO-GO for real customer funds.** A passing unit suite or successful build would not establish operational payment/payout safety. Resolve the blockers, verify staging integrations and recovery, and obtain operator acceptance before deployment.
