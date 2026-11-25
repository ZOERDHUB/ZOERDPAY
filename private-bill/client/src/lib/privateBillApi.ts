/**
 * ZOERDPay API client.
 *
 * Modes:
 *  1. Production mode (VITE_PRIVATE_BILL_API_BASE_URL is set): Orders are
 *     created and tracked by the backend, which talks to ZPay server-side.
 *  2. Legacy backend mode (VITE_PRIVATE_BILL_API_BASE_URL is set to a
 *     non-localhost URL): Calls the supplied private-bill backend endpoints.
 *  3. Demo mode (nothing configured): Local-storage orders with mock data.
 *
 * Production mode requires the private-bill backend URL.
 */

export type Currency = "NGN" | "GHS";

export type Recipient = {
  country: "NG" | "GH";
  bank: string;
  accountNumber: string;
  accountName: string;
};

export type Quote = {
  currency: Currency;
  fiatAmount: number;
  zecAmount: number;
  rate: number;
  fee: number;
  expiresAt: string;
  source: "live" | "backend";
};

export type OrderStatus =
  | "CREATED"
  | "AWAITING_ZEC"
  | "ZEC_DETECTED"
  | "CONFIRMING"
  | "ZEC_CONFIRMED"
  | "PAYOUT_PROCESSING"
  | "FIAT_SENT"
  | "COMPLETED"
  | "UNDERPAID"
  | "OVERPAID"
  | "EXPIRED"
  | "PAYOUT_FAILED"
  | "CANCELLED";

export type Order = {
  id: string;
  currency: Currency;
  fiatAmount: number;
  zecAmount: number;
  receivedAmount?: number | string;
  rate: number;
  fee: number;
  recipient: Recipient;
  paymentAddress: string;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  statusHistory: Array<{ status: OrderStatus; at: string; note: string }>;
  source: "demo" | "backend" | "zpay";
  /** ZPay-specific: the payment request UUID for polling. */
  zpayPaymentRequestId?: string;
  /** ZPay-specific: ISO timestamp when the payment request expires. */
  zpayExpiresAt?: string;
  /** ZPay-specific: zatoshis received so far. */
  zpayReceivedZatoshis?: string;
};

// ---------------------------------------------------------------------------
// Legacy backend endpoint definitions (preserved for backward compatibility)
// ---------------------------------------------------------------------------

/**
 * Replace these paths with the endpoints supplied by the backend team.
 * Set VITE_PRIVATE_BILL_API_BASE_URL in the deployed environment to switch
 * off demo mode (when not using ZPay directly).
 */
export const BACKEND_ENDPOINTS = {
  quote: "/api/private-bill/quote",
  createOrder: "/api/private-bill/orders",
  getOrder: (orderId: string) => `/api/private-bill/orders/${encodeURIComponent(orderId)}`,
  cancelOrder: (orderId: string) => `/api/private-bill/orders/${encodeURIComponent(orderId)}/cancel`,
  checkPayment: (orderId: string) => `/api/private-bill/orders/${encodeURIComponent(orderId)}/payment`,
};

export const PLACEHOLDER_PAYMENT_ADDRESS = "ZEC_ADDRESS_PENDING_BACKEND_ENDPOINT";
const LIVE_PRICE_URL = "/api/private-bill/rates";
const STORAGE_KEY = "private-bill-demo-orders";

// ---------------------------------------------------------------------------
// Mode detection
// ---------------------------------------------------------------------------

const backendBaseUrl = () => {
  const configured = (import.meta.env.VITE_PRIVATE_BILL_API_BASE_URL as string | undefined)?.trim();
  if (!configured) return "";
  if (/^https?:\/\//i.test(configured)) return configured.replace(/\/$/, "");
  return `${configured.startsWith("localhost") ? "http" : "https"}://${configured}`.replace(/\/$/, "");
};

/** True when a legacy custom backend is configured (non-ZPay path). */
export const isBackendConfigured = () => Boolean(backendBaseUrl());

/** True when the backend is configured for the ZPay-backed production flow. */
export const isZPayMode = () => Boolean(backendBaseUrl());

// ---------------------------------------------------------------------------
// Local demo-mode storage
// ---------------------------------------------------------------------------

function localOrders(): Order[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as Order[];
  } catch {
    return [];
  }
}

function saveLocalOrders(orders: Order[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(orders.slice(0, 20)));
}

