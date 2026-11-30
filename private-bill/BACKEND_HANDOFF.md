# Private Bill backend handoff

The client adapter at `client/src/lib/privateBillApi.ts` calls the Django API in `../private-bill-api` when `VITE_PRIVATE_BILL_API_BASE_URL` is configured. The frontend does not contain ZPay credentials.

## Implemented API routes

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/private-bill/quote` | Validate input and return an expiring, server-signed Decimal quote |
| `POST` | `/api/private-bill/orders` | Verify the signed quote, allocate a ZPay request, persist an order, and return a one-time order capability |
| `GET` | `/api/private-bill/orders/:orderId` | Return the authorized order and refresh its ZPay payment status |
| `POST` | `/api/private-bill/orders/:orderId/cancel` | Cancel only eligible local/demo orders; ZPay requests currently return `409` |
| `GET` | `/api/private-bill/orders/:orderId/payment` | Return the saved payment status |

Newly created orders return an `accessToken` once. The browser sends it as `Authorization: Bearer <token>` on subsequent order requests and stores it in session storage, with an in-memory fallback. The backend stores only a SHA-256 token hash. Losing that token means the new order cannot be accessed through the browser; it is not recoverable from the order ID.

Quote responses contain `currency`, `fiatAmount`, `zecAmount`, `rate`, `fee`, `expiresAt`, `source: "backend"`, and `quoteToken`. The signed token binds the quote values and expires after ten minutes. Create-order requires those exact values and a recipient whose country matches the quote currency.

## Order and payment limitations

The ZPay client allocates a mainnet Unified Address and both order GET routes poll the associated request. If ZPay cannot be reached or returns mismatched/invalid data, the API responds `503` rather than presenting the old status as verified. This is not a chain indexer. The separate `process_payment_receipt` helper is not exposed as a public route or connected to an ingestion service.

The repository has no fiat payout provider. Django admin supports a constrained set of status changes; an operator selecting a payout status does not cause or verify a bank transfer. Do not treat `PAYOUT_PROCESSING`, `FIAT_SENT`, or `COMPLETED` as proof of provider execution.

The API still requires a production design for upstream ZPay request reconciliation if local persistence fails after address allocation, multi-instance shared throttling, administrator MFA, audit logging, and customer-support recovery for lost order tokens.

## Local frontend behavior

When the backend is not configured, only a local Vite development server (`import.meta.env.DEV`) can use the demo flow. Demo orders exist in memory only, use no real address, and can simulate statuses. Production builds fail closed instead of creating fake transfer orders. A live Coinbase exchange-rate proxy is not a real quote or payment backend.

For deployment, backups, environment variables, and rollback steps, see [DEPLOYMENT.md](../private-bill-api/DEPLOYMENT.md). Security limitations are listed in [SECURITY.md](../private-bill-api/SECURITY.md).
