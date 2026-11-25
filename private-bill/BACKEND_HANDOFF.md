# ZOERDPay backend handoff

The recreated frontend follows the cumulative Quest 01–12 implementation from `quest/12-0xweb3devrel`, but all external integrations are isolated behind the adapter at `client/src/lib/privateBillApi.ts`.

## Configuration

Set `VITE_PRIVATE_BILL_API_BASE_URL` to the backend base URL in the deployed environment. When it is not set, the app runs in clearly labeled demo mode with local order persistence and a status simulator. No private keys or provider credentials are stored in the browser.

For ZPay payments, configure `VITE_PRIVATE_BILL_API_BASE_URL` and set `ZPAY_API_BASE_URL`, `ZPAY_API_KEY`, and `PAYMENT_TOLERANCE_ZEC=0.000001` on the backend. The tolerance is an absolute amount: `0.000001` ZEC (100 zatoshis) above or below the quote is accepted. The backend creates and stores the order and payment request together, then checks ZPay during status refresh. Once the amount is within tolerance, it advances the saved order through `ZEC_CONFIRMED` to `PAYOUT_PROCESSING`; an admin can mark the payout `COMPLETED` directly (or use `FIAT_SENT` as an intermediate audit status). Configure `DATABASE_URL` in production so orders and status history persist across backend restarts.

## Endpoint contracts

| Adapter method |   HTTP | Backend-supplied path                       | Expected response                                                                |
| -------------- | -----: | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `getQuote`     | `POST` | `/api/private-bill/quote`                   | `{ currency, fiatAmount, zecAmount, rate, fee, expiresAt, source: "backend" }`   |
| `createOrder`  | `POST` | `/api/private-bill/orders`                  | `Order` including a unique id, recipient, status, and real ZEC receiving address |
| `getOrder`     |  `GET` | `/api/private-bill/orders/:orderId`         | Current `Order`, including status history and payment information                |
| `cancelOrder`  | `POST` | `/api/private-bill/orders/:orderId/cancel`  | Updated cancelled `Order`                                                        |
| `checkPayment` |  `GET` | `/api/private-bill/orders/:orderId/payment` | Payment detection, received amount, confirmations, and any exception state       |

## Order lifecycle

The UI is prepared for the following states:

`CREATED → AWAITING_ZEC → ZEC_DETECTED → CONFIRMING → ZEC_CONFIRMED → PAYOUT_PROCESSING → FIAT_SENT → COMPLETED`

Exceptional states are also supported: `UNDERPAID`, `OVERPAID`, `EXPIRED`, `PAYOUT_FAILED`, and `CANCELLED`.

Each status history entry should include a status, UTC timestamp, and human-readable note. The backend must be authoritative for payment detection and confirmation; the browser must never mark an order funded merely because a user says they sent ZEC.

## Backend responsibilities

The supplied backend should own quote expiry, order persistence, unique receiving-address generation, Zcash node/indexer monitoring, idempotent payment association, confirmation thresholds, payout provider calls, payout retries, rate/fee snapshots, and exception handling. Provider secrets must remain server-side.

The frontend currently shows `ZEC_ADDRESS_PENDING_BACKEND_ENDPOINT` when no backend is configured. Replace that value only by returning a real `paymentAddress` from the `createOrder` response; do not hard-code a production address in client code.

## Live quote behavior

When `VITE_PRIVATE_BILL_API_BASE_URL` is not configured, ZOERDPay reads the current ZEC exchange rates for NGN and GHS through the same-origin `/api/private-bill/rates` server proxy. The proxy fetches Coinbase’s exchange-rate endpoint server-side, avoiding browser DNS/CORS failures, and the UI refreshes it every 60 seconds. The displayed ZEC amount is recalculated immediately as the user edits the fiat amount. Once the supplied quote endpoint is configured, it becomes authoritative and the backend should include its own fee, expiry, and pricing-source metadata.
