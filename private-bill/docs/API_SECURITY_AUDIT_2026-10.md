# Private Bill API security and release audit

Status: **IN PROGRESS / NOT APPROVED FOR LIVE PAYMENTS**
Scope: FrankJanePartner/private-bill, baseline `main` as inspected 2026-10-24.
This report distinguishes verified source observations from tests not yet executed.

## Confirmed source observations

1. `client/src/lib/privateBillApi.ts` selects the backend only when `VITE_PRIVATE_BILL_API_BASE_URL` is set. Otherwise it stores demo orders in browser localStorage and supports simulated status transitions. The placeholder receiving address is `ZEC_ADDRESS_PENDING_BACKEND_ENDPOINT`.
2. `BACKEND_HANDOFF.md` specifies quote, create-order, order-status, cancellation, and payment-status API contracts, but the contract itself is not evidence of a production backend.
3. `server/_core/index.ts` exposes a public live-rate proxy and mounts a tRPC router. The inspected `server/routers.ts` exposes system and auth routes, not the Private Bill order API routes described in the handoff.
4. `README.md` requires a backend URL, ZPay credentials, payment tolerance, and persistent database for real orders. Until configured, the app is a demo and cannot verify Zcash deposits.
5. `calculateQuoteFromRate` in the frontend uses JavaScript numbers and rounds ZEC to 8 decimal places. Production quotes must be independently calculated and frozen server-side using decimal/integer-safe arithmetic, with immutable rate and fee snapshots.
6. `server/_core/index.ts` allows JSON and URL-encoded request bodies up to 50 MB globally. Review and reduce limits on payment-facing endpoints to minimize abuse.
7. The frontend `request()` helper does not visibly add an authorization token; whether public endpoints require authentication and how rate limiting works must be established in the backend.

## P0 blockers before accepting real funds

- [ ] Locate and audit the **actual deployed Private Bill API**. Confirm routes, deployment owner, authentication, CORS, TLS, secrets, and database persistence.
- [ ] Ensure production cannot silently fall back to demo mode or show simulated payment completion as real.
- [ ] Validate recipient currency, country, payout method, bank details, quote expiry, amount bounds, and decimal precision on the server.
- [ ] Issue a unique order ID and payment request/address through a trusted backend; never generate payment instructions or accept payment claims from client-controlled data.
- [ ] Persist order, payment-request ID, address, fiat amount, ZEC amount in zatoshis, fee, quote snapshot, expiry, recipient, and an append-only status history.
- [ ] Verify on-chain payment association, chain/network, confirmations, underpayment, overpayment, duplicate deposits, reorgs, and expiration.
- [ ] Make deposit matching and payout processing idempotent and transactionally safe, including retries, concurrency, and double-payout prevention.
- [ ] Enforce authenticated and authorized admin payout actions; log who approved each transition, when, and why.
- [ ] Confirm real fiat payout integration, provider reconciliation, failure recovery, and manual review workflow. Never mark `COMPLETED` solely on client input.
- [ ] Add rate limiting, safe error responses, audit logging without secrets/PII leakage, monitoring, backups, and incident response.
- [ ] Test a full payment lifecycle in a non-production environment before a production release decision.

## API contract verification matrix

| Route | Expected purpose | Required tests |
| --- | --- | --- |
| POST /api/private-bill/quote | Server-authoritative quote | invalid currency, negative/NaN/huge amounts, stale rate, rounding, expiry |
| POST /api/private-bill/orders | Persist order and payment request | invalid recipient, forged quote, duplicate submission, unavailable ZPay, DB rollback |
| GET /api/private-bill/orders/:id | Read persisted order | missing ID, cross-user access, sensitive field redaction |
| POST /api/private-bill/orders/:id/cancel | Cancel eligible order | authorization, idempotency, late payment race |
| GET /api/private-bill/orders/:id/payment | Verified deposit state | no payment, partial, overpaid, duplicate, confirmation/reorg, provider errors |

## Work that does not require the user's desktop

- [x] Review repository documentation, client adapter, server entrypoint, tRPC router, package scripts, and deployment config.
- [x] Add GitHub Actions checks for locked dependency installation, TypeScript, unit tests, and production build.
- [ ] Review the complete deployed API implementation and add server-side regression tests once its actual source location is identified.
- [ ] Review all UI routes, order forms, admin pages, authentication, and error handling.
- [ ] Run dependency/security checks and triage findings; do not claim an audit pass without results.
- [ ] Open a draft PR and keep main unchanged until review.

## Later desktop/production validation

- [ ] Confirm actual environment variables are configured **without exposing secret values**.
- [ ] Exercise staging ZPay payment requests, confirmations, callbacks/polling, payout transitions, and reconciliation.
- [ ] Verify production infrastructure, database migration, backups, monitoring, and rollback plan.
- [ ] Complete security sign-off and explicit release approval.

## Release decision

**NO-GO for real customer funds at this stage.** Frontend and contract presence are not proof of a functioning, safe payment backend. CI passing would validate only the tests/build it runs, not real payment or payout correctness.
