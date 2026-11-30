# Private Bill security notes

## Current protections in source

- Production settings require an explicit Django secret and allowed hosts; HTTPS redirect, secure cookies, HSTS, content-type sniffing protection, a restrictive referrer policy, and frame denial are enabled when debug mode is off.
- CORS does not allow all origins and accepts configured origins only.
- Anonymous endpoint throttles have explicit configurable defaults; quote and create-order have separate scopes.
- Quote arithmetic and stored money fields use `Decimal`. Quotes are signed by Django and expire after ten minutes; order creation checks the signed quote rather than trusting client-supplied values.
- New orders receive a random capability token; only its SHA-256 hash is stored. Read, cancel, and payment-status endpoints require the bearer capability. Unknown and unauthorized order lookups return the same not-found response.
- Public order serialization masks recipient account numbers. The API does not expose a public receipt-submission endpoint.
- ZPay base URLs require HTTPS except localhost in debug mode; returned receiving addresses must be mainnet Unified Addresses.
- Django admin is superuser-only for order viewing and changing. Financial and recipient fields are read-only, and order/history records cannot be manually added or deleted.
- The Vite debug collector that captured request bodies/form values and an unused browser-side ZPay client were removed.

## Open security and product blockers

- There is no MFA implementation or mandatory MFA enforcement for Django superusers.
- There is no fiat payout provider. Admin status changes to `FIAT_SENT`/`COMPLETED` are audit assertions, not provider-confirmed payouts.
- The payment receipt processor is not exposed as an authenticated internal ingestion route and is not connected to a chain indexer. ZPay polling is a separate integration and does not prove confirmations independently.
- API throttles use the configured Django REST Framework cache. Without a shared production cache, limits may be process-local and inconsistent across serverless instances.
- Current unauthenticated quote/order creation throttles are IP-based and need a shared-cache and abuse-control review before public launch.
- The Vercel Django function, database persistence, TLS database connection, CORS behavior, and static-file/admin delivery have not been verified on a deployed environment.
- A ZPay request is allocated before the local database transaction begins. If database persistence then fails, the upstream request may remain orphaned; reconciliation and retry handling need an operational design.
- CORS is not authentication. Order capability tokens are bearer credentials: protect them from browser extensions, XSS, logs, analytics, screenshots, and shared devices.
- Existing legacy orders without a token hash retain their UUID-v4 order ID as a capability for compatibility. Review and migrate these records before exposing the service publicly.
- Django admin audit history is application-level state, not tamper-proof external audit logging.

## Handling requirements

- Never place OTPs, API keys, passwords, bearer tokens, private keys, payment credentials, or full recipient account numbers in logs, test snapshots, browser telemetry, issue reports, or screenshots.
- Keep provider secrets server-side; never prefix secrets with `VITE_`.
- Use only synthetic accounts and provider sandboxes for staging. Do not create fictional customers or production payment activity.
- Treat the application as **not approved for real customer funds** until every blocker above is addressed and production controls are verified.