// ---------------------------------------------------------------------------
// Generic HTTP helper (legacy backend path)
// ---------------------------------------------------------------------------

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${backendBaseUrl()}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error ?? `Backend request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Live rate functions
// ---------------------------------------------------------------------------

export type LiveRate = {
  currency: Currency;
  rate: number;
  updatedAt: string;
};

export function calculateQuoteFromRate(currency: Currency, fiatAmount: number, rate: number): Quote {
  const fee = fiatAmount === 0 ? 0 : Math.max(fiatAmount * 0.0125, currency === "NGN" ? 75 : 0.5);
  return {
    currency,
    fiatAmount,
    zecAmount: Number(((fiatAmount + fee) / rate).toFixed(8)),
    rate,
    fee,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    source: "live",
  };
}

export async function getLiveRate(currency: Currency): Promise<LiveRate> {
  const response = await fetch(LIVE_PRICE_URL, { headers: { Accept: "application/json" } });
  const payload = await response.json().catch(() => ({})) as { rates?: Record<string, number>; updatedAt?: string; error?: string };
  if (!response.ok) throw new Error(payload.error ?? "Live ZEC pricing is temporarily unavailable.");
  const rateValue = payload.rates?.[currency];
  const rate = Number(rateValue);
  if (!rateValue || !Number.isFinite(rate) || rate <= 0) throw new Error(`A live ZEC/${currency} rate is not available yet.`);
  return { currency, rate, updatedAt: payload.updatedAt ?? new Date().toISOString() };
}

export async function getQuote(currency: Currency, fiatAmount: number): Promise<Quote> {
  if (isBackendConfigured()) {
    return request<Quote>(BACKEND_ENDPOINTS.quote, {
      method: "POST",
      body: JSON.stringify({ currency, fiatAmount }),
    });
  }
  // ZPay mode and demo mode both use the live market rate for quoting
  const liveRate = await getLiveRate(currency);
  return calculateQuoteFromRate(currency, fiatAmount, liveRate.rate);
}

// ---------------------------------------------------------------------------
// Order functions
// ---------------------------------------------------------------------------

export async function createOrder(input: {
  quote: Quote;
  recipient: Recipient;
}): Promise<Order> {
  // ── ZPay production mode ──────────────────────────────────────────────────
  if (isZPayMode()) {
    if (!backendBaseUrl()) {
      throw new Error("The private-bill backend URL is required for ZPay orders so payments can be recorded for admin payout.");
    }
    return request<Order>(BACKEND_ENDPOINTS.createOrder, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  // ── Legacy backend mode ───────────────────────────────────────────────────
  if (isBackendConfigured()) {
    return request<Order>(BACKEND_ENDPOINTS.createOrder, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  // ── Demo mode ─────────────────────────────────────────────────────────────
  const now = new Date().toISOString();
  const order: Order = {
    id: `PB-${Math.random().toString(36).slice(2, 8).toUpperCase()}-${Date.now().toString().slice(-4)}`,
    currency: input.quote.currency,
    fiatAmount: input.quote.fiatAmount,
    zecAmount: input.quote.zecAmount,
    rate: input.quote.rate,
    fee: input.quote.fee,
    recipient: input.recipient,
    paymentAddress: PLACEHOLDER_PAYMENT_ADDRESS,
    status: "AWAITING_ZEC",
    createdAt: now,
    updatedAt: now,
    statusHistory: [{ status: "AWAITING_ZEC", at: now, note: "Order created; waiting for ZEC payment." }],
    source: "demo",
  };
  saveLocalOrders([order, ...localOrders()]);
  return order;
}

export async function getOrder(orderId: string): Promise<Order | null> {
  // ── ZPay production mode ──────────────────────────────────────────────────
  if (isZPayMode()) {
    if (!backendBaseUrl()) throw new Error("The private-bill backend URL is required to track this ZPay order.");
    return request<Order>(BACKEND_ENDPOINTS.getOrder(orderId));
  }

  // ── Legacy backend mode ───────────────────────────────────────────────────
  if (isBackendConfigured()) {
    return request<Order>(BACKEND_ENDPOINTS.getOrder(orderId));
  }

  // ── Demo mode ─────────────────────────────────────────────────────────────
  return localOrders().find((order) => order.id === orderId) ?? null;
}

export async function cancelOrder(orderId: string): Promise<Order> {
  // ZPay does not expose a cancel endpoint in the current integration.
  // Fall through to legacy backend or demo mode.
  if (isBackendConfigured()) {
    return request<Order>(BACKEND_ENDPOINTS.cancelOrder(orderId), { method: "POST" });
  }
  const orders = localOrders();
  const current = orders.find((order) => order.id === orderId);
  if (!current) throw new Error("Order not found");
  const now = new Date().toISOString();
  const updated: Order = {
    ...current,
    status: "CANCELLED",
    updatedAt: now,
    statusHistory: [...current.statusHistory, { status: "CANCELLED", at: now, note: "Cancelled in demo mode." }],
  };
  saveLocalOrders(orders.map((order) => (order.id === orderId ? updated : order)));
  return updated;
}

export async function advanceDemoOrder(orderId: string): Promise<Order> {
  if (isBackendConfigured() || isZPayMode()) return getOrder(orderId).then((order) => {
    if (!order) throw new Error("Order not found");
    return order;
  });
  const orders = localOrders();
  const current = orders.find((order) => order.id === orderId);
  if (!current) throw new Error("Order not found");
  const sequence: OrderStatus[] = ["AWAITING_ZEC", "ZEC_DETECTED", "CONFIRMING", "ZEC_CONFIRMED", "PAYOUT_PROCESSING", "FIAT_SENT", "COMPLETED"];
  const next = sequence[Math.min(sequence.indexOf(current.status) + 1, sequence.length - 1)];
  const now = new Date().toISOString();
  const notes: Record<OrderStatus, string> = {
    AWAITING_ZEC: "Waiting for the required ZEC amount.",
    ZEC_DETECTED: "Incoming ZEC detected on the receiving address.",
    CONFIRMING: "Zcash network confirmations in progress.",
    ZEC_CONFIRMED: "Payment confirmed; payout is ready.",
    PAYOUT_PROCESSING: "Fiat payout provider is processing the transfer.",
    FIAT_SENT: "Fiat payout sent to the recipient bank account.",
    COMPLETED: "Transaction completed successfully.",
    CREATED: "Order created.",
    UNDERPAID: "The received amount is below the required amount.",
    OVERPAID: "The received amount is above the required amount.",
    EXPIRED: "The quote or payment window expired.",
    PAYOUT_FAILED: "The payout provider reported a failure.",
    CANCELLED: "The transaction was cancelled.",
  };
  const updated: Order = {
    ...current,
    status: next,
    updatedAt: now,
    statusHistory: [...current.statusHistory, { status: next, at: now, note: notes[next] }],
  };
  saveLocalOrders(orders.map((order) => (order.id === orderId ? updated : order)));
  return updated;
}

export function listLocalOrders(): Order[] {
  return localOrders();
}
