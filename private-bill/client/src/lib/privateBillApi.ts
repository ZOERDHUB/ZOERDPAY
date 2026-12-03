/**
 * ZOERDPay API client.
 *
 * Production requires the Private Bill API. Local demo orders are available
 * only while running the Vite development server.
 */

export type Currency = "NGN" | "GHS";

export type PayoutRoute = {
  country: "NG" | "GH";
  countryName: string;
  currency: Currency;
  currencySymbol: string;
  methods: Array<"bank_transfer">;
};
export type PayoutOptions = {
  routes: PayoutRoute[];
  cashAgentAvailable: false;
  status: string;
};

/** Always retrieve server-admin approved payout routes. Never infer enablement from the UI. */
export async function getPayoutOptions(): Promise<PayoutOptions> {
  if (!isBackendConfigured()) {
    if (isDemoMode()) return {
      routes: [
        { country: "NG", countryName: "Nigeria", currency: "NGN", currencySymbol: "₦", methods: ["bank_transfer"] },
        { country: "GH", countryName: "Ghana", currency: "GHS", currencySymbol: "GH₵", methods: ["bank_transfer"] },
      ],
      cashAgentAvailable: false, status: "development_demo",
    };
    throw new Error("Payout services are not configured.");
  }
  const value = asRecord(await request("/api/private-bill/options"), "payout options");
  if (!Array.isArray(value.routes)) throw new Error("The server returned invalid payout routes.");
  const routes: PayoutRoute[] = value.routes.map((item: unknown): PayoutRoute => {
    const route = asRecord(item, "payout route");
    if (
      (route.country !== "NG" && route.country !== "GH") ||
      (route.currency !== "NGN" && route.currency !== "GHS") ||
      (route.country === "NG" ? route.currency !== "NGN" : route.currency !== "GHS") ||
      typeof route.countryName !== "string" ||
      typeof route.currencySymbol !== "string" ||
      !Array.isArray(route.methods) ||
      !route.methods.includes("bank_transfer")
    ) throw new Error("The server returned an unsupported payout route.");
    return {
      country: route.country, countryName: route.countryName,
      currency: route.currency, currencySymbol: route.currencySymbol,
      methods: ["bank_transfer" as const],
    };
  });
  return { routes, cashAgentAvailable: false, status: typeof value.status === "string" ? value.status : "unavailable" };
}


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
  quoteToken?: string;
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
const DEMO_ORDERS: Order[] = [];
const orderAccessTokens = new Map<string, string>();
const ORDER_TOKEN_PREFIX = "private-bill-order-token:";
const REQUEST_TIMEOUT_MS = 15_000;

// ---------------------------------------------------------------------------
// Mode detection
// ---------------------------------------------------------------------------

export function resolvePrivateBillApiBaseUrl(
  rawUrl?: string,
  production = import.meta.env.PROD,
): string {
  const configured = (rawUrl ?? import.meta.env.VITE_PRIVATE_BILL_API_BASE_URL ?? "").trim();
  if (!configured) return "";

  const candidate = /^https?:\/\//i.test(configured)
    ? configured
    : `${configured.startsWith("localhost") ? "http" : "https"}://${configured}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("The Private Bill API URL is invalid.");
  }

  if (
    (parsed.protocol !== "https:" &&
      !(import.meta.env.DEV && !production && parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("The Private Bill API must use HTTPS and a valid base URL.");
  }

  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

const backendBaseUrl = () => resolvePrivateBillApiBaseUrl();

/** True when a legacy custom backend is configured (non-ZPay path). */
export const isBackendConfigured = () =>
  Boolean((import.meta.env.VITE_PRIVATE_BILL_API_BASE_URL as string | undefined)?.trim());

/** Local persistence and simulated statuses must never run in a production build. */
export const isDemoMode = () => import.meta.env.DEV && !isBackendConfigured();

// ---------------------------------------------------------------------------
// Local demo-mode storage
// ---------------------------------------------------------------------------

function localOrders(): Order[] {
  return DEMO_ORDERS;
}

function saveLocalOrders(orders: Order[]) {
  DEMO_ORDERS.splice(0, DEMO_ORDERS.length, ...orders.slice(0, 20));
}

// ---------------------------------------------------------------------------
// Generic HTTP helper (legacy backend path)
// ---------------------------------------------------------------------------

async function request(path: string, options?: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${backendBaseUrl()}${path}`, {
      ...options,
      signal: controller.signal,
      headers: { Accept: "application/json", "Content-Type": "application/json", ...(options?.headers ?? {}) },
    });
    if (!response.ok) {
      throw new Error(
        response.status >= 500
          ? "The payment service is temporarily unavailable."
          : `The payment service rejected the request (${response.status}).`,
      );
    }
    try {
      return await response.json();
    } catch {
      throw new Error("The payment service returned an invalid response.");
    }
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The payment service request timed out. Please try again.");
    }
    if (error instanceof TypeError) {
      throw new Error("The payment service could not be reached. Check your connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`The payment service returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

function asNumber(value: unknown, label: string): number {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) throw new Error(`The payment service returned an invalid ${label}.`);
  return parsed;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`The payment service returned an invalid ${label}.`);
  }
  return value;
}

