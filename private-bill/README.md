# ZOERDPay Private Bill

ZOERDPay is a Zcash-to-fiat transfer frontend with a Django API prototype. The interface supports NGN and GHS, quote and recipient entry, order tracking, and payment status display.

## Important payment limitation

The repository does **not** contain a fiat payout provider or a production-ready payout workflow. The Django admin can record payout status transitions, but marking an order `COMPLETED` is an operator assertion, not evidence that funds were sent. The payment receipt processor is not connected to a chain indexer or public API route. Do not accept real customer funds based on this code alone.

The frontend fails closed for real orders when `VITE_PRIVATE_BILL_API_BASE_URL` is absent in a production build. In local Vite development, a clearly labeled demo remains available; it creates no real payment request and simulates statuses only in memory. A live exchange-rate proxy is not a payment or payout integration.

## Repository layout

- `client/` — Vite/React application.
- `api/private-bill/rates.js` — same-origin public market-rate proxy.
- `private-bill-api/` — Django API, order models, admin, and migrations.

Read [BACKEND_HANDOFF.md](./BACKEND_HANDOFF.md) for API contracts, [DEPLOYMENT.md](../private-bill-api/DEPLOYMENT.md) for deployment and rollback guidance, and [IMPLEMENTATION_REPORT.md](./IMPLEMENTATION_REPORT.md) for audit scope and verification status.

## Frontend development

Use the repository's supported Node 22 release and pnpm version from `package.json`.

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm check
pnpm test
pnpm build
```

In deployed frontend environments, set `VITE_PRIVATE_BILL_API_BASE_URL` to the backend's public HTTPS base URL. It is a public URL, not a secret. Do not put ZPay credentials or any other provider key in a `VITE_` variable.

## Django API

See `private-bill-api/requirements.txt` and `private-bill-api/.env.example`. The default database is SQLite for local development; a Vercel deployment needs a persistent PostgreSQL `DATABASE_URL` because function filesystems are ephemeral. Migrations are not run as part of the Vercel build. Back up the database and apply them as a controlled deployment step.

ZPay address allocation requires a separately operated, trusted HTTPS ZPay API and server-side credentials. Even with that configured, chain monitoring, operator MFA, and a real payout integration remain release blockers. See the security and deployment documents before connecting any production wallet or payment service.
