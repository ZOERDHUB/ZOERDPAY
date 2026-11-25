/**
 * ZPay Production API Client
 *
 * All calls to https://api.zoerd.com are made through this module.
 *
 * Security rules enforced here:
 *  - API key is read exclusively from import.meta.env.VITE_ZPAY_API_KEY.
 *  - The key is NEVER logged, printed, or surfaced in the UI.
 *  - Internal service endpoints (127.0.0.1:*) are never called.
 *  - Receiving addresses starting with "t1" are rejected as integration errors.
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PRODUCTION_ZPAY_BASE_URL = "https://api.zoerd.com";

export function resolveZPayBaseUrl(rawUrl?: string): string {
  const configured = (rawUrl ?? (import.meta.env.VITE_ZPAY_API_BASE_URL as string | undefined) ?? "").trim();
  const normalized = configured || PRODUCTION_ZPAY_BASE_URL;

  try {
    const parsed = new URL(normalized);
    const origin = parsed.origin.replace(/\/$/, "");

    if (parsed.protocol !== "https:" || origin !== PRODUCTION_ZPAY_BASE_URL) {
      throw new ZPayConfigError(
        "Invalid ZPay API base URL. Production requests must use https://api.zoerd.com only.",
      );
    }

    return origin;
  } catch (error) {
    if (error instanceof ZPayConfigError) throw error;
    throw new ZPayConfigError(
      "Invalid ZPay API base URL. Production requests must use https://api.zoerd.com only.",
    );
  }
}

export function resolveZPayApiKey(rawKey?: string): string {
  return (rawKey ?? (import.meta.env.VITE_ZPAY_API_KEY as string | undefined) ?? "").trim();
}

function zpayBaseUrl(): string {
  return resolveZPayBaseUrl();
}

function zpayApiKey(): string {
  return resolveZPayApiKey();
}

/** Returns true when the ZPay integration is available (key is configured). */
export function isZPayConfigured(): boolean {
  try {
    return zpayApiKey().length > 0 && zpayBaseUrl() === PRODUCTION_ZPAY_BASE_URL;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function authHeaders(): Record<string, string> {
  const key = zpayApiKey();
  if (!key) {
    throw new ZPayConfigError("ZPay API key is not configured. Set VITE_ZPAY_API_KEY in your environment.");
  }
  return { Authorization: `Bearer ${key}` };
}

function mapHttpError(status: number, body: string): Error {
  switch (status) {
    case 401:
      return new ZPayAuthError(
        "Authentication failed. Check that the API key is correctly configured in your environment.",
      );
    case 403:
      return new ZPayAuthError(
        "The configured API key does not have permission for this operation.",
      );
    case 404:
      return new ZPayNotFoundError("The requested resource was not found.");
    case 429:
      return new ZPayRateLimitError("Rate limit reached. Please wait a moment before retrying.");
    case 503:
      return new ZPayServiceUnavailableError(
        "The Zcash wallet service is temporarily unavailable. Please retry.",
      );
    default: {
      let message = `ZPay API error (${status})`;
      try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        const detail =
          (parsed.detail as string) ??
          (parsed.error as string) ??
          (parsed.message as string);
        if (detail) message = detail;
      } catch {
        /* ignore parse errors */
      }
      return new Error(message);
    }
  }
}

async function zpayFetch<T>(
  path: string,
  options: RequestInit & { extraHeaders?: Record<string, string> } = {},
): Promise<T> {
  const { extraHeaders, ...fetchOptions } = options;
  const url = `${zpayBaseUrl()}${path}`;

  const response = await fetch(url, {
    ...fetchOptions,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...authHeaders(),
      ...(extraHeaders ?? {}),
      ...(fetchOptions.headers as Record<string, string> | undefined ?? {}),
    },
  });

  const bodyText = await response.text();

  if (!response.ok) {
    throw mapHttpError(response.status, bodyText);
  }

  if (!bodyText) return undefined as unknown as T;
  return JSON.parse(bodyText) as T;
}

// ---------------------------------------------------------------------------
// Typed response shapes (exactly as documented by the production API)
// ---------------------------------------------------------------------------

export type ZPayHealthResponse = {
  status?: string;
  [key: string]: unknown;
};

export type ZPayBalanceResponse = {
  total_zatoshis: string;
  spendable_zatoshis: string;
  pending_zatoshis: string;
  confirmed_received_zatoshis: string;
  chain_height: number;
  synced_at: string;
  stale: boolean;
  sync_error: string;
  settlement_enabled: boolean;
};

export type ZPayTransaction = {
  [key: string]: unknown;
};

export type ZPayPaymentRequest = {
  id: string;
  reference: string;
  amount_zatoshis: string;
  address: string;
  status: string;
  created_at: string;
  expires_at: string;
  received_zatoshis: string;
  funding_status: string;
};

// ---------------------------------------------------------------------------
// Error classes
// ---------------------------------------------------------------------------

export class ZPayConfigError extends Error {
  readonly code = "ZPAY_CONFIG_ERROR";
}
export class ZPayAuthError extends Error {
  readonly code = "ZPAY_AUTH_ERROR";
}
export class ZPayNotFoundError extends Error {
  readonly code = "ZPAY_NOT_FOUND";
}
export class ZPayRateLimitError extends Error {
  readonly code = "ZPAY_RATE_LIMIT";
}
export class ZPayServiceUnavailableError extends Error {
  readonly code = "ZPAY_SERVICE_UNAVAILABLE";
}
export class ZPayAddressError extends Error {
  readonly code = "ZPAY_ADDRESS_ERROR";
}