const validStatuses: OrderStatus[] = [
  "CREATED", "AWAITING_ZEC", "ZEC_DETECTED", "CONFIRMING", "ZEC_CONFIRMED",
  "PAYOUT_PROCESSING", "FIAT_SENT", "COMPLETED", "UNDERPAID", "OVERPAID",
  "EXPIRED", "PAYOUT_FAILED", "CANCELLED",
];

function parseQuote(
  value: unknown,
  expectedCurrency: Currency,
  expectedFiatAmount: number,
  requireBackend: boolean,
): Quote {
  const data = asRecord(value, "quote");
  const currency = data.currency;
  const fiatAmount = asNumber(data.fiatAmount, "quote amount");
  const zecAmount = asNumber(data.zecAmount, "ZEC amount");
  const rate = asNumber(data.rate, "exchange rate");
  const fee = asNumber(data.fee, "fee");
  const expiresAt = asString(data.expiresAt, "quote expiry");
  const expiry = Date.parse(expiresAt);
  if (currency !== "NGN" && currency !== "GHS") {
    throw new Error("The payment service returned an unsupported quote currency.");
  }
  const source = data.source;
  if (source !== "backend" && source !== "live") {
    throw new Error("The payment service returned an unsupported quote source.");
  }
  if (
    currency !== expectedCurrency ||
    Math.abs(fiatAmount - expectedFiatAmount) > 0.000001 ||
    zecAmount <= 0 ||
    rate <= 0 ||
    fee < 0 ||
    !Number.isFinite(expiry) ||
    expiry <= Date.now() ||
    (requireBackend && (source !== "backend" || typeof data.quoteToken !== "string" || !data.quoteToken))
  ) {
    throw new Error("The payment service returned an invalid or expired quote.");
  }
  return {
    currency,
    fiatAmount,
    zecAmount,
    rate,
    fee,
    expiresAt,
    source,
    ...(typeof data.quoteToken === "string" ? { quoteToken: data.quoteToken } : {}),
  };
}

