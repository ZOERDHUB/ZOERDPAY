# ZOERDPay

The ZOERDPay Zcash-to-fiat payment flow described in the residency Quest specification and based on the cumulative `quest/12-0xweb3devrel` branch from `ZOERDHUB/ZcashGH-Residency01`.

## Included flow

1. Select NGN or GHS and enter the amount the recipient should receive.
2. Fetch a live ZEC market rate and calculate the required ZEC amount.
3. Enter and validate recipient bank or mobile-money details.
4. Review the transfer summary with masked account details.
5. Create a unique order.
6. Display ZEC payment instructions and a receiving address backend-supplied.
7. Track payment detection, confirmations, payout processing, and completion.
8. Surface cancelled, expired, underpaid, overpaid, and payout-failure states through the shared order model.

## Backend handoff

The client adapter in `client/src/lib/privateBillApi.ts` uses explicit backend endpoint placeholders and switches to the supplied backend when `VITE_PRIVATE_BILL_API_BASE_URL` is configured. See [BACKEND_HANDOFF.md](./BACKEND_HANDOFF.md) for the request/response contracts and server-side responsibilities.

Until that variable is set, the quote screen uses the public Coinbase ZEC exchange-rate feed for live NGN/GHS market pricing, refreshed every minute. Browser-local order persistence and the status simulator remain limited to the payment/order demo; they do not claim that a Zcash payment was detected.

## Development

```bash
pnpm dev
pnpm check
pnpm test
pnpm build
```

The app uses a dark, mineral-green visual system with lime transaction accents, emphasizing trust, clear status hierarchy, and mobile-friendly forms.

## Vercel deployment

ZOERDPay can be deployed to Vercel as a Vite frontend with a serverless live-rate endpoint.

- **Framework Preset:** Vite
- **Install Command:** `pnpm install --frozen-lockfile`
- **Build Command:** `pnpm vite build`
- **Output Directory:** `dist/public`

The checked-in `vercel.json` applies these settings and preserves client-side routes. The same-origin `/api/private-bill/rates` endpoint is a Vercel Function; it fetches ZEC/NGN and ZEC/GHS market rates server-side.

For real orders, configure `VITE_PRIVATE_BILL_API_BASE_URL` in Vercel's environment variables with the public HTTPS URL of the ZOERDPay backend. Set `ZPAY_API_BASE_URL`, `ZPAY_API_KEY`, `PAYMENT_TOLERANCE_ZEC=0.000001`, and a persistent `DATABASE_URL` on the backend. The tolerance accepts up to 0.000001 ZEC (100 zatoshis) above or below the quoted amount. The backend creates each payment request and admin order together, verifies funded amounts against the slippage tolerance, and advances accepted orders to payout processing. Until these are configured, the interface remains in demo mode and does **not** issue a real Zcash address or detect payments.