// ---------------------------------------------------------------------------
// Idempotency key management
//
// Each payment-request creation generates a unique key that is stored in
// memory for the lifetime of the page. On an automatic retry (network error),
// the SAME key is reused with the SAME payload, as required by the API spec.
// ---------------------------------------------------------------------------

const idempotencyStore = new Map<string, string>();

function getOrCreateIdempotencyKey(storeKey: string): string {
  const existing = idempotencyStore.get(storeKey);
  if (existing) return existing;
  const generated = crypto.randomUUID();
  idempotencyStore.set(storeKey, generated);
  return generated;
}

/** Clear the stored idempotency key for a reference (after confirmed success). */
export function clearIdempotencyKey(storeKey: string): void {
  idempotencyStore.delete(storeKey);
}

// ---------------------------------------------------------------------------
// Public API functions
// ---------------------------------------------------------------------------

/**
 * GET /health/
 * Check whether the ZPay API is reachable.
 */
export async function zpayHealth(): Promise<ZPayHealthResponse> {
  return zpayFetch<ZPayHealthResponse>("/health/");
}

/**
 * GET /api/v1/balance/
 * Retrieve the current wallet balance.
 */
export async function zpayBalance(): Promise<ZPayBalanceResponse> {
  return zpayFetch<ZPayBalanceResponse>("/api/v1/balance/");
}

/**
 * GET /api/v1/transactions/
 * Retrieve the wallet transaction history.
 */
export async function zpayTransactions(): Promise<ZPayTransaction[]> {
  const result = await zpayFetch<ZPayTransaction[] | { results?: ZPayTransaction[] }>("/api/v1/transactions/");
  if (Array.isArray(result)) return result;
  return result?.results ?? [];
}

/**
 * POST /api/v1/payment-requests/
 *
 * Creates a new ZPay payment request and returns the response, which includes
 * a unique unified shielded Zcash address (u1...).
 *
 * The idempotency key is derived from `reference` so that automatic retries
 * of the same creation attempt reuse the same key/payload without creating
 * a duplicate payment request.
 *
 * @throws {ZPayAddressError} if the returned address is not a u1 address.
 */
export async function zpayCreatePaymentRequest(
  reference: string,
  amountZatoshis: number,
  ttlSeconds: number = 1800,
): Promise<ZPayPaymentRequest> {
  const clampedTtl = Math.min(1800, Math.max(60, ttlSeconds));
  const idempotencyKey = getOrCreateIdempotencyKey(`payment-request:${reference}`);

  const result = await zpayFetch<ZPayPaymentRequest>("/api/v1/payment-requests/", {
    method: "POST",
    extraHeaders: {
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      reference,
      amount_zatoshis: amountZatoshis,
      ttl_seconds: clampedTtl,
    }),
  });

  // Validate address — must be a unified shielded address
  if (!result.address) {
    throw new ZPayAddressError(
      "The ZPay API did not return a receiving address. Please retry.",
    );
  }
  if (result.address.startsWith("t1")) {
    throw new ZPayAddressError(
      "Integration error: the API returned a transparent address (t1). " +
      "Production ZPay uses unified shielded addresses (u1). Do not send funds to this address.",
    );
  }
  if (!result.address.startsWith("u1")) {
    throw new ZPayAddressError(
      `Integration error: unexpected address format returned by ZPay API ("${result.address.slice(0, 4)}…"). Expected a u1 unified address.`,
    );
  }

  // Success — clear the idempotency key so future requests for the same
  // reference get fresh keys (unless this is a retry scenario).
  clearIdempotencyKey(`payment-request:${reference}`);

  return result;
}

/**
 * GET /api/v1/payment-requests/{id}/
 * Retrieve the current status of an existing payment request.
 */
export async function zpayGetPaymentRequest(id: string): Promise<ZPayPaymentRequest> {
  return zpayFetch<ZPayPaymentRequest>(`/api/v1/payment-requests/${encodeURIComponent(id)}/`);
}

// ---------------------------------------------------------------------------
// ZEC unit conversion helpers
// ---------------------------------------------------------------------------

const ZATOSHIS_PER_ZEC = 100_000_000;

/** Convert zatoshi string/number to ZEC as a JavaScript number. */
export function zatoshisToZec(zatoshis: string | number): number {
  return Number(zatoshis) / ZATOSHIS_PER_ZEC;
}

/** Convert ZEC to zatoshis (rounds to nearest integer). */
export function zecToZatoshis(zec: number): number {
  return Math.round(zec * ZATOSHIS_PER_ZEC);
}

/**
 * Map a ZPay payment request status + funding_status to the
 * application's internal OrderStatus enum string.
 */
export function mapZPayStatus(
  status: string,
  fundingStatus: string,
): string {
  const s = status?.toLowerCase() ?? "";
  const f = fundingStatus?.toLowerCase() ?? "";

  if (s === "completed") return "COMPLETED";
  if (s === "expired") return "EXPIRED";
  if (s === "cancelled" || s === "canceled") return "CANCELLED";

  // awaiting_payment with various funding states
  if (f === "overpaid") return "OVERPAID";
  if (f === "underpaid") return "UNDERPAID";
  if (f === "paid" || f === "fully_paid") return "ZEC_CONFIRMED";
  if (f === "partially_paid") return "ZEC_DETECTED";

  // Default while awaiting
  return "AWAITING_ZEC";
}