function parseOrder(value: unknown): Order {
  const data = asRecord(value, "order");
  const currency = data.currency;
  const status = data.status;
  const source = data.source;
  const recipient = asRecord(data.recipient, "recipient");
  const accountNumber = asString(recipient.accountNumber, "recipient account number");
  const history = data.statusHistory;
  const paymentAddress = asString(data.paymentAddress, "payment address");
  if (
    (currency !== "NGN" && currency !== "GHS") ||
    typeof status !== "string" ||
    !validStatuses.includes(status as OrderStatus) ||
    (source !== "demo" && source !== "backend" && source !== "zpay") ||
    (recipient.country !== "NG" && recipient.country !== "GH") ||
    typeof recipient.bank !== "string" ||
    typeof recipient.accountName !== "string" ||
    !Array.isArray(history) ||
    paymentAddress.includes("PENDING") ||
    paymentAddress.startsWith("t1") ||
    (source === "zpay" && !paymentAddress.startsWith("u1"))
  ) {
    throw new Error("The payment service returned an invalid order.");
  }
  const statusHistory = history.map((entry) => {
    const item = asRecord(entry, "order history");
    if (typeof item.status !== "string" || !validStatuses.includes(item.status as OrderStatus)) {
      throw new Error("The payment service returned invalid order history.");
    }
    return {
      status: item.status as OrderStatus,
      at: asString(item.at, "history timestamp"),
      note: asString(item.note, "history note"),
    };
  });
  const receivedAmount = data.receivedAmount;
  return {
    id: asString(data.id, "order id"),
    currency,
    fiatAmount: asNumber(data.fiatAmount, "fiat amount"),
    zecAmount: asNumber(data.zecAmount, "ZEC amount"),
    ...(typeof receivedAmount === "string" || typeof receivedAmount === "number" ? { receivedAmount } : {}),
    rate: asNumber(data.rate, "exchange rate"),
    fee: asNumber(data.fee, "fee"),
    recipient: {
      country: recipient.country,
      bank: recipient.bank,
      accountNumber,
      accountName: recipient.accountName,
    },
    paymentAddress,
    status: status as OrderStatus,
    createdAt: asString(data.createdAt, "order creation time"),
    updatedAt: asString(data.updatedAt, "order update time"),
    statusHistory,
    source: source as Order["source"],
    ...(typeof data.zpayPaymentRequestId === "string" ? { zpayPaymentRequestId: data.zpayPaymentRequestId } : {}),
    ...(typeof data.zpayExpiresAt === "string" ? { zpayExpiresAt: data.zpayExpiresAt } : {}),
    ...(typeof data.zpayReceivedZatoshis === "string" ? { zpayReceivedZatoshis: data.zpayReceivedZatoshis } : {}),
  };
}

function getOrderAccessToken(orderId: string): string | undefined {
  const inMemory = orderAccessTokens.get(orderId);
  if (inMemory) return inMemory;
  try {
    return sessionStorage.getItem(`${ORDER_TOKEN_PREFIX}${orderId}`) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveOrderAccessToken(orderId: string, token: string): void {
  orderAccessTokens.set(orderId, token);
  try {
    sessionStorage.setItem(`${ORDER_TOKEN_PREFIX}${orderId}`, token);
  } catch {
    // Keep the capability in memory for this page session when storage is disabled.
  }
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
    return parseQuote(await request(BACKEND_ENDPOINTS.quote, {
      method: "POST",
      body: JSON.stringify({ currency, fiatAmount }),
    }), currency, fiatAmount, true);
  }
  if (!isDemoMode()) {
    throw new Error("Transfers are unavailable because the Private Bill API is not configured.");
  }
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
  if (isBackendConfigured()) {
    if (
      input.quote.source !== "backend" ||
      !input.quote.quoteToken ||
      Date.parse(input.quote.expiresAt) <= Date.now()
    ) {
      throw new Error("A current server-issued quote is required to create this order.");
    }
    const response = asRecord(await request(BACKEND_ENDPOINTS.createOrder, {
      method: "POST",
      body: JSON.stringify(input),
    }), "order");
    const order = parseOrder(response);
    const accessToken = asString(response.accessToken, "order access token");
    if (order.source === "demo") {
      throw new Error("The payment service returned a demo order in backend mode.");
    }
    saveOrderAccessToken(order.id, accessToken);
    return order;
  }

  if (!isDemoMode()) {
    throw new Error("Transfers are unavailable because the Private Bill API is not configured.");
  }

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
  if (isBackendConfigured()) {
    const token = getOrderAccessToken(orderId) ?? orderId;
    return parseOrder(await request(BACKEND_ENDPOINTS.getOrder(orderId), {
      headers: { Authorization: `Bearer ${token}` },
    }));
  }

  if (!isDemoMode()) {
    throw new Error("Order tracking is unavailable because the Private Bill API is not configured.");
  }
  return localOrders().find((order) => order.id === orderId) ?? null;
}

export async function cancelOrder(orderId: string): Promise<Order> {
  if (isBackendConfigured()) {
    const token = getOrderAccessToken(orderId) ?? orderId;
    return parseOrder(await request(BACKEND_ENDPOINTS.cancelOrder(orderId), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }));
  }
  if (!isDemoMode()) {
    throw new Error("Order cancellation is unavailable because the Private Bill API is not configured.");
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
  if (!isDemoMode()) throw new Error("Simulated payment status changes are disabled outside local demo mode.");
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
  return isDemoMode() ? localOrders() : [];
}
